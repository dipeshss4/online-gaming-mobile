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
import { MarqueeFrame } from './fx/MarqueeFrame';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Crystal Quarry in the app: six columns, five rows, cluster pays and tumbles. Five or more of a gem touching up, down,
 * left or right pay; they shatter, the gems above fall and new ones drop in, and every tumble raises the multiplier by
 * one (to 25x). Three or more MINE CARTs when the tumbling stops start 8, 10 or 12 free spins that start at 5x and keep
 * the multiplier from spin to spin. The round comes whole from the server (CrystalQuarryEngine): each spin's first grid
 * and its grid after every tumble; this finds the clusters the way the server does to light them and drop the gems.
 */
export const supportsCrystalQuarry = (game: Game) => game.engine?.layout === 'CLUSTER_6X5';
const COLS = 6, ROWS = 5, CELLS = COLS * ROWS, MIN_CLUSTER = 5, SCATTER = 'CART', MAX_MULTIPLIER = 25, FREE_START = 5;
const READY = 'CLUSTERS OF 5+ PAY · EVERY TUMBLE CLIMBS';
/** The cluster sizes each pay column starts at, and the pays (multiples of the bet) by column. */
const SIZES = [5, 6, 7, 8, 9, 10, 11, 13, 15];
const PAYS: Record<string, number[]> = {
  DIAMOND: [8, 12, 15, 25, 40, 80, 150, 400, 800], GOLD: [6, 8, 12, 15, 25, 40, 80, 150, 300], RUBY: [4, 6, 8, 12, 15, 25, 40, 80, 150],
  EMERALD: [2.5, 3, 4, 5, 8, 12, 15, 25, 60], TOPAZ: [2.5, 3, 4, 5, 8, 12, 15, 25, 60],
  AMETHYST: [1.6, 2.5, 3, 4, 5, 8, 12, 20, 40], SAPPHIRE: [1.6, 2.5, 3, 4, 5, 8, 12, 20, 40],
};
const NAMES: Record<string, string> = { DIAMOND: 'DIAMONDS', GOLD: 'GOLD NUGGETS', RUBY: 'RUBIES', EMERALD: 'EMERALDS', TOPAZ: 'TOPAZES', AMETHYST: 'AMETHYSTS', SAPPHIRE: 'SAPPHIRES' };
const IDLE = ['AMETHYST', 'RUBY', 'SAPPHIRE', 'GOLD', 'EMERALD', 'TOPAZ', 'DIAMOND', 'CART'];
const ART: Record<string, number> = {
  DIAMOND: require('../assets/crystal-quarry/DIAMOND.png'), GOLD: require('../assets/crystal-quarry/GOLD.png'), RUBY: require('../assets/crystal-quarry/RUBY.png'),
  EMERALD: require('../assets/crystal-quarry/EMERALD.png'), TOPAZ: require('../assets/crystal-quarry/TOPAZ.png'), SAPPHIRE: require('../assets/crystal-quarry/SAPPHIRE.png'),
  AMETHYST: require('../assets/crystal-quarry/AMETHYST.png'), CART: require('../assets/crystal-quarry/CART.png'),
};
const cash = (value: number) => `$${value.toFixed(2)}`;

const clusterPay = (symbol: string, size: number) => {
  let column = -1;
  for (let i = 0; i < SIZES.length && size >= SIZES[i]; i++) column = i;
  return column < 0 || !PAYS[symbol] ? 0 : PAYS[symbol][column];
};

/** Every cluster of five or more of a gem joined up, down, left or right, as the server finds them. */
export function clusters(grid: string[]) {
  const seen = new Array<boolean>(CELLS).fill(false), found: { symbol: string; cells: number[]; pays: number }[] = [];
  for (let start = 0; start < CELLS; start++) {
    if (seen[start] || grid[start] === SCATTER) continue;
    const cells: number[] = [], stack = [start];
    seen[start] = true;
    while (stack.length) {
      const cell = stack.pop()!, row = Math.floor(cell / COLS), col = cell % COLS;
      cells.push(cell);
      for (const next of [row > 0 ? cell - COLS : -1, row < ROWS - 1 ? cell + COLS : -1, col > 0 ? cell - 1 : -1, col < COLS - 1 ? cell + 1 : -1])
        if (next >= 0 && !seen[next] && grid[next] === grid[start]) { seen[next] = true; stack.push(next); }
    }
    if (cells.length >= MIN_CLUSTER) found.push({ symbol: grid[start], cells: cells.sort((a, b) => a - b), pays: clusterPay(grid[start], cells.length) });
  }
  return found;
}

/** How far each cell of the next grid fell (in rows) after {@code gone} shattered. */
function falls(gone: Set<number>) {
  return Array.from({ length: CELLS }, (_, i) => {
    const row = Math.floor(i / COLS), col = i % COLS;
    const survivors = Array.from({ length: ROWS }, (_, r) => r).filter(r => !gone.has(r * COLS + col)), removed = ROWS - survivors.length;
    return row < removed ? removed : row - survivors[row - removed];
  });
}

