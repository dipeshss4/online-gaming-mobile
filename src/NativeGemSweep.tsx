import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import { Balance, Game, request } from './api';
import { BetBar } from './BetBar';
import { GameShell, PayRow, Rules } from './GameShell';
import { s } from './styles';
import { Tap } from './Tap';
import { sound } from './sound';
import { BigWin } from './fx/BigWin';

/**
 * Gem Sweep in the app: a 5 × 5 board hiding 1 to 24 mines. START debits the bet and the server hides the mines
 * (/api/gem-sweep); each tile turned is decided by the server and the board only shows what it says. A gem raises the
 * prize, a mine ends the round; CASH OUT takes the prize. The mines are only sent once the round is over. Each step
 * carries the step it was taken at, so a double tap is applied once, and a round left open is picked up again.
 * RANDOM turns a tile chosen here (the server still decides what is under it), AUTO asks the server to cash out by itself
 * at a chosen gem count (remembered on this device), and the prize panel ends with the last rounds the server settled.
 */
export const supportsGemSweep = (game: Game) => game.engine?.layout === 'MINES_5X5';

type Round = { id: string; status: 'PLAYING' | 'SETTLED'; mines: number; picks: number[]; gems: number; hit: number | null; mineTiles: number[] | null;
  prize: number | null; next: number | null; actions: ('PICK' | 'CASH_OUT')[]; autoCashAt: number | null; seq: number; stake: number; payout: number | null;
  balance: number | null; currency: string | null };

type Recent = { id: string; mines: number; gems: number; mine: boolean; multiplier: number; stake: number; payout: number };

/** The gem count the player last chose for AUTO, kept on this device (null: off). */
const AUTO_KEY = 'gem-sweep-auto';
const autoStore = {
  async read() {
    try {
      const value = Number(Platform.OS === 'web' ? localStorage.getItem(AUTO_KEY) : await SecureStore.getItemAsync(AUTO_KEY));
      return Number.isInteger(value) && value >= 1 && value <= 24 ? value : null;
    } catch { return null; }
  },
  async write(value: number | null) {
    try {
      if (Platform.OS === 'web') { if (value == null) localStorage.removeItem(AUTO_KEY); else localStorage.setItem(AUTO_KEY, String(value)); }
      else if (value == null) await SecureStore.deleteItemAsync(AUTO_KEY); else await SecureStore.setItemAsync(AUTO_KEY, String(value));
    } catch { /* this run only */ }
  },
};

const SIZE = 25, MAX_MULTIPLIER = 10_000, QUICK = [1, 3, 5, 10, 24];
const cash = (value: number) => `$${value.toFixed(2)}`;
const ART = { GEM: require('../assets/gem-sweep/GEM.png'), MINE: require('../assets/gem-sweep/MINE.png'), TILE: require('../assets/gem-sweep/TILE.png') };
/** The prize multiplier after {@code gems} gems with {@code mines} mines: 0.97 × C(25,k) / C(25−m,k), down to the cent. */
export function multiplierOf(mines: number, gems: number) {
  let fair = 1;
  for (let i = 0; i < gems; i++) fair *= (SIZE - i) / (SIZE - mines - i);
  return Math.floor(.97 * fair * 100 + 1e-7) / 100;
}
export function maxGemsOf(mines: number) {
  let k = 0;
  while (k < SIZE - mines && multiplierOf(mines, k + 1) <= MAX_MULTIPLIER) k++;
  return k;
}

type Look = 'hidden' | 'gem' | 'boom' | 'gem-shown' | 'mine-shown';

