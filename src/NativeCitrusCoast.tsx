import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
 * game (three pulls of a lever round a ring of 24 prizes). The round comes whole from the server (CitrusOrchardEngine):
 * fifteen cells; then BONUS:a,b,c (the tile each pull stopped on);
 * then FREE:10 and each free game as fifteen cells and +<games added>.
 */
export const supportsCitrusCoast = (game: Game) => game.engine?.layout === 'LINES_30';
const REELS = 5, ROWS = 3, CELLS = 15, LINE_COUNT = 30, WILD = 'WILD', SEVENS = 'SEVENS', LUCKY = 'LUCKY';
const PAYS: Record<string, number[]> = {
  BAR: [30, 150, 1000], CHERRY: [20, 100, 500], LEMON: [15, 70, 300], PLUM: [10, 50, 200], MELON: [7, 30, 150], GRAPE: [5, 20, 100], ORANGE: [3, 10, 50], WILD: [30, 150, 1000],
};
const NAMES: Record<string, string> = { BAR: 'BARS', CHERRY: 'CHERRIES', LEMON: 'LEMONS', PLUM: 'PLUMS', MELON: 'MELONS', GRAPE: 'GRAPES', ORANGE: 'ORANGES', WILD: 'BELLS' };
/** The bonus ring (24 tiles clockwise from the top left) and what each tile pays in line bets, as CitrusOrchardEngine. */
const RING = ['LEMON', 'PLUM', 'MELON', SEVENS, 'ORANGE', 'BAR', 'LEMON', 'GRAPE', 'CHERRY', WILD, 'PLUM', 'CHERRY',
  'MELON', 'ORANGE', 'GRAPE', LUCKY, 'LEMON', 'BAR', 'MELON', 'PLUM', 'GRAPE', WILD, 'CHERRY', 'ORANGE'];
