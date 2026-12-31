import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Image, StyleSheet, Text, View } from 'react-native';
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
 * Cheeky Monkey in the app: five reels, four rows and twenty lines, the monkey WILD on reels 2 to 4 doubling any line it
 * is part of, and MAD MONKEYs paying anywhere: three or more start 10 free spins at triple with stacked bananas (three
 * more add 10, once). The round comes whole from the server (CheekyMonkeyEngine): twenty cells; then FREE:10 and each
 * free spin as twenty cells and +<spins added>.
 */
export const supportsCheekyMonkey = (game: Game) => game.engine?.layout === 'LINES_5X4';
const REELS = 5, ROWS = 4, CELLS = 20, LINE_COUNT = 20, WILD = 'WILD', SCATTER = 'MADMONKEY';
const SCATTER_PAYS = [100, 200, 1250, 12500];
const PAYS: Record<string, number[]> = {
  BANANA: [5, 25, 50, 1000], TOUCAN: [0, 25, 50, 1000], SNAKE: [0, 20, 40, 400], DRUM: [0, 20, 40, 400], TIKI: [0, 10, 30, 300],
  A: [0, 10, 30, 300], K: [0, 7, 22, 225], Q: [0, 7, 22, 225], J: [0, 5, 20, 200], '10': [0, 5, 20, 200],
};
const NAMES: Record<string, string> = { BANANA: 'BANANAS', TOUCAN: 'TOUCANS', SNAKE: 'SNAKES', DRUM: 'DRUMS', TIKI: 'TIKIS' };
const ART: Record<string, number> = {
  BANANA: require('../assets/cheeky-monkey/BANANA.png'), TOUCAN: require('../assets/cheeky-monkey/TOUCAN.png'), SNAKE: require('../assets/cheeky-monkey/SNAKE.png'),
  DRUM: require('../assets/cheeky-monkey/DRUM.png'), TIKI: require('../assets/cheeky-monkey/TIKI.png'), A: require('../assets/cheeky-monkey/A.png'),
  K: require('../assets/cheeky-monkey/K.png'), Q: require('../assets/cheeky-monkey/Q.png'), J: require('../assets/cheeky-monkey/J.png'),
  '10': require('../assets/cheeky-monkey/10.png'), WILD: require('../assets/cheeky-monkey/WILD.png'), MADMONKEY: require('../assets/cheeky-monkey/MADMONKEY.png'),
};
const STRIP = ['BANANA', 'K', 'TOUCAN', 'WILD', 'Q', 'SNAKE', 'J', 'MADMONKEY', 'DRUM', '10', 'TIKI', 'A'];
const FALLBACK = [[1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [0, 0, 0, 0, 0], [3, 3, 3, 3, 3], [0, 1, 2, 1, 0], [3, 2, 1, 2, 3], [1, 2, 3, 2, 1], [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0], [3, 3, 2, 3, 3], [1, 0, 0, 0, 1], [2, 3, 3, 3, 2], [0, 1, 0, 1, 0], [3, 2, 3, 2, 3], [1, 2, 1, 2, 1], [2, 1, 2, 1, 2],
  [0, 1, 1, 1, 0], [3, 2, 2, 2, 3], [1, 1, 0, 1, 1], [2, 2, 3, 2, 2]].map(rows => rows.map((row, reel) => row * REELS + reel));
const LINE_COLOURS = ['#ffd84a', '#ff5a7a', '#5ad8ff', '#7aff8a', '#ff9a3a', '#c48aff', '#ff6a6a', '#5affd8', '#fff07a', '#ff8ad8'];
const cash = (n: number) => n.toFixed(2);

function linePay(line: string[]) {
  const target = line.find(cell => cell !== WILD);
  if (!target || !PAYS[target]) return { pays: 0, count: 0, symbol: target ?? WILD, doubled: false };
  let count = 0, wild = false;
  while (count < REELS && (line[count] === target || line[count] === WILD)) { wild ||= line[count] === WILD; count++; }
  const pays = count >= 2 ? PAYS[target][count - 2] : 0;
  return pays ? { pays: wild ? pays * 2 : pays, count, symbol: target, doubled: wild } : { pays: 0, count: 0, symbol: target, doubled: false };
}
type LineWin = { index: number; cells: number[]; pays: number; count: number; symbol: string; doubled: boolean };
const winningLines = (screen: string[], lines: number[][]): LineWin[] =>
  lines.map((cells, index) => ({ index, cells, ...linePay(cells.map(cell => screen[cell])) })).filter(found => found.pays > 0);
const scatters = (screen: string[]) => screen.filter(cell => cell === SCATTER).length;
const scatterPay = (n: number) => n >= 2 ? SCATTER_PAYS[Math.min(n, 5) - 2] : 0;
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS), free: { cells: string[]; more: number }[] = [];
  if (symbols[CELLS]?.startsWith('FREE:')) for (let at = CELLS + 1; at + 21 <= symbols.length; at += 21) free.push({ cells: symbols.slice(at, at + CELLS), more: Number(symbols[at + CELLS].slice(1)) });
  return { base, free };
}