/** One tile: the covered face turns over (a squash through edge-on) to show a gem or a mine. */
function Tile({ size, look, pending, disabled, onPress, index }: { size: number; look: Look; pending: boolean; disabled: boolean; onPress: () => void; index: number }) {
  const turn = useRef(new Animated.Value(look === 'hidden' ? 0 : 1)).current;
  const [face, setFace] = useState<'front' | 'back'>(look === 'hidden' ? 'front' : 'back');
  useEffect(() => {
    const open = look !== 'hidden';
    if (open === (face === 'back')) { turn.setValue(open ? 1 : 0); return; }
    // Half a turn to edge-on, swap the face, then the other half.
    Animated.timing(turn, { toValue: .5, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setFace(open ? 'back' : 'front');
      Animated.timing(turn, { toValue: open ? 1 : 0, duration: 170, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }).start();
    });
  }, [look]);
  const scaleX = turn.interpolate({ inputRange: [0, .5, 1], outputRange: [1, 0.02, 1] });
  const shown = look === 'gem-shown' || look === 'mine-shown';
  const back = look === 'boom' ? ['#ffde6a', '#ff5a2a', '#6a0a0a'] : look === 'mine-shown' ? ['#3a1a1a', '#140808', '#140808'] : ['#2a7a6a', '#0a2a2a', '#0a2a2a'];
  return <Tap haptic="none" disabled={disabled} onPress={onPress} accessibilityLabel={look === 'hidden' ? `Tile ${index + 1}` : `Tile ${index + 1}: ${look.startsWith('gem') ? 'gem' : 'mine'}`}
    style={{ width: size, height: size }}>
    <Animated.View style={[{ width: size, height: size, borderRadius: size * .14, opacity: shown ? .5 : 1, transform: [{ scaleX }] }, pending && g.pending]}>
      {face === 'front'
        ? <Image source={ART.TILE} style={{ width: size, height: size }} resizeMode="contain" />
        : <LinearGradient colors={back as [string, string, string]} style={[g.back, { width: size, height: size, borderRadius: size * .14 },
            look === 'gem' && g.gemGlow, look === 'boom' && g.boomGlow]}>
            <Image source={look === 'boom' || look === 'mine-shown' ? ART.MINE : ART.GEM} style={{ width: size * .78, height: size * .78 }} resizeMode="contain" />
          </LinearGradient>}
    </Animated.View>
  </Tap>;
}

