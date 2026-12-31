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
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Jade Fortune in the app: five reels of three rows paying 243 ways, the jade dragon WILD on reels 2 to 4, and COINs on
 * three or more adjacent reels from the first starting the free games of the dragon picked beside the reels (sent as
 * the play's selection). In free games every way with a WILD pays times the game's multiplier and ENVELOPEs on reels 1
 * and 5 pay a bonus. The round comes whole from the server (JadeFortuneEngine): fifteen cells row by row; then
 * FREE:<dragon>:<games> and each free game as fifteen cells, X:<multiplier>, E:<envelope pay> and +<games added>.
 */
export const supportsJadeFortune = (game: Game) => game.engine?.layout === 'WAYS_5X3';
const REELS = 5, ROWS = 3, CELLS = 15, WILD = 'WILD', COIN = 'COIN', ENVELOPE = 'ENVELOPE';
const COIN_PAYS = [0.2, 0.4, 2];
/** Pays in bets for three, four and five reels, once per way. */
const PAYS: Record<string, number[]> = {
  CRANE: [2, 4, 32], LION: [1.4, 4, 32], KOI: [1.2, 4, 32], TURTLE: [0.8, 2, 12], ENVELOPE: [0.6, 5.4, 12],
  A: [0.4, 1.2, 8], K: [0.4, 0.8, 8], Q: [0.4, 0.6, 4], J: [0.4, 0.6, 4], '10': [0.2, 0.6, 4], '9': [0.2, 0.4, 4],
};
const NAMES: Record<string, string> = { CRANE: 'CRANES', LION: 'LIONS', KOI: 'KOI', TURTLE: 'TURTLES', ENVELOPE: 'ENVELOPES' };
const ART: Record<string, number> = {
  CRANE: require('../assets/jade-fortune/CRANE.png'), LION: require('../assets/jade-fortune/LION.png'), KOI: require('../assets/jade-fortune/KOI.png'),
  TURTLE: require('../assets/jade-fortune/TURTLE.png'), ENVELOPE: require('../assets/jade-fortune/ENVELOPE.png'), A: require('../assets/jade-fortune/A.png'),
  K: require('../assets/jade-fortune/K.png'), Q: require('../assets/jade-fortune/Q.png'), J: require('../assets/jade-fortune/J.png'),
  '10': require('../assets/jade-fortune/10.png'), '9': require('../assets/jade-fortune/9.png'), WILD: require('../assets/jade-fortune/WILD.png'),
  COIN: require('../assets/jade-fortune/COIN.png'), DWHITE: require('../assets/jade-fortune/DWHITE.png'), DRED: require('../assets/jade-fortune/DRED.png'),
  DBLACK: require('../assets/jade-fortune/DBLACK.png'), DBLUE: require('../assets/jade-fortune/DBLUE.png'), DGOLD: require('../assets/jade-fortune/DGOLD.png'),
};
const STRIP = ['CRANE', 'A', 'KOI', 'WILD', '10', 'TURTLE', 'K', 'COIN', 'LION', 'Q', 'ENVELOPE', 'J', '9'];
/** The symbols a reel can land, as the engine draws them: the WILD only on reels 2 to 4. */
const reelStrip = (reel: number) => reel >= 1 && reel <= 3 ? STRIP : STRIP.filter(cell => cell !== WILD);
/** The reels before the first spin: symbols those reels hold, paying nothing. */
const OPENING = ['CRANE', 'Q', 'COIN', 'J', 'ENVELOPE', 'A', 'WILD', 'TURTLE', 'CRANE', 'LION', 'KOI', 'LION', '9', 'K', '10'];
type Dragon = 'WHITE' | 'RED' | 'BLACK' | 'BLUE' | 'GOLD';
const DRAGONS: Record<Dragon, { games: number; multipliers: number[]; colour: string }> = {
  WHITE: { games: 25, multipliers: [2, 3, 5], colour: '#ffffff' }, RED: { games: 20, multipliers: [3, 5, 8], colour: '#ff6a5a' },
  BLACK: { games: 15, multipliers: [5, 8, 10], colour: '#b8b8c8' }, BLUE: { games: 13, multipliers: [8, 10, 15], colour: '#6ab4ff' },
  GOLD: { games: 10, multipliers: [10, 15, 30], colour: '#ffd84a' },
};
const ORDER = Object.keys(DRAGONS) as Dragon[];
const cash = (n: number) => n.toFixed(2);

type WayWin = { symbol: string; reels: number; ways: number; wild: number; cells: number[]; pays: number };
/** Way wins on a screen, read as the server reads them; ways that use a WILD pay times the multiplier. */
function wayWins(screen: string[], multiplier = 1): WayWin[] {
  const wins: WayWin[] = [];
  for (const [symbol, pays] of Object.entries(PAYS)) {
    let ways = 1, pure = 1, reels = 0;
    const cells: number[] = [];
    for (let reel = 0; reel < REELS; reel++) {
      let count = 0, own = 0;
      for (let row = 0; row < ROWS; row++) {
        const i = row * REELS + reel;
        if (screen[i] === symbol) { count++; own++; cells.push(i); } else if (screen[i] === WILD) { count++; cells.push(i); }
      }
      if (!count) break;
      ways *= count; pure *= own; reels++;
    }
    if (reels >= 3) wins.push({ symbol, reels, ways, wild: ways - pure, cells, pays: pays[reels - 3] * (pure + (ways - pure) * multiplier) });
  }
  return wins.sort((a, b) => b.pays - a.pays);
}
function coinRun(screen: string[]) {
  let run = 0;
  for (let reel = 0; reel < REELS; reel++) { if (![0, 1, 2].some(row => screen[row * REELS + reel] === COIN)) break; run++; }
  return { run, cells: screen.map((cell, i) => cell === COIN && i % REELS < run ? i : -1).filter(i => i >= 0) };
}
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS), token = symbols[CELLS];
  if (!token?.startsWith('FREE:')) return { base, dragon: null as Dragon | null, games: 0, free: [] as { cells: string[]; multiplier: number; envelope: number; more: number }[] };
  const [, dragon, games] = token.split(':');
  const free: { cells: string[]; multiplier: number; envelope: number; more: number }[] = [];
  for (let at = CELLS + 1; at + 18 <= symbols.length; at += 18)
    free.push({ cells: symbols.slice(at, at + CELLS), multiplier: Number(symbols[at + 15].slice(2)), envelope: Number(symbols[at + 16].slice(2)), more: Number(symbols[at + 17].slice(1)) });
  return { base, dragon: dragon as Dragon, games: Number(games), free };
}

