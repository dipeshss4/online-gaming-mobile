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
 * Bamboo Panda in the app: five reels, three rows and thirty lines. A treasure POT on each of reels 1, 3 and 5 starts 5
 * free spins; the first turns reel 5 WILD, and with no WILD on reels 1 to 4 the WILD reel walks one reel left each spin,
 * otherwise reels 4 and 5 stay WILD to the end (POTs on 1, 3 and 5 add 5 more, once). The round comes whole from the
 * server (BambooPandaEngine): fifteen cells; then FREE:5 and each free spin as W:<wild reels>, fifteen cells and +<added>.
 */
export const supportsBambooPanda = (game: Game) => game.engine?.layout === 'PANDA_5X3';
const REELS = 5, ROWS = 3, CELLS = 15, LINE_COUNT = 30, WILD = 'WILD', SCATTER = 'POT', FREE_SPINS = 5;
const PAYS: Record<string, number[]> = {
  PANDA: [20, 50, 500], CHARM: [10, 40, 300], SHOOTS: [10, 30, 200], A: [5, 20, 50], K: [5, 20, 50], Q: [5, 20, 50], J: [5, 20, 50], '10': [5, 20, 50],
};
const NAMES: Record<string, string> = { PANDA: 'PANDAS', CHARM: 'LUCKY CHARMS', SHOOTS: 'BAMBOO SHOOTS', WILD: 'WILDS' };
const ART: Record<string, number> = {
  PANDA: require('../assets/bamboo-panda/PANDA.png'), CHARM: require('../assets/bamboo-panda/CHARM.png'), SHOOTS: require('../assets/bamboo-panda/SHOOTS.png'),
  A: require('../assets/bamboo-panda/A.png'), K: require('../assets/bamboo-panda/K.png'), Q: require('../assets/bamboo-panda/Q.png'),
  J: require('../assets/bamboo-panda/J.png'), '10': require('../assets/bamboo-panda/10.png'), WILD: require('../assets/bamboo-panda/WILD.png'),
  POT: require('../assets/bamboo-panda/POT.png'),
};
const WILD_REEL = require('../assets/bamboo-panda/WILD_REEL.png');
const STRIP = ['PANDA', 'K', 'CHARM', 'WILD', 'Q', 'SHOOTS', 'J', 'POT', 'A', '10'];
const FALLBACK = [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0], [1, 2, 1, 0, 1], [1, 0, 1, 2, 1], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 1, 0, 1, 1], [1, 1, 2, 1, 1],
  [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [0, 2, 2, 2, 0], [2, 0, 0, 0, 2], [1, 2, 0, 2, 1], [1, 0, 2, 0, 1], [0, 2, 0, 2, 0], [2, 0, 2, 0, 2], [2, 0, 1, 2, 0],
  [0, 2, 1, 0, 2], [0, 2, 1, 2, 0], [2, 0, 1, 0, 2], [2, 1, 0, 0, 1]].map(rows => rows.map((row, reel) => row * REELS + reel));
const LINE_COLOURS = ['#ffd84a', '#ff5a7a', '#5ad8ff', '#7aff8a', '#ff9a3a', '#c48aff', '#ff6a6a', '#5affd8', '#fff07a', '#ff8ad8'];
const cash = (n: number) => n.toFixed(2);

function linePay(line: string[]) {
  let wilds = 0;
  while (wilds < REELS && line[wilds] === WILD) wilds++;
  const wildPay = wilds === REELS ? 1000 : 0;
  const target = line.find(cell => cell !== WILD);
  if (!target || target === SCATTER || !PAYS[target]) return { pays: wildPay, count: wildPay ? REELS : 0, symbol: WILD };
  let count = 0;
  while (count < REELS && (line[count] === target || line[count] === WILD)) count++;
  const pays = count >= 3 ? PAYS[target][count - 3] : 0;
  return wildPay > pays ? { pays: wildPay, count: REELS, symbol: WILD } : pays ? { pays, count, symbol: target } : { pays: 0, count: 0, symbol: target };
}
type LineWin = { index: number; cells: number[]; pays: number; count: number; symbol: string };
const winningLines = (screen: string[], lines: number[][]): LineWin[] =>
  lines.map((cells, index) => ({ index, cells, ...linePay(cells.map(cell => screen[cell])) })).filter(found => found.pays > 0);
