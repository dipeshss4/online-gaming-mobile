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
 * Jungle Titan in the app: six reels of 5, 5, 4, 4, 2 and 2 rows paying 1,600 ways, the titan WILD on reels 2 to 6, and
 * four TOWERs (one a reel at most) starting the free spins of the titan picked beside the reels (sent as the play's
 * selection), where the reels grow to 5, 5, 5, 5, 4 and 4 (10,000 ways) and WILDs land as whole reels. The round comes
 * whole from the server (JungleTitanEngine): the base screen reel by reel; then FREE:<titan>:<spins> and each free
 * spin's screen reel by reel. Pays are in units of the bet / 30, once per way.
 */
export const supportsJungleTitan = (game: Game) => game.engine?.layout === 'SHAPED_6';
const REELS = 6, UNITS = 30, WILD = 'WILD', TOWER = 'TOWER';
const BASE_ROWS = [5, 5, 4, 4, 2, 2], FREE_ROWS = [5, 5, 5, 5, 4, 4];
const PAYS: Record<string, number[]> = {
  HELMET: [15, 45, 90, 300], AMBER: [12, 30, 75, 180], IDOL: [7.2, 15, 45, 120], CAMERA: [6, 12, 30, 90], SHIP: [6, 12, 30, 90], TOTEM: [3, 9, 24, 60],
  A: [1.8, 6, 15, 45], K: [1.2, 3.6, 12, 30], Q: [1.2, 3.6, 12, 30], J: [0.6, 3, 9, 15], '10': [0.6, 3, 9, 15],
};
const TOWER_PAYS = [45, 90, 600];
const NAMES: Record<string, string> = { HELMET: 'HELMETS', AMBER: 'AMBER', IDOL: 'IDOLS', CAMERA: 'CAMERAS', SHIP: 'SHIPS', TOTEM: 'TOTEMS' };
const ART: Record<string, number> = {
  HELMET: require('../assets/jungle-titan/HELMET.png'), AMBER: require('../assets/jungle-titan/AMBER.png'), IDOL: require('../assets/jungle-titan/IDOL.png'),
  CAMERA: require('../assets/jungle-titan/CAMERA.png'), SHIP: require('../assets/jungle-titan/SHIP.png'), TOTEM: require('../assets/jungle-titan/TOTEM.png'),
  A: require('../assets/jungle-titan/A.png'), K: require('../assets/jungle-titan/K.png'), Q: require('../assets/jungle-titan/Q.png'),
  J: require('../assets/jungle-titan/J.png'), '10': require('../assets/jungle-titan/10.png'), WILD: require('../assets/jungle-titan/WILD.png'),
  TOWER: require('../assets/jungle-titan/TOWER.png'), GREEN: require('../assets/jungle-titan/GREEN.png'), BLUE: require('../assets/jungle-titan/BLUE.png'),
  RED: require('../assets/jungle-titan/RED.png'),
};
const STRIP = ['HELMET', 'A', 'AMBER', 'K', 'WILD', 'IDOL', 'Q', 'CAMERA', 'J', 'TOWER', 'SHIP', '10', 'TOTEM'];
/** The symbols a reel can land, as the engine draws them: no WILD on reel 1, and no TOWER in the free spins. */
const reelStrip = (reel: number, free: boolean) => STRIP.filter(cell => !(cell === WILD && reel === 0) && !(cell === TOWER && free));
/** The reels before the first spin, reel by reel: symbols those reels hold, paying nothing. */
const OPENING = ['HELMET', 'A', 'K', 'CAMERA', '10', 'IDOL', 'Q', 'WILD', 'J', 'TOTEM', 'AMBER', 'TOWER', 'SHIP', 'J', 'HELMET', 'K', 'WILD', 'Q', 'IDOL', 'A', 'AMBER', 'SHIP'];
type Titan = 'GREEN' | 'BLUE' | 'RED';
const TITANS: Record<Titan, { spins: number; note: string; colour: string }> = {
  GREEN: { spins: 15, note: 'often 1 wild reel', colour: '#5aff8a' }, BLUE: { spins: 10, note: '2 wild reels more often', colour: '#6ab4ff' },
  RED: { spins: 5, note: 'always 1–2 wild reels', colour: '#ff6a5a' },
};
const ORDER = Object.keys(TITANS) as Titan[];
const cash = (n: number) => n.toFixed(2);

