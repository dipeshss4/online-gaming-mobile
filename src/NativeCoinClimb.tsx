import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getRandomBytes, randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import { Balance, Game, request } from './api';
import { BetBar } from './BetBar';
import { GameShell, PayRow, Rules } from './GameShell';
import { s } from './styles';
import { Tap } from './Tap';
import { sound } from './sound';
import { BigWin } from './fx/BigWin';

/**
 * Coin Climb in the app: call heads or tails and climb a ladder of ten rungs, each paying double the last. START debits
 * the bet; every call is tossed by the server (/api/coin-climb) and the coin here only lands where the server says.
 * CASH OUT takes the rung's prize. Each step carries the step it was taken at, so a double tap is applied once, and a
 * round left open (the app closed, the connection dropped) is picked up again when the game opens. RANDOM makes the call
 * for you (the server still tosses the coin), AUTO asks the server to cash out by itself at a chosen rung (remembered on
 * this device), and a strip under the coin shows the last rounds the server settled.
 */
export const supportsCoinClimb = (game: Game) => game.engine?.layout === 'COIN_LADDER';

type Side = 'HEADS' | 'TAILS';
type Toss = { call: Side; result: Side; right: boolean };
type Round = { id: string; status: 'PLAYING' | 'SETTLED'; rung: number; tosses: Toss[]; prize: number | null; next: number | null;
  actions: ('HEADS' | 'TAILS' | 'CASH_OUT')[]; autoCashAt: number | null; seq: number; stake: number; payout: number | null; balance: number | null; currency: string | null };

type Recent = { id: string; rung: number; lost: boolean; multiplier: number; stake: number; payout: number };

const RUNGS = 10;
/** The rung the player last chose for AUTO, kept on this device (null: off). */
const AUTO_KEY = 'coin-climb-auto';
const autoStore = {
  async read() {
    try {
      const value = Number(Platform.OS === 'web' ? localStorage.getItem(AUTO_KEY) : await SecureStore.getItemAsync(AUTO_KEY));
      return Number.isInteger(value) && value >= 1 && value < RUNGS ? value : null;
    } catch { return null; }
  },
  async write(value: number | null) {
    try {
      if (Platform.OS === 'web') { if (value == null) localStorage.removeItem(AUTO_KEY); else localStorage.setItem(AUTO_KEY, String(value)); }
      else if (value == null) await SecureStore.deleteItemAsync(AUTO_KEY); else await SecureStore.setItemAsync(AUTO_KEY, String(value));
    } catch { /* this run only */ }
  },
};
const cash = (value: number) => `$${value.toFixed(2)}`;
const multiplierOf = (rung: number) => Math.round(97 * 2 ** rung) / 100;
const FACE: Record<Side, number> = { HEADS: require('../assets/coin-climb/HEADS.png'), TAILS: require('../assets/coin-climb/TAILS.png') };
/** The smallest turn past {@code from} plus four full turns that shows {@code side} (0 is heads up). */
const landing = (from: number, side: Side) => { const base = from + 1440, want = side === 'HEADS' ? 0 : 180; return base + (((want - base) % 360) + 360) % 360; };

/** The coin, both faces on one disc that turns about its vertical axis; tossed, it rises and falls while it spins. */
function Coin({ size, turn, lift }: { size: number; turn: Animated.Value; lift: Animated.Value }) {
  const rotateY = turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'], extrapolate: 'extend' });
  const back = turn.interpolate({ inputRange: [0, 360], outputRange: ['180deg', '540deg'], extrapolate: 'extend' });
  const rise = { transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -size * .55] }) },
    { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }] };
  const face = (side: Side, rotate: Animated.AnimatedInterpolation<string>) =>
    <Animated.View style={[c.face, { width: size, height: size, borderRadius: size / 2, transform: [{ perspective: 900 }, { rotateY: rotate }] }]}>
      <Image source={FACE[side]} style={{ width: size, height: size }} resizeMode="contain" />
    </Animated.View>;
  return <View style={{ width: size, height: size * 1.12, alignItems: 'center' }}>
    <Animated.View style={[c.shadow, { width: size * .5, height: size * .06, top: size * 1.04, borderRadius: size,
      opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [.18, .06] }), transform: [{ scaleX: lift.interpolate({ inputRange: [0, 1], outputRange: [1, .55] }) }] }]} />
    <Animated.View style={[{ width: size, height: size }, rise]} accessibilityLabel="The coin">
      {face('HEADS', rotateY)}{face('TAILS', back)}
    </Animated.View>
  </View>;
}