type Spin = { grids: string[][]; more: number };
/** A round's spins: the base spin, then each free spin, each as its first grid and its grid after every tumble. */
export function parseRound(symbols: string[]) {
  const spins: Spin[] = [];
  let at = 0, free = 0;
  const readSpin = () => {
    const grids = [symbols.slice(at, at + CELLS)]; at += CELLS;
    while (symbols[at] === 'T') { grids.push(symbols.slice(at + 1, at + 1 + CELLS)); at += 1 + CELLS; }
    let more = 0;
    if (symbols[at]?.startsWith('MORE:')) { more = Number(symbols[at].slice(5)); at++; }
    spins.push({ grids, more });
  };
  readSpin();
  if (symbols[at]?.startsWith('FREE:')) { free = Number(symbols[at].slice(5)); at++; }
  while (symbols[at] === 'S') { at++; readSpin(); }
  return { base: spins[0], free: spins.slice(1), awarded: free };
}

/** One gem: it drops from {@code fall} rows above when it mounts, glows while lit and bursts when it shatters. */
function Gem({ symbol, size, fall, delay, lit, gone, dim, reduced }: { symbol: string; size: number; fall: number; delay: number; lit: string | null; gone: boolean; dim: boolean; reduced: boolean }) {
  const drop = useRef(new Animated.Value(reduced ? 0 : fall)).current, burst = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || !fall) return;
    Animated.timing(drop, { toValue: 0, duration: 300 + fall * 40, delay, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (gone) Animated.timing(burst, { toValue: 1, duration: reduced ? 1 : 300, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={[g.cell, { width: size, height: size }, !!lit && { borderColor: lit, backgroundColor: '#ffd84a22' }, {
      opacity: Animated.multiply(burst.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), dim ? .45 : 1),
      transform: [{ translateY: drop.interpolate({ inputRange: [0, ROWS], outputRange: [0, -(size + 4) * ROWS] }) }, { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [lit ? 1.06 : 1, 1.5] }) }] }]}>
    <Image source={ART[symbol]} style={{ width: size * .9, height: size * .9 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />
  </Animated.View>;
}

export function NativeCrystalQuarry({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [grid, setGrid] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => IDLE[(i * 5 + Math.floor(i / COLS)) % IDLE.length]));
  const [drop, setDrop] = useState<{ falls: number[]; key: number }>({ falls: Array(CELLS).fill(0), key: 0 });
  const [lit, setLit] = useState<Set<number>>(new Set()), [shatter, setShatter] = useState<Set<number>>(new Set()), [carts, setCarts] = useState(false);
  const [multiplier, setMultiplier] = useState(1), [free, setFree] = useState<{ spin: number; of: number } | null>(null);
  const [banner, setBanner] = useState<string | null>(null), [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null);
  const [status, setStatus] = useState(READY);
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current, bump = useRef(new Animated.Value(1)).current;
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
  const climb = (value: number) => { setMultiplier(value); bump.setValue(1.7); Animated.spring(bump, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start(); };

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setLit(new Set()); setShatter(new Set()); setCarts(false); setFree(null); setStatus('GOOD LUCK!'); setMultiplier(1);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < CELLS) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const round = parseRound(data.symbols);
      let running = 0, climbing = 1;
      /** Drops a spin's first grid in, then pays, shatters and tumbles each grid in turn, raising the multiplier. */
      const playSpin = async (now: Spin) => {
        setLit(new Set()); setShatter(new Set()); setCarts(false);
        setGrid(now.grids[0]); setDrop(d => ({ falls: Array(CELLS).fill(ROWS), key: d.key + 1 })); sound.play('reel-land');
        await wait(700);
        for (let k = 0; k < now.grids.length - 1; k++) {
          if (!alive.current) return false;
          const found = clusters(now.grids[k]), cells = new Set(found.flatMap(cluster => cluster.cells));
          const step = found.reduce((sum, cluster) => sum + cluster.pays, 0) * climbing * data.stake;
          running += step; setMeter(running); setLit(cells);
          const best = found.reduce((a, b) => b.pays > a.pays ? b : a);
          setStatus(`${best.cells.length} ${NAMES[best.symbol] ?? best.symbol}${climbing > 1 ? ` ×${climbing}` : ''} · ${cash(step)}`); feel('select'); sound.play('coins');
          await wait(found.length > 2 ? 950 : 750);
          setShatter(cells); sound.play('reel-land'); await wait(320);
          setLit(new Set()); setShatter(new Set());
          setGrid(now.grids[k + 1]); setDrop(d => ({ falls: falls(cells), key: d.key + 1 }));
          climbing = Math.min(MAX_MULTIPLIER, climbing + 1); climb(climbing);
          await wait(520);
        }
        return true;
      };
      if (!await playSpin(round.base)) return;
      if (round.free.length) {
        setCarts(true); sound.play('bigwin'); feel('heavy'); await wait(900);
        await show(`${round.awarded} FREE SPINS`, 1800);
        climbing = FREE_START; climb(FREE_START);
        let of = round.awarded;
        for (let k = 0; k < round.free.length; k++) {
          if (!alive.current) return;
          setFree({ spin: k + 1, of }); setStatus(`FREE SPIN ${k + 1} / ${of} · MULTIPLIER KEPT`);
          if (!await playSpin(round.free[k])) return;
          if (round.free[k].more) { of += round.free[k].more; setFree({ spin: k + 1, of }); setCarts(true); await show(`+${round.free[k].more} FREE SPINS`, 1400); }
          await wait(300);
        }
        setFree(null); setMultiplier(1); await show('FREE SPINS COMPLETE', 1600);
      } else if (data.multiplier >= 25) { sound.play('bigwin'); await show('MEGA WIN', 2000); }
      else if (data.multiplier >= 3) { sound.play('bigwin'); await show('BIG WIN', 1500); }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : READY);
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus(READY);
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setFree(null); setLit(new Set()); setShatter(new Set()); } }
  }

  const bet = pending ? pending.stake : stake;
  return <GameShell game={game} play={{ ...play, stake: bet }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET" value={bet} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[g.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }], opacity: slam }]}><Text style={g.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={g.special}><Image source={ART.CART} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Never clusters. 3 / 4 / 5+ when the tumbling stops start 8 / 10 / 12 free spins from ×5.</Text></View>} pays="FREE" />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={g.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>5 / 7 / 10 / 15+</Text></View>}
        pays={[0, 2, 5, 8].map(i => cash(p[i] * bet)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      // The grid and the multiplier column share the stage: side by side when wide, the column above when upright.
      const wide = stage.width > stage.height * 1.1, side = wide ? 78 : 0, top = wide ? 0 : 52;
      const size = Math.max(30, Math.floor(Math.min((stage.height - 20 - top) / ROWS, (stage.width - 30 - side) / COLS) - 4));
      const dim = lit.size > 0 || carts;
      return <View style={{ flexDirection: wide ? 'row' : 'column-reverse', alignItems: 'center', gap: 8 }}>
        <MarqueeFrame colors={free ? ['#fff6c0', '#e0a22a', '#5a3a04'] : ['#e8d0ff', '#8a5ad8', '#2a0848']} bulb="#f0e0ff" excited={lit.size > 0 || !!free || carts} reduced={reduced}>
          <LinearGradient colors={['#3a1a5a', '#14062a']} style={g.board}>
            {Array.from({ length: ROWS }, (_, row) => <View key={row} style={g.row}>{Array.from({ length: COLS }, (_, col) => { const i = row * COLS + col, cell = grid[i];
              const isCart = carts && cell === SCATTER;
              return <Gem key={`${drop.key}-${i}`} symbol={cell} size={size} fall={drop.falls[i]} delay={col * 30 + (ROWS - row) * 18} reduced={reduced}
                lit={lit.has(i) ? '#ffe58a' : isCart ? '#ffd84a' : null} gone={shatter.has(i)} dim={dim && !lit.has(i) && !isCart} />; })}</View>)}
          </LinearGradient>
        </MarqueeFrame>
        <View style={[g.multi, !wide && g.multiRow, multiplier > 1 && { borderColor: '#ffd84a' }]} accessibilityLabel={`Multiplier ${multiplier} times`}>
          <Text style={g.multiLabel}>{free ? `FREE ${free.spin}/${free.of}` : 'MULTIPLIER'}</Text>
          <Animated.Text style={[g.multiValue, multiplier > 1 && { color: '#ffe58a' }, { transform: [{ scale: bump }] }]}>×{multiplier}</Animated.Text>
        </View>
      </View>;
    }}
  </GameShell>;
}

const g = StyleSheet.create({
  board: { padding: 5, gap: 4, borderRadius: 10, borderWidth: 3, borderColor: '#8a5ad8' },
  row: { flexDirection: 'row', gap: 4 },
  cell: { alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 2, borderColor: 'transparent', backgroundColor: '#ffffff0a' },
  multi: { width: 74, paddingVertical: 10, alignItems: 'center', borderRadius: 14, borderWidth: 2, borderColor: '#8a5ad8', backgroundColor: '#0c0420cc' },
  multiRow: { width: undefined, flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 4 },
  multiLabel: { color: '#c8a0ff', fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  multiValue: { color: '#fff', fontSize: 30, fontWeight: '900', fontStyle: 'italic', textShadowColor: '#c87aff', textShadowRadius: 12, textShadowOffset: { width: 0, height: 0 } },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', paddingHorizontal: 30, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#3a1a6aee' },
  bannerText: { color: '#ffe58a', fontWeight: '900', fontSize: 38, textShadowColor: '#c87aff', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