export function NativeGemSweep({ game, token, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance), [mines, setMines] = useState(3);
  const [round, setRound] = useState<Round | null>(null), [ready, setReady] = useState(false), [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false), [pending, setPending] = useState<number | null>(null), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [banner, setBanner] = useState<{ text: string; gold: boolean } | null>(null);
  const [auto, setAuto] = useState<number | null>(null), [recent, setRecent] = useState<Recent[]>([]);
  const [bigWin, setBigWin] = useState<{ payout: number; stake: number; multiplier: number; currency: string; id: string } | null>(null);
  const alive = useRef(true), lock = useRef(false), bannerId = useRef(0);
  const slam = useRef(new Animated.Value(0)).current, shake = useRef(new Animated.Value(0)).current;
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, reduced ? Math.min(ms, 80) : ms));

  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    // A round left open is picked up where it stopped; until then no new round can be started.
    request<Round | null>('/api/gem-sweep/current', token)
      .then(open => { if (alive.current && open) { setMines(open.mines); setRound(open); } })
      .catch(() => { if (alive.current) setError('Cannot check for an open round. Reopen the game to try again.'); })
      .finally(() => { if (alive.current) setReady(true); });
    autoStore.read().then(value => { if (alive.current) setAuto(value); });
    loadRecent();
    return () => { alive.current = false; };
  }, [token]);

  const playing = round?.status === 'PLAYING';

  function loadRecent() { request<Recent[]>('/api/gem-sweep/recent', token).then(items => { if (alive.current) setRecent(items); }).catch(() => {}); }
  function chooseAuto(value: number | null) { setAuto(value); void autoStore.write(value); }

  function boom() {
    if (reduced) return Promise.resolve();
    shake.setValue(0);
    return new Promise<void>(done => Animated.sequence([-1, 1, -.8, .8, -.4, .4, 0].map(v =>
      Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: true }))).start(() => done()));
  }

  async function settled(next: Round) {
    const paid = next.payout ?? 0, id = ++bannerId.current, multiplier = next.stake > 0 ? paid / next.stake : 0;
    setBanner(paid > 0 ? { text: `${cash(paid)} WON`, gold: true } : { text: 'BOOM · MINE HIT', gold: false });
    slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    if (multiplier >= 10) setBigWin({ payout: paid, stake: next.stake, multiplier, currency: next.currency ?? 'USD', id: next.id }); else sound.result(multiplier);
    onSettled();
    loadRecent();
    await wait(1700);
    if (alive.current && bannerId.current === id) setBanner(null);
  }

  async function run(step: () => Promise<Round>, tile: number | null = null) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setPending(tile);
    const before = round;
    try {
      const next = await step();
      if (!alive.current) return;
      setPending(null);
      // The balance of a finished round waits until the board is shown.
      const showBalance = () => { if (next.balance != null) setWallet(w => ({ ...(w ?? { currency: next.currency ?? 'USD' }), balance: next.balance!, currency: next.currency ?? w?.currency ?? 'USD' })); };
      if (next.status !== 'SETTLED') showBalance();
      const turned = next.picks.length > (before?.picks.length ?? 0);
      setRevealed(false);
      setRound(next);
      if (turned) {
        if (next.hit != null) { sound.play('crash'); await boom(); }
        else sound.gem(next.gems);
        if (!alive.current) return;
      }
      if (next.status === 'SETTLED') {
        await wait(turned ? (next.hit != null ? 150 : 400) : 0);
        if (!alive.current) return;
        setRevealed(true); showBalance();
        void settled(next);
      }
    } catch (cause) {
      if (!alive.current) return;
      setPending(null);
      setError(cause instanceof Error ? cause.message : 'Connection interrupted');
      // Where the round really is: the server's word, not the screen's.
      try {
        const now = before ? await request<Round>(`/api/gem-sweep/${before.id}`, token) : await request<Round | null>('/api/gem-sweep/current', token);
        if (alive.current && now) { setRound(now); setRevealed(now.status === 'SETTLED'); }
      } catch { /* keep the board */ }
      try { const b = await request<Balance>('/api/wallet', token); if (alive.current) setWallet(b); } catch { /* keep the last balance */ }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function start() {
    if (!ready || playing) return;
    if (wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    bannerId.current++; setBanner(null); setRound(null); setRevealed(false); sound.play('spin');
    void run(() => request<Round>('/api/gem-sweep', token, { requestId: randomUUID(), stake, mines, autoCashAt: autoAt }));
  }
  const pick = (tile: number) => {
    if (round && playing && !busy && !round.picks.includes(tile)) { sound.play('tap'); void run(() => request<Round>(`/api/gem-sweep/${round.id}/pick`, token, { tile, seq: round.seq }), tile); }
  };
  /** Turns a tile chosen at random among those still covered. */
  const pickRandom = () => {
    if (!round || !playing || busy) return;
    const covered = Array.from({ length: SIZE }, (_, t) => t).filter(t => !round.picks.includes(t));
    if (covered.length) pick(covered[Math.floor(Math.random() * covered.length)]);
  };
  const cashOut = () => { if (round?.actions.includes('CASH_OUT')) void run(() => request<Round>(`/api/gem-sweep/${round.id}/cash-out`, token, { seq: round.seq })); };

  const look = (tile: number): Look => {
    if (!round) return 'hidden';
    if (round.hit === tile) return 'boom';
    if (round.picks.includes(tile)) return 'gem';
    if (revealed && round.mineTiles) return round.mineTiles.includes(tile) ? 'mine-shown' : 'gem-shown';
    return 'hidden';
  };

  // During a round the panel shows the round; between rounds, the next one (the last round stays on the board).
  const shown = playing ? round!.mines : mines, gems = round?.gems ?? 0, maxGems = maxGemsOf(shown), base = playing ? round!.stake : stake;
  const from = playing ? gems : 0;
  // AUTO for the next round, kept within what this many mines allow; during a round, what the round was started with.
  const autoAt = auto == null ? null : Math.min(auto, maxGemsOf(mines)), shownAuto = playing ? round!.autoCashAt : autoAt;
  const status = pending != null ? 'TURNING THE TILE…' : playing
    ? gems === 0 ? `${shown} ${shown === 1 ? 'MINE' : 'MINES'} HIDDEN${shownAuto ? ` · AUTO AT ${shownAuto}` : ''} · PICK A TILE` : `${gems} ${gems === 1 ? 'GEM' : 'GEMS'} · CASH OUT ${cash(round!.prize ?? 0)} OR PICK FOR ${cash(round!.next ?? 0)}`
    : round ? 'SET YOUR MINES AND SWEEP AGAIN' : `CHOOSE YOUR MINES · FIRST GEM PAYS ${multiplierOf(mines, 1).toFixed(2)}×`;
  const canCash = !busy && !!round?.actions.includes('CASH_OUT');
  const locked = busy || playing;
  const ladderFrom = (rows: number) => {
    const ladder = Array.from({ length: Math.max(0, rows) }, (_, i) => from + 1 + i).filter(k => k <= maxGems);
    // The AUTO row always shows, as the last row when it is further up the ladder than the rows shown.
    if (ladder.length && shownAuto && shownAuto > from && !ladder.includes(shownAuto)) ladder.splice(ladder.length - 1, 1, shownAuto);
    return ladder;
  };

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : undefined}
    bet={<BetBar inline label="BET" value={stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={locked} />}
    win={cash(round?.status === 'SETTLED' ? round.payout ?? 0 : 0)}
    spin={{ busy, label: 'START', accessibilityLabel: 'Start a sweep', onPress: start, disabled: busy || !ready || playing }}
    controls={playing ? <View style={g.actions}>
      <Tap haptic="select" accessibilityLabel="Turn a random tile" disabled={busy} onPress={pickRandom} style={[g.randomWrap, busy && { opacity: .4 }]}>
        <LinearGradient colors={['#1f6a5a', '#0a2a2a']} style={g.random}><Text style={g.randomText}>RANDOM</Text></LinearGradient></Tap>
      <Tap haptic="win" accessibilityLabel={round!.prize ? `Cash out ${cash(round!.prize)}` : 'Cash out'} disabled={!canCash} onPress={cashOut}
        style={[g.cashWrap, !canCash && { opacity: .4 }]}>
        <LinearGradient colors={['#5ee08a', '#1a9a4a']} style={g.cash}>
          <Text style={g.cashText}>CASH OUT</Text><Text style={g.cashSmall}>{round!.prize ? cash(round!.prize) : 'find a gem first'}</Text></LinearGradient></Tap>
    </View> : undefined}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[g.banner, banner.gold && g.bannerGold, { opacity: slam, transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }] }]}>
        <Text style={[g.bannerText, banner.gold && { color: '#2a1600' }]}>{banner.text}</Text></Animated.View>}
      <BigWin win={bigWin} onClose={() => setBigWin(null)} />
    </>}
    info={<>
      {game.engine?.paytable.map(line => <PayRow key={line.label} label={line.label} pays={`${line.multiplier.toFixed(2)}× · ${cash(line.multiplier * stake)}`} />)}
      <Text style={s.small}>Prizes on a {cash(stake)} bet, your bet included.</Text>
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const wide = stage.width >= stage.height * 1.1;
      // Landscape: the board on the left, the mines and prizes on the right, side by side when the width allows (a phone
      // on its side is short but wide). Portrait: the panels under the board.
      const pair = wide && stage.width - (stage.height - 24) - 48 >= 420;
      const sideW = !wide ? stage.width - 24 : pair ? Math.min(560, stage.width - (stage.height - 24) - 48) : Math.min(300, Math.max(200, stage.width * .3));
      const sideH = wide ? 0 : Math.min(262, stage.height * .36);
      // The price rows fill what the mines and prize panels leave (about 26 points a row), so the panel never spills.
      const strip = recent.length > 0 ? 28 : 0;
      const rows = Math.min(4, Math.floor(((wide ? stage.height - 30 : sideH) - (!wide || pair ? 60 : 136 + 8 + 56) - strip) / 25));
      const fit = Math.max(0, Math.floor(((wide && !pair ? sideW : sideW / 2) - 24) / 50));
      const ladder = ladderFrom(rows);
      const boardMax = wide ? Math.min(stage.height - 24, stage.width - sideW - 48) : Math.min(stage.width - 32, stage.height - sideH - 36);
      const gap = Math.max(4, boardMax * .018), cell = Math.floor((boardMax - gap * 6) / 5);
      const board = <Animated.View accessibilityLabel="The board" style={[g.board, { padding: gap, gap, width: cell * 5 + gap * 6 },
        { transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-9, 9] }) }] }]}>
        {Array.from({ length: 5 }, (_, r) => <View key={r} style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: 5 }, (_, col) => { const t = r * 5 + col, l = look(t);
            return <Tile key={t} index={t} size={cell} look={l} pending={pending === t} disabled={!playing || busy || l !== 'hidden'} onPress={() => pick(t)} />; })}
        </View>)}
      </Animated.View>;
      const row = !wide || pair;
      const side = <View style={[g.side, { width: sideW }, row && { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' }]}>
        <View style={[g.panel, row && { flexGrow: 1, flexBasis: '45%' }]} accessibilityLabel="Mines">
          <Text style={g.label}>MINES</Text>
          <View style={g.stepper}>
            <Tap haptic="select" accessibilityLabel="Fewer mines" disabled={locked || mines <= 1} onPress={() => setMines(m => Math.max(1, m - 1))} style={[g.step, (locked || mines <= 1) && { opacity: .4 }]}><Text style={g.stepText}>−</Text></Tap>
            <Text style={g.count}>{shown}</Text>
            <Tap haptic="select" accessibilityLabel="More mines" disabled={locked || mines >= 24} onPress={() => setMines(m => Math.min(24, m + 1))} style={[g.step, (locked || mines >= 24) && { opacity: .4 }]}><Text style={g.stepText}>+</Text></Tap>
          </View>
          <View style={g.quick}>{QUICK.map(q => <Tap key={q} haptic="select" accessibilityLabel={`${q} mines`} disabled={locked} onPress={() => setMines(q)}
            style={[g.chip, q === shown && g.chipOn, locked && q !== shown && { opacity: .4 }]}><Text style={[g.chipText, q === shown && { color: '#03201a' }]}>{q}</Text></Tap>)}</View>
          <View style={g.auto} accessibilityLabel="Automatic cash-out">
            <Text style={[g.label, { fontSize: 10, letterSpacing: 1.5, flexShrink: 1 }]} numberOfLines={1}>AUTO CASH OUT</Text>
            <View style={g.autoStepper}>
              <Tap haptic="select" accessibilityLabel="Cash out after fewer gems" disabled={locked || autoAt == null} onPress={() => chooseAuto(autoAt != null && autoAt > 1 ? autoAt - 1 : null)}
                style={[g.autoStep, (locked || autoAt == null) && { opacity: .4 }]}><Text style={g.autoStepText}>−</Text></Tap>
              <Text style={[g.autoValue, !!shownAuto && { color: '#7affd0' }]}>{shownAuto ? `${shownAuto} ${shownAuto === 1 ? 'GEM' : 'GEMS'}` : 'OFF'}</Text>
              <Tap haptic="select" accessibilityLabel="Cash out after more gems" disabled={locked || (autoAt ?? 0) >= maxGemsOf(mines)} onPress={() => chooseAuto((autoAt ?? 0) + 1)}
                style={[g.autoStep, (locked || (autoAt ?? 0) >= maxGemsOf(mines)) && { opacity: .4 }]}><Text style={g.autoStepText}>+</Text></Tap>
            </View>
          </View>
        </View>
        <View style={[g.panel, row && { flexGrow: 1, flexBasis: '45%' }]}>
          <View style={g.stats}>
            <View><Text style={g.label}>GEMS</Text><Text style={g.stat}>{gems} / {round ? maxGemsOf(round.mines) : maxGems}</Text></View>
            <View><Text style={g.label}>PRIZE</Text><Text style={g.stat}>{round?.status === 'SETTLED' ? cash(round.payout ?? 0) : round?.prize != null ? cash(round.prize) : '—'}</Text></View>
          </View>
          {ladder.map((k, i) => <View key={k} style={[g.rung, i === 0 && playing && g.rungNext, k === shownAuto && g.rungAuto]}>
            <Text style={[g.rungText, i === 0 && playing && { color: '#2a1600' }]}>{k} {k === 1 ? 'gem' : 'gems'}{k === shownAuto ? '  · AUTO' : ''}</Text>
            <Text style={[g.rungPrize, i === 0 && playing && { color: '#2a1600' }]} numberOfLines={1}>{multiplierOf(shown, k).toFixed(2)}× · {cash(Math.floor(base * multiplierOf(shown, k) * 100 + 1e-7) / 100)}</Text>
          </View>)}
          {strip > 0 && <View style={g.recent} accessibilityLabel="Your last rounds, newest first">
            {recent.slice(0, fit).map((r, i) => <View key={r.id} style={[g.recentChip, r.mine && g.recentMine, i === 0 && g.recentNewest]}
              accessibilityLabel={r.mine ? `Mine after ${r.gems} gems` : `Paid ${r.multiplier.toFixed(2)} times`}>
              {r.mine ? <Image source={ART.MINE} style={{ width: 18, height: 18 }} resizeMode="contain" />
                : <Text style={g.recentText} numberOfLines={1}>{r.multiplier.toFixed(2)}×</Text>}
            </View>)}
          </View>}
        </View>
      </View>;
      return <LinearGradient colors={['#1f6a5a', '#0f3a3a', '#071a22']} style={[g.felt, { width: stage.width - 8, height: stage.height - 6, flexDirection: wide ? 'row' : 'column' }]}>
        {board}{side}
      </LinearGradient>;
    }}
  </GameShell>;
}

