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
import { playOut, usePace } from './playControls';

/**
 * Carnival Wheel 7s in the app: five reels, three rows, forty lines and a prize wheel at the left of the reels. The
 * round comes whole from the server (CarnivalWheelEngine): the fifteen base cells, WHEEL:m:s when six or more WHEEL
 * symbols spin the wheel, FREE:6 when three or more TICKETs land, then each free game as BIG:SYMBOL and its fifteen
 * cells, with WHEEL:m:s after a MYSTERY or MORE:n after a BIG TICKET. This plays it at the cabinets' pace: the reels
 * stop left to right, every winning line is drawn and then each in turn, prizes count up in a plaque, the wheel slides
 * to the middle and spins down onto the server's segment, and in free games reels 2-4 show one BIG symbol.
 */
export const supportsCarnivalWheel = (game: Game) => game.engine?.layout === 'WHEEL_5X3';
const REELS = 5, ROWS = 3, CELLS = 15, WILD = 'WILD';
const PAYS: Record<string, number[]> = { SEVEN: [12, 35, 140], BAR3: [7, 22, 85], BAR2: [5, 16, 55], BAR1: [3, 11, 35], CHERRY: [3, 9, 25], DOLLAR: [2, 5, 16] };
const MIXED = [1.5, 4, 10], WILDS = [25, 75, 250];
const FALLBACK_SEGMENTS = [4, 50, 6, 12.5, 7.5, 125, 9, 22.5, 10, 250, 19, 62.5, 25];
const ART: Record<string, number> = {
  SEVEN: require('../assets/carnival-wheel/SEVEN.png'), BAR3: require('../assets/carnival-wheel/BAR3.png'), BAR2: require('../assets/carnival-wheel/BAR2.png'),
  BAR1: require('../assets/carnival-wheel/BAR1.png'), CHERRY: require('../assets/carnival-wheel/CHERRY.png'), DOLLAR: require('../assets/carnival-wheel/DOLLAR.png'),
  WILD: require('../assets/carnival-wheel/WILD.png'), WHEEL: require('../assets/carnival-wheel/WHEEL.png'), TICKET: require('../assets/carnival-wheel/TICKET.png'),
  MYSTERY: require('../assets/carnival-wheel/MYSTERY.png'),
};
const DISC = require('../assets/carnival-wheel/DISC.png');
const STRIP = ['SEVEN', 'CHERRY', 'BAR2', 'WHEEL', 'DOLLAR', 'BAR1', 'WILD', 'BAR3', 'TICKET', 'CHERRY', 'DOLLAR', 'WHEEL'];
/** What one reel can land: the TICKET only on reels 1, 3 and 5, and not in the free games. */
const stripOf = (reel: number, free: boolean) => free || reel % 2 ? STRIP.filter(cell => cell !== 'TICKET') : STRIP;
const OPENING = ['SEVEN', 'BAR1', 'DOLLAR', 'WHEEL', 'TICKET', 'CHERRY', 'WILD', 'WHEEL', 'DOLLAR', 'CHERRY', 'BAR2', 'BAR3', 'DOLLAR', 'BAR1', 'DOLLAR'];
const LINE_COLOURS = ['#ffd84a', '#ff5ab4', '#5ad8ff', '#7aff8a', '#ff9a3a', '#c48aff', '#ff6a6a', '#5affd8', '#fff07a', '#ff8ad8'];
const cash = (n: number) => n.toFixed(2);
const bar = (cell: string) => cell.startsWith('BAR');

/** One line from the first reel, in line bets, and how many cells it covers: as CarnivalWheelEngine.linePay. */
function linePay(line: string[]) {
  let leading = 0;
  while (leading < REELS && line[leading] === WILD) leading++;
  let best = leading >= 3 ? { pays: WILDS[leading - 3], count: leading } : { pays: 0, count: 0 };
  if (leading === REELS) return best;
  const target = line[leading];
  const run = (fits: (cell: string) => boolean) => { let n = 0; while (n < REELS && (fits(line[n]) || line[n] === WILD)) n++; return n; };
  if (PAYS[target]) { const n = run(cell => cell === target); if (n >= 3 && PAYS[target][n - 3] > best.pays) best = { pays: PAYS[target][n - 3], count: n }; }
  if (bar(target)) { const n = run(bar); if (n >= 3 && MIXED[n - 3] > best.pays) best = { pays: MIXED[n - 3], count: n }; }
  return best;
}
type LineWin = { index: number; cells: number[]; pays: number; count: number };
const winningLines = (screen: string[], lines: number[][]): LineWin[] =>
  lines.map((cells, index) => ({ index, cells, ...linePay(cells.map(cell => screen[cell])) })).filter(found => found.pays > 0);