export function NativeCoinClimb({ game, token, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [round, setRound] = useState<Round | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [tossing, setTossing] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [banner, setBanner] = useState<{ text: string; gold: boolean } | null>(null);
  const [bigWin, setBigWin] = useState<{ payout: number; stake: number; multiplier: number; currency: string; id: string } | null>(null);
  const [auto, setAuto] = useState<number | null>(null), [recent, setRecent] = useState<Recent[]>([]);
  const alive = useRef(true), lock = useRef(false), bannerId = useRef(0), angle = useRef(0);
  const turn = useRef(new Animated.Value(0)).current, lift = useRef(new Animated.Value(0)).current, slam = useRef(new Animated.Value(0)).current;

  const rest = (side: Side) => { angle.current = side === 'HEADS' ? 0 : 180; turn.setValue(angle.current); };
  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    // A round left open is picked up where it stopped; until then no new round can be started.
    request<Round | null>('/api/coin-climb/current', token)
      .then(open => { if (alive.current && open) { rest(open.tosses.at(-1)?.result ?? 'HEADS'); setRound(open); } })
      .catch(() => { if (alive.current) setError('Cannot check for an open round. Reopen the game to try again.'); })
      .finally(() => { if (alive.current) setReady(true); });
    autoStore.read().then(value => { if (alive.current) setAuto(value); });
    loadRecent();
    return () => { alive.current = false; };
  }, [token]);

  const playing = round?.status === 'PLAYING';
  function loadRecent() { request<Recent[]>('/api/coin-climb/recent', token).then(items => { if (alive.current) setRecent(items); }).catch(() => {}); }
  function chooseAuto(value: number | null) { setAuto(value); void autoStore.write(value); }

  /** Spins the coin up and down and lands it on {@code side}. */
  function toss(side: Side) {
    const target = landing(angle.current, side); angle.current = target;
    if (reduced) { turn.setValue(target); return Promise.resolve(); }
    return new Promise<void>(done => Animated.parallel([
      Animated.timing(turn, { toValue: target, duration: 1150, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(lift, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(lift, { toValue: 0, duration: 480, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        // A small bounce as it lands, on a fixed clock (a spring here kept the buttons waiting for a second more).
        Animated.timing(lift, { toValue: .08, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(lift, { toValue: 0, duration: 90, easing: Easing.in(Easing.quad), useNativeDriver: true })]),
    ]).start(() => done()));
  }

  async function settled(next: Round, tossed: Toss | null) {
    const paid = next.payout ?? 0, id = ++bannerId.current, multiplier = next.stake > 0 ? paid / next.stake : 0;
    setBanner(paid > 0 ? { text: `${cash(paid)} WON`, gold: true } : { text: tossed ? `${tossed.result} · WRONG CALL` : 'NO WIN', gold: false });
    slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    if (multiplier >= 10) setBigWin({ payout: paid, stake: next.stake, multiplier, currency: next.currency ?? 'USD', id: next.id }); else sound.result(multiplier);
    onSettled();
    loadRecent();
    await new Promise(resolve => setTimeout(resolve, reduced ? 300 : 1700));
    if (alive.current && bannerId.current === id) setBanner(null);
  }

  async function run(step: () => Promise<Round>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const before = round;
    try {
      const next = await step();
      if (!alive.current) return;
      const tossed = next.tosses.length > (before?.tosses.length ?? 0) ? next.tosses[next.tosses.length - 1] : null;
      if (tossed) {
        setTossing(true); sound.play('spin');
        await toss(tossed.result);
        if (!alive.current) return;
        setTossing(false);
        if (tossed.right) sound.gem(next.rung);
      }
      // The balance moves with the coin's landing, not before it.
      if (next.balance != null) setWallet(w => ({ ...(w ?? { currency: next.currency ?? 'USD' }), balance: next.balance!, currency: next.currency ?? w?.currency ?? 'USD' }));
      setRound(next);
      if (next.status === 'SETTLED') void settled(next, tossed);
    } catch (cause) {
      if (!alive.current) return;
      setTossing(false);
      setError(cause instanceof Error ? cause.message : 'Connection interrupted');
      // Where the round really is: the server's word, not the screen's.
      try {
        const now = before ? await request<Round>(`/api/coin-climb/${before.id}`, token) : await request<Round | null>('/api/coin-climb/current', token);
        if (alive.current && now) { rest(now.tosses.at(-1)?.result ?? 'HEADS'); setRound(now); }
      } catch { /* keep the table */ }
      try { const b = await request<Balance>('/api/wallet', token); if (alive.current) setWallet(b); } catch { /* keep the last balance */ }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function start() {
    if (!ready || playing) return;
    if (wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    bannerId.current++; setBanner(null); setRound(null); sound.play('spin');
    void run(() => request<Round>('/api/coin-climb', token, { requestId: randomUUID(), stake, autoCashAt: auto }));
  }
  const call = (side: Side) => { if (round && playing) void run(() => request<Round>(`/api/coin-climb/${round.id}/call`, token, { side, seq: round.seq })); };
  /** Calls heads or tails at random for the player; the server tosses the coin either way. */
  const callRandom = () => call(getRandomBytes(1)[0] & 1 ? 'HEADS' : 'TAILS');
  const cashOut = () => { if (round?.actions.includes('CASH_OUT')) void run(() => request<Round>(`/api/coin-climb/${round.id}/cash-out`, token, { seq: round.seq })); };

  const rung = round?.rung ?? 0, base = round?.stake ?? stake;
  // During a round, the AUTO it was started with; between rounds, the next one's.
  const shownAuto = playing ? round!.autoCashAt : auto, locked = busy || playing;
  const status = tossing ? 'THE COIN IS IN THE AIR…' : playing
    ? rung === 0 ? `CALL IT: HEADS OR TAILS?${shownAuto ? ` · AUTO AT RUNG ${shownAuto}` : ''}` : `RUNG ${rung} · CASH OUT ${cash(round!.prize ?? 0)} OR CLIMB FOR ${cash(round!.next ?? 0)}`
    : round ? 'SET YOUR BET AND CLIMB AGAIN' : 'EVERY RIGHT CALL DOUBLES THE PRIZE · UP TO 993×';
  const canCash = !busy && !!round?.actions.includes('CASH_OUT');

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : undefined}
    bet={<BetBar inline label="BET" value={stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || playing} />}
    win={cash(round?.status === 'SETTLED' ? round.payout ?? 0 : 0)}
    spin={{ busy, label: 'START', accessibilityLabel: 'Start a climb', onPress: start, disabled: busy || !ready || playing }}
    controls={playing ? <View style={c.actions}>
      {(['HEADS', 'TAILS'] as Side[]).map(side => <Tap key={side} haptic="select" accessibilityLabel={`Call ${side.toLowerCase()}`} disabled={busy}
        onPress={() => call(side)} style={[c.actWrap, busy && { opacity: .5 }]}>
        <LinearGradient colors={side === 'HEADS' ? ['#ffe58a', '#d89a1a'] : ['#c8d2ff', '#5a6ad8']} style={c.act}>
          <Text style={[c.actText, side === 'HEADS' && { color: '#2a1600' }]}>{side}</Text></LinearGradient></Tap>)}
      <Tap haptic="select" accessibilityLabel="Call at random" disabled={busy} onPress={callRandom} style={[c.actWrap, c.randomWrap, busy && { opacity: .5 }]}>
        <LinearGradient colors={['#3a4ab8', '#141c5a']} style={[c.act, { borderColor: '#aab4ff99' }]}><Text style={[c.actText, { fontSize: 13 }]}>RANDOM</Text></LinearGradient></Tap>
      <Tap haptic="win" accessibilityLabel={round!.prize ? `Cash out ${cash(round!.prize)}` : 'Cash out'} disabled={!canCash} onPress={cashOut}
        style={[c.actWrap, c.cashWrap, !canCash && { opacity: .4 }]}>
        <LinearGradient colors={['#5ee08a', '#1a9a4a']} style={c.act}>
          <Text style={c.actText}>CASH OUT</Text>{round!.prize ? <Text style={c.actSmall}>{cash(round!.prize)}</Text> : null}</LinearGradient></Tap>
    </View> : undefined}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[c.banner, banner.gold && c.bannerGold, { opacity: slam, transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }] }]}>
        <Text style={[c.bannerText, banner.gold && { color: '#2a1600' }]}>{banner.text}</Text></Animated.View>}
      <BigWin win={bigWin} onClose={() => setBigWin(null)} />
    </>}
    info={<>
      {game.engine?.paytable.map(line => <PayRow key={line.label} label={line.label} pays={`${line.multiplier.toFixed(2)}× · ${cash(line.multiplier * stake)}`} />)}
      <Text style={s.small}>Prizes on a {cash(stake)} bet, your bet included.</Text>
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const wide = stage.width >= stage.height * 1.1;
      // Landscape: the coin on the left, the ladder down the right. Portrait: the coin above, the ladder in two columns below.
      const ladderW = wide ? Math.min(300, Math.max(190, stage.width * .32)) : stage.width - 24;
      // Under the coin: this round's calls, the AUTO row and the last results (about 100 points between them).
      const strip = recent.length > 0 ? 30 : 0;
      const coin = wide ? Math.min(stage.height - 130 - strip, (stage.width - ladderW) * .55, stage.height * .58) : Math.min(stage.width * .45, stage.height * .3);
      const fit = Math.max(0, Math.floor(((wide ? stage.width - 8 - ladderW - 24 : stage.width - 8) - 16) / 54));
      const rowH = wide ? Math.min(40, (stage.height - 64 - 9 * 4) / RUNGS) : Math.min(38, (stage.height - coin * 1.5 - 40 - 4 * 4) / 5);
      const rungs = Array.from({ length: RUNGS }, (_, i) => RUNGS - i);
      const row = (r: number) => {
        const climbed = r <= rung, here = r === rung && rung > 0, next = playing && !tossing && r === rung + 1;
        return <View key={r} style={[c.rung, { height: rowH }, climbed && c.climbed, next && c.next, r === shownAuto && c.autoRung, here && c.here]}>
          <View style={[c.rungNo, climbed && c.rungNoOn, { minWidth: Math.max(24, rowH * .7), height: Math.max(20, rowH * .62), borderRadius: rowH }]}><Text style={[c.rungNoText, climbed && { color: '#3a2200' }]}>{r}</Text></View>
          {wide && <Text style={[c.rungX, here && { color: '#2a1600' }]}>{multiplierOf(r).toFixed(2)}×</Text>}
          <Text style={[c.rungPrize, here && { color: '#2a1600' }]} numberOfLines={1}>{cash(base * multiplierOf(r))}</Text>
        </View>;
      };
      const ladder = wide
        ? <View style={[c.ladder, { width: ladderW }]} accessibilityLabel="The ladder">{rungs.map(row)}</View>
        : <View style={[c.ladder, c.ladderTwo, { width: ladderW }]} accessibilityLabel="The ladder">
            <View style={c.ladderCol}>{rungs.slice(0, 5).map(row)}</View><View style={c.ladderCol}>{rungs.slice(5).map(row)}</View></View>;
      return <LinearGradient colors={['#3a5ad8', '#1a2a8a', '#0a1040']} style={[c.felt, { width: stage.width - 8, height: stage.height - 6, flexDirection: wide ? 'row' : 'column' }]}>
        <View style={[c.arena, wide ? { width: stage.width - 8 - ladderW - 24 } : { width: stage.width - 8 }]}>
          <Coin size={coin} turn={turn} lift={lift} />
          <View style={c.tosses} accessibilityLabel="Calls this round">
            {round?.tosses.map((t, i) => <View key={i} style={[c.toss, !t.right && c.tossWrong]}><Text style={c.tossText}>{t.result[0]}</Text></View>)}
          </View>
          <View style={c.auto} accessibilityLabel="Automatic cash-out">
            <Text style={c.autoLabel} numberOfLines={1}>AUTO CASH OUT</Text>
            <Tap haptic="select" accessibilityLabel="Cash out at a lower rung" disabled={locked || auto == null} onPress={() => chooseAuto(auto != null && auto > 1 ? auto - 1 : null)}
              style={[c.autoStep, (locked || auto == null) && { opacity: .4 }]}><Text style={c.autoStepText}>−</Text></Tap>
            <Text style={[c.autoValue, !!shownAuto && { color: '#ffe08a' }]}>{shownAuto ? `RUNG ${shownAuto}` : 'OFF'}</Text>
            <Tap haptic="select" accessibilityLabel="Cash out at a higher rung" disabled={locked || (auto ?? 0) >= RUNGS - 1} onPress={() => chooseAuto((auto ?? 0) + 1)}
              style={[c.autoStep, (locked || (auto ?? 0) >= RUNGS - 1) && { opacity: .4 }]}><Text style={c.autoStepText}>+</Text></Tap>
          </View>
          {strip > 0 && <View style={c.recent} accessibilityLabel="Your last rounds, newest first">
            {recent.slice(0, fit).map((r, i) => <View key={r.id} style={[c.recentChip, r.lost && c.recentLost, i === 0 && c.recentNewest]}
              accessibilityLabel={r.lost ? `Wrong call after ${r.rung} right` : `Paid ${r.multiplier.toFixed(2)} times`}>
              <Text style={[c.recentText, r.lost && { color: '#ff9aa8' }]} numberOfLines={1}>{r.lost ? '✕' : `${r.multiplier.toFixed(2)}×`}</Text></View>)}
          </View>}
        </View>
        {ladder}
      </LinearGradient>;
    }}
  </GameShell>;
}

