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
 * Citrus Coast in the app: five reels, three rows and thirty lines of fruit, the bell WILD on every reel, and the 777
 * and LUCKY coin on reels 2 to 4: 777 on all three starts 10 free games at double, LUCKY on all three spins a bonus
 * prize. The round comes whole from the server (CitrusOrchardEngine): fifteen cells; then BONUS:<prize>:<line bets>;
 * then FREE:10 and each free game as fifteen cells and +<games added>.
 */
export const supportsCitrusCoast = (game: Game) => game.engine?.layout === 'LINES_30';
const REELS = 5, ROWS = 3, CELLS = 15, LINE_COUNT = 30, WILD = 'WILD', SEVENS = 'SEVENS', LUCKY = 'LUCKY';
const PAYS: Record<string, number[]> = {
  BAR: [30, 150, 1000], CHERRY: [20, 100, 500], LEMON: [15, 70, 300], PLUM: [10, 50, 200], MELON: [7, 30, 150], GRAPE: [5, 20, 100], ORANGE: [3, 10, 50], WILD: [30, 150, 1000],
};
const NAMES: Record<string, string> = { BAR: 'BARS', CHERRY: 'CHERRIES', LEMON: 'LEMONS', PLUM: 'PLUMS', MELON: 'MELONS', GRAPE: 'GRAPES', ORANGE: 'ORANGES', WILD: 'BELLS' };
const PRIZES: [string, number][] = [[LUCKY, 2000], [WILD, 1000], ['BAR', 800], ['CHERRY', 600], ['LEMON', 500], [SEVENS, 500]];
const ART: Record<string, number> = {
  BAR: require('../assets/citrus-coast/BAR.png'), CHERRY: require('../assets/citrus-coast/CHERRY.png'), LEMON: require('../assets/citrus-coast/LEMON.png'),
  PLUM: require('../assets/citrus-coast/PLUM.png'), MELON: require('../assets/citrus-coast/MELON.png'), GRAPE: require('../assets/citrus-coast/GRAPE.png'),
  ORANGE: require('../assets/citrus-coast/ORANGE.png'), WILD: require('../assets/citrus-coast/WILD.png'), SEVENS: require('../assets/citrus-coast/SEVENS.png'),
  LUCKY: require('../assets/citrus-coast/LUCKY.png'),
};
const STRIP = ['CHERRY', 'GRAPE', 'WILD', 'LEMON', 'MELON', 'SEVENS', 'ORANGE', 'BAR', 'PLUM', 'LUCKY'];
const FALLBACK = [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 1, 0, 1, 1], [1, 1, 2, 1, 1],
  [0, 2, 0, 2, 0], [2, 0, 2, 0, 2], [0, 2, 2, 2, 0], [2, 0, 0, 0, 2], [0, 0, 1, 0, 0], [2, 2, 1, 2, 2], [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [1, 0, 2, 0, 1],
  [1, 2, 0, 2, 1], [0, 2, 1, 2, 0], [2, 0, 1, 0, 2], [0, 1, 2, 2, 2]].map(rows => rows.map((row, reel) => row * REELS + reel));
const LINE_COLOURS = ['#ffd84a', '#ff5a7a', '#5ad8ff', '#7aff8a', '#ff9a3a', '#c48aff', '#ff6a6a', '#5affd8', '#fff07a', '#ff8ad8'];
const cash = (n: number) => n.toFixed(2);

function linePay(line: string[]): { pays: number; count: number; symbol: string } {
  let wilds = 0;
  while (wilds < REELS && line[wilds] === WILD) wilds++;
  const wildPay = wilds >= 3 ? PAYS.WILD[wilds - 3] : 0;
  const target = wilds < REELS ? line[wilds] : WILD;
  if (!PAYS[target] || target === WILD) return wildPay ? { pays: wildPay, count: wilds, symbol: WILD } : { pays: 0, count: 0, symbol: target };
  let count = 0;
  while (count < REELS && (line[count] === target || line[count] === WILD)) count++;
  const pays = count >= 3 ? PAYS[target][count - 3] : 0;
  return wildPay > pays ? { pays: wildPay, count: wilds, symbol: WILD } : pays ? { pays, count, symbol: target } : { pays: 0, count: 0, symbol: target };
}
type LineWin = { index: number; cells: number[]; pays: number; count: number; symbol: string };
const winningLines = (screen: string[], lines: number[][]): LineWin[] =>
  lines.map((cells, index) => ({ index, cells, ...linePay(cells.map(cell => screen[cell])) })).filter(found => found.pays > 0);
