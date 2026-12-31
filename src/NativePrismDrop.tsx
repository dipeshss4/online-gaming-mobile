import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import { ApiError, Balance, Game, PlayResult, request } from './api';
import { BetBar } from './BetBar';
import { GameShell, PayRow, Rules } from './GameShell';
import { s } from './styles';
import { Tap } from './Tap';
import { sound } from './sound';
import { BigWin } from './fx/BigWin';

/**
 * Prism Drop in the app: a ball falls through 8 to 16 rows of pegs into a slot that pays its multiplier. DROP is one bet
 * through the play endpoint with the choice "rows-risk"; the server draws every left/right bounce and sends the path,
 * and the board only animates it. Balls may still be falling when the next is dropped; the balance shown holds back
 * each payout until its ball lands. AUTO drops a run of balls and stops on STOP, an error or a balance too low.
 */
export const supportsPrismDrop = (game: Game) => game.engine?.layout === 'PEG_DROP';

const RISKS = ['LOW', 'MED', 'HIGH'] as const;
type Risk = typeof RISKS[number];
const MIN_ROWS = 8, MAX_ROWS = 16, AUTO_RUNS = [10, 25], MAX_FALLING = 10, ROW_MS = 120, CHOICE_KEY = 'prism-drop-choice';
const cash = (value: number) => `$${value.toFixed(2)}`;
const label = (m: number) => m >= 100 ? `${Math.round(m)}` : m >= 10 ? m.toFixed(m % 1 ? 1 : 0) : m.toFixed(m < 1 ? 2 : 1).replace(/\.0$/, '');
const slotColour = (slot: number, rows: number) => {
  const t = Math.abs(slot - rows / 2) / (rows / 2);
  return `hsl(${Math.round(195 - 210 * t)}, 90%, ${Math.round(56 + 6 * t)}%)`;
};

const choiceStore = {
  async read(): Promise<{ rows: number; risk: Risk } | null> {
    try {
      const raw = Platform.OS === 'web' ? localStorage.getItem(CHOICE_KEY) : await SecureStore.getItemAsync(CHOICE_KEY);
      const [rows, risk] = (raw ?? '').split('-'), n = Number(rows);
      return Number.isInteger(n) && n >= MIN_ROWS && n <= MAX_ROWS && RISKS.includes(risk as Risk) ? { rows: n, risk: risk as Risk } : null;
    } catch { return null; }
  },
  async write(value: string) {
    try { if (Platform.OS === 'web') localStorage.setItem(CHOICE_KEY, value); else await SecureStore.setItemAsync(CHOICE_KEY, value); } catch { /* this run only */ }
  },
};

type Ball = { id: string; path: string; slot: number; multiplier: number; payout: number; stake: number; currency: string };

/** The board's spacing for {@code rows} inside a {@code width} × {@code height} box. */
function geometry(rows: number, width: number, height: number) {
  const dx = Math.min(width / (rows + 2), (height - 40) / (rows * .86 + 1.6));
  const dy = dx * .86, top = dx * .9, w = dx * (rows + 2);
  return { dx, dy, top, w, h: top + rows * dy + 34, peg: Math.max(2.5, dx * .09), ball: Math.max(5, dx * .2) };
}

