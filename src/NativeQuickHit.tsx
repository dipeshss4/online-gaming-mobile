import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { randomUUID } from 'expo-crypto';
import { ApiError, Balance, Game, PlayResult, request } from './api';
import { clearPending, PendingBet, readPending, savePending } from './pendingBet';
import { s } from './styles';
import { BetBar } from './BetBar';
import { c, feel } from './theme';
import { Win, WinCelebration } from './WinCelebration';
import { BigWin } from './fx/BigWin';
import { SpinReel } from './fx/SpinReel';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Quick Hit in the app: five reels behind curtains that lift to show 3 to 6 rows, up to 7,776 ways. The round comes from
 * the server (QuickHitEngine): thirty cells, six rows top first, '-' behind a curtain; if BONUS starts the free spins,
 * PICK:a,b,... (the numbers in the order the pick screen finds them), FREE:n and each free spin's thirty cells. The
 * curtains lift, the reels land left to right, way wins light while the rest dims and the win flares across the reels
 * in gold; QUICKs anywhere light and pay; BONUS on reels 2-4 opens the pick screen.
 */
export const supportsQuickHit = (game: Game) => game.engine?.layout === 'RISE_5X6';
const REELS = 5, ROWS = 6, CELLS = 30, WILD = 'WILD', QUICK = 'QUICK', BONUS = 'BONUS', HIDDEN = '-';
const PAYS: Record<string, number[]> = {
  INGOT: [0.3, 3, 4], DRUM: [0.2, 2, 3], CRACKER: [0.2, 2, 3], PEACH: [0.2, 2, 3], COIN: [0.2, 1.5, 2],
  A: [0.1, 0.4, 1], K: [0.1, 0.4, 1], Q: [0.1, 0.4, 1], J: [0.1, 0.4, 1], '10': [0.1, 0.4, 1], '9': [0.1, 0.4, 1],
};
const QUICK_PAYS = [1, 3, 10, 40, 100, 500, 1000];
const SPINS = [7, 10, 12, 15, 20], BOXES = 12;
const ART: Record<string, number> = {
  INGOT: require('../assets/quick-hit/INGOT.png'), DRUM: require('../assets/quick-hit/DRUM.png'), CRACKER: require('../assets/quick-hit/CRACKER.png'),
  PEACH: require('../assets/quick-hit/PEACH.png'), COIN: require('../assets/quick-hit/COIN.png'), A: require('../assets/quick-hit/A.png'),
  K: require('../assets/quick-hit/K.png'), Q: require('../assets/quick-hit/Q.png'), J: require('../assets/quick-hit/J.png'),
  '10': require('../assets/quick-hit/10.png'), '9': require('../assets/quick-hit/9.png'), WILD: require('../assets/quick-hit/WILD.png'),
  QUICK: require('../assets/quick-hit/QUICK.png'), BONUS: require('../assets/quick-hit/BONUS.png'),
};
const STRIP = ['INGOT', 'A', 'DRUM', '10', 'QUICK', 'K', 'PEACH', 'J', 'WILD', 'Q', 'CRACKER', '9', 'COIN', 'BONUS'];
/** The symbols a reel can really land, as the engine draws them: WILD and BONUS on reels 2-4, no BONUS in free spins. */
const reelStrip = (reel: number, free: boolean) => STRIP.filter(cell => cell === WILD ? reel >= 1 && reel <= 3 : cell === BONUS ? !free && reel >= 1 && reel <= 3 : true);
const ghost = (i: number) => { const strip = reelStrip(i % REELS, false); return strip[(i * 7 + 3) % strip.length]; };
/** The three open rows before the first spin: symbols those reels hold, paying nothing. */
const OPENING = [...Array(15).fill(HIDDEN), 'K', 'CRACKER', 'A', 'PEACH', '9', 'DRUM', 'J', 'WILD', '10', 'QUICK', 'Q', 'BONUS', 'COIN', 'INGOT', 'K'];
const cash = (n: number) => n.toFixed(2);
const quickPay = (quick: number) => quick < 3 ? 0 : QUICK_PAYS[Math.min(quick, 9) - 3];
function wayWins(screen: string[]) {
  const wins: { symbol: string; reels: number; ways: number; cells: number[]; pays: number }[] = [];
  for (const [symbol, pays] of Object.entries(PAYS)) {
    let ways = 1, reels = 0;
    const cells: number[] = [];
    for (let r = 0; r < REELS; r++) {
      const on = Array.from({ length: ROWS }, (_, row) => row * REELS + r).filter(i => screen[i] === symbol || screen[i] === WILD);
      if (!on.length) break;
      ways *= on.length; reels++; cells.push(...on);
    }
    if (reels >= 3) wins.push({ symbol, reels, ways, cells, pays: pays[reels - 3] * ways });
  }
  return wins;
}
const heightsOf = (screen: string[]) =>
  Array.from({ length: REELS }, (_, r) => Array.from({ length: ROWS }, (_, row) => screen[row * REELS + r]).filter(cell => cell !== HIDDEN).length);