export function NativeCheekyMonkey({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const lines = game.engine?.lines?.length ? game.engine.lines : FALLBACK;
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => STRIP[(i * 3) % STRIP.length]));
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [glow, setGlow] = useState<number[]>([]), [free, setFree] = useState<{ game: number; of: number } | null>(null);
    const [lineLabel, setLineLabel] = useState('');
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState('20 LINES · WILDS DOUBLE');
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  const play = usePace(game), wait = play.pace.wait;
  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setGlow([]); setStopped(0); setStatus('GOOD LUCK!'); setFree(null);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols), perLine = data.stake / LINE_COUNT;
      let running = 0;
      const playScreen = async (cells: string[], factor: number, first: boolean) => {
        setWins([]); setShown(null); setGlow([]);
        if (!first) { setStopped(0); sound.play('spin'); }
        setScreen(cells);
        await wait(first ? 700 : 450);
        for (let reel = 1; reel <= REELS; reel++) {
          if (!alive.current) return false;
          setStopped(reel); sound.play('reel-land'); await wait(first ? 190 : 130);
        }
        const mad = scatters(cells);
        if (mad >= 2) {
          await wait(300); setGlow(cells.map((cell, i) => cell === SCATTER ? i : -1).filter(i => i >= 0));
          const pay = scatterPay(mad) * perLine * factor; running += pay; setMeter(running);
          setStatus(`${mad} MAD MONKEYS · ${cash(pay)}`); sound.play('coins'); feel('heavy'); await wait(1000); setGlow([]);
        }
        const found = winningLines(cells, lines);
        if (found.length) {
          await wait(350); setWins(found);
          for (const line of found.slice(0, 6)) {
            if (!alive.current) return false;
            const pay = line.pays * perLine * factor;
            setShown(line.index); setLineLabel(cash(pay)); running += pay; setMeter(running);
            setStatus(`${line.count} ${NAMES[line.symbol] ?? line.symbol} · LINE ${line.index + 1} · ${cash(pay)}${line.doubled ? ' · WILD ×2' : ''}${factor > 1 ? ' (×3)' : ''}`); feel('select'); sound.play('reel-land');
            await wait(found.length > 3 ? 500 : 780);
          }
          setShown(null);
          running += found.slice(6).reduce((sum, line) => sum + line.pays, 0) * perLine * factor; setMeter(running);
        }
        return true;
      };
      if (!await playScreen(round.base, 1, true)) return;
      if (round.free.length) {
        setGlow(round.base.map((cell, i) => cell === SCATTER ? i : -1).filter(i => i >= 0)); sound.play('bigwin'); await show('10 FREE SPINS', 1800);
        let of = 10;
        for (let g = 0; g < round.free.length; g++) {
          if (!alive.current) return;
          setFree({ game: g + 1, of }); setStatus(`FREE SPIN ${g + 1} / ${of} · WINS ×3`);
          if (!await playScreen(round.free[g].cells, 3, false)) return;
          if (round.free[g].more) { of += round.free[g].more; setFree({ game: g + 1, of }); await show('+10 FREE SPINS', 1400); }
          await wait(300);
        }
        setFree(null); await show('FREE SPINS COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 3) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : '20 LINES · WILDS DOUBLE');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('20 LINES · WILDS DOUBLE');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setFree(null); } }
  }

  const drawn = shown === null ? wins : wins.filter(line => line.index === shown);
  const litBy = new Map<number, string>();
  for (const line of drawn) for (const cell of line.cells.slice(0, line.count)) if (!litBy.has(cell)) litBy.set(cell, LINE_COLOURS[line.index % LINE_COLOURS.length]);
  const glowing = new Set(glow);
  const bet = pending ? pending.stake : stake, lineBet = bet / LINE_COUNT;
  return <GameShell game={game} play={{ ...play, stake: bet }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET · 20 LINES" value={bet} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[l.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}><Text style={l.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={l.special}><Image source={ART.MADMONKEY} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Pays anywhere. 3 or more start 10 free spins, every win ×3.</Text></View>} pays={SCATTER_PAYS.map(x => cash(x * lineBet)).join(' / ')} />
      <PayRow label={<View style={l.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2, 3 and 4; doubles any line it is part of.</Text></View>} pays="×2" />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={l.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>{name === 'BANANA' ? '×2 / ' : ''}×3 / ×4 / ×5</Text></View>}
        pays={p.filter((x, i) => x > 0 || i > 0).filter(x => x > 0).map(x => cash(x * lineBet)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const cell = Math.max(34, Math.floor(Math.min((stage.height - 24) / ROWS, (stage.width - 40) / (REELS * 1.12))));
      return <MarqueeFrame colors={free ? ['#fff6c0', '#e8a81a', '#5a3a04'] : ['#e8c08a', '#6a8a2a', '#1a3008']} bulb="#ffe8a0" excited={wins.length > 0 || !!free || glow.length > 0} reduced={reduced}>
        <LinearGradient colors={free ? ['#5a3a06', '#201202'] : ['#16502e', '#04200e']} style={l.cabinet}>
          <View style={l.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
            strip={STRIP} spinning={busy && stopped <= reel} cells={[0, 1, 2, 3].map(row => screen[row * REELS + reel])} dim={wins.length > 0 || glow.length > 0}
            special={symbol => symbol === SCATTER || symbol === WILD}
            lit={row => { const i = row * REELS + reel; return glowing.has(i) ? '#ffd84a' : litBy.get(i) ?? null; }}
            render={(symbol, size) => <Image source={ART[symbol] ?? ART['10']} style={{ width: size * .88, height: size * .88 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
            <Paylines geometry={{ left: 0, top: 0, width: cell * 1.08, height: cell, gap: 4 }}
              lines={drawn.map(line => ({ color: LINE_COLOURS[line.index % LINE_COLOURS.length], label: shown !== null ? lineLabel : undefined, cells: line.cells.map(index => [index % REELS, Math.floor(index / REELS)] as [number, number]) }))} />
          </View>
        </LinearGradient>
      </MarqueeFrame>;
    }}
  </GameShell>;
}

const l = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#0e4a26ee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 42, textShadowColor: '#ff8a2a', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