/** One falling ball: a hop per row along the server's path (an arc from peg to peg), then into its slot. */
function FallingBall({ ball, rows, geo, reduced, onPeg, onLanded }: {
  ball: Ball; rows: number; geo: ReturnType<typeof geometry>; reduced: boolean; onPeg: (row: number, rights: number) => void; onLanded: (ball: Ball) => void;
}) {
  // The whole fall is one native animation: a clock t from 0 (above the board) to rows + 1 (in the slot), with the ball's
  // x and y and the glow on the peg it hits read off t by interpolation. Chaining a JS-started animation per row made
  // each hop wait for the JS thread, and with the lobby still animating underneath a ball took a minute to land.
  const t = useRef(new Animated.Value(0)).current;
  const track = useRef<ReturnType<typeof plan> | null>(null);
  if (!track.current) track.current = plan(ball, rows, geo);
  useEffect(() => {
    if (reduced) { t.setValue(rows + 1); onLanded(ball); return; }
    let stopped = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let rights = 0;
    for (let i = 0; i < rows; i++) {
      const at = rights;
      timers.push(setTimeout(() => { if (!stopped) onPeg(i, at); }, (i + 1) * ROW_MS));
      if (ball.path[i] === 'R') rights++;
    }
    const run = Animated.timing(t, { toValue: rows + 1, duration: (rows + 1) * ROW_MS, easing: Easing.linear, useNativeDriver: true });
    run.start(({ finished }) => { if (finished && !stopped) onLanded(ball); });
    return () => { stopped = true; run.stop(); timers.forEach(clearTimeout); };
  }, []);
  const { xs, ys, gx, gy, go } = track.current;
  const g = geo.peg * 3;
  return <>
  <Animated.View pointerEvents="none" style={[p.peg, p.pegHot, { width: g, height: g, borderRadius: g / 2, left: -g / 2, top: -g / 2, opacity: t.interpolate(go),
    transform: [{ translateX: t.interpolate(gx) }, { translateY: t.interpolate(gy) }] }]} />
  <Animated.View pointerEvents="none" style={[p.ball, { width: geo.ball * 2, height: geo.ball * 2, borderRadius: geo.ball, left: -geo.ball, top: -geo.ball,
    transform: [{ translateX: t.interpolate(xs) }, { translateY: t.interpolate(ys) }] }]}>
    <LinearGradient colors={['#ffffff', '#ffc8f0', '#ff3fb4']} start={{ x: .3, y: .2 }} end={{ x: .8, y: 1 }} style={{ flex: 1, borderRadius: geo.ball }} />
  </Animated.View></>;
}

type Curve = { inputRange: number[]; outputRange: number[]; extrapolate: 'clamp' };
/**
 * A ball's fall as curves over the clock t: [0, 1] the straight drop onto the top peg, then [i + 1, i + 2] the hop
 * from row i's peg to the next (a short rise, then a fall), sampled finely enough that the linear pieces look curved.
 * The glow sits on the peg just hit and fades over the first part of each hop.
 */
function plan(ball: Ball, rows: number, geo: ReturnType<typeof geometry>) {
  const contact = (i: number, rights: number) => i < rows
    ? { x: geo.w / 2 + (rights - i / 2) * geo.dx, y: geo.top + i * geo.dy - geo.peg - geo.ball }
    : { x: geo.w / 2 + (rights - rows / 2) * geo.dx, y: geo.top + rows * geo.dy + 4 };
  const curve = (): Curve => ({ inputRange: [], outputRange: [], extrapolate: 'clamp' });
  const xs = curve(), ys = curve(), gx = curve(), gy = curve(), go = curve();
  const add = (c: Curve, at: number, v: number) => { c.inputRange.push(at); c.outputRange.push(v); };
  const start = { x: geo.w / 2, y: geo.top - geo.dy * .9 }, top = contact(0, 0);
  for (const f of [0, .25, .5, .75]) { add(xs, f, start.x); add(ys, f, start.y + (top.y - start.y) * f * f); }
  add(go, 0, 0); add(gx, 0, -99); add(gy, 0, -99);
  let rights = 0;
  for (let i = 0; i < rows; i++) {
    const from = contact(i, rights), next = rights + (ball.path[i] === 'R' ? 1 : 0), to = contact(i + 1, next);
    const peak = Math.min(from.y, to.y) - geo.dy * .3, base = i + 1;
    // Up to the peak over the first 35% (ease out), then down (ease in); x moves evenly.
    for (const f of [0, .1, .2, .35, .5, .65, .8, .9]) {
      add(xs, base + f, from.x + (to.x - from.x) * f);
      const y = f <= .35 ? from.y + (peak - from.y) * (1 - (1 - f / .35) ** 2) : peak + (to.y - peak) * ((f - .35) / .65) ** 2;
      add(ys, base + f, y);
    }
    // The peg hit at the start of this hop: jump the glow there (two points at almost the same t), bright, then fade.
    const px = geo.w / 2 + (rights + 1 - (i + 2) / 2) * geo.dx, py = geo.top + i * geo.dy;
    add(gx, base - .001, gx.outputRange[gx.outputRange.length - 1]); add(gx, base, px);
    add(gy, base - .001, gy.outputRange[gy.outputRange.length - 1]); add(gy, base, py);
    add(go, base - .001, 0); add(go, base, 1); add(go, base + .6, 0);
    rights = next;
  }
  const end = contact(rows, rights);
  add(xs, rows + 1, end.x); add(ys, rows + 1, end.y);
  add(gx, rows + 1, gx.outputRange[gx.outputRange.length - 1]); add(gy, rows + 1, gy.outputRange[gy.outputRange.length - 1]); add(go, rows + 1, 0);
  return { xs, ys, gx, gy, go };
}