const g = StyleSheet.create({
  felt: { alignSelf: 'center', alignItems: 'center', justifyContent: 'space-evenly', borderRadius: 22, borderWidth: 4, borderColor: '#c99a2e', padding: 8 },
  board: { borderRadius: 16, backgroundColor: '#03100fcc', borderWidth: 2, borderColor: '#c99a2e88' },
  pending: { borderWidth: 3, borderColor: '#ffe08a', shadowColor: '#ffe08a', shadowOpacity: .9, shadowRadius: 10, elevation: 8 },
  back: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#7affd055' },
  gemGlow: { borderColor: '#7affd0', shadowColor: '#7affd0', shadowOpacity: .8, shadowRadius: 8, elevation: 6 },
  boomGlow: { borderColor: '#ffb08a', shadowColor: '#ff5a2a', shadowOpacity: .9, shadowRadius: 12, elevation: 8 },
  side: { gap: 8 },
  panel: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 14, backgroundColor: '#03100fcc', borderWidth: 2, borderColor: '#c99a2e66', gap: 5 },
  label: { color: '#9adcc8', fontWeight: '800', fontSize: 11, letterSpacing: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e8b02a', borderWidth: 2, borderColor: '#ffe08a' },
  stepText: { color: '#2a1600', fontWeight: '900', fontSize: 22, marginTop: -2 },
  count: { color: '#ffe08a', fontWeight: '900', fontSize: 26 },
  quick: { flexDirection: 'row', gap: 5 },
  chip: { flexGrow: 1, flexBasis: 0, paddingVertical: 3, borderRadius: 999, alignItems: 'center', backgroundColor: '#0a2a2a', borderWidth: 1, borderColor: '#7affd055' },
  chipOn: { backgroundColor: '#7affd0', borderColor: '#7affd0' },
  chipText: { color: '#c8f4e4', fontWeight: '800', fontSize: 12 },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { color: '#fff', fontWeight: '900', fontSize: 17 },
  rung: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: '#ffffff08' },
  rungNext: { backgroundColor: '#ffd23f' },
  rungAuto: { borderWidth: 1, borderColor: '#7affd0' },
  auto: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 2, paddingTop: 5, borderTopWidth: 1, borderTopColor: '#7affd022' },
  autoStepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  autoStep: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0a2a2a', borderWidth: 1, borderColor: '#7affd077' },
  autoStepText: { color: '#c8f4e4', fontWeight: '900', fontSize: 16, marginTop: -1 },
  autoValue: { minWidth: 58, textAlign: 'center', color: '#8ab8ac', fontWeight: '900', fontSize: 12, letterSpacing: 1 },
  recent: { flexDirection: 'row', gap: 4, marginTop: 2, overflow: 'hidden' },
  recentChip: { minWidth: 46, height: 24, paddingHorizontal: 4, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#03100f', borderWidth: 1, borderColor: '#7affd055' },
  recentMine: { minWidth: 30, borderColor: '#ff7a5a77', backgroundColor: '#2a0808' },
  recentNewest: { borderColor: '#7affd0' },
  recentText: { color: '#7affd0', fontWeight: '800', fontSize: 11 },
  rungText: { color: '#b8d8d0', fontWeight: '700', fontSize: 12 },
  rungPrize: { color: '#ffe9a8', fontWeight: '900', fontSize: 12, flexShrink: 1 },
  actions: { flexGrow: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  randomWrap: { flexShrink: 0 },
  random: { borderRadius: 999, minHeight: 52, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#7affd099' },
  randomText: { color: '#c8fff0', fontWeight: '900', fontSize: 14, letterSpacing: 1 },
  cashWrap: { flexGrow: 1, maxWidth: 260 },
  cash: { borderRadius: 999, minHeight: 52, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffffff66' },
  cashText: { color: '#fff', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  cashSmall: { color: '#fff', fontWeight: '800', fontSize: 11 },
  banner: { position: 'absolute', alignSelf: 'center', top: '38%', paddingHorizontal: 28, paddingVertical: 10, borderRadius: 18, borderWidth: 3, borderColor: '#ff7a5a', backgroundColor: '#2a0808ee' },
  bannerGold: { backgroundColor: '#f0b52a', borderColor: '#fff3b0' },
  bannerText: { color: '#fff', fontWeight: '900', fontSize: 32, letterSpacing: 2 },
});