const PRIZES: Record<string, number> = { LUCKY: 200, SEVENS: 150, WILD: 100, BAR: 80, CHERRY: 60, LEMON: 50, PLUM: 40, MELON: 30, GRAPE: 20, ORANGE: 10 };
const PULLS = 3;
/** Where ring tile i sits on a 7 by 7 grid (0-based): the top left to right, the right side down, the bottom right to left, the left side up. */
const ringCell = (i: number) => i < 7 ? { row: 0, col: i } : i < 12 ? { row: i - 6, col: 6 } : i < 19 ? { row: 6, col: 18 - i } : { row: 24 - i, col: 0 };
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
  let at = CELLS, bonus: number[] | null = null;
  if (symbols[at]?.startsWith('BONUS:')) { bonus = symbols[at].slice(6).split(',').map(Number); at++; }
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
  const [prize, setPrize] = useState<{ light: number; left: number; score: number; waiting: boolean } | null>(null);
  const pullRef = useRef<(() => void) | null>(null);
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
        // The bonus game: three pulls of the lever, each running the light round the ring to the server's tile.
        setGlow(onReels234(round.base, LUCKY)); sound.play('bigwin'); await show('LUCKY BONUS', 1500);
        let light = 0, score = 0;
        for (let pull = 0; pull < round.bonus.length; pull++) {
          if (!alive.current) return;
          setPrize({ light, left: PULLS - pull, score, waiting: true }); setStatus(`LUCKY BONUS · PULL THE LEVER · ${PULLS - pull} LEFT`);
          await Promise.race([new Promise<void>(resolve => { pullRef.current = resolve; }), wait(6000)]);
          pullRef.current = null;
          const target = round.bonus[pull], steps = RING.length * 2 + ((target - light + RING.length) % RING.length);
          for (let k = 1; k <= steps; k++) {
            if (!alive.current) return;
            light = (light + 1) % RING.length; setPrize({ light, left: PULLS - pull - 1, score, waiting: false });
            if (k % 3 === 0) sound.play('reel-land');
            await wait(35 + (k > steps - 8 ? (k - steps + 8) * 45 : 0));
          }
          const won = PRIZES[RING[light]] * perLine; score += won; running += won; setMeter(running);
          setPrize({ light, left: PULLS - pull - 1, score, waiting: false }); setStatus(`LUCKY BONUS · ${cash(won)} · TOTAL ${cash(score)}`); sound.play('coins'); feel('heavy'); await wait(1100);
        }
        await wait(800); setPrize(null); setGlow([]);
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
      <PayRow label={<View style={l.special}><Image source={ART.LUCKY} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>LUCKY on reels 2, 3 and 4 at once: the bonus game, three pulls round a ring of prizes.</Text></View>} pays={`3 × ${cash(10 * lineBet)}–${cash(200 * lineBet)}`} />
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
          {prize && (() => {
            // The ring sits over the reels: 24 tiles round the prize table, the lever beside it.
            const box = Math.min(cell * ROWS + 12, cell * REELS * 1.08), tile = Math.floor((box - 6 * 3) / 7);
            return <View style={l.bonus} accessibilityRole="text" accessibilityLabel={`LUCKY bonus, ${prize.left} pulls left, score ${cash(prize.score)}`}>
              <View style={{ width: tile * 7 + 18, height: tile * 7 + 18 }}>
                {RING.map((symbol, i) => { const at = ringCell(i);
                  return <View key={i} style={[l.tile, { left: at.col * (tile + 3), top: at.row * (tile + 3), width: tile, height: tile }, prize.light === i && l.tileOn]}>
                    <Image source={ART[symbol]} style={{ width: tile * .78, height: tile * .78 }} resizeMode="contain" /></View>; })}
                <View style={[l.table, { left: tile + 3, top: tile + 3, width: tile * 5 + 12, height: tile * 5 + 12 }]}>
                  <View style={l.tableHead}><Text style={l.tableLabel}>PULLS <Text style={l.tableValue}>{prize.left}</Text></Text><Text style={l.tableLabel}>SCORE <Text style={l.tableValue}>{cash(prize.score)}</Text></Text></View>
                  <View style={l.tablePays}>{Object.entries(PRIZES).map(([symbol, pays]) => <View key={symbol} style={l.tablePay}>
                    <Image source={ART[symbol]} style={{ width: tile * .4, height: tile * .4 }} resizeMode="contain" /><Text style={l.tablePayText}>{cash(pays * lineBet)}</Text></View>)}</View>
                </View>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Pull the lever" disabled={!prize.waiting} onPress={() => { feel('heavy'); pullRef.current?.(); }}
                style={[l.lever, !prize.waiting && { opacity: .5 }]}><Text style={l.leverText}>PULL</Text></Pressable>
            </View>; })()}
        </LinearGradient>
      </MarqueeFrame>;
    }}
  </GameShell>;
}

const l = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bonus: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#021008ee', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, borderRadius: 10 },
  tile: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 2, borderColor: '#ffffff22', backgroundColor: '#2a1a36' },
  tileOn: { borderColor: '#5affff', backgroundColor: '#0a3a4a', shadowColor: '#5affff', shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
  table: { position: 'absolute', borderRadius: 10, borderWidth: 2, borderColor: '#e8b84a', backgroundColor: '#1e1e48', padding: 6 },
  tableHead: { flexDirection: 'row', justifyContent: 'space-around' },
  tableLabel: { color: '#fff', fontWeight: '700', fontSize: 12 },
  tableValue: { color: '#fff', fontWeight: '900', fontSize: 16 },
  tablePays: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'space-evenly' },
  tablePay: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 4 },
  tablePayText: { color: '#ffd84a', fontWeight: '900', fontSize: 12 },
  lever: { width: 64, height: 64, borderRadius: 32, borderWidth: 4, borderColor: '#ffb0b0', backgroundColor: '#d01a1a', alignItems: 'center', justifyContent: 'center' },
  leverText: { color: '#fff', fontWeight: '900', fontSize: 15 },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#0e4a26ee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 42, textShadowColor: '#ff8a2a', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