export function NativePrismDrop({ game, token, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [choice, setChoice] = useState<{ rows: number; risk: Risk }>({ rows: 12, risk: 'MED' });
  const [falling, setFalling] = useState<Ball[]>([]), [recent, setRecent] = useState<{ id: string; multiplier: number; slot: number; rows: number }[]>([]);
  const [lastWin, setLastWin] = useState(0), [hot, setHot] = useState<{ slot: number | null }>({ slot: null });
  const [requesting, setRequesting] = useState(false), [autoLeft, setAutoLeft] = useState(0), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [bigWin, setBigWin] = useState<{ payout: number; stake: number; multiplier: number; currency: string; id: string } | null>(null);
  const alive = useRef(true), lock = useRef(false), autoRef = useRef(0), held = useRef(0), server = useRef<Balance | null>(initialBalance), fallingRef = useRef<Ball[]>([]);
  const lastPeg = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { rows, risk } = choice;
  const busy = falling.length > 0 || requesting;

  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    choiceStore.read().then(saved => { if (alive.current && saved) setChoice(saved); });
    return () => { alive.current = false; autoRef.current = 0; if (settleTimer.current) clearTimeout(settleTimer.current); };
  }, [token]);

  // What each slot pays, read from the engine's paytable (["R12", "MED", "S0"] → 38×).
  const tables = useMemo(() => {
    const out = new Map<string, number[]>();
    for (const line of game.engine?.paytable ?? []) {
      const [r, k, sl] = line.pattern ?? [];
      if (!r?.startsWith('R') || !sl?.startsWith('S')) continue;
      const key = `${r.slice(1)}-${k}`, list = out.get(key) ?? [];
      list[Number(sl.slice(1))] = line.multiplier;
      out.set(key, list);
    }
    return out;
  }, [game.engine]);
  const pays = tables.get(`${rows}-${risk}`) ?? [];

  function choose(next: { rows: number; risk: Risk }) { setChoice(next); void choiceStore.write(`${next.rows}-${next.risk}`); }
  /** The balance shown: the server's, less the payouts of balls still falling. */
  function showBalance() { const base = server.current; if (base) setWallet({ ...base, balance: Math.round((base.balance - held.current) * 100) / 100 }); }

  function onPeg(row: number, rights: number) {
    // At most one tick every 180 ms however many balls are falling: each sound is a native player call, and a tick per
    // row per ball (60+ a second under AUTO) held up the JS thread for seconds on an Android phone.
    const now = Date.now();
    if (now - lastPeg.current >= 180) { lastPeg.current = now; sound.peg(row, rows); }
  }
  function onLanded(ball: Ball) {
    if (!alive.current) return;
    fallingRef.current = fallingRef.current.filter(b => b.id !== ball.id);
    setFalling(fallingRef.current);
    held.current = Math.max(0, Math.round((held.current - ball.payout) * 100) / 100);
    showBalance();
    sound.slot(ball.multiplier);
    setLastWin(ball.payout);
    setHot({ slot: ball.slot });
    setTimeout(() => { if (alive.current) setHot(h => h.slot === ball.slot ? { slot: null } : h); }, 260);
    setRecent(list => [{ id: ball.id, multiplier: ball.multiplier, slot: ball.slot, rows: ball.path.length }, ...list].slice(0, 12));
    if (ball.multiplier >= 10) setBigWin({ payout: ball.payout, stake: ball.stake, multiplier: ball.multiplier, currency: ball.currency, id: ball.id });
    // The app refreshes the lobby (games, wallet, history) on onSettled: once the board is quiet, not for every ball.
    // Per ball, AUTO reloaded and redrew the whole lobby behind the game every second and starved the JS thread.
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => { if (alive.current && !fallingRef.current.length && !autoRef.current) onSettled(); }, 1200);
  }

  async function drop(): Promise<boolean> {
    if (lock.current) return false;
    const shown = wallet?.balance ?? 0;
    if (wallet && stake > shown + held.current && stake > (server.current?.balance ?? 0)) { setError('Insufficient available balance.'); return false; }
    if (fallingRef.current.length >= MAX_FALLING) return true;
    lock.current = true; setRequesting(true); setError('');
    const body = { requestId: randomUUID(), stake, selection: `${rows}-${risk}` };
    try {
      let data: PlayResult;
      // A lost answer is asked for again with the same request id, so the ball is played (and paid) once.
      try { data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, body); }
      catch (first) { if (first instanceof ApiError) throw first; data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, body); }
      if (!alive.current) return false;
      if (data.requestId !== body.requestId || data.symbols[0] !== body.selection || !/^[LR]+$/.test(data.symbols[1] ?? '')) throw new Error('Unexpected result. Reopen the game to see your balance.');
      server.current = { ...(server.current ?? { currency: data.currency }), balance: data.balance, currency: data.currency } as Balance;
      held.current = Math.round((held.current + data.payout) * 100) / 100;
      showBalance();
      sound.play('tap');
      const ball: Ball = { id: data.betId, path: data.symbols[1], slot: Number(data.symbols[2]), multiplier: data.multiplier, payout: data.payout, stake: data.stake, currency: data.currency };
      fallingRef.current = [...fallingRef.current, ball];
      setFalling(fallingRef.current);
      return true;
    } catch (cause) {
      if (!alive.current) return false;
      setError(cause instanceof Error ? cause.message : 'Connection interrupted');
      try { const b = await request<Balance>('/api/wallet', token); if (alive.current) { server.current = b; showBalance(); } } catch { /* keep the last balance */ }
      return false;
    } finally {
      lock.current = false;
      if (alive.current) setRequesting(false);
    }
  }

  async function runAuto(count: number) {
    autoRef.current = count; setAutoLeft(count);
    while (autoRef.current > 0 && alive.current) {
      if (!(await drop())) break;
      autoRef.current--; setAutoLeft(autoRef.current);
      if (autoRef.current > 0) await new Promise(resolve => setTimeout(resolve, 380));
    }
    autoRef.current = 0;
    if (alive.current) setAutoLeft(0);
  }
  const stopAuto = () => { autoRef.current = 0; setAutoLeft(0); };

  const status = autoLeft ? `AUTO · ${autoLeft} ${autoLeft === 1 ? 'BALL' : 'BALLS'} LEFT`
    : falling.length ? `${falling.length} ${falling.length === 1 ? 'BALL' : 'BALLS'} FALLING`
    : recent[0] ? `LANDED ON ${label(recent[0].multiplier)}× · DROP AGAIN`
    : `${rows} ROWS · ${risk} RISK · EDGES PAY ${label(pays[0] ?? 0)}×`;
  const locked = busy || autoLeft > 0;

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={requesting} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : undefined}
    bet={<BetBar inline label="BET" value={stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={autoLeft > 0} />}
    win={cash(lastWin)}
    spin={{ busy: requesting && !autoLeft, label: 'DROP', accessibilityLabel: 'Drop a ball', onPress: () => { void drop(); }, disabled: requesting || autoLeft > 0 }}
    side={<View style={p.actions}>
      {autoLeft > 0
        ? <Tap haptic="select" accessibilityLabel="Stop AUTO" onPress={stopAuto} style={p.autoWrap}>
            <LinearGradient colors={['#e85a5a', '#9a1a2a']} style={p.auto}><Text style={p.autoText}>STOP</Text><Text style={p.autoSmall}>{autoLeft} left</Text></LinearGradient></Tap>
        : AUTO_RUNS.map(n => <Tap key={n} haptic="select" accessibilityLabel={`Drop ${n} balls`} disabled={requesting} onPress={() => { void runAuto(n); }} style={[p.autoWrap, requesting && { opacity: .4 }]}>
            <LinearGradient colors={['#3a3a9a', '#1a1450']} style={p.auto}><Text style={p.autoText}>AUTO</Text><Text style={p.autoSmall}>×{n}</Text></LinearGradient></Tap>)}
    </View>}
    overlay={<BigWin win={bigWin} onClose={() => setBigWin(null)} />}
    info={<>
      {RISKS.map(r => <PayRow key={r} label={`${rows} rows · ${r}`} pays={(tables.get(`${rows}-${r}`) ?? []).map(label).join(' · ')} />)}
      <Text style={s.small}>Each slot pays its multiplier of your bet, your bet included.</Text>
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const wide = stage.width >= stage.height * 1.1;
      const sideW = wide ? Math.min(250, Math.max(190, stage.width * .27)) : stage.width - 24;
      const sideH = wide ? 0 : Math.min(190, stage.height * .3);
      const boardW = wide ? stage.width - sideW - 40 : stage.width - 28, boardH = wide ? stage.height - 20 : stage.height - sideH - 30;
      const geo = geometry(rows, boardW, boardH);
      const slotW = geo.dx * .9, fs = Math.max(8, Math.min(13, geo.dx * .3));
      const board = <View accessibilityLabel={`Peg board, ${rows} rows`} style={[p.board, { width: geo.w, height: geo.h }]}>
        {Array.from({ length: rows }, (_, r) => Array.from({ length: r + 3 }, (_, j) => {
          const size = geo.peg * 2;
          return <View key={`${r}-${j}`} style={[p.peg, { width: size, height: size, borderRadius: size / 2,
            left: geo.w / 2 + (j - (r + 2) / 2) * geo.dx - size / 2, top: geo.top + r * geo.dy - size / 2 }]} />;
        }))}
        {pays.map((m, k) => <View key={k} style={[p.slot, hot.slot === k && !falling.length && p.slotHot, { width: slotW, height: 26, backgroundColor: slotColour(k, rows),
          left: geo.w / 2 + (k - rows / 2) * geo.dx - slotW / 2, top: geo.top + rows * geo.dy + (hot.slot === k ? 6 : 2) }]}>
          <Text style={[p.slotText, { fontSize: fs }]} numberOfLines={1} adjustsFontSizeToFit>{label(m)}</Text></View>)}
        {falling.map(ball => <FallingBall key={ball.id} ball={ball} rows={ball.path.length} geo={geometry(ball.path.length, boardW, boardH)} reduced={reduced} onPeg={onPeg} onLanded={onLanded} />)}
      </View>;
      const side = <View style={[p.side, { width: sideW }, !wide && { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' }]}>
        <View style={[p.panel, !wide && { flexGrow: 1, flexBasis: '45%' }]}>
          <Text style={p.label}>ROWS</Text>
          <View style={p.stepper}>
            <Tap haptic="select" accessibilityLabel="Fewer rows" disabled={locked || rows <= MIN_ROWS} onPress={() => choose({ rows: rows - 1, risk })} style={[p.step, (locked || rows <= MIN_ROWS) && { opacity: .4 }]}><Text style={p.stepText}>−</Text></Tap>
            <Text style={p.count}>{rows}</Text>
            <Tap haptic="select" accessibilityLabel="More rows" disabled={locked || rows >= MAX_ROWS} onPress={() => choose({ rows: rows + 1, risk })} style={[p.step, (locked || rows >= MAX_ROWS) && { opacity: .4 }]}><Text style={p.stepText}>+</Text></Tap>
          </View>
          <Text style={p.label}>RISK</Text>
          <View style={p.risks}>{RISKS.map(r => <Tap key={r} haptic="select" accessibilityLabel={`${r} risk`} disabled={locked} onPress={() => choose({ rows, risk: r })}
            style={[p.chip, r === risk && p.chipOn, locked && r !== risk && { opacity: .4 }]}><Text style={[p.chipText, r === risk && { color: '#200018' }]}>{r}</Text></Tap>)}</View>
        </View>
        <View style={[p.panel, !wide && { flexGrow: 1, flexBasis: '45%' }]}>
          <View style={p.stats}>
            <View><Text style={p.label}>EDGE</Text><Text style={p.stat}>{label(pays[0] ?? 0)}×</Text></View>
            <View><Text style={p.label}>MIDDLE</Text><Text style={p.stat}>{label(pays[Math.floor(rows / 2)] ?? 0)}×</Text></View>
          </View>
          <Text style={p.label}>TOP PRIZE {cash(stake * (pays[0] ?? 0))}</Text>
          {recent.length > 0 && <View style={p.recent} accessibilityLabel="Your last balls, newest first">
            {recent.slice(0, Math.max(3, Math.floor((sideW - 24) / 46) * 2)).map((r, i) => <View key={r.id} style={[p.recentChip, { backgroundColor: slotColour(r.slot, r.rows), opacity: r.multiplier >= 1 || i === 0 ? 1 : .6 }, i === 0 && p.recentNewest]}>
              <Text style={p.recentText} numberOfLines={1}>{label(r.multiplier)}×</Text></View>)}
          </View>}
        </View>
      </View>;
      return <LinearGradient colors={['#3a2a8a', '#1a1250', '#080622']} style={[p.felt, { width: stage.width - 8, height: stage.height - 6, flexDirection: wide ? 'row' : 'column' }]}>
        {board}{side}
      </LinearGradient>;
    }}
  </GameShell>;
}

const p = StyleSheet.create({
  felt: { alignSelf: 'center', alignItems: 'center', justifyContent: 'space-evenly', borderRadius: 22, borderWidth: 4, borderColor: '#8fa0ff', padding: 8 },
  board: { position: 'relative', borderRadius: 16, backgroundColor: '#05041acc', borderWidth: 2, borderColor: '#8fa0ff66', overflow: 'hidden' },
  peg: { position: 'absolute', backgroundColor: '#c8d0ff' },
  pegHot: { backgroundColor: '#ffffff', shadowColor: '#ff9ae8', shadowOpacity: 1, shadowRadius: 6, elevation: 4 },
  slot: { position: 'absolute', borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#ffffff66' },
  slotHot: { borderWidth: 3, borderColor: '#fff' },
  slotText: { color: '#140a2a', fontWeight: '900' },
  ball: { position: 'absolute', shadowColor: '#ff4fbd', shadowOpacity: .9, shadowRadius: 8, elevation: 6 },
  side: { gap: 8 },
  panel: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 14, backgroundColor: '#05041acc', borderWidth: 2, borderColor: '#8fa0ff55', gap: 5 },
  label: { color: '#aab4ff', fontWeight: '800', fontSize: 11, letterSpacing: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8f9cff', borderWidth: 2, borderColor: '#e8ecff' },
  stepText: { color: '#0a0a30', fontWeight: '900', fontSize: 22, marginTop: -2 },
  count: { color: '#e8ecff', fontWeight: '900', fontSize: 26 },
  risks: { flexDirection: 'row', gap: 5 },
  chip: { flexGrow: 1, flexBasis: 0, paddingVertical: 4, borderRadius: 999, alignItems: 'center', backgroundColor: '#1a1040', borderWidth: 1, borderColor: '#ff9ae855' },
  chipOn: { backgroundColor: '#ff8ae0', borderColor: '#ffc8f0' },
  chipText: { color: '#f0d8ff', fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { color: '#fff', fontWeight: '900', fontSize: 17 },
  recent: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  recentChip: { minWidth: 42, height: 22, paddingHorizontal: 4, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  recentNewest: { borderWidth: 2, borderColor: '#fff' },
  recentText: { color: '#140a2a', fontWeight: '800', fontSize: 11 },
  actions: { flexDirection: 'row', gap: 6 },
  autoWrap: { flexShrink: 0 },
  auto: { borderRadius: 999, minHeight: 46, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#aab4ff99' },
  autoText: { color: '#e8ecff', fontWeight: '900', fontSize: 14, letterSpacing: 1 },
  autoSmall: { color: '#e8ecff', fontWeight: '800', fontSize: 11 },
});
