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
 * The classic three-reel games in the app (layout CLASSIC_3X3, ClassicThreeEngine): three reels of three rows, one or
 * five lines and, for some, a fourth reel of multipliers. What pays comes from the server's engine info: the lines,
 * the paytable (patterns of symbols, "A|B" meaning either; WILD<n> stands in and multiplies) and the multiplier reel.
 * Games with FREE SPINS scatters play the round's free spins in turn (FREE:n, then each spin's screen), wins doubled.
 */
export const supportsClassicThree = (game: Game) => game.engine?.layout === 'CLASSIC_3X3';
const REELS = 3, ROWS = 3, CELLS = 9;
const ART: Record<string, Record<string, number>> = {
  STARS_STRIPES_7S: { SCATTER: require('../assets/stars-stripes/SCATTER.png'), RED7: require('../assets/stars-stripes/RED7.png'), WHITE7: require('../assets/stars-stripes/WHITE7.png'), BLUE7: require('../assets/stars-stripes/BLUE7.png'),
    BAR1: require('../assets/stars-stripes/BAR1.png'), BAR2: require('../assets/stars-stripes/BAR2.png'), BAR3: require('../assets/stars-stripes/BAR3.png') },
  DIAMOND_WILDS: { SCATTER: require('../assets/diamond-wilds/SCATTER.png'), SEVEN: require('../assets/diamond-wilds/SEVEN.png'), CHERRY: require('../assets/diamond-wilds/CHERRY.png'), BAR1: require('../assets/diamond-wilds/BAR1.png'),
    BAR2: require('../assets/diamond-wilds/BAR2.png'), BAR3: require('../assets/diamond-wilds/BAR3.png'), WILD2: require('../assets/diamond-wilds/WILD2.png'),
    WILD3: require('../assets/diamond-wilds/WILD3.png'), WILD5: require('../assets/diamond-wilds/WILD5.png') },
  INFERNO_JACKPOT: { SCATTER: require('../assets/inferno/SCATTER.png'), JACKPOT: require('../assets/inferno/JACKPOT.png'), FIRE7: require('../assets/inferno/FIRE7.png'), SEVEN: require('../assets/inferno/SEVEN.png'),
    BAR1: require('../assets/inferno/BAR1.png'), BAR2: require('../assets/inferno/BAR2.png'), BAR3: require('../assets/inferno/BAR3.png') },
  FRUIT_RUSH: { STAR: require('../assets/fruit-rush/STAR.png'), BAR: require('../assets/fruit-rush/BAR.png'), SEVEN: require('../assets/fruit-rush/SEVEN.png'), DRAGON: require('../assets/fruit-rush/DRAGON.png'), MELON: require('../assets/fruit-rush/MELON.png'), GRAPE: require('../assets/fruit-rush/GRAPE.png'), PINEAPPLE: require('../assets/fruit-rush/PINEAPPLE.png'), PLUM: require('../assets/fruit-rush/PLUM.png'), ORANGE: require('../assets/fruit-rush/ORANGE.png'), LEMON: require('../assets/fruit-rush/LEMON.png'), CHERRY: require('../assets/fruit-rush/CHERRY.png'), SCATTER: require('../assets/fruit-rush/SCATTER.png'), WILD1: require('../assets/fruit-rush/WILD1.png') },
  WILD_BUFFALO: { BAGS: require('../assets/wild-buffalo/BAGS.png'), BAR3: require('../assets/wild-buffalo/BAR3.png'), BAR2: require('../assets/wild-buffalo/BAR2.png'), BAR1: require('../assets/wild-buffalo/BAR1.png'), BUFFALO: require('../assets/wild-buffalo/BUFFALO.png'), A: require('../assets/wild-buffalo/A.png'), K: require('../assets/wild-buffalo/K.png'), Q: require('../assets/wild-buffalo/Q.png'), J: require('../assets/wild-buffalo/J.png'), TEN: require('../assets/wild-buffalo/TEN.png'), SCATTER: require('../assets/wild-buffalo/SCATTER.png'), WILD2: require('../assets/wild-buffalo/WILD2.png') },
  TEN_X_TRIPLE: { WILD10: require('../assets/ten-x-triple/WILD10.png'), WILD5: require('../assets/ten-x-triple/WILD5.png'), WILD3: require('../assets/ten-x-triple/WILD3.png'), WILD2: require('../assets/ten-x-triple/WILD2.png'), SEVEN: require('../assets/ten-x-triple/SEVEN.png'), BELL: require('../assets/ten-x-triple/BELL.png'), BAR3: require('../assets/ten-x-triple/BAR3.png'), BAR2: require('../assets/ten-x-triple/BAR2.png'), BAR1: require('../assets/ten-x-triple/BAR1.png'), SCATTER: require('../assets/ten-x-triple/SCATTER.png') },
  PIAZZA_7S: { GREEN7: require('../assets/piazza/GREEN7.png'), WHITE7: require('../assets/piazza/WHITE7.png'), RED7: require('../assets/piazza/RED7.png'),
    BAR1: require('../assets/piazza/BAR1.png'), BAR2: require('../assets/piazza/BAR2.png'), BAR3: require('../assets/piazza/BAR3.png') },
};
const LOOKS: Record<string, { frame: [string, string, string]; board: [string, string]; idle: string; boards?: boolean | 'left'; freeLabel?: string; freeName?: string; reel?: string; slice?: boolean }> = {
  // Fruit Rush: the whole paytable in one panel left of plum reels; a win slices each fruit in turn, left to right.
  FRUIT_RUSH: { frame: ['#9aff3a', '#3a1250', '#0c2a06'], board: ['#3a1250', '#1e0830'], idle: 'LUCKY STARS PAY 250X', boards: 'left', freeLabel: 'MEDAL GAMES · WINS ×3', freeName: 'MEDAL GAMES', slice: true },
  // Wild Buffalo plays like its cabinet: the paytable hangs on wooden boards either side of cream reels.
  WILD_BUFFALO: { frame: ['#3ad86a', '#c8783a', '#3a1e06'], board: ['#f8e8d0', '#e8c48a'], idle: 'MONEY BAGS PAY 250X', boards: true, freeLabel: 'THE BULL DOUBLES', reel: '#fbf0dc' },
  STARS_STRIPES_7S: { frame: ['#ffffff', '#c0182a', '#0a1440'], board: ['#14245a', '#060c2a'], idle: 'RED, WHITE AND BLUE PAYS 250X' },
  DIAMOND_WILDS: { frame: ['#e0f6ff', '#2a6ad0', '#061838'], board: ['#122a5a', '#040a20'], idle: 'DIAMONDS MULTIPLY EVERY WIN' },
  INFERNO_JACKPOT: { frame: ['#ffd08a', '#c0300f', '#3a0802'], board: ['#2a0a06', '#120201'], idle: 'THE FOURTH REEL MULTIPLIES UP TO 10X' },
  TEN_X_TRIPLE: { frame: ['#9ae8ff', '#6a1fd1', '#1a0638'], board: ['#2a0c4a', '#0e0420'], idle: 'THREE 10X WILDS PAY THE GRAND JACKPOT' },
  PIAZZA_7S: { frame: ['#ffffff', '#0f8a3a', '#b0101e'], board: ['#f4f1ea', '#c9c4b8'], idle: 'GREEN, WHITE AND RED PAYS 2,500X' },
};
/** Each line's own colour, on its number tags and its stroke. */
const LINE_COLORS = ['#ffd23f', '#3ae0ff', '#ff6ad5', '#7dff6a', '#ff9a3a'];
const lineColor = (index: number) => LINE_COLORS[index % LINE_COLORS.length];
const cash = (n: number) => n.toFixed(2);
const wildOf = (cell: string) => { const m = /^WILD(\d+)$/.exec(cell); return m ? Number(m[1]) : 0; };
const fits = (token: string, cell: string) => token.split('|').includes(cell) || (wildOf(cell) > 0 && !token.includes('JACKPOT') && !token.includes('BLANK'));
type Entry = { label: string; pattern: string[]; multiplier: number };
/** A round's screens: the base spin and each free spin, each its nine cells and multiplier (1 without the reel). */
function parseRound(symbols: string[], hasReel: boolean) {
  const size = CELLS + (hasReel ? 1 : 0);
  const screen = (from: number) => ({ cells: symbols.slice(from, from + CELLS), x: hasReel ? Number(symbols[from + CELLS]?.slice(2) || 1) : 1 });
  const token = symbols[size], count = token?.startsWith('FREE:') ? Number(token.slice(5)) : 0;
  return { base: screen(0), free: Array.from({ length: count }, (_, s) => screen(size + 1 + s * size)) };
}
type LineWin = { index: number; cells: number[]; pays: number; label: string; jackpot: boolean };
const wildToken = (token: string) => token.split('|').every(option => wildOf(option) > 0);
/** A paytable row for wilds alone (every cell names only wilds): such rows pay lines of wilds, matched exactly and unmultiplied. */
const wildOnly = (row: Entry) => row.pattern.every(wildToken);
/** A line's best paytable entry and its pay in line bets (wilds multiplied in), read as the server reads it. */
function linePay(line: string[], paytable: Entry[]) {
  if (line.every(cell => wildOf(cell) > 0) && paytable.some(wildOnly)) {
    const entry = paytable.find(row => wildOnly(row) && row.pattern.length === line.length && row.pattern.every((token, i) => token.split('|').includes(line[i])));
    return entry ? { entry, pays: entry.multiplier, jackpot: false } : null;
  }
  const entry = paytable.find(row => !wildOnly(row) && row.pattern.length === line.length && row.pattern.every((token, i) => fits(token, line[i])));
  if (!entry) return null;
  return { entry, pays: entry.multiplier * line.reduce((product, cell) => product * (wildOf(cell) || 1), 1), jackpot: entry.pattern.every(token => token === 'JACKPOT') };
}

