import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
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
import { MarqueeFrame } from './fx/MarqueeFrame';
import { Paylines } from './fx/Paylines';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Blazing Hit in the app: five reels, three rows, twenty-five lines. The round comes from the server
 * (BlazingHitEngine): fifteen cells, then FREE:10 and each free game's fifteen. Reels stop left to right; the win
 * bursts out in gold over the reels; 5 OF A KIND slams in before its line; HITs anywhere light and pay; the free games
 * open with a burning "CONGRATULATIONS! 10 FREE GAMES" and close with the feature's win.
 */
export const supportsBlazingHit = (game: Game) => game.engine?.layout === 'HIT_5X3';
const REELS = 5, ROWS = 3, CELLS = 15, WILD = 'WILD', HIT = 'HIT', FREE = 'FREE';
const PAYS: Record<string, number[]> = {
  G7: [50, 250, 500], R7: [25, 100, 250], BAR3: [15, 50, 100], BAR2: [10, 25, 50], BAR1: [10, 20, 40],
  APPLE: [3, 10, 25], CHERRY: [3, 10, 25], LEMON: [3, 10, 25],
};
const HIT_PAYS = [1, 3, 10, 30, 80, 150, 500];
const ART: Record<string, number> = {
  G7: require('../assets/blazing-hit/G7.png'), R7: require('../assets/blazing-hit/R7.png'), BAR3: require('../assets/blazing-hit/BAR3.png'),
  BAR2: require('../assets/blazing-hit/BAR2.png'), BAR1: require('../assets/blazing-hit/BAR1.png'), APPLE: require('../assets/blazing-hit/APPLE.png'),
  CHERRY: require('../assets/blazing-hit/CHERRY.png'), LEMON: require('../assets/blazing-hit/LEMON.png'), WILD: require('../assets/blazing-hit/WILD.png'),
  HIT: require('../assets/blazing-hit/HIT.png'), FREE: require('../assets/blazing-hit/FREE.png'),
};
const STRIP = ['G7', 'CHERRY', 'BAR2', 'HIT', 'APPLE', 'R7', 'LEMON', 'WILD', 'BAR1', 'FREE', 'BAR3', 'CHERRY'];
const LINE_COLOURS = ['#ff5ab4', '#ffd84a', '#5ad8ff', '#7aff8a', '#ff9a3a'];
const lineColour = (index: number) => LINE_COLOURS[index % LINE_COLOURS.length];
/** The symbols a reel can really land, as the engine draws them: WILD on reels 2-4, FREE on 1, 3 and 5; in free games no FREE, and HIT on 2-4. */
const reelStrip = (reel: number, free: boolean) => STRIP.filter(cell => {
  const middle = reel >= 1 && reel <= 3;
  return cell === WILD ? middle : cell === FREE ? !free && reel % 2 === 0 : cell === HIT ? !free || middle : true;
});
/** The reels before the first spin: symbols those reels hold, on no winning line. */
const OPENING = ['R7', 'CHERRY', 'BAR2', 'LEMON', 'APPLE', 'FREE', 'WILD', 'G7', 'HIT', 'BAR1', 'LEMON', 'BAR3', 'APPLE', 'CHERRY', 'R7'];
const cash = (n: number) => n.toFixed(2);
function linePay(line: string[]) {
  const target = line.find(cell => cell !== WILD);
  if (!target || !PAYS[target]) return { pays: 0, count: 0 };
  let n = 0;
  while (n < REELS && (line[n] === target || line[n] === WILD)) n++;
  return n >= 3 ? { pays: PAYS[target][n - 3], count: n } : { pays: 0, count: 0 };
}
const hitPay = (hits: number) => hits < 3 ? 0 : HIT_PAYS[Math.min(hits, 9) - 3];
type LineWin = { index: number; cells: number[]; pays: number; count: number };
const winningLines = (screen: string[], lines: number[][]): LineWin[] =>
  lines.map((cells, index) => ({ index, cells, ...linePay(cells.map(cell => screen[cell])) })).filter(win => win.pays > 0);