const onReels234 = (screen: string[], symbol: string) => screen.map((cell, i) => cell === symbol && i % REELS >= 1 && i % REELS <= 3 ? i : -1).filter(i => i >= 0);
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS);
  let at = CELLS, bonus: { symbol: string; pays: number } | null = null;
  if (symbols[at]?.startsWith('BONUS:')) { const [, symbol, pays] = symbols[at].split(':'); bonus = { symbol, pays: Number(pays) }; at++; }
  const free: { cells: string[]; more: number }[] = [];
  if (symbols[at]?.startsWith('FREE:')) for (at++; at + 16 <= symbols.length; at += 16) free.push({ cells: symbols.slice(at, at + CELLS), more: Number(symbols[at + 15].slice(1)) });
  return { base, bonus, free };
}

export function NativeCitrusCoast({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const lines = game.engine?.lines?.length ? game.engine.lines : FALLBACK;
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => STRIP[(i * 3) % STRIP.length]));
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [glow, setGlow] = useState<number[]>([]), [free, setFree] = useState<{ game: number; of: number } | null>(null);
  const [prize, setPrize] = useState<{ at: number; won: number | null } | null>(null);
  const [lineLabel, setLineLabel] = useState('');
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState('30 LINES · BELLS ARE WILD');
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
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setGlow([]); setPrize(null); setStopped(0); setStatus('GOOD LUCK!'); setFree(null);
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
        const found = winningLines(cells, lines);
        if (found.length) {
          await wait(350); setWins(found);
          for (const line of found.slice(0, 6)) {
            if (!alive.current) return false;
            const pay = line.pays * perLine * factor;
            setShown(line.index); setLineLabel(cash(pay)); running += pay; setMeter(running);
            setStatus(`${line.count} ${NAMES[line.symbol] ?? line.symbol} · LINE ${line.index + 1} · ${cash(pay)}${factor > 1 ? ' (×2)' : ''}`); feel('select'); sound.play('reel-land');
            await wait(found.length > 3 ? 500 : 780);
          }
          setShown(null);
          running += found.slice(6).reduce((sum, line) => sum + line.pays, 0) * perLine * factor; setMeter(running);
        }
        return true;
      };
      if (!await playScreen(round.base, 1, true)) return;
      if (round.bonus) {
        setGlow(onReels234(round.base, LUCKY)); sound.play('bigwin'); await show('LUCKY BONUS', 1500);
        const target = Math.max(0, PRIZES.findIndex(([symbol]) => symbol === round.bonus!.symbol)), steps = PRIZES.length * 3 + target;
        for (let k = 0; k <= steps; k++) { if (!alive.current) return; setPrize({ at: k % PRIZES.length, won: null }); sound.play('reel-land'); await wait(60 + (k > steps - 6 ? (k - steps + 6) * 90 : 0)); }
        running += round.bonus.pays * perLine; setMeter(running); setPrize({ at: target, won: round.bonus.pays });
        setStatus(`LUCKY BONUS · ${cash(round.bonus.pays * perLine)}`); sound.play('coins'); feel('heavy'); await wait(2000); setPrize(null); setGlow([]);
      }
      if (round.free.length) {
        setGlow(onReels234(round.base, SEVENS)); sound.play('bigwin'); await show('10 FREE GAMES', 1800);
        let of = 10;
        for (let g = 0; g < round.free.length; g++) {
          if (!alive.current) return;
          setFree({ game: g + 1, of }); setStatus(`FREE GAME ${g + 1} / ${of} · WINS ×2`);
          if (!await playScreen(round.free[g].cells, 2, false)) return;
          if (round.free[g].more) { of += round.free[g].more; setFree({ game: g + 1, of }); setGlow(onReels234(round.free[g].cells, SEVENS)); await show('+10 FREE GAMES', 1400); }
          await wait(300);
        }
        setFree(null); await show('FREE GAMES COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 3) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : '30 LINES · BELLS ARE WILD');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('30 LINES · BELLS ARE WILD');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setFree(null); setPrize(null); } }
  }

  const drawn = shown === null ? wins : wins.filter(line => line.index === shown);
  const litBy = new Map<number, string>();
  for (const line of drawn) for (const cell of line.cells.slice(0, line.count)) if (!litBy.has(cell)) litBy.set(cell, LINE_COLOURS[line.index % LINE_COLOURS.length]);
  const glowing = new Set(glow);
  const bet = pending ? pending.stake : stake, lineBet = bet / LINE_COUNT;
  return <GameShell game={game} play={{ ...play, stake: bet }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET · 30 LINES" value={bet} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[l.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}><Text style={l.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={l.special}><Image source={ART.SEVENS} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>777 on reels 2, 3 and 4 at once: 10 free games, every win ×2.</Text></View>} pays="FREE" />
      <PayRow label={<View style={l.special}><Image source={ART.LUCKY} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>LUCKY on reels 2, 3 and 4 at once: a bonus prize.</Text></View>} pays={`${cash(500 * lineBet)} – ${cash(2000 * lineBet)}`} />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={l.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>{name === WILD ? 'WILD · ' : ''}×3 / ×4 / ×5</Text></View>}
        pays={`${cash(p[0] * lineBet)} / ${cash(p[1] * lineBet)} / ${cash(p[2] * lineBet)}`} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const cell = Math.max(40, Math.floor(Math.min((stage.height - 24) / ROWS, (stage.width - 40) / (REELS * 1.12))));
      return <MarqueeFrame colors={free ? ['#fff6c0', '#e8a81a', '#5a3a04'] : ['#fff0b0', '#2a9a3a', '#04300e']} bulb="#ffe8a0" excited={wins.length > 0 || !!free || glow.length > 0} reduced={reduced}>
        <LinearGradient colors={free ? ['#5a3a06', '#201202'] : ['#16502e', '#04200e']} style={l.cabinet}>
          <View style={l.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
            strip={STRIP} spinning={busy && stopped <= reel} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={wins.length > 0 || glow.length > 0}
            special={symbol => symbol === SEVENS || symbol === LUCKY || symbol === WILD}
            lit={row => { const i = row * REELS + reel; return glowing.has(i) ? '#ffd84a' : litBy.get(i) ?? null; }}
            render={(symbol, size) => <Image source={ART[symbol] ?? ART.ORANGE} style={{ width: size * .88, height: size * .88 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
            <Paylines geometry={{ left: 0, top: 0, width: cell * 1.08, height: cell, gap: 4 }}
              lines={drawn.map(line => ({ color: LINE_COLOURS[line.index % LINE_COLOURS.length], label: shown !== null ? lineLabel : undefined, cells: line.cells.map(index => [index % REELS, Math.floor(index / REELS)] as [number, number]) }))} />
          </View>
          {prize && <View style={l.prize} accessibilityRole="text" accessibilityLabel={prize.won ? `Bonus prize ${cash(prize.won * lineBet)}` : 'Bonus prize rolling'}>
            <View style={l.prizeRow}>{PRIZES.map(([symbol, pays], k) => <View key={symbol} style={[l.prizeCell, prize.at === k && l.prizeOn]}>
              <Image source={ART[symbol]} style={{ width: cell * .55, height: cell * .55 }} resizeMode="contain" /><Text style={l.prizePay}>{cash(pays * lineBet)}</Text></View>)}</View>
            {prize.won !== null && <Text style={l.prizeWon}>BONUS {cash(prize.won * lineBet)}</Text>}
          </View>}
        </LinearGradient>
      </MarqueeFrame>;
    }}
  </GameShell>;
}

const l = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  prize: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#021008dd', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 10 },
  prizeRow: { flexDirection: 'row', gap: 6 },
  prizeCell: { alignItems: 'center', padding: 6, borderRadius: 12, borderWidth: 2, borderColor: '#f0c84a44', backgroundColor: '#0a3a1c' },
  prizeOn: { borderColor: '#ffd84a', backgroundColor: '#3a5a10' },
  prizePay: { color: '#ffe58a', fontWeight: '900', fontSize: 13 },
  prizeWon: { color: '#ffe58a', fontWeight: '900', fontSize: 30, textShadowColor: '#ff8a2a', textShadowRadius: 16, textShadowOffset: { width: 0, height: 0 } },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#0e4a26ee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 42, textShadowColor: '#ff8a2a', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