export function NativeClassicThree({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const art = ART[game.code] ?? ART.STARS_STRIPES_7S, look = LOOKS[game.code] ?? LOOKS.STARS_STRIPES_7S;
  const engine = game.engine, lines = engine?.lines?.length ? engine.lines : [[3, 4, 5]];
  const paytable: Entry[] = (engine?.paytable ?? []).map(row => ({ label: row.label, pattern: row.pattern ?? [], multiplier: Number(row.multiplier) }));
  const multipliers = engine?.art?.multipliers?.split(',').map(Number) ?? [];
  const freeMultiplier = Number(engine?.art?.freeMultiplier ?? 2);
  const strip = (engine?.symbols ?? Object.keys(art));
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => strip[(i * 2) % strip.length]));
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [lineLabel, setLineLabel] = useState('');
  const [multiplier, setMultiplier] = useState(multipliers[0] ?? 1), [rolling, setRolling] = useState(false), [teasing, setTeasing] = useState(false);
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState(look.idle);
  const [free, setFree] = useState<{ spin: number; of: number } | null>(null), [scattersLit, setScattersLit] = useState(false);
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current, roll = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  // The multiplier reel's spin: its values race past while it rolls.
  useEffect(() => {
    if (!rolling || reduced) return;
    roll.setValue(0);
    const run = Animated.loop(Animated.timing(roll, { toValue: 1, duration: teasing ? 360 : 180, easing: Easing.linear, useNativeDriver: true }));
    run.start(); return () => run.stop();
  }, [rolling, teasing, reduced, roll]);
  const play = usePace(game), wait = play.pace.wait;
  // The operator's reel timing (Admin → Games → Gameplay), as on the website.
  const spinMs = game.settings?.pacing?.spinMs ?? 900, reelStopMs = game.settings?.pacing?.reelStopMs ?? 250;
  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setStopped(0); setStatus('GOOD LUCK!');
    if (multipliers.length) setRolling(true);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols, multipliers.length > 0), perLine = data.stake / lines.length;
      let running = 0, anyJackpot = false;
      // One screen: the reels (and the multiplier reel) land on it, its lines are drawn and the meter climbs.
      const playScreen = async ({ cells, x }: { cells: string[]; x: number }, factor: number, first: boolean) => {
        setWins([]); setShown(null); setScattersLit(false);
        if (!first) { setStopped(0); if (multipliers.length) setRolling(true); sound.play('spin'); }
        setScreen(cells);
        await wait(first ? spinMs : Math.min(spinMs, 900));
        for (let reel = 1; reel <= REELS; reel++) { if (!alive.current) return false; setStopped(reel); sound.play('reel-land'); await wait(reelStopMs); }
        const found: LineWin[] = lines.map((line, index) => ({ index, cells: line, hit: linePay(line.map(cell => cells[cell]), paytable) }))
          .filter(f => f.hit).map(f => ({ index: f.index, cells: f.cells, pays: f.hit!.pays * factor, label: f.hit!.entry.label, jackpot: f.hit!.jackpot }));
        if (multipliers.length) {
          // A win waiting on it: the multiplier reel rolls on slower before it lands.
          if (found.some(line => !line.jackpot)) { setTeasing(true); sound.play('tease'); await wait(900); }
          setTeasing(false); setRolling(false); setMultiplier(x); sound.play('reel-land'); await wait(300);
        }
        if (found.length) {
          await wait(300); setWins(found);
          for (const line of found) {
            if (!alive.current) return false;
            setShown(line.index); setLineLabel(cash(line.pays * perLine * (line.jackpot ? 1 : x))); running += line.pays * perLine * (line.jackpot ? 1 : x); setMeter(running);
            setStatus(`${line.label.toUpperCase()} · ${cash(line.pays * perLine)}${factor > 1 ? ` (×${factor})` : ''}`); feel('select'); sound.play('reel-land'); await wait(850);
          }
          setShown(null);
          if (x > 1 && found.some(line => !line.jackpot)) { sound.play('coins'); await show(`×${x} MULTIPLIER!`, 1200); }
        }
        anyJackpot ||= found.some(line => line.jackpot);
        return true;
      };
      if (!await playScreen(round.base, 1, true)) return;
      if (round.free.length) {
        setScattersLit(true); sound.play('bigwin'); feel('heavy'); await show(`${round.free.length} ${look.freeName ?? 'FREE SPINS'}`, 1800); setScattersLit(false);
        for (let spin = 0; spin < round.free.length; spin++) {
          if (!alive.current) return;
          setFree({ spin: spin + 1, of: round.free.length }); setStatus(`FREE SPIN ${spin + 1} / ${round.free.length} · ${look.freeLabel ?? (freeMultiplier > 1 ? `EVERY WIN ×${freeMultiplier}` : 'WILD REEL')}`);
          if (!await playScreen(round.free[spin], freeMultiplier, false)) return;
          await wait(300);
        }
        setFree(null); await show(`${look.freeName ?? 'FREE SPINS'} COMPLETE`, 1500);
      }
      if (anyJackpot) { sound.play('bigwin'); await show('JACKPOT!', 2200); }
      // From 10x the BigWin show celebrates it (below); a smaller good win gets a banner.
      else if (data.multiplier >= 3 && data.multiplier < 10) { sound.play('bigwin'); await show('NICE WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : look.idle);
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus(look.idle);
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setRolling(false); setTeasing(false); setFree(null); } }
  }

  const drawn = shown === null ? wins : wins.filter(line => line.index === shown);
  const lit = new Set(drawn.flatMap(line => line.cells));
  const perLine = (pending ? pending.stake : stake) / lines.length;
  const symbolArt = (symbol: string, size: number) => symbol === 'BLANK'
    ? <View style={{ width: size * .5, height: 3, borderRadius: 2, backgroundColor: '#ffffff1a' }} />
    : <Image source={art[symbol]} style={{ width: size * .86, height: size * .86 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />;
  return <GameShell game={game} play={{ ...play, stake: pending ? pending.stake : stake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label={lines.length === 1 ? 'BET PER SPIN' : `TOTAL BET · ${lines.length} LINES`} value={pending ? pending.stake : stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {free && <View pointerEvents="none" style={[k.freeBadge, { borderColor: look.frame[0] }]}><Text style={k.freeText}>FREE SPIN</Text><Text style={k.freeCount}>{free.spin} / {free.of}</Text><Text style={k.freeText}>{look.freeLabel ?? (freeMultiplier > 1 ? `WINS ×${freeMultiplier}` : 'WILD REEL')}</Text></View>}
      {banner && <Animated.View pointerEvents="none" style={[k.banner, banner === 'JACKPOT!' && k.mega, { borderColor: look.frame[0], transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}>
        <Text style={[k.bannerText, banner === 'JACKPOT!' && { fontSize: 58 }]}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      {!!engine?.art?.freeSpins && <PayRow label={<View style={k.special}><Image source={art.SCATTER} style={{ width: 40, height: 40 }} resizeMode="contain" />
        <Text style={[s.small, { flexShrink: 1 }]}>FREE SPINS scatter: {engine.art.freeNote ?? `3 / 4 / 5+ anywhere start ${engine.art.freeSpins.split(',').join(' / ')} free spins, every win ×${freeMultiplier}`}.</Text></View>} pays="FREE" />}
      {paytable.filter((row, i) => paytable.findIndex(other => other.label === row.label) === i).map(row => <PayRow key={row.label} label={<View style={k.special}>
        <View style={{ flexDirection: 'row' }}>{row.pattern.map((token, i) => <View key={i} style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }}>{symbolArt(token.split('|')[0], 34)}</View>)}</View>
        <Text style={[s.small, { flexShrink: 1 }]}>{row.label}</Text></View>} pays={cash(row.multiplier * perLine)} />)}
      <Rules rules={engine?.rules} />
    </>}>
    {stage => {
      const tags = lines.length > 1 && !look.boards, side = multipliers.length ? 1.25 : 0, panel = look.boards === 'left', boardWidth = panel ? Math.min(180, stage.width * .22) : look.boards ? Math.min(130, stage.width * .16) : 0;
      // Six boards a side share the stage's height.
      const boardHeight = Math.max(30, Math.min(52, Math.floor((stage.height - 8 - 5 * 5) / 6)));
      // One panel holds every pay, a row each, sharing the stage's height.
      const panelRow = Math.max(20, Math.min(32, Math.floor((stage.height - 20) / 12)));
      const cell = Math.max(44, Math.floor(Math.min((stage.height - 30) / ROWS, (stage.width - 60 - (tags ? 60 : 0) - boardWidth * (panel ? 1 : 2)) / ((REELS + side) * 1.2))));
      const width = cell * 1.25;
      // The boards: the coin bonus and the top pays down the left, the rest down the right; the winning one lights up.
      const rows = paytable.filter(row => !wildOnly(row)), half = panel ? rows.length : Math.ceil((rows.length + 1) / 2) - 1;
      const showingLabel = shown === null ? null : wins.find(line => line.index === shown)?.label;
      const boardRow = (key: string, icons: string[], any: boolean, amount: string, hit: boolean) => panel
        ? <View key={key} style={[k.panelRow, { height: panelRow }, hit && k.panelHit]}>
            <View style={k.boardIcons}>{icons.map((icon, i) => <Image key={i} source={art[icon]} style={{ width: panelRow * .78, height: panelRow * .78 }} resizeMode="contain" />)}</View>
            <Text style={k.panelPay} numberOfLines={1} adjustsFontSizeToFit>{amount}</Text></View>
        : <View key={key} style={[k.board, { width: boardWidth, height: boardHeight }, hit && k.boardHit]}>
        <View style={k.boardIcons}>{any && <Text style={k.boardAny}>ANY</Text>}{icons.map((icon, i) => <Image key={i} source={art[icon]} style={{ width: boardHeight * .38, height: boardHeight * .38 }} resizeMode="contain" />)}</View>
        <Text style={k.boardPay} numberOfLines={1} adjustsFontSizeToFit>{amount}</Text></View>;
      const boardOf = (row: Entry) => { const any = row.pattern[0]?.includes('|');
        return boardRow(row.label, row.pattern.map((token, i) => { const options = token.split('|'); return options[any ? i % options.length : 0]; }), !!any, cash(row.multiplier * perLine), showingLabel === row.label); };
      // The line numbers down both sides of the reels, each lit while its line is paying. The boards take their place.
      const numbers = tags && <View style={{ height: cell * ROWS, justifyContent: 'space-around' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {lines.map((_, index) => { const on = drawn.some(line => line.index === index), color = lineColor(index);
          return <View key={index} style={[k.number, { borderColor: color }, on && { backgroundColor: color, transform: [{ scale: 1.25 }] }]}><Text style={[k.numberText, { color: on ? '#100418' : color }]}>{index + 1}</Text></View>; })}
      </View>;
      return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {look.boards && <View style={panel ? [k.panel, { width: boardWidth }] : k.boards}>{!!engine?.art?.freeSpins && boardRow('bonus', ['SCATTER', 'SCATTER', 'SCATTER'], false, 'BONUS', scattersLit)}{rows.slice(0, half).map(boardOf)}</View>}
        {numbers}
        <MarqueeFrame colors={look.frame} bulb="#fff3c0" excited={wins.length > 0} reduced={reduced}>
          <LinearGradient colors={look.board} style={k.cabinet}>
            <View style={k.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={width} reduced={reduced}
              strip={strip} spinning={busy && stopped <= reel} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={wins.length > 0}
              special={symbol => symbol === 'SCATTER' || wildOf(symbol) > 0}
              lit={row => lit.has(row * REELS + reel) ? c.gold : scattersLit && screen[row * REELS + reel] === 'SCATTER' ? '#ffd84a' : lines.length === 1 && row === 1 && !wins.length ? '#ffffff22' : null}
              style={look.reel ? { backgroundColor: look.reel } : undefined}
              render={(symbol, size) => symbolArt(symbol, size)} />)}
              <Paylines geometry={{ left: 0, top: 0, width, height: cell, gap: 4 }}
                lines={drawn.map(line => ({ color: lineColor(line.index), label: shown !== null ? lineLabel : undefined, cells: line.cells.map(index => [index % REELS, Math.floor(index / REELS)] as [number, number]) }))} />
              {look.slice && !reduced && [...lit].map(index => <FruitSlice key={`${shown}-${index}`} left={(index % REELS) * (width + 4)} top={Math.floor(index / REELS) * cell} width={width} height={cell} delay={(index % REELS) * 300 + 250} />)}
            </View>
          </LinearGradient>
        </MarqueeFrame>
        {numbers}
        {multipliers.length > 0 && <LinearGradient colors={[look.frame[1], look.frame[2]]} style={[k.multiplier, { width: cell * 1.3, height: cell * ROWS + 24, borderColor: !busy && multiplier > 1 ? c.gold : look.frame[0] }]}
          accessible accessibilityLabel={`Multiplier ${multiplier} times`}>
          <Text style={k.multiplierLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6}>MULTIPLIER</Text>
          {rolling && !reduced
            ? <View style={{ height: cell * 1.2, overflow: 'hidden' }}><Animated.View style={{ transform: [{ translateY: roll.interpolate({ inputRange: [0, 1], outputRange: [0, -cell * 1.2 * multipliers.length] }) }] }}>
                {[...multipliers, ...multipliers].map((value, i) => <Text key={i} style={[k.multiplierValue, { height: cell * 1.2, lineHeight: cell * 1.2, fontSize: cell * .55 }]}>×{value}</Text>)}
              </Animated.View></View>
            : <Text style={[k.multiplierValue, { fontSize: cell * .55 }]}>×{multiplier}</Text>}
        </LinearGradient>}
        {look.boards === true && <View style={k.boards}>{rows.slice(half).map(boardOf)}</View>}
      </View>;
    }}
  </GameShell>;
}

/** A win's slice: a white slash sweeps across the fruit, then it bursts in pink juice; each reel's a beat after the last. */
function FruitSlice({ left, top, width, height, delay }: { left: number; top: number; width: number; height: number; delay: number }) {
  const cut = useRef(new Animated.Value(0)).current, burst = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const run = Animated.sequence([Animated.delay(delay), Animated.timing(cut, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(burst, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true })]);
    run.start(); return () => run.stop();
  }, [cut, burst, delay]);
  const size = Math.max(width, height);
  return <View pointerEvents="none" style={{ position: 'absolute', left, top, width, height, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
    <Animated.View style={{ position: 'absolute', width: size * .9, height: size * .9, borderRadius: size, backgroundColor: '#ff3a6a',
      opacity: burst.interpolate({ inputRange: [0, .2, 1], outputRange: [0, .55, 0] }), transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [.3, 1.5] }) }] }} />
    <Animated.View style={{ position: 'absolute', width: size * 1.6, height: 6, borderRadius: 3, backgroundColor: '#fff', shadowColor: '#ff7aa8', shadowOpacity: 1, shadowRadius: 8, shadowOffset: { width: 0, height: 0 },
      opacity: cut.interpolate({ inputRange: [0, .2, .8, 1], outputRange: [0, 1, 1, 0] }),
      transform: [{ rotate: '45deg' }, { translateX: cut.interpolate({ inputRange: [0, 1], outputRange: [-size, size] }) }] }} />
  </View>;
}

const k = StyleSheet.create({
  panel: { gap: 2, padding: 6, borderRadius: 12, borderWidth: 2, borderColor: '#ffc83a', backgroundColor: '#3a1458' },
  panelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, borderColor: 'transparent' },
  panelHit: { borderColor: '#ffe066', backgroundColor: '#ffd84a33' },
  panelPay: { color: '#fff6d0', fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'], flexShrink: 1 },
  number: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, backgroundColor: '#0a0418cc', alignItems: 'center', justifyContent: 'center' },
  numberText: { fontSize: 11, fontWeight: '900' },
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  boards: { gap: 5 },
  board: { alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 1, borderRadius: 6, borderWidth: 2, borderColor: '#5a3410', backgroundColor: '#a06a2e' },
  boardHit: { borderColor: '#ffe066', backgroundColor: '#c8903a', shadowColor: '#ffd84a', shadowOpacity: 1, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  boardIcons: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  boardAny: { color: '#ffe066', fontSize: 11, fontWeight: '900', marginRight: 2 },
  boardPay: { color: '#fff', fontSize: 12, fontWeight: '900', paddingHorizontal: 8, borderRadius: 4, backgroundColor: '#5a2a0a', fontVariant: ['tabular-nums'] },
  multiplier: { borderRadius: 16, borderWidth: 3, alignItems: 'center', justifyContent: 'center', gap: 6, overflow: 'hidden' },
  multiplierLabel: { color: '#ffe58a', fontWeight: '900', fontSize: 11, letterSpacing: 1, paddingHorizontal: 4 },
  multiplierValue: { color: '#ffe58a', fontWeight: '900', fontStyle: 'italic', textAlign: 'center', textShadowColor: '#ff5a00', textShadowRadius: 14, textShadowOffset: { width: 0, height: 0 } },
  freeBadge: { position: 'absolute', top: 66, left: 12, maxWidth: 230, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 2, backgroundColor: '#000000aa', alignItems: 'center' },
  freeText: { color: '#ffe58a', fontWeight: '900', letterSpacing: 2, fontSize: 11, textAlign: 'center' },
  freeCount: { color: '#fff', fontWeight: '900', fontSize: 24, textAlign: 'center' },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, backgroundColor: '#0a0418ee' },
  mega: { shadowColor: '#ffd23f', shadowOpacity: 1, shadowRadius: 30, shadowOffset: { width: 0, height: 0 } },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontStyle: 'italic', fontSize: 44, textShadowColor: '#ff5ab4', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