type WheelSpin = { multiplier: number; segment: number };
type FreeGame = { big: string; cells: string[]; wheel?: WheelSpin; more?: number };
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS);
  let at = CELLS, wheel: WheelSpin | undefined, freeGames = 0;
  const spinOf = (token: string) => { const [, m, seg] = token.split(':'); return { multiplier: Number(m), segment: Number(seg) }; };
  if (symbols[at]?.startsWith('WHEEL:')) wheel = spinOf(symbols[at++]);
  if (symbols[at]?.startsWith('FREE:')) freeGames = Number(symbols[at++].slice(5));
  const games: FreeGame[] = [];
  while (at < symbols.length && symbols[at].startsWith('BIG:')) {
    const free: FreeGame = { big: symbols[at].slice(4), cells: symbols.slice(at + 1, at + 1 + CELLS) };
    at += 1 + CELLS;
    if (symbols[at]?.startsWith('WHEEL:')) free.wheel = spinOf(symbols[at++]);
    else if (symbols[at]?.startsWith('MORE:')) free.more = Number(symbols[at++].slice(5));
    games.push(free);
  }
  return { base, wheel, freeGames, games };
}

export function NativeCarnivalWheel({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const lines = game.engine?.lines ?? [];
  const segments = game.engine?.art?.segments?.split(',').map(Number) ?? FALLBACK_SEGMENTS;
  const step = 360 / segments.length;
  const [stake, setStake] = useState(Math.max(game.minStake, .4)), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [lineLabel, setLineLabel] = useState(''), [lit, setLit] = useState<Set<number>>(new Set());
  const [big, setBig] = useState<string | null>(null), [free, setFree] = useState<{ game: number; of: number } | null>(null);
  const [plaque, setPlaque] = useState<number | null>(null), [banner, setBanner] = useState<string | null>(null), [wheelX, setWheelX] = useState<number | null>(null);
  const [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null), [centred, setCentred] = useState(false);
  const [status, setStatus] = useState('SIX WHEELS SPIN THE PRIZE WHEEL');
  // The reel a feature hangs on: it runs on, glowing, while the plaque says what it is waiting for.
  const [teaseFrom, setTeaseFrom] = useState<number | null>(null), linePays = useRef(0);
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current, centre = useRef(new Animated.Value(0)).current, turn = useRef(new Animated.Value(0)).current;
  const bigIn = useRef(new Animated.Value(0)).current, angle = useRef(0);
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  const play = usePace(game), wait = play.pace.wait;
  const run = (animation: Animated.CompositeAnimation) => new Promise<void>(resolve => animation.start(() => resolve()));

  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }
  /** The plaque and the meter count up by {@code amount}, ticking. */
  async function countUp(from: number, amount: number, ms: number) {
    const steps = Math.max(8, Math.round(ms / 100));
    for (let i = 1; i <= steps; i++) {
      if (!alive.current) return;
      setPlaque(amount * i / steps); setMeter(from + amount * i / steps);
      if (i % 2 === 0) sound.play('tick');
      if (play.pace.hurried) i = steps;
      await wait(ms / steps);
    }
  }
  /** The wheel slides to the middle, spins down onto the server's segment, slides back; the prize counts up. */
  async function spinWheel(spin: WheelSpin, from: number, stakeOf: number) {
    setWins([]); setShown(null); setWheelX(spin.multiplier);
    sound.play('bigwin'); await show(`YOU'VE WON A WHEEL SPIN!${spin.multiplier > 1 ? ` ×${spin.multiplier}` : ''}`, 1800);
    setCentred(true);
    await run(Animated.timing(centre, { toValue: 1, duration: reduced ? 1 : 1200, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }));
    // Wedge i's middle sits (i + ½) steps anticlockwise from the right; the pointer is at the left (180°): turn the disc
    // clockwise until that wedge reaches it, plus six full turns.
    const target = (((spin.segment + .5) * step - 180) % 360 + 360) % 360, current = ((angle.current % 360) + 360) % 360;
    const next = angle.current + 360 * 6 + ((target - current + 360) % 360);
    angle.current = next; sound.play('spin'); sound.play('tease');
    await playOut(play.pace, 7000, ms => Animated.timing(turn, { toValue: next, duration: ms, easing: Easing.bezier(.12, .6, .1, 1), useNativeDriver: true }),
      () => Animated.timing(turn, { toValue: next, duration: 350, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    feel('heavy'); sound.play('coins'); await wait(500);
    await run(Animated.timing(centre, { toValue: 0, duration: reduced ? 1 : 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    setCentred(false);
    const prize = segments[spin.segment] * spin.multiplier * stakeOf;
    setStatus(`WHEEL · ${cash(segments[spin.segment] * stakeOf)}${spin.multiplier > 1 ? ` × ${spin.multiplier} = ${cash(prize)}` : ''}`);
    await countUp(from, prize, 3500); await wait(600); setPlaque(null); setWheelX(null);
    return prize;
  }

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setStopped(0);
    setStatus('GOOD LUCK!'); setFree(null); setBig(null); setLit(new Set()); setPlaque(null);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols), perLine = data.stake / Math.max(1, lines.length);
      linePays.current = perLine;
      let running = 0;
      /** One screen: the reels land left to right (reels 2-4 as one BIG symbol in free games), then its lines. */
      const playScreen = async (cells: string[], bigSymbol: string | null, first: boolean) => {
        setWins([]); setShown(null); setLit(new Set()); setBig(null);
        if (!first) { setStopped(0); sound.play('spin'); }
        setScreen(cells);
        await wait(first ? 700 : 450);
        for (let reel = 1; reel <= REELS; reel++) {
          if (!alive.current) return false;
          if (bigSymbol && reel === 2) {
            setStopped(4); setBig(bigSymbol); bigIn.setValue(0);
            Animated.spring(bigIn, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
            feel('heavy'); sound.play('reel-stop'); await wait(500); reel = 4; continue;
          }
          if (!bigSymbol) {
            const down = (symbol: string) => cells.filter((cell, i) => i % REELS < reel - 1 && cell === symbol).length;
            const waiting = reel % 2 && down('TICKET') === 2 ? 'ONE MORE TICKET STARTS THE FREE GAMES' : down('WHEEL') === 5 ? 'ONE MORE WHEEL SPINS THE PRIZE WHEEL' : null;
            if (waiting) { setTeaseFrom(reel - 1); setStatus(waiting); sound.play('tease'); await wait(1000); setTeaseFrom(null); setStatus('GOOD LUCK!'); if (!alive.current) return false; }
          }
          setStopped(reel); sound.play('reel-land'); await wait(first ? 260 : 180);
        }
        const found = winningLines(cells, lines).sort((a, b) => b.pays - a.pays);
        if (found.length) {
          await wait(300); setWins(found);
          const total = found.reduce((sum, line) => sum + line.pays, 0) * perLine;
          sound.play('coins'); await countUp(running, total, Math.min(2200, 600 + found.length * 110)); setPlaque(null);
          for (const line of found.slice(0, 6)) {
            if (!alive.current) return false;
            setShown(line.index); setLineLabel(cash(line.pays * perLine)); setStatus(`LINE ${line.index + 1} · ${cash(line.pays * perLine)}`);
            feel('select'); sound.play('reel-land'); await wait(found.length > 3 ? 520 : 800);
          }
          setShown(null); running += total; setMeter(running);
        }
        return true;
      };
      if (!await playScreen(round.base, null, true)) return;
      if (round.wheel) {
        setLit(new Set(round.base.map((cell, i) => cell === 'WHEEL' ? i : -1).filter(i => i >= 0))); sound.play('chime'); await wait(1300);
        running += await spinWheel(round.wheel, running, data.stake);
      }
      if (round.freeGames) {
        setLit(new Set(round.base.map((cell, i) => cell === 'TICKET' ? i : -1).filter(i => i >= 0))); sound.play('chime'); feel('heavy'); await wait(1500);
        sound.play('bigwin'); await show(`YOU'VE WON ${round.freeGames} FREE GAMES!`, 2600);
        let of = round.freeGames;
        for (let g = 0; g < round.games.length; g++) {
          if (!alive.current) return;
          const freeGame = round.games[g];
          setFree({ game: g + 1, of }); setStatus(`FREE GAME ${g + 1} OF ${of}`);
          if (!await playScreen(freeGame.cells, freeGame.big, false)) return;
          if (freeGame.wheel) { await show('MYSTERY!', 1200); running += await spinWheel(freeGame.wheel, running, data.stake); }
          if (freeGame.more) { of += freeGame.more; setFree({ game: g + 1, of }); sound.play('bigwin'); await show(`+${freeGame.more} FREE GAMES!`, 1600); }
          await wait(300);
        }
        setFree(null); setBig(null); setScreen(round.base);
        await show(`FREE GAMES WIN ${cash(data.payout)}`, 2000);
      }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'SIX WHEELS SPIN THE PRIZE WHEEL');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('SIX WHEELS SPIN THE PRIZE WHEEL');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setTeaseFrom(null); setStopped(REELS); setFree(null); setBig(null); } }
  }

  // After the round, the winning lines keep taking turns until the next spin.
  useEffect(() => {
    if (busy || !wins.length || reduced) return;
    let k = 0;
    const timer = setInterval(() => { const line = wins[k % wins.length]; setShown(line.index); setLineLabel(cash(line.pays * linePays.current)); k++; }, 1300);
    return () => clearInterval(timer);
  }, [busy, wins, reduced]);
  const drawn = shown === null ? wins : wins.filter(line => line.index === shown);
  const litBy = new Map<number, string>();
  for (const line of drawn) for (const cell of line.cells.slice(0, line.count)) if (!litBy.has(cell)) litBy.set(cell, LINE_COLOURS[line.index % LINE_COLOURS.length]);
  const shownStake = pending ? pending.stake : stake, perLine = shownStake / Math.max(1, lines.length);
  return <GameShell game={game} play={{ ...play, stake: shownStake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label={`TOTAL BET · ${lines.length} LINES`} value={shownStake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {free && <View pointerEvents="none" style={k.freeBadge}><Text style={k.freeText}>FREE GAME</Text><Text style={k.freeCount}>{free.game} / {free.of}</Text></View>}
      {banner && <Animated.View pointerEvents="none" style={[k.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }], opacity: slam }]}><Text style={k.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={k.special}><Image source={ART.WHEEL} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>6 / 7 / 8 / 9 / 10+ anywhere spin the wheel ×1 / ×2 / ×5 / ×10 / ×25.</Text></View>} pays="WHEEL" />
      <PayRow label={<View style={k.special}><Image source={ART.TICKET} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>3 or more on reels 1, 3 and 5: 6 free games with a BIG symbol on reels 2-4.</Text></View>} pays="FREE" />
      <PayRow label={<View style={k.special}><Image source={ART.MYSTERY} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>BIG MYSTERY in free games reveals ×1 to ×50 and spins the wheel.</Text></View>} pays="×50" />
      <PayRow label={<View style={k.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>Wild ×3 / ×4 / ×5</Text></View>} pays={WILDS.map(x => cash(x * perLine)).join(' / ')} />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={k.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5</Text></View>}
        pays={p.map(x => cash(x * perLine)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      // At rest the wheel's left half shows beside the reels, its right half tucked behind them (as the cabinets have it);
      // to spin, it slides over the middle of the reels. The row is sized so the resting wheel stays inside it.
      const cell = Math.max(38, Math.floor(Math.min((stage.height - 30) / ROWS, (stage.width - 40) / (REELS * 1.08 + ROWS * 1.05 * .5 + .3))));
      const reelsWidth = REELS * cell * 1.08 + 16, disc = cell * ROWS * 1.05, side = disc * .5;
      const restX = 0, centreX = side + reelsWidth / 2 - disc / 2;
      return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: side, height: cell * ROWS }} />
        <View style={{ zIndex: 1, elevation: 1 }}><MarqueeFrame colors={free ? ['#fff6c0', '#e8a81a', '#5a3a04'] : ['#fff0b0', '#d0181a', '#3a0408']} bulb="#ffe8a0" excited={wins.length > 0 || !!free || lit.size > 0} reduced={reduced}>
          <LinearGradient colors={free ? ['#3a0a4a', '#14061c'] : ['#3a0610', '#14020a']} style={k.cabinet}>
            <View style={k.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
              strip={stripOf(reel, !!free)} spinning={busy && stopped <= reel} tease={busy && teaseFrom === reel && stopped <= reel} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={wins.length > 0 || lit.size > 0}
              special={symbol => symbol === 'TICKET' || symbol === 'WHEEL' || symbol === WILD}
              lit={row => { const i = row * REELS + reel; return litBy.get(i) ?? (lit.has(i) ? '#ffd84a' : null); }}
              style={big && reel >= 1 && reel <= 3 ? { opacity: 0 } : undefined}
              render={(symbol, size) => <Image source={ART[symbol] ?? ART.DOLLAR} style={{ width: size * .9, height: size * .9 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
              {big && <Animated.View style={[k.big, { left: cell * 1.08 + 4, width: cell * 1.08 * 3 + 8, height: cell * ROWS,
                transform: [{ scale: bigIn.interpolate({ inputRange: [0, 1], outputRange: [.7, 1] }) }], opacity: bigIn }]}>
                <Image source={ART[big] ?? ART.DOLLAR} style={{ width: cell * 2.7, height: cell * 2.7 }} resizeMode="contain" accessibilityLabel={`big ${big.toLowerCase()}`} />
              </Animated.View>}
              <Paylines geometry={{ left: 0, top: 0, width: cell * 1.08, height: cell, gap: 4 }}
                lines={drawn.map(line => ({ color: LINE_COLOURS[line.index % LINE_COLOURS.length], label: shown !== null ? lineLabel : undefined, cells: line.cells.map(index => [index % REELS, Math.floor(index / REELS)] as [number, number]) }))} />
              {plaque !== null && <View pointerEvents="none" style={k.plaqueWrap}><View style={k.plaque}><Text style={k.plaqueText}>{cash(plaque)}</Text></View></View>}
            </View>
          </LinearGradient>
        </MarqueeFrame></View>
        {/* The prize wheel, its pointer at its right edge on the middle row. */}
        <Animated.View pointerEvents="none" style={[k.wheel, { zIndex: centred ? 20 : 0, elevation: centred ? 20 : 0, width: disc, height: disc, top: (cell * ROWS - disc) / 2 + 6,
          transform: [{ translateX: centre.interpolate({ inputRange: [0, 1], outputRange: [restX, centreX] }) }, { scale: centre.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }]}>
          {/* Clipped to its circle, so the turned disc never sticks out of its box. */}
          <View style={{ width: disc, height: disc, borderRadius: disc / 2, overflow: 'hidden' }}>
          <Animated.View style={{ width: disc, height: disc, transform: [{ rotate: turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] }) }] }}>
            <Image source={DISC} style={{ width: disc, height: disc }} resizeMode="contain" />
            {segments.map((value, i) => {
              const a = (i + .5) * step, rad = a * Math.PI / 180, r = disc * .34;
              return <View key={i} style={[k.value, { left: disc / 2 + Math.cos(rad) * r - 30, top: disc / 2 - Math.sin(rad) * r - 9, transform: [{ rotate: `${-a}deg` }] }]}>
                <Text style={[k.valueText, { fontSize: Math.max(12, disc * .05) }]} numberOfLines={1}>{cash(value * shownStake)}</Text></View>;
            })}
          </Animated.View></View>
          <View style={[k.pointer, { left: -disc * .03, top: disc / 2 - disc * .05, borderTopWidth: disc * .05, borderBottomWidth: disc * .05, borderLeftWidth: disc * .09 }]} />
          {wheelX !== null && <Text style={[k.mult, { fontSize: disc * .12 }]}>×{wheelX}</Text>}
        </Animated.View>
      </View>;
    }}
  </GameShell>;
}

const k = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  big: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 3, borderColor: '#ffd84a', backgroundColor: '#2a0a3aee' },
  plaqueWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  plaque: { paddingHorizontal: 22, paddingVertical: 6, borderRadius: 12, borderWidth: 3, borderColor: c.gold, backgroundColor: '#3a0a04ee' },
  plaqueText: { color: '#fff', fontWeight: '900', fontSize: 26, fontVariant: ['tabular-nums'] },
  wheel: { position: 'absolute', left: 0 },
  value: { position: 'absolute', width: 60, height: 20, alignItems: 'center', justifyContent: 'center' },
  valueText: { color: '#fff', fontWeight: '900', textShadowColor: '#000', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  pointer: { position: 'absolute', width: 0, height: 0, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#ffe58a' },
  mult: { position: 'absolute', left: '8%', top: '4%', color: '#ffe58a', fontWeight: '900', fontStyle: 'italic', textShadowColor: '#5a0a3a', textShadowRadius: 6, textShadowOffset: { width: 0, height: 3 } },
  freeBadge: { position: 'absolute', top: 66, right: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#000000aa', alignItems: 'center' },
  freeText: { color: '#ffe58a', fontWeight: '900', letterSpacing: 2, fontSize: 11 },
  freeCount: { color: '#fff', fontWeight: '900', fontSize: 24 },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', maxWidth: '86%', paddingHorizontal: 26, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#3a0610ee' },
  bannerText: { color: '#ffe58a', fontSize: 32, fontWeight: '900', fontStyle: 'italic', textAlign: 'center', textShadowColor: '#5a0a3a', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
});