const triggers = (screen: string[]) => [0, 2, 4].every(reel => [0, 1, 2].some(row => screen[row * REELS + reel] === SCATTER));
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS), free: { wild: number[]; cells: string[]; more: number }[] = [];
  if (symbols[CELLS]?.startsWith('FREE:')) for (let at = CELLS + 1; at + 17 <= symbols.length; at += 17)
    free.push({ wild: symbols[at].slice(2).split(',').map(Number), cells: symbols.slice(at + 1, at + 1 + CELLS), more: Number(symbols[at + 1 + CELLS].slice(1)) });
  return { base, free };
}

/** A whole reel turned WILD: the panda on its bamboo cane, gold-framed, sliding in from the right when it walks. */
function WildReel({ width, height, walking, reduced, dim }: { width: number; height: number; walking: boolean; reduced: boolean; dim: boolean }) {
  const slide = useRef(new Animated.Value(walking && !reduced ? 1 : 0)).current, pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (walking && !reduced) Animated.spring(slide, { toValue: 0, friction: 6, tension: 60, useNativeDriver: true }).start();
    if (reduced) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true })]));
    loop.start(); return () => loop.stop();
  }, [walking, reduced, slide, pulse]);
  return <Animated.View accessibilityLabel="wild reel" style={[l.wildReel, { width, height, opacity: dim ? .55 : 1, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, width + 4] }) }] }]}>
    <LinearGradient colors={['#fff6b0', '#7ad84a', '#1a6a12']} style={StyleSheet.absoluteFill} />
    <Image source={WILD_REEL} style={{ width: width * .96, height: height * .96 }} resizeMode="contain" />
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, l.wildGlow, { opacity: pulse }]} />
  </Animated.View>;
}