export function NativeJadeFortune({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [dragon, setDragon] = useState<Dragon>('RED');
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<WayWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [glowing, setGlowing] = useState<number[]>([]);
  const [free, setFree] = useState<{ game: number; of: number; multiplier: number; dragon: Dragon } | null>(null);
  const [teaseFrom, setTeaseFrom] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState('PICK YOUR DRAGON · 243 WAYS');
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => {
      if (!alive.current) return;
      setPending(value); setReady(true);
      if (value?.gameCode === game.code && value.selection && value.selection in DRAGONS) setDragon(value.selection as Dragon);
    }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId, game.code]);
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
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setGlowing([]); setStopped(0); setStatus('GOOD LUCK!'); setFree(null);
    let submitted = false;
    try {
      const bet: PendingBet = pending || { gameCode: game.code, requestId: randomUUID(), stake, selection: dragon };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake, selection: bet.selection ?? dragon });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols);
      let running = 0;
      // One screen: the reels land, the COINs glow, and each way win lights in turn while the meter counts up.
      const playScreen = async (cells: string[], multiplier: number, first: boolean, envelope: number) => {
        setWins([]); setShown(null); setGlowing([]);
        if (!first) { setStopped(0); sound.play('spin'); }
        setScreen(cells);
        await wait(first ? spinMs : Math.min(spinMs, 900));
        setTeaseFrom(null);
        for (let reel = 1; reel <= REELS; reel++) {
          if (!alive.current) return false;
          // COINs on the first two reels: the third decides the free games, so it runs on. The screen is already settled.
          if (reel === 3 && coinRun(cells.map((cell, i) => i % REELS < 2 ? cell : '')).run === 2) {
            setTeaseFrom(2); setStatus('A COIN ON REEL 3 STARTS THE FREE GAMES'); sound.play('tease'); await wait(1200); setTeaseFrom(null); setStatus(first ? 'GOOD LUCK!' : `WILD WINS ×${multiplier}`);
            if (!alive.current) return false;
          }
          setStopped(reel); sound.play('reel-land'); await wait(reelStopMs);
        }
        setTeaseFrom(null);
        const coins = coinRun(cells), found = wayWins(cells, multiplier);
        if (coins.run >= 3 || found.length) await wait(400);
        if (coins.run >= 3) {
          setGlowing(coins.cells); running += COIN_PAYS[coins.run - 3] * data.stake; setMeter(running);
          setStatus(`${coins.run} COIN REELS · ${cash(COIN_PAYS[coins.run - 3] * data.stake)}`); sound.play('coins'); feel('heavy'); await wait(1000);
        }
        if (found.length) {
          setWins(found);
          for (let k = 0; k < Math.min(found.length, 5); k++) {
            if (!alive.current) return false;
            const w = found[k]; setShown(k); running += w.pays * data.stake; setMeter(running);
            setStatus(`${w.reels} ${NAMES[w.symbol] ?? `× ${w.symbol}`} · ${w.ways} ${w.ways === 1 ? 'WAY' : 'WAYS'} · ${cash(w.pays * data.stake)}${multiplier > 1 && w.wild ? ` (WILD ×${multiplier})` : ''}`);
            feel('select'); sound.play('reel-land'); await wait(found.length > 2 ? 650 : 900);
          }
          running += found.slice(5).reduce((sum, w) => sum + w.pays, 0) * data.stake; setMeter(running); setShown(null);
        }
        if (envelope) {
          setGlowing(cells.map((cell, i) => cell === ENVELOPE && (i % REELS === 0 || i % REELS === REELS - 1) ? i : -1).filter(i => i >= 0));
          running += envelope * data.stake; setMeter(running); sound.play('coins'); await show(`ENVELOPES ×${envelope}`, 1500);
        }
        return true;
      };
      if (!await playScreen(round.base, 1, true, 0)) return;
      if (round.dragon) {
        const d = round.dragon;
        sound.play('bigwin'); await show(`${round.games} FREE GAMES`, 1900);
        let of = round.games;
        for (let g = 0; g < round.free.length; g++) {
          if (!alive.current) return;
          const spun = round.free[g];
          setFree({ game: g + 1, of, multiplier: spun.multiplier, dragon: d }); setStatus(`FREE GAME ${g + 1} / ${of} · WILD WINS ×${spun.multiplier}`);
          if (!await playScreen(spun.cells, spun.multiplier, false, spun.envelope)) return;
          if (spun.more) { of += spun.more; setFree({ game: g + 1, of, multiplier: spun.multiplier, dragon: d }); await show(`+${spun.more} FREE GAMES`, 1400); }
          await wait(300);
        }
        setFree(null); await show('FREE GAMES COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 3) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'PICK YOUR DRAGON · 243 WAYS');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('PICK YOUR DRAGON · 243 WAYS');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setFree(null); setTeaseFrom(null); } }
  }

  // After the round, the way wins keep taking turns until the next spin.
  useEffect(() => {
    if (busy || wins.length < 2 || reduced) return;
    let k = 0;
    const timer = setInterval(() => { setShown(k % wins.length); k++; }, 1400);
    return () => clearInterval(timer);
  }, [busy, wins, reduced]);
  const showing = shown === null ? null : wins[shown];
  const lit = new Set(showing ? showing.cells : wins.flatMap(w => w.cells));
  const glow = new Set(glowing);
  const bet = pending ? pending.stake : stake;
  const locked = busy || !!pending;
  return <GameShell game={game} play={{ ...play, stake: bet }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET · 243 WAYS" value={bet} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={locked} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[l.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}><Text style={l.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={l.special}><Image source={ART.COIN} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>COINs on 3 / 4 / 5 adjacent reels from the left pay and start the free games of your dragon.</Text></View>}
        pays={COIN_PAYS.map(x => cash(x * bet)).join(' / ')} />
      <PayRow label={<View style={l.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2, 3 and 4, for every symbol but the COIN. In free games, ways with a WILD pay ×your dragon's multiplier.</Text></View>} pays="WILD" />
      {ORDER.map(d => <PayRow key={d} label={<View style={l.special}><Image source={ART[`D${d}`]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>{d} · {DRAGONS[d].games} free games</Text></View>} pays={`×${DRAGONS[d].multipliers.join(' / ×')}`} />)}
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={l.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5 per way{name === ENVELOPE ? ' · free games: reels 1 + 5 pay ×2 to ×50' : ''}</Text></View>}
        pays={`${cash(p[0] * bet)} / ${cash(p[1] * bet)} / ${cash(p[2] * bet)}`} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      // The reels as big as the stage allows, the five dragons in a column beside them like the cabinet's side panel.
      const side = Math.min(124, Math.max(100, stage.width * .14));
      const cell = Math.max(40, Math.floor(Math.min((stage.height - 24) / ROWS, (stage.width - side - 40) / (REELS * 1.12))));
      // Five rows of dragons fit the stage's height: each a medal plus its border, padding and gap.
      const medal = Math.max(22, Math.min(40, Math.floor((stage.height - 8) / 5) - 14));
      return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <MarqueeFrame colors={free ? ['#c8ffd8', '#1aa85a', '#063a1e'] : ['#fff0b0', '#c81a1a', '#3a0404']} bulb="#ffe8a0" excited={wins.length > 0 || !!free || glowing.length > 0} reduced={reduced}>
          <LinearGradient colors={free ? ['#0a5a30', '#032010'] : ['#8a0c14', '#3a0206']} style={l.cabinet}>
            <View style={l.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
              strip={reelStrip(reel)} spinning={busy && stopped <= reel} tease={busy && teaseFrom === reel && stopped <= reel} cells={[0, 1, 2].map(row => screen[row * REELS + reel])} dim={wins.length > 0 || glowing.length > 0}
              special={symbol => symbol === COIN || symbol === WILD}
              lit={row => { const i = row * REELS + reel; return glow.has(i) ? '#5aff9a' : lit.has(i) ? '#ffe58a' : null; }}
              render={(symbol, size) => <Image source={ART[symbol] ?? ART['9']} style={{ width: size * .88, height: size * .88 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
            </View>
            {showing && <View pointerEvents="none" style={l.badge}><Text style={l.badgeText}>{cash(showing.pays * bet)}</Text></View>}
          </LinearGradient>
        </MarqueeFrame>
        {free ? <View style={[l.freePanel, { width: side, borderColor: DRAGONS[free.dragon].colour }]} accessibilityRole="text" accessibilityLabel={`Free game ${free.game} of ${free.of}, wild wins times ${free.multiplier}`}>
          <Image source={ART[`D${free.dragon}`]} style={{ width: side * .55, height: side * .55 }} resizeMode="contain" />
          <Text style={l.freeText}>FREE GAME</Text><Text style={l.freeCount}>{free.game} / {free.of}</Text><Text style={l.freeText}>WILD WINS</Text><Text style={l.freeCount}>×{free.multiplier}</Text>
        </View> : <View style={[l.dragons, { width: side }]} accessibilityRole="radiogroup" accessibilityLabel="Free games dragon">
          {ORDER.map(d => { const on = dragon === d;
            return <Pressable key={d} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: locked }} accessibilityLabel={`${d} dragon, ${DRAGONS[d].games} free games, wild wins times ${DRAGONS[d].multipliers.join(', ')}`}
              disabled={locked} onPress={() => { setDragon(d); feel('select'); }} style={[l.dragon, on && { borderColor: c.gold, backgroundColor: '#5a0a10' }, locked && !on && { opacity: .5 }]}>
              <Image source={ART[`D${d}`]} style={{ width: medal, height: medal }} resizeMode="contain" />
              <View style={{ flexShrink: 1 }}><Text style={[l.games, { color: DRAGONS[d].colour }]}>{DRAGONS[d].games}</Text><Text style={l.multis}>×{DRAGONS[d].multipliers.join('/')}</Text></View>
            </Pressable>; })}
        </View>}
      </View>;
    }}
  </GameShell>;
}

const l = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dragons: { gap: 4 },
  dragon: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 10, borderWidth: 2, borderColor: '#e8b84a44', backgroundColor: '#1e0204' },
  games: { fontSize: 16, fontWeight: '900', lineHeight: 18 },
  multis: { fontSize: 11, fontWeight: '700', color: '#fff' },
  badge: { position: 'absolute', alignSelf: 'center', bottom: 10, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 999, borderWidth: 2, borderColor: '#ffe58a', backgroundColor: '#3a0206ee' },
  badgeText: { color: '#ffe58a', fontWeight: '900', fontSize: 18 },
  freePanel: { alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderRadius: 14, borderWidth: 2, backgroundColor: '#000000aa', gap: 2 },
  freeText: { color: '#ffe58a', fontWeight: '900', letterSpacing: 1, fontSize: 12, textAlign: 'center' },
  freeCount: { color: '#fff', fontWeight: '900', fontSize: 22, textAlign: 'center' },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#5a0408ee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 42, textShadowColor: '#ff4a2a', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