const reelsOf = (cells: string[], rows: number[]) => { let at = 0; return rows.map(h => { const reel = cells.slice(at, at + h); at += h; return reel; }); };
type WayWin = { symbol: string; reels: number; ways: number; cells: Set<string>; pays: number };
function wayWins(cells: string[], rows: number[]): WayWin[] {
  const reels = reelsOf(cells, rows), wins: WayWin[] = [];
  for (const [symbol, pays] of Object.entries(PAYS)) {
    let ways = 1, count = 0;
    const lit = new Set<string>();
    for (let r = 0; r < REELS; r++) {
      const hits = reels[r].map((cell, row) => cell === symbol || cell === WILD ? row : -1).filter(row => row >= 0);
      if (!hits.length) break;
      ways *= hits.length; count++; hits.forEach(row => lit.add(`${r}:${row}`));
    }
    if (count >= 3) wins.push({ symbol, reels: count, ways, cells: lit, pays: pays[count - 3] * ways });
  }
  return wins.sort((a, b) => b.pays - a.pays);
}
function parseRound(symbols: string[]) {
  const baseCells = 22, freeCells = 28, base = symbols.slice(0, baseCells), token = symbols[baseCells];
  if (!token?.startsWith('FREE:')) return { base, titan: null as Titan | null, free: [] as string[][] };
  const [, titan, spins] = token.split(':');
  return { base, titan: titan as Titan, free: Array.from({ length: Number(spins) }, (_, s) => symbols.slice(baseCells + 1 + s * freeCells, baseCells + 1 + (s + 1) * freeCells)) };
}