export function NativeBambooPanda({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const lines = game.engine?.lines?.length ? game.engine.lines : FALLBACK;
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => STRIP[(i * 3) % STRIP.length]));
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<LineWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [glow, setGlow] = useState<number[]>([]), [free, setFree] = useState<{ game: number; of: number; staying: boolean } | null>(null);
  const [wildReels, setWildReels] = useState<number[]>([]), [walking, setWalking] = useState(false), [walkKey, setWalkKey] = useState(0);
  const [lineLabel, setLineLabel] = useState('');
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState('30 LINES · POTS ON 1, 3 + 5');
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
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setGlow([]); setStopped(0); setStatus('GOOD LUCK!'); setFree(null); setWildReels([]); setWalking(false);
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
      const playScreen = async (cells: string[], first: boolean, afterStop?: () => Promise<void>) => {
        setWins([]); setShown(null); setGlow([]);
        if (!first) { setStopped(0); sound.play('spin'); }
        setScreen(cells);
        await wait(first ? 700 : 450);
        for (let reel = 1; reel <= REELS; reel++) {
          if (!alive.current) return false;
          setStopped(reel); sound.play('reel-land'); await wait(first ? 190 : 130);
        }
        if (afterStop) await afterStop();
        if (triggers(cells)) { await wait(250); setGlow(cells.map((cell, i) => cell === SCATTER ? i : -1).filter(i => i >= 0)); sound.play('coins'); feel('heavy'); await wait(900); setGlow([]); }
        const found = winningLines(cells, lines);
        if (found.length) {
          await wait(350); setWins(found);
          for (const line of found.slice(0, 6)) {
            if (!alive.current) return false;
            const pay = line.pays * perLine;
            setShown(line.index); setLineLabel(cash(pay)); running += pay; setMeter(running);
            setStatus(`${line.count} ${NAMES[line.symbol] ?? line.symbol} · LINE ${line.index + 1} · ${cash(pay)}`); feel('select'); sound.play('reel-land');
            await wait(found.length > 3 ? 480 : 760);
          }
          setShown(null);
          running += found.slice(6).reduce((sum, line) => sum + line.pays, 0) * perLine; setMeter(running);
        }
        return true;
      };
      if (!await playScreen(round.base, true)) return;
      if (round.free.length) {
        setGlow(round.base.map((cell, i) => cell === SCATTER ? i : -1).filter(i => i >= 0)); sound.play('bigwin'); await show('5 FREE SPINS', 1800);
        let of = FREE_SPINS, staying = false;
        for (let g = 0; g < round.free.length; g++) {
          if (!alive.current) return;
          const now = round.free[g], shownWild = g === 0 ? [4] : now.wild;
          setWalking(g > 0 && !staying); setWalkKey(key => key + 1); setWildReels(shownWild);
          setFree({ game: g + 1, of, staying }); setStatus(`FREE SPIN ${g + 1} / ${of} · ${staying ? 'REELS 4 + 5 WILD' : 'WALKING WILD'}`);
          if (g > 0) await wait(500);
          const ok = await playScreen(now.cells, false, async () => {
            if (g !== 0) return;
            staying = now.wild.length === 2;
            if (staying) { sound.play('coins'); feel('heavy'); setWildReels([3, 4]); await show('REELS 4 + 5 STAY WILD', 1600); }
            else await show('THE WILD WALKS', 1300);
            setFree({ game: 1, of, staying });
          });
          if (!ok) return;
          if (now.more) { of += now.more; setFree({ game: g + 1, of, staying }); await show('+5 FREE SPINS', 1400); }
          await wait(300);
        }
        setFree(null); setWildReels([]); await show('FREE SPINS COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 3) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : '30 LINES · POTS ON 1, 3 + 5');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('30 LINES · POTS ON 1, 3 + 5');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setFree(null); setWildReels([]); setWalking(false); } }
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
      <PayRow label={<View style={l.special}><Image source={ART.POT} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Reels 1, 3 and 5 only. One on each starts 5 free spins.</Text></View>} pays="FREE" />
      <PayRow label={<View style={l.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild for every symbol but the POT. In free spins the WILD reel walks left, or reels 4 and 5 stay WILD.</Text></View>} pays={cash(1000 * lineBet)} />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={l.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5</Text></View>}
        pays={p.map(x => cash(x * lineBet)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const cell = Math.max(34, Math.floor(Math.min((stage.height - 24) / ROWS, (stage.width - 40) / (REELS * 1.12))));
      const dim = wins.length > 0 || glow.length > 0;
      return <MarqueeFrame colors={free ? ['#fff6c0', '#8ad83a', '#1a4a04'] : ['#d8f0a0', '#4aa82a', '#0e3008']} bulb="#f0ffc0" excited={wins.length > 0 || !!free || glow.length > 0} reduced={reduced}>
        <LinearGradient colors={['#f8f0d0', '#e0d0a0']} style={l.cabinet}>
          <View style={l.reels}>{Array.from({ length: REELS }, (_, reel) => wildReels.includes(reel)
            ? <WildReel key={`wild-${reel}-${walkKey}`} width={cell * 1.08} height={cell * ROWS + 4 * (ROWS - 1)} walking={walking && reel === wildReels[0]} reduced={reduced}
                dim={dim && !drawn.some(line => line.cells.slice(0, line.count).some(i => i % REELS === reel))} />
            : <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
            strip={STRIP} spinning={busy && stopped <= reel} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={dim}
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
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10, borderWidth: 3, borderColor: '#4aa82a' },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wildReel: { overflow: 'hidden', borderRadius: 8, borderWidth: 3, borderColor: '#ffd84a', alignItems: 'center', justifyContent: 'center' },
  wildGlow: { borderRadius: 6, borderWidth: 4, borderColor: '#fff6c0' },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#1a6a12ee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 38, textShadowColor: '#9aff4a', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
