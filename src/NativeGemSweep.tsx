import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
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
 */
export const supportsGemSweep = (game: Game) => game.engine?.layout === 'MINES_5X5';

type Round = { id: string; status: 'PLAYING' | 'SETTLED'; mines: number; picks: number[]; gems: number; hit: number | null; mineTiles: number[] | null;
  prize: number | null; next: number | null; actions: ('PICK' | 'CASH_OUT')[]; seq: number; stake: number; payout: number | null;
  balance: number | null; currency: string | null };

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
    return () => { alive.current = false; };
  }, [token]);

  const playing = round?.status === 'PLAYING';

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
      if (next.balance != null) setWallet(w => ({ ...(w ?? { currency: next.currency ?? 'USD' }), balance: next.balance!, currency: next.currency ?? w?.currency ?? 'USD' }));
      const turned = next.picks.length > (before?.picks.length ?? 0);
      setRevealed(false);
      setRound(next);
      if (turned) {
        if (next.hit != null) { sound.play('crash'); await boom(); }
        else sound.play('chime');
        if (!alive.current) return;
      }
      if (next.status === 'SETTLED') {
        await wait(turned ? (next.hit != null ? 150 : 400) : 0);
        if (!alive.current) return;
        setRevealed(true);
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
    void run(() => request<Round>('/api/gem-sweep', token, { requestId: randomUUID(), stake, mines }));
  }
  const pick = (tile: number) => {
    if (round && playing && !busy && !round.picks.includes(tile)) { sound.play('tap'); void run(() => request<Round>(`/api/gem-sweep/${round.id}/pick`, token, { tile, seq: round.seq }), tile); }
  };
  const cashOut = () => { if (round?.actions.includes('CASH_OUT')) void run(() => request<Round>(`/api/gem-sweep/${round.id}/cash-out`, token, { seq: round.seq })); };

  const look = (tile: number): Look => {
    if (!round) return 'hidden';
    if (round.hit === tile) return 'boom';
    if (round.picks.includes(tile)) return 'gem';
    if (revealed && round.mineTiles) return round.mineTiles.includes(tile) ? 'mine-shown' : 'gem-shown';
    return 'hidden';
  };

  const shown = round?.mines ?? mines, gems = round?.gems ?? 0, maxGems = maxGemsOf(shown), base = round?.stake ?? stake;
  const status = pending != null ? 'TURNING THE TILE…' : playing
    ? gems === 0 ? `${shown} ${shown === 1 ? 'MINE' : 'MINES'} HIDDEN · PICK A TILE` : `${gems} ${gems === 1 ? 'GEM' : 'GEMS'} · CASH OUT ${cash(round!.prize ?? 0)} OR PICK FOR ${cash(round!.next ?? 0)}`
    : round ? 'SET YOUR MINES AND SWEEP AGAIN' : `CHOOSE YOUR MINES · FIRST GEM PAYS ${multiplierOf(mines, 1).toFixed(2)}×`;
  const canCash = !busy && !!round?.actions.includes('CASH_OUT');
  const locked = busy || playing;
  const ladderFrom = (rows: number) => Array.from({ length: Math.max(0, rows) }, (_, i) => gems + 1 + i).filter(k => k <= maxGems);

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : undefined}
    bet={<BetBar inline label="BET" value={stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={locked} />}
    win={cash(round?.status === 'SETTLED' ? round.payout ?? 0 : 0)}
    spin={{ busy, label: 'START', accessibilityLabel: 'Start a sweep', onPress: start, disabled: busy || !ready || playing }}
    controls={playing ? <View style={g.actions}>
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
      // Landscape: the board on the left, the mines and prizes on the right. Portrait: the panel under the board.
      const sideW = wide ? Math.min(300, Math.max(200, stage.width * .3)) : stage.width - 24;
      const sideH = wide ? 0 : Math.min(230, stage.height * .34);
      // The price rows fill what the mines and prize panels leave (about 26 points a row), so the panel never spills.
      const rows = Math.min(4, Math.floor(((wide ? stage.height - 30 : sideH) - (wide ? 100 + 8 + 56 : 60)) / 25));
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
      const side = <View style={[g.side, { width: sideW }, !wide && { flexDirection: 'row', flexWrap: 'wrap' }]}>
        <View style={[g.panel, !wide && { flexGrow: 1, flexBasis: '45%' }]} accessibilityLabel="Mines">
          <Text style={g.label}>MINES</Text>
          <View style={g.stepper}>
            <Tap haptic="select" accessibilityLabel="Fewer mines" disabled={locked || mines <= 1} onPress={() => setMines(m => Math.max(1, m - 1))} style={[g.step, (locked || mines <= 1) && { opacity: .4 }]}><Text style={g.stepText}>−</Text></Tap>
            <Text style={g.count}>{shown}</Text>
            <Tap haptic="select" accessibilityLabel="More mines" disabled={locked || mines >= 24} onPress={() => setMines(m => Math.min(24, m + 1))} style={[g.step, (locked || mines >= 24) && { opacity: .4 }]}><Text style={g.stepText}>+</Text></Tap>
          </View>
          <View style={g.quick}>{QUICK.map(q => <Tap key={q} haptic="select" accessibilityLabel={`${q} mines`} disabled={locked} onPress={() => setMines(q)}
            style={[g.chip, q === shown && g.chipOn, locked && q !== shown && { opacity: .4 }]}><Text style={[g.chipText, q === shown && { color: '#03201a' }]}>{q}</Text></Tap>)}</View>
        </View>
        <View style={[g.panel, !wide && { flexGrow: 1, flexBasis: '45%' }]}>
          <View style={g.stats}>
            <View><Text style={g.label}>GEMS</Text><Text style={g.stat}>{gems} / {maxGems}</Text></View>
            <View><Text style={g.label}>PRIZE</Text><Text style={g.stat}>{round?.status === 'SETTLED' ? cash(round.payout ?? 0) : round?.prize != null ? cash(round.prize) : '—'}</Text></View>
          </View>
          {ladder.map((k, i) => <View key={k} style={[g.rung, i === 0 && playing && g.rungNext]}>
            <Text style={[g.rungText, i === 0 && playing && { color: '#2a1600' }]}>{k} {k === 1 ? 'gem' : 'gems'}</Text>
            <Text style={[g.rungPrize, i === 0 && playing && { color: '#2a1600' }]} numberOfLines={1}>{multiplierOf(shown, k).toFixed(2)}× · {cash(Math.floor(base * multiplierOf(shown, k) * 100 + 1e-7) / 100)}</Text>
          </View>)}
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
  rungText: { color: '#b8d8d0', fontWeight: '700', fontSize: 12 },
  rungPrize: { color: '#ffe9a8', fontWeight: '900', fontSize: 12, flexShrink: 1 },
  actions: { flexGrow: 1, flexDirection: 'row', justifyContent: 'flex-end' },
  cashWrap: { flexGrow: 1, maxWidth: 260 },
  cash: { borderRadius: 999, minHeight: 52, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffffff66' },
  cashText: { color: '#fff', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  cashSmall: { color: '#fff', fontWeight: '800', fontSize: 11 },
  banner: { position: 'absolute', alignSelf: 'center', top: '38%', paddingHorizontal: 28, paddingVertical: 10, borderRadius: 18, borderWidth: 3, borderColor: '#ff7a5a', backgroundColor: '#2a0808ee' },
  bannerGold: { backgroundColor: '#f0b52a', borderColor: '#fff3b0' },
  bannerText: { color: '#fff', fontWeight: '900', fontSize: 32, letterSpacing: 2 },
});