const c = StyleSheet.create({
  felt: { alignSelf: 'center', alignItems: 'center', justifyContent: 'space-around', borderRadius: 22, borderWidth: 4, borderColor: '#c99a2e', padding: 8 },
  arena: { alignItems: 'center', justifyContent: 'center', gap: 10 },
  face: { position: 'absolute', top: 0, left: 0, backfaceVisibility: 'hidden', overflow: 'hidden' },
  shadow: { position: 'absolute', backgroundColor: '#000' },
  tosses: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, minHeight: 28 },
  toss: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e9b83a', borderWidth: 2, borderColor: '#fff3b0' },
  tossWrong: { backgroundColor: '#555', borderColor: '#ff5a6a' },
  tossText: { color: '#3a2200', fontWeight: '900', fontSize: 12 },
  ladder: { gap: 4, padding: 8, borderRadius: 16, backgroundColor: '#060a28cc', borderWidth: 2, borderColor: '#c99a2e88' },
  ladderTwo: { flexDirection: 'row', gap: 6 },
  ladderCol: { flexGrow: 1, flexBasis: 0, gap: 4 },
  rung: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, overflow: 'hidden', borderRadius: 9, backgroundColor: '#ffffff08', borderWidth: 1, borderColor: '#ffffff12' },
  climbed: { backgroundColor: '#c99a2e44' },
  here: { backgroundColor: '#ffd23f', borderColor: '#fff3b0' },
  // Marked by colour, not a thicker border: a row is ~30 dp tall and a 2 dp border clipped its text on Android.
  next: { borderColor: '#ffe08a', backgroundColor: '#ffe08a1f' },
  rungNo: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff14' },
  rungNoOn: { backgroundColor: '#ffd23f' },
  rungNoText: { color: '#b9c2f0', fontWeight: '900', fontSize: 11, paddingHorizontal: 3, includeFontPadding: false },
  rungX: { color: '#8f9ad0', fontWeight: '800', fontSize: 12, flexGrow: 1, includeFontPadding: false },
  rungPrize: { color: '#ffe9a8', fontWeight: '900', fontSize: 13, flexGrow: 1, textAlign: 'right', includeFontPadding: false },
  actions: { flexGrow: 1, flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  actWrap: { flexGrow: 1, flexBasis: 0, maxWidth: 150 },
  cashWrap: { maxWidth: 190 },
  randomWrap: { maxWidth: 120 },
  autoRung: { borderColor: '#7affd0', backgroundColor: '#7affd024' },
  auto: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#060a24cc', borderWidth: 1, borderColor: '#ffe08a44' },
  autoLabel: { color: '#c0c8f0', fontWeight: '800', fontSize: 10, letterSpacing: 1.5 },
  autoStep: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#141c4a', borderWidth: 1, borderColor: '#ffe08a77' },
  autoStepText: { color: '#ffe9a8', fontWeight: '900', fontSize: 16, marginTop: -1 },
  autoValue: { minWidth: 64, textAlign: 'center', color: '#8a92b8', fontWeight: '900', fontSize: 12, letterSpacing: 1 },
  recent: { flexDirection: 'row', gap: 4, overflow: 'hidden' },
  recentChip: { minWidth: 50, height: 24, paddingHorizontal: 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#060a24', borderWidth: 1, borderColor: '#ffe08a66' },
  recentLost: { minWidth: 30, borderColor: '#ff7a8a77', backgroundColor: '#2a0812' },
  recentNewest: { borderColor: '#ffe08a', borderWidth: 2 },
  recentText: { color: '#ffe08a', fontWeight: '800', fontSize: 11 },
  act: { borderRadius: 999, minHeight: 52, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffffff66' },
  actText: { color: '#fff', fontWeight: '900', fontSize: 15, letterSpacing: 1 },
  actSmall: { color: '#fff', fontWeight: '800', fontSize: 11 },
  banner: { position: 'absolute', alignSelf: 'center', top: '38%', paddingHorizontal: 28, paddingVertical: 10, borderRadius: 18, borderWidth: 3, borderColor: '#8fa8ff', backgroundColor: '#0a0f30ee' },
  bannerGold: { backgroundColor: '#f0b52a', borderColor: '#fff3b0' },
  bannerText: { color: '#fff', fontWeight: '900', fontSize: 32, letterSpacing: 2 },
});