export function NativeJungleTitan({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [titan, setTitan] = useState<Titan>('GREEN');
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [rows, setRows] = useState(BASE_ROWS);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [stopped, setStopped] = useState(REELS), [wins, setWins] = useState<WayWin[]>([]), [shown, setShown] = useState<number | null>(null);
  const [towersLit, setTowersLit] = useState(false);
  const [free, setFree] = useState<{ spin: number; of: number; titan: Titan } | null>(null);
  const [teaseFrom, setTeaseFrom] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState('PICK YOUR TITAN · 1,600 WAYS');
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => {
      if (!alive.current) return;
      setPending(value); setReady(true);
      if (value?.gameCode === game.code && value.selection && value.selection in TITANS) setTitan(value.selection as Titan);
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
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setTowersLit(false); setStopped(0); setStatus('GOOD LUCK!'); setFree(null); setRows(BASE_ROWS);
    let submitted = false;
    try {
      const bet: PendingBet = pending || { gameCode: game.code, requestId: randomUUID(), stake, selection: titan };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake, selection: bet.selection ?? titan });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < 22) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols), perUnit = data.stake / UNITS;
      let running = 0;
      // One screen: the reels land left to right (hanging on while a fourth TOWER could come), then the wins light in turn.
      const playScreen = async (cells: string[], shape: number[], first: boolean) => {
        setWins([]); setShown(null); setTowersLit(false);
        if (!first) { setStopped(0); sound.play('spin'); }
        setRows(shape); setScreen(cells);
        await wait(first ? spinMs : Math.min(spinMs, 900));
        setTeaseFrom(null);
        const reels = reelsOf(cells, shape);
        for (let reel = 1; reel <= REELS; reel++) {
          if (!alive.current) return false;
          // Three TOWERs down: until a fourth lands, each reel still to stop could start the free spins, so it runs on.
          if (first && reels.slice(0, reel - 1).flat().filter(cell => cell === TOWER).length === 3) {
            setTeaseFrom(reel - 1); setStatus('ONE MORE TOWER STARTS THE FREE SPINS'); sound.play('tease'); await wait(1000); setTeaseFrom(null); setStatus('GOOD LUCK!');
            if (!alive.current) return false;
          }
          setStopped(reel); sound.play('reel-land'); await wait(reelStopMs);
        }
        setTeaseFrom(null);
        const towers = cells.filter(cell => cell === TOWER).length, found = wayWins(cells, shape);
        if (towers >= 4 || found.length) await wait(400);
        if (towers >= 4) {
          setTowersLit(true); running += TOWER_PAYS[towers - 4] * perUnit; setMeter(running);
          setStatus(`${towers} TOWERS · ${cash(TOWER_PAYS[towers - 4] * perUnit)}`); sound.play('coins'); feel('heavy'); await wait(1000);
        }
        if (found.length) {
          setWins(found);
          for (let k = 0; k < Math.min(found.length, 5); k++) {
            if (!alive.current) return false;
            const w = found[k]; setShown(k); running += w.pays * perUnit; setMeter(running);
            setStatus(`${w.reels} ${NAMES[w.symbol] ?? `× ${w.symbol}`} · ${w.ways} ${w.ways === 1 ? 'WAY' : 'WAYS'} · ${cash(w.pays * perUnit)}`);
            feel('select'); sound.play('reel-land'); await wait(found.length > 2 ? 650 : 900);
          }
          running += found.slice(5).reduce((sum, w) => sum + w.pays, 0) * perUnit; setMeter(running); setShown(null);
        }
        return true;
      };
      if (!await playScreen(round.base, BASE_ROWS, true)) return;
      if (round.titan) {
        const t = round.titan;
        sound.play('bigwin'); await show(`${round.free.length} FREE SPINS`, 1900);
        for (let sp = 0; sp < round.free.length; sp++) {
          if (!alive.current) return;
          setFree({ spin: sp + 1, of: round.free.length, titan: t }); setStatus(`FREE SPIN ${sp + 1} / ${round.free.length} · 10,000 WAYS`);
          if (!await playScreen(round.free[sp], FREE_ROWS, false)) return;
          await wait(300);
        }
        setFree(null); await show('FREE SPINS COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 5) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'PICK YOUR TITAN · 1,600 WAYS');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('PICK YOUR TITAN · 1,600 WAYS');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setFree(null); setTeaseFrom(null); } }
  }

  useEffect(() => {
    if (busy || wins.length < 2 || reduced) return;
    let k = 0;
    const timer = setInterval(() => { setShown(k % wins.length); k++; }, 1400);
    return () => clearInterval(timer);
  }, [busy, wins, reduced]);
  const showing = shown === null ? null : wins[shown];
  const lit = new Set(showing ? [...showing.cells] : wins.flatMap(w => [...w.cells]));
  const bet = pending ? pending.stake : stake, unit = bet / UNITS;
  const locked = busy || !!pending;
  const reels = reelsOf(screen, rows);
  return <GameShell game={game} play={{ ...play, stake: bet }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label={`TOTAL BET · ${free ? '10,000' : '1,600'} WAYS`} value={bet} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={locked} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[l.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}><Text style={l.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={l.special}><Image source={ART.TOWER} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>At most one TOWER a reel. 4 / 5 / 6 pay and start your titan's free spins.</Text></View>}
        pays={TOWER_PAYS.map(x => cash(x * unit)).join(' / ')} />
      <PayRow label={<View style={l.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2 to 6, for every symbol but the TOWER. In free spins it lands as whole reels.</Text></View>} pays="WILD" />
      {ORDER.map(t => <PayRow key={t} label={<View style={l.special}><Image source={ART[t]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>{t} · {TITANS[t].note}</Text></View>} pays={`${TITANS[t].spins} spins`} />)}
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={l.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5 / ×6 per way</Text></View>}
        pays={p.map(x => cash(x * unit)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      // The reels stand on a common centre line at their own heights, the titans in a column beside them.
      const side = Math.min(124, Math.max(96, stage.width * .13));
      const tall = Math.max(...rows);
      const cell = Math.max(30, Math.floor(Math.min((stage.height - 24) / tall, (stage.width - side - 40) / (REELS * 1.1))));
      const medal = Math.max(22, Math.min(40, Math.floor((stage.height - 8) / 3) - 40));
      return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <MarqueeFrame colors={free ? [TITANS[free.titan].colour, '#3a1a4a', '#0e0618'] : ['#e8c08a', '#6a3a8a', '#1a0a24']} bulb="#ffe8a0" excited={wins.length > 0 || !!free || towersLit} reduced={reduced}>
          <LinearGradient colors={['#2a1440', '#0e0618']} style={l.cabinet}>
            <View style={[l.reels, { height: cell * tall + 6 }]}>{reels.map((cells, reel) => <SpinReel key={`${reel}:${rows[reel]}`} index={reel} size={cell} width={cell * 1.05} reduced={reduced}
              strip={reelStrip(reel, !!free)} spinning={busy && stopped <= reel} tease={busy && teaseFrom === reel && stopped <= reel} cells={cells} dim={wins.length > 0 || towersLit}
              special={symbol => symbol === TOWER || symbol === WILD}
              lit={row => towersLit && cells[row] === TOWER ? '#ff8ad8' : lit.has(`${reel}:${row}`) ? '#ffd84a' : null}
              render={(symbol, size) => <Image source={ART[symbol] ?? ART['10']} style={{ width: size * .86, height: size * .86 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
            </View>
            {showing && <View pointerEvents="none" style={l.badge}><Text style={l.badgeText}>{cash(showing.pays * unit)}</Text></View>}
          </LinearGradient>
        </MarqueeFrame>
        {free ? <View style={[l.freePanel, { width: side, borderColor: TITANS[free.titan].colour }]} accessibilityRole="text" accessibilityLabel={`Free spin ${free.spin} of ${free.of}`}>
          <Image source={ART[free.titan]} style={{ width: side * .6, height: side * .6 }} resizeMode="contain" />
          <Text style={l.freeText}>FREE SPIN</Text><Text style={l.freeCount}>{free.spin} / {free.of}</Text><Text style={l.freeText}>10,000 WAYS</Text>
        </View> : <View style={[l.titans, { width: side }]} accessibilityRole="radiogroup" accessibilityLabel="Free spins titan">
          {ORDER.map(t => { const on = titan === t;
            return <Pressable key={t} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: locked }} accessibilityLabel={`${t} titan, ${TITANS[t].spins} free spins, ${TITANS[t].note}`}
              disabled={locked} onPress={() => { setTitan(t); feel('select'); }} style={[l.titan, on && { borderColor: c.gold, backgroundColor: '#3a1a4a' }, locked && !on && { opacity: .5 }]}>
              <Image source={ART[t]} style={{ width: medal, height: medal }} resizeMode="contain" />
              <View style={{ flexShrink: 1 }}><Text style={[l.spins, { color: TITANS[t].colour }]}>{TITANS[t].spins}</Text><Text style={l.note}>{TITANS[t].note}</Text></View>
            </Pressable>; })}
        </View>}
      </View>;
    }}
  </GameShell>;
}

const l = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 3, justifyContent: 'center', alignItems: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titans: { gap: 6 },
  titan: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, paddingVertical: 4, borderRadius: 10, borderWidth: 2, borderColor: '#c8a46a44', backgroundColor: '#1a1024' },
  spins: { fontSize: 18, fontWeight: '900', lineHeight: 20 },
  note: { fontSize: 12, fontWeight: '700', color: '#fff' },
  badge: { position: 'absolute', alignSelf: 'center', bottom: 10, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 999, borderWidth: 2, borderColor: '#ffd84a', backgroundColor: '#2a1440ee' },
  badgeText: { color: '#ffd84a', fontWeight: '900', fontSize: 18 },
  freePanel: { alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderRadius: 14, borderWidth: 2, backgroundColor: '#000000aa', gap: 2 },
  freeText: { color: '#ffe58a', fontWeight: '900', letterSpacing: 1, fontSize: 12, textAlign: 'center' },
  freeCount: { color: '#fff', fontWeight: '900', fontSize: 22, textAlign: 'center' },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#2a1440ee' },
  bannerText: { color: '#ffd84a', fontWeight: '900', fontSize: 42, textShadowColor: '#a05aff', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