/** A reel's curtain: a violet drape over its hidden rows, sliding up and down as the reel's height changes. */
function Curtain({ hidden, cell, reduced }: { hidden: number; cell: number; reduced: boolean }) {
  const height = useRef(new Animated.Value(hidden * cell)).current;
  useEffect(() => {
    if (reduced) { height.setValue(hidden * cell); return; }
    Animated.spring(height, { toValue: hidden * cell, friction: 6, tension: 70, useNativeDriver: false }).start();
  }, [hidden, cell, reduced, height]);
  return <Animated.View pointerEvents="none" style={[q.curtain, { height }]}>
    <LinearGradient colors={['#7a5af0ee', '#4a2ac0ee', '#3a1aa8f4']} style={StyleSheet.absoluteFill} />
    <View style={q.folds}>{[0, 1, 2, 3].map(k => <View key={k} style={[q.fold, { backgroundColor: k % 2 ? '#ffffff14' : '#00000022' }]} />)}</View>
    <View style={q.hem} />
  </Animated.View>;
}

type Pick = { found: (number | null)[]; counts: Record<number, number>; won: number | null };
export function NativeQuickHit({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [heights, setHeights] = useState<number[]>(Array(REELS).fill(3)), [raised, setRaised] = useState<(number | null)[]>(Array(REELS).fill(null));
  const [stopped, setStopped] = useState(REELS), [lit, setLit] = useState<Set<number>>(new Set());
  const [flare, setFlare] = useState<number | null>(null), [banner, setBanner] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null), [free, setFree] = useState<{ game: number; of: number; won: number } | null>(null);
  const [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null), [status, setStatus] = useState('QUICK PAYS ANYWHERE');
  // The way win on show (its badge sits on its last symbol), the paying QUICKs, and whether reel 4 decides the bonus.
  const [way, setWay] = useState<{ cell: number; label: string } | null>(null), [quickCount, setQuickCount] = useState(0), [tease, setTease] = useState(false);
  const openAll = useRef(false);
  const alive = useRef(true), lock = useRef(false), picked = useRef<((box: number | null) => void) | null>(null);
  const pop = useRef(new Animated.Value(0)).current, slam = useRef(new Animated.Value(0)).current, streak = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; picked.current?.(null); };
  }, [userId]);
  const play = usePace(game), wait = play.pace.wait;
  // The operator's reel timing (Admin → Games → Gameplay), as on the website.
  const spinMs = game.settings?.pacing?.spinMs ?? 900, reelStopMs = game.settings?.pacing?.reelStopMs ?? 250;
  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }

  /** One screen: the curtains lift, the reels land left to right, then ways and QUICKs pay. Returns what it paid; the WIN meter, at `before`, takes it as it flares. */
  async function playScreen(cells: string[], stakeOf: number, freeSpin: boolean, before: number) {
    setLit(new Set()); setFlare(null); setWay(null); setQuickCount(0);
    if (freeSpin) { setStopped(0); sound.play('spin'); }
    const rows = heightsOf(cells);
    if (freeSpin) { setRaised(rows.map(h => h > 3 ? h : null)); await wait(420); }
    setHeights(rows); setScreen(cells); await wait(freeSpin ? Math.min(spinMs, 800) : spinMs);
    for (let reel = 1; reel <= REELS; reel++) {
      if (!alive.current) return 0;
      // With BONUS on reels 2 and 3, reel 4 runs on a moment longer, glowing: the screen was settled before it moved.
      if (reel === 4 && !freeSpin && [1, 2].every(r => cells.some((cell, i) => i % REELS === r && cell === BONUS))) {
        setTease(true); setStatus('ONE MORE BONUS STARTS THE FREE SPINS'); sound.play('tease'); await wait(1200); setTease(false); setStatus('GOOD LUCK!');
        if (!alive.current) return 0;
      }
      setStopped(reel); sound.play('reel-land'); await wait(reelStopMs);
    }
    setRaised(Array(REELS).fill(null));
    const wins = wayWins(cells).sort((a, b) => b.pays - a.pays), quick = cells.filter(cell => cell === QUICK).length;
    const quickWin = quickPay(quick) * stakeOf, total = wins.reduce((sum, w) => sum + w.pays, 0) * stakeOf + quickWin;
    const quickCells = quickWin > 0 ? cells.map((cell, i) => cell === QUICK ? i : -1).filter(i => i >= 0) : [];
    if (quickWin > 0) {
      setLit(new Set(quickCells)); setQuickCount(quick); setStatus(`${quick} QUICKS · ${cash(quickWin)}`); sound.play('chime'); feel('heavy');
      if (quick >= 5) { sound.play('bigwin'); await show(`${Math.min(quick, 9)} QUICK HIT`, 1500); } else await wait(800);
    }
    if (total > 0) {
      setLit(new Set([...wins.flatMap(w => w.cells), ...quickCells])); setFlare(total); setMeter(before + total);
      pop.setValue(0); streak.setValue(0);
      Animated.parallel([
        Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        Animated.timing(streak, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
      sound.play('coins'); setStatus(`WIN ${cash(total)}`); feel('select'); await wait(1400); setFlare(null);
      // Then each symbol's ways in turn, the best first, with what they paid.
      for (const w of wins.slice(0, freeSpin ? 2 : 5)) {
        if (!alive.current) return total;
        const label = cash(w.pays * stakeOf);
        setLit(new Set(w.cells)); setWay({ cell: Math.max(...w.cells.filter(cell => cell % REELS === w.reels - 1)), label });
        setStatus(`${w.reels} × ${w.symbol} · ${w.ways} ${w.ways === 1 ? 'WAY' : 'WAYS'} · ${label}`); feel('select');
        await wait(freeSpin || wins.length > 3 ? 650 : 900);
      }
      setWay(null);
    }
    return total;
  }

  /** The pick screen: each tap (or the timer) opens a box with the next number the round found. OPEN ALL opens the rest at once. */
  async function playPick(picks: number[]) {
    setPick({ found: Array(BOXES).fill(null), counts: {}, won: null });
    let tapped = false;
    openAll.current = false;
    for (let i = 0; i < picks.length; i++) {
      const chosen = await new Promise<number | null>(resolve => {
        picked.current = resolve;
        // With nobody picking, the boxes after the first come sooner.
        void wait(openAll.current ? 100 : i > 0 && !tapped ? 900 : 4000).then(() => resolve(null));
      });
      picked.current = null; tapped = chosen !== null;
      if (!alive.current) return;
      setPick(previous => {
        if (!previous) return previous;
        const open = previous.found.map((v, k) => v === null ? k : -1).filter(k => k >= 0);
        const box = chosen !== null && previous.found[chosen] === null ? chosen : open[(i * 5) % open.length];
        const found = [...previous.found]; found[box] = picks[i];
        const counts = { ...previous.counts, [picks[i]]: (previous.counts[picks[i]] ?? 0) + 1 };
        return { found, counts, won: counts[picks[i]] >= 3 ? picks[i] : null };
      });
      sound.play('reel-land'); feel('select'); await wait(300);
    }
    sound.play('chime'); feel('heavy'); await wait(1600);
    setPick(null);
  }

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setStopped(0); setFree(null); setStatus('GOOD LUCK!');
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const base = data.symbols.slice(0, CELLS);
      let running = await playScreen(base, data.stake, false, 0);
      setMeter(running);
      if (data.symbols[CELLS]?.startsWith('PICK:')) {
        const picks = data.symbols[CELLS].slice(5).split(',').map(Number), spins = Number(data.symbols[CELLS + 1].slice(5));
        setLit(new Set(base.map((cell, i) => cell === BONUS ? i : -1).filter(i => i >= 0))); sound.play('chime'); feel('heavy'); await wait(1400);
        running += data.stake; setMeter(running);
        setStatus('PICK A BOX'); await playPick(picks);
        sound.play('bigwin'); await show(`${spins} FREE SPINS`, 2200);
        let won = 0;
        for (let g = 0; g < spins; g++) {
          if (!alive.current) return;
          setFree({ game: g + 1, of: spins, won }); setStatus(`FREE SPIN ${g + 1} / ${spins}`);
          const paid = await playScreen(data.symbols.slice(CELLS + 2 + g * CELLS, CELLS + 2 + (g + 1) * CELLS), data.stake, true, running);
          won += paid; running += paid; setMeter(running); setFree({ game: g + 1, of: spins, won });
          await wait(300);
        }
        setFree(null); sound.play('bigwin'); await show(`FREE SPINS\nWIN ${cash(won)}`, 2400);
      }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'QUICK PAYS ANYWHERE');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('QUICK PAYS ANYWHERE');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setPick(null); setTease(false); setWay(null); setFree(null); } }
  }

  const shownStake = pending ? pending.stake : stake, ways = heights.reduce((p, h) => p * h, 1);
  return <GameShell game={game} play={{ ...play, stake: shownStake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label={`BET · ${ways.toLocaleString()} WAYS`} value={shownStake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[q.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }], opacity: slam }]}>
        <LinearGradient colors={['#ff5a2a', '#c0100e', '#5a0204']} style={StyleSheet.absoluteFill} />
        <Text style={q.bannerText}>{banner}</Text></Animated.View>}
      {pick && <View style={q.pick} accessibilityViewIsModal>
        <LinearGradient colors={['#a01020f4', '#3a0206fa']} style={StyleSheet.absoluteFill} />
        <Text style={q.pickTitle}>PICK A BOX · FIND 3 TO WIN</Text>
        <View style={q.targets}>{SPINS.map(n => <View key={n} style={[q.target, pick.won === n && q.targetWon]}>
          <Text style={q.targetValue}>{n}</Text>
          <View style={q.ticks}>{[0, 1, 2].map(k => <View key={k} style={[q.tick, (pick.counts[n] ?? 0) > k && q.tickOn]} />)}</View></View>)}</View>
        <View style={q.boxes}>{pick.found.map((value, box) => <Pressable key={box} accessibilityRole="button" accessibilityLabel={value === null ? `Box ${box + 1}` : `${value} spins`}
          disabled={value !== null || pick.won !== null} onPress={() => picked.current?.(box)} style={[q.box, value !== null && q.boxOpen, value !== null && value === pick.won && q.boxWon]}>
          <Text style={[q.boxText, value !== null && q.boxTextOpen]}>{value ?? '?'}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="button" disabled={pick.won !== null} onPress={() => { openAll.current = true; picked.current?.(null); }} style={[q.openAll, pick.won !== null && { opacity: .4 }]}>
          <Text style={q.openAllText}>OPEN ALL</Text></Pressable>
      </View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={q.special}><Image source={ART.QUICK} style={{ width: 52, height: 30 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>QUICK pays anywhere: 3 / 4 / 5 / 6 / 7 / 8 / 9+</Text></View>}
        pays={QUICK_PAYS.map(x => cash(x * shownStake)).join(' / ')} />
      <PayRow label={<View style={q.special}><Image source={ART.BONUS} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>BONUS on reels 2, 3 and 4: pays 1x and 7-20 free spins from the pick screen.</Text></View>} pays={cash(shownStake)} />
      <PayRow label={<View style={q.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2-4, for every symbol but QUICK and BONUS.</Text></View>} pays="WILD" />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={q.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5 per way</Text></View>}
        pays={p.map(x => cash(x * shownStake)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const side = Math.min(170, stage.width * .26), lid = 26;
      const cell = Math.max(24, Math.floor(Math.min((stage.height - lid - 24) / ROWS, (stage.width - side - 70) / (REELS * 1.3))));
      return <View style={q.stage}>
        <View style={[q.side, { width: side }]}>
          {[9, 8, 7, 6, 5].map((n, k) => <View key={n} style={[q.rung, { width: side * (1 - k * .04) }]}>
            <LinearGradient colors={Math.min(quickCount, 9) === n ? ['#ffb21a', '#c04a0a'] : ['#b0101a', '#5a0408']} style={StyleSheet.absoluteFill} />
            <View style={q.rungBall}><Text style={q.rungCount}>{n}</Text></View>
            <Image source={ART.QUICK} style={{ width: 34, height: 20 }} resizeMode="contain" />
            <Text style={[q.rungPay, n === 9 && { color: '#ffe066' }]} numberOfLines={1} adjustsFontSizeToFit>{cash(quickPay(n) * shownStake)}</Text>
          </View>)}
          {free ? <View style={q.free}><Text style={q.freeLabel}>FREE SPIN</Text><View style={q.freeRow}><Text style={q.freeCount}>{free.game} / {free.of}</Text><Text style={q.freeWon}>{cash(free.won)}</Text></View></View>
            : <Text style={q.message}>{`FREE SPINS\nUP TO ${'7,776'} WAYS`}</Text>}
        </View>
        <View>
          <LinearGradient colors={['#ff5a2a', '#c0100e', '#7a0406']} style={[q.lid, { height: lid }]}><View style={q.lidKnob} /></LinearGradient>
          <LinearGradient colors={['#1a0420', '#2a0628']} style={[q.board, free && q.boardFree]}>
            {Array.from({ length: REELS }, (_, reel) => {
              const hidden = ROWS - heights[reel];
              return <View key={reel}>
                <SpinReel index={reel} size={cell} width={cell * 1.3} reduced={reduced} strip={reelStrip(reel, !!free)} spinning={busy && stopped <= reel} tease={tease && reel === 3}
                  cells={Array.from({ length: ROWS }, (_, row) => { const i = row * REELS + reel; return row < hidden || screen[i] === HIDDEN ? ghost(i) : screen[i]; })}
                  dim={lit.size > 0} special={symbol => symbol === QUICK || symbol === BONUS || symbol === WILD}
                  lit={row => lit.has(row * REELS + reel) ? '#ffd84a' : null} style={{ backgroundColor: '#1a0624' }}
                  render={(symbol, size) => <Image source={ART[symbol] ?? ART.A} style={{ width: size * .88, height: size * .88 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />}>
                  <Curtain hidden={hidden} cell={cell} reduced={reduced} />
                </SpinReel>
                {raised[reel] !== null && <View pointerEvents="none" style={q.raise}><Text style={q.raiseText}>{raised[reel]}</Text></View>}
              </View>;
            })}
            {way && <View pointerEvents="none" style={[q.wayBadge, { left: 5 + (way.cell % REELS) * (cell * 1.3 + 3), width: cell * 1.3, top: 5 + (Math.floor(way.cell / REELS) + 1) * cell - 20 }]}>
              <Text style={q.wayText} numberOfLines={1} adjustsFontSizeToFit>{way.label}</Text></View>}
            {flare !== null && <View pointerEvents="none" style={q.flareWrap}>
              <Animated.View style={[q.streak, { opacity: streak.interpolate({ inputRange: [0, .6, 1], outputRange: [0, 1, .8] }), transform: [{ scaleX: streak }] }]}>
                <LinearGradient colors={['#ffb21a00', '#fff8d0', '#ffb21a00']} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={StyleSheet.absoluteFill} />
              </Animated.View>
              <Animated.Text style={[q.flare, { fontSize: cell * .9, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [2, 1] }) }] }]}>{cash(flare)}</Animated.Text>
            </View>}
          </LinearGradient>
        </View>
      </View>;
    }}
  </GameShell>;
}

const q = StyleSheet.create({
  stage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  side: { gap: 5 },
  rung: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingLeft: 3, paddingRight: 10, overflow: 'hidden', borderTopWidth: 2, borderBottomWidth: 2, borderColor: '#ffd84a', borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  rungBall: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#c0101a', borderWidth: 2, borderColor: '#ffd84a' },
  rungCount: { color: '#fff', fontSize: 14, fontWeight: '900' },
  rungPay: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '900', textAlign: 'right', fontVariant: ['tabular-nums'] },
  message: { marginTop: 6, color: '#ffe9a0', fontSize: 14, fontWeight: '900', textAlign: 'center', lineHeight: 18 },
  free: { marginTop: 4, alignItems: 'center', paddingVertical: 2, paddingHorizontal: 8, borderRadius: 12, borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#000000aa' },
  freeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  freeLabel: { color: '#ffd84a', fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  freeCount: { color: '#fff', fontSize: 18, fontWeight: '900' },
  freeWon: { color: '#7aff8a', fontSize: 16, fontWeight: '900' },
  lid: { borderTopLeftRadius: 60, borderTopRightRadius: 60, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, borderWidth: 2, borderColor: '#ffb84a', alignItems: 'center' },
  lidKnob: { position: 'absolute', top: -12, width: 70, height: 16, borderTopLeftRadius: 35, borderTopRightRadius: 35, backgroundColor: '#e8701a', borderWidth: 2, borderBottomWidth: 0, borderColor: '#ffb84a' },
  board: { marginHorizontal: 9, flexDirection: 'row', gap: 3, padding: 5, borderWidth: 3, borderTopWidth: 0, borderColor: '#e8b04a', borderBottomLeftRadius: 12, borderBottomRightRadius: 12, overflow: 'hidden' },
  boardFree: { borderColor: '#ffd84a' },
  curtain: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden', borderBottomLeftRadius: 8, borderBottomRightRadius: 8, zIndex: 3 },
  folds: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  fold: { flex: 1 },
  hem: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: '#ffd84a99' },
  raise: { position: 'absolute', top: 4, alignSelf: 'center', width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e8701a', borderWidth: 2, borderColor: '#fff3b0', zIndex: 5 },
  raiseText: { color: '#fff', fontSize: 16, fontWeight: '900' },
  wayBadge: { position: 'absolute', height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#0a0414e8', alignItems: 'center', justifyContent: 'center', zIndex: 6 },
  wayText: { color: '#fff', fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] },
  flareWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  streak: { position: 'absolute', left: -20, right: -20, height: '30%' },
  flare: { color: '#ffd84a', fontWeight: '900', fontStyle: 'italic', textShadowColor: '#6a2a00', textShadowRadius: 10, textShadowOffset: { width: 0, height: 4 } },
  banner: { position: 'absolute', alignSelf: 'center', top: '30%', maxWidth: '86%', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 18, borderWidth: 4, borderColor: c.gold, overflow: 'hidden' },
  bannerText: { color: '#ffe066', fontSize: 32, fontWeight: '900', fontStyle: 'italic', textAlign: 'center', textShadowColor: '#5a0a00', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
  pick: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16, overflow: 'hidden' },
  pickTitle: { color: '#ffd84a', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  targets: { flexDirection: 'row', gap: 8 },
  target: { alignItems: 'center', gap: 3, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: 2, borderColor: '#ffd84a55', backgroundColor: '#00000088' },
  targetWon: { borderColor: '#ffd84a', backgroundColor: '#5a3a00' },
  targetValue: { color: '#fff', fontSize: 22, fontWeight: '900' },
  ticks: { flexDirection: 'row', gap: 3 },
  tick: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ffffff33' },
  tickOn: { backgroundColor: '#7aff5a' },
  openAll: { minHeight: 44, paddingHorizontal: 26, borderRadius: 22, borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#3a0206', justifyContent: 'center' },
  openAllText: { color: '#ffd84a', fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  boxes: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, maxWidth: 480 },
  box: { width: 64, height: 64, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#2a3ac8' },
  boxOpen: { backgroundColor: '#f0c060' },
  boxWon: { backgroundColor: '#ffe8a0', borderColor: '#fff' },
  boxText: { color: '#ffd84a', fontSize: 24, fontWeight: '900' },
  boxTextOpen: { color: '#5a1a00' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