export function NativeBlazingHit({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const lines = game.engine?.lines ?? [];
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [lineLabel, setLineLabel] = useState(''), [lit, setLit] = useState<Set<number>>(new Set());
  const [burst, setBurst] = useState<number | null>(null), [banner, setBanner] = useState<string | null>(null), [slam5, setSlam5] = useState(false);
  const [free, setFree] = useState<{ left: number; won: number } | null>(null);
  const [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null), [status, setStatus] = useState('HIT PAYS ANYWHERE');
  const [tease, setTease] = useState(false);
  const alive = useRef(true), lock = useRef(false);
  const pop = useRef(new Animated.Value(0)).current, slam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  const play = usePace(game), wait = play.pace.wait;
  // The operator's reel timing (Admin → Games → Gameplay), as on the website.
  const spinMs = game.settings?.pacing?.spinMs ?? 900, reelStopMs = game.settings?.pacing?.reelStopMs ?? 250;
  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }

  /** One screen: reels stop left to right, then its lines and HITs pay. Returns what it paid; the WIN meter, at `before`, takes it as it bursts out. */
  async function playScreen(cells: string[], stakeOf: number, freeGame: boolean, before: number) {
    setWins([]); setShown(null); setLit(new Set()); setBurst(null);
    if (freeGame) { setStopped(0); sound.play('spin'); }
    setScreen(cells); await wait(freeGame ? Math.min(spinMs, 900) : spinMs);
    for (let reel = 1; reel <= REELS; reel++) {
      if (!alive.current) return 0;
      // With FREE on reels 1 and 3 the last reel runs on a moment longer, glowing: the screen was settled before it moved.
      if (reel === REELS && !freeGame && [0, 2].every(r => cells.some((cell, i) => i % REELS === r && cell === FREE))) {
        setTease(true); setStatus('ONE MORE FREE STARTS THE FREE GAMES'); sound.play('tease'); await wait(1200); setTease(false); setStatus('GOOD LUCK!');
        if (!alive.current) return 0;
      }
      setStopped(reel); sound.play('reel-land'); await wait(reelStopMs);
    }
    const perLine = stakeOf / Math.max(1, lines.length), found = winningLines(cells, lines).sort((a, b) => b.pays - a.pays), hits = cells.filter(cell => cell === HIT).length;
    const hitWin = freeGame ? hits * 50 * perLine : hitPay(hits) * stakeOf;
    const total = found.reduce((sum, w) => sum + w.pays, 0) * perLine + hitWin;
    if (found.some(w => w.count === 5)) { setSlam5(true); setStatus('5 OF A KIND!'); sound.play('bigwin'); feel('heavy'); await wait(1400); setSlam5(false); }
    if (hitWin > 0) { setLit(new Set(cells.map((cell, i) => cell === HIT ? i : -1).filter(i => i >= 0))); setStatus(`${hits} ${hits === 1 ? 'HIT' : 'HITS'} · ${cash(hitWin)}`); sound.play('chime'); feel('heavy'); await wait(900); }
    if (total > 0) {
      setWins(found); setBurst(total); setMeter(before + total); setStatus(`WIN ${cash(total)}`); pop.setValue(0);
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start();
      sound.play('coins'); await wait(1300); setBurst(null);
      for (const w of found.slice(0, 5)) {
        if (!alive.current) break;
        setShown(w.index); setLineLabel(cash(w.pays * perLine)); setStatus(`LINE ${w.index + 1} · ${cash(w.pays * perLine)}`); feel('select');
        await wait(found.length > 3 ? 500 : 750);
      }
      setShown(null);
    }
    return total;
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
      if (data.symbols[CELLS]?.startsWith('FREE:')) {
        const games = Number(data.symbols[CELLS].slice(5));
        setLit(new Set(base.map((cell, i) => cell === FREE ? i : -1).filter(i => i >= 0))); setStatus('FREE GAMES!'); sound.play('chime'); feel('heavy'); await wait(1400);
        sound.play('bigwin'); await show(`CONGRATULATIONS!\n${games} FREE GAMES`, 2400);
        let won = 0;
        for (let g = 0; g < games; g++) {
          if (!alive.current) return;
          setFree({ left: games - g - 1, won }); setStatus(`FREE GAME ${g + 1} / ${games}`);
          const paid = await playScreen(data.symbols.slice(CELLS + 1 + g * CELLS, CELLS + 1 + (g + 1) * CELLS), data.stake, true, running);
          won += paid; running += paid; setMeter(running); setFree({ left: games - g - 1, won });
          await wait(300);
        }
        setFree(null); sound.play('bigwin'); await show(`CONGRATULATIONS!\nWIN ${cash(won)}`, 2400);
      }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'HIT PAYS ANYWHERE');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('HIT PAYS ANYWHERE');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setTease(false); setFree(null); } }
  }

  const drawn = shown === null ? wins : wins.filter(w => w.index === shown);
  const litBy = new Map<number, string>();
  for (const w of drawn) for (const cell of w.cells.slice(0, w.count)) if (!litBy.has(cell)) litBy.set(cell, lineColour(w.index));
  const shownStake = pending ? pending.stake : stake, perLine = shownStake / Math.max(1, lines.length);
  return <GameShell game={game} play={{ ...play, stake: shownStake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label={`TOTAL BET · ${lines.length} LINES`} value={shownStake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {free && <View pointerEvents="none" style={b.freeBadge}><View style={b.freeRow}><Image source={ART.FREE} style={{ width: 34, height: 34 }} resizeMode="contain" /><Text style={b.freeCount}>{free.left}</Text></View><Text style={b.freeText}>FREE GAMES LEFT</Text><Text style={b.freeWon}>{cash(free.won)}</Text></View>}
      {slam5 && <View pointerEvents="none" style={b.slamWrap}><Text style={b.five}>5</Text><Text style={b.ofAKind}>OF A{'\n'}KIND</Text></View>}
      {banner && <Animated.View pointerEvents="none" style={[b.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }], opacity: slam }]}>
        <LinearGradient colors={['#ffb21a', '#ff4a0a', '#5a0a02']} start={{ x: .5, y: 1 }} end={{ x: .5, y: 0 }} style={StyleSheet.absoluteFill} />
        <Text style={b.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={b.special}><Image source={ART.HIT} style={{ width: 44, height: 36 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>HIT pays anywhere: 3 / 4 / 5 / 6 / 7 / 8 / 9+</Text></View>}
        pays={HIT_PAYS.map(x => cash(x * shownStake)).join(' / ')} />
      <PayRow label={<View style={b.special}><Image source={ART.FREE} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>FREE on reels 1, 3 and 5: 10 free games, each HIT pays 50 line bets.</Text></View>} pays={cash(50 * perLine)} />
      <PayRow label={<View style={b.special}><Image source={ART.WILD} style={{ width: 44, height: 36 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2-4, for every symbol but HIT and FREE.</Text></View>} pays="WILD" />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={b.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5</Text></View>}
        pays={p.map(x => cash(x * perLine)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const cell = Math.max(38, Math.floor(Math.min((stage.height - 30) / ROWS, (stage.width - 100) / (REELS * 1.08))));
      // Odd line numbers down the left of the reels, even down the right, each lit in its colour while its line is paying.
      const tag = Math.min(18, Math.floor(cell * ROWS / Math.ceil(lines.length / 2)) - 2);
      const numbers = (side: number) => <View style={{ height: cell * ROWS, justifyContent: 'space-around' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {lines.map((_, index) => index).filter(index => index % 2 === side).map(index => { const on = drawn.some(w => w.index === index), color = lineColour(index);
          return <View key={index} style={[b.number, { height: tag, borderColor: color }, on && { backgroundColor: color, transform: [{ scale: 1.3 }] }]}>
            <Text style={[b.numberText, { fontSize: Math.max(11, tag * .62), lineHeight: tag - 2, color: on ? '#100418' : color }]}>{index + 1}</Text></View>; })}
      </View>;
      return <View style={b.stage}>{numbers(0)}<MarqueeFrame colors={free ? ['#ffe0a0', '#ff6a1a', '#5a1402'] : ['#e8e8f0', '#8a5a3a', '#2a1406']} bulb="#ffd8a0" excited={wins.length > 0 || !!free} reduced={reduced}>
        <LinearGradient colors={['#5a5a62', '#2a2a30']} style={b.cabinet}>
          <View style={b.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
            strip={reelStrip(reel, !!free)} spinning={busy && stopped <= reel} tease={tease && reel === REELS - 1} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={wins.length > 0 || lit.size > 0}
            special={symbol => symbol === HIT || symbol === FREE || symbol === WILD}
            lit={row => { const i = row * REELS + reel; return litBy.get(i) ?? (lit.has(i) ? '#ffb21a' : null); }}
            style={{ backgroundColor: '#d8d8e0' }}
            render={(symbol, size) => <Image source={ART[symbol] ?? ART.CHERRY} style={{ width: size * .86, height: size * .86 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
            <Paylines geometry={{ left: 0, top: 0, width: cell * 1.08, height: cell, gap: 4 }}
              lines={drawn.map(w => ({ color: lineColour(w.index), label: shown !== null ? lineLabel : undefined, cells: w.cells.map(index => [index % REELS, Math.floor(index / REELS)] as [number, number]) }))} />
            {burst !== null && <Animated.View pointerEvents="none" style={[b.burstWrap, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [2, 1] }) }] }]}>
              <Text style={[b.burst, { fontSize: cell * .62 }]}>{cash(burst)}</Text></Animated.View>}
          </View>
        </LinearGradient>
      </MarqueeFrame>{numbers(1)}</View>;
    }}
  </GameShell>;
}

const b = StyleSheet.create({
  stage: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { width: 22, borderRadius: 5, borderWidth: 1, backgroundColor: '#0a0418cc', alignItems: 'center', justifyContent: 'center' },
  numberText: { fontWeight: '900', includeFontPadding: false },
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  burstWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  burst: { color: '#ffd84a', fontWeight: '900', fontStyle: 'italic', textShadowColor: '#6a2a00', textShadowRadius: 10, textShadowOffset: { width: 0, height: 4 } },
  slamWrap: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#000000aa' },
  five: { color: '#ffd84a', fontSize: 190, fontWeight: '900', textShadowColor: '#a03a00', textShadowRadius: 10, textShadowOffset: { width: 0, height: 6 } },
  ofAKind: { color: '#ffe066', fontSize: 78, lineHeight: 78, fontWeight: '900', textShadowColor: '#a03a00', textShadowRadius: 6, textShadowOffset: { width: 0, height: 4 } },
  freeBadge: { position: 'absolute', top: 60, left: 12, width: 104, alignItems: 'center', gap: 2, paddingHorizontal: 4, paddingVertical: 4, borderRadius: 14, borderWidth: 2, borderColor: '#ff8a1a', backgroundColor: '#000000bb' },
  freeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  freeText: { textAlign: 'center', color: '#7aff5a', fontWeight: '900', letterSpacing: 1, fontSize: 11 },
  freeCount: { color: '#fff', fontWeight: '900', fontSize: 22 },
  freeWon: { color: '#ff6a4a', fontWeight: '900', fontSize: 18 },
  banner: { position: 'absolute', alignSelf: 'center', top: '30%', maxWidth: '86%', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 18, borderWidth: 4, borderColor: c.gold, overflow: 'hidden' },
  bannerText: { color: '#fff3b0', fontSize: 30, fontWeight: '900', fontStyle: 'italic', textAlign: 'center', textShadowColor: '#5a1a00', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
});
