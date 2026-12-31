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
import { OpenCell } from './fx/OpenCell';
import { MarqueeFrame } from './fx/MarqueeFrame';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Dynamite Vault in the app: five reels of four rows paying 1,024 ways, and the vault. The round comes whole from the
 * server (DynamiteVaultEngine): the twenty cells; if three or more DYNAMITE open the vault, VAULT:t,t,t,t,t, then each
 * respin as R:a,b,c,d,e (- no blast, 0 a blast, or a coin in bets) and SAFE:reel:tier:value[:name] / NEXT:reel:tier.
 * The reels land left to right, and with two DYNAMITE down every reel still to land hangs on, glowing; way wins light
 * symbol by symbol; in the vault each reel shows its safe over three cells of rock, every blast drops the safe a row,
 * and a safe that reaches the bottom is collected and a better one lowered.
 */
export const supportsDynamiteVault = (game: Game) => game.engine?.layout === 'WAYS_5X4';
const REELS = 5, ROWS = 4, CELLS = 20, WILD = 'WILD', DYNAMITE = 'DYNAMITE', ROCK = 3;
const PAYS: Record<string, number[]> = {
  GOLD: [1.95, 2.6, 3.9], CROOK: [0.65, 1.3, 1.95], TYCOON: [0.65, 1.3, 1.95], DRILL: [0.25, 1.05, 1.95], BAG: [0.25, 1.05, 1.95],
  A: [0.2, 0.65, 1.45], K: [0.2, 0.65, 1.45], Q: [0.15, 0.25, 1.3], J: [0.15, 0.25, 1.3], '10': [0.1, 0.25, 1.15], '9': [0.1, 0.25, 1.15],
};
const SCATTER_PAYS = [2, 10, 20];
const ART: Record<string, number> = {
  GOLD: require('../assets/dynamite-vault/GOLD.png'), CROOK: require('../assets/dynamite-vault/CROOK.png'), TYCOON: require('../assets/dynamite-vault/TYCOON.png'),
  DRILL: require('../assets/dynamite-vault/DRILL.png'), BAG: require('../assets/dynamite-vault/BAG.png'), A: require('../assets/dynamite-vault/A.png'),
  K: require('../assets/dynamite-vault/K.png'), Q: require('../assets/dynamite-vault/Q.png'), J: require('../assets/dynamite-vault/J.png'),
  '10': require('../assets/dynamite-vault/10.png'), '9': require('../assets/dynamite-vault/9.png'), WILD: require('../assets/dynamite-vault/WILD.png'),
  DYNAMITE: require('../assets/dynamite-vault/DYNAMITE.png'), ROCK: require('../assets/dynamite-vault/ROCK.png'),
  SAFE_B: require('../assets/dynamite-vault/SAFE_B.png'), SAFE_S: require('../assets/dynamite-vault/SAFE_S.png'),
  SAFE_G: require('../assets/dynamite-vault/SAFE_G.png'), SAFE_D: require('../assets/dynamite-vault/SAFE_D.png'),
};
const STRIP = ['GOLD', 'A', 'CROOK', '10', 'DYNAMITE', 'K', 'BAG', 'J', 'WILD', 'Q', 'DRILL', '9', 'TYCOON'];
/** The first reel has no WILD. */
const FIRST_STRIP = STRIP.filter(cell => cell !== WILD);
/** The reels before the first spin: symbols those reels hold, paying nothing. */
const OPENING = ['GOLD', 'CROOK', 'WILD', 'A', 'K', 'A', 'K', '9', 'DRILL', 'BAG', 'BAG', 'DYNAMITE', 'TYCOON', 'GOLD', 'J', '10', 'J', 'Q', '10', 'CROOK'];
const NAMES: Record<string, string> = { GOLD: 'GOLD BARS', CROOK: 'CROOKS', TYCOON: 'TYCOONS', DRILL: 'DRILLS', BAG: 'MONEY BAGS' };
const TIER_NAME: Record<string, string> = { B: 'BRONZE', S: 'SILVER', G: 'GOLD', D: 'DIAMOND' };
const JACKPOT_COLOURS: Record<string, string> = { GRAND: '#ff5a5a', MAJOR: '#c48aff', MINOR: '#5ad8ff', MINI: '#7aff8a' };
const cash = (n: number) => n.toFixed(2);

/** Way wins on a screen, as DynamiteVaultEngine.waysPay. */
function wayWins(screen: string[]) {
  const wins: { symbol: string; reels: number; ways: number; cells: number[]; pays: number }[] = [];
  for (const [symbol, pays] of Object.entries(PAYS)) {
    let ways = 1, reels = 0;
    const cells: number[] = [];
    for (let r = 0; r < REELS; r++) {
      const on = Array.from({ length: ROWS }, (_, row) => row * REELS + r).filter(i => screen[i] === symbol || (r > 0 && screen[i] === WILD));
      if (!on.length) break;
      ways *= on.length; reels++; cells.push(...on);
    }
    if (reels >= 3) wins.push({ symbol, reels, ways, cells, pays: pays[reels - 3] * ways });
  }
  return wins.sort((a, b) => b.pays - a.pays);
}
type Step = { blasts: string[]; safes: { reel: number; tier: string; value: number; name?: string }[]; next: { reel: number; tier: string }[] };
function parseRound(symbols: string[]) {
  const base = symbols.slice(0, CELLS);
  if (!symbols[CELLS]?.startsWith('VAULT:')) return { base, vault: null };
  const tiers = symbols[CELLS].slice(6).split(','), steps: Step[] = [];
  for (const token of symbols.slice(CELLS + 1)) {
    if (token.startsWith('R:')) steps.push({ blasts: token.slice(2).split(','), safes: [], next: [] });
    else if (token.startsWith('SAFE:')) { const [, reel, tier, value, name] = token.split(':'); steps[steps.length - 1].safes.push({ reel: Number(reel), tier, value: Number(value), name }); }
    else if (token.startsWith('NEXT:')) { const [, reel, tier] = token.split(':'); steps[steps.length - 1].next.push({ reel: Number(reel), tier }); }
  }
  return { base, vault: { tiers, steps } };
}
type VaultReel = { tier: string; progress: number; collecting: boolean };

export function NativeDynamiteVault({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const jackpots = ['GRAND', 'MAJOR', 'MINOR', 'MINI'].map(name => ({ name, x: Number(game.engine?.art?.[name] ?? { GRAND: 1000, MAJOR: 200, MINOR: 80, MINI: 20 }[name]) }));
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [screen, setScreen] = useState<string[]>(OPENING);
  const [stopped, setStopped] = useState(REELS), [teaseFrom, setTeaseFrom] = useState<number | null>(null);
  const [wins, setWins] = useState<ReturnType<typeof wayWins>>([]), [shown, setShown] = useState<string | null>(null), [sticksLit, setSticksLit] = useState(false);
  const [digging, setDigging] = useState(false), [vaultTotal, setVaultTotal] = useState(0), [jackpot, setJackpot] = useState<string | null>(null);
  const wayStake = useRef(0);
  const [vault, setVault] = useState<VaultReel[] | null>(null), [blasting, setBlasting] = useState<Record<number, string>>({}), [respins, setRespins] = useState(3);
  const [pops, setPops] = useState<Record<number, string>>({}), [banner, setBanner] = useState<string | null>(null);
  const [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null), [status, setStatus] = useState('3 DYNAMITE OPEN THE VAULT');
  const alive = useRef(true), lock = useRef(false);
  const slam = useRef(new Animated.Value(0)).current, boom = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  const play = usePace(game), wait = play.pace.wait;
  // The operator's reel timing (Admin → Games → Gameplay), as on the website.
  const spinMs = game.settings?.pacing?.spinMs ?? 900, reelStopMs = game.settings?.pacing?.reelStopMs ?? 250;

  async function show(text: string, ms: number) {
    setBanner(text); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    await wait(ms); setBanner(null);
  }

  async function playVault(tiers: string[], steps: Step[], from: number, stakeOf: number) {
    let running = from;
    setWins([]); setVaultTotal(0);
    sound.play('bigwin'); feel('heavy'); await show('THE VAULT IS OPEN!', 2000);
    const reels: VaultReel[] = tiers.map(tier => ({ tier, progress: 0, collecting: false }));
    setVault(reels.map(r => ({ ...r }))); setRespins(3); setStatus('RESPINS LEFT · 3'); await wait(800);
    let left = 3;
    for (const step of steps) {
      if (!alive.current) return running;
      setStatus(`RESPINS LEFT · ${left}`); setDigging(true); sound.play('spin'); await wait(800); setDigging(false);
      const hits: Record<number, string> = {};
      step.blasts.forEach((blast, reel) => { if (blast !== '-') hits[reel] = blast; });
      if (!Object.keys(hits).length) { left -= 1; setRespins(left); setStatus(`RESPINS LEFT · ${left}`); await wait(350); continue; }
      setBlasting(hits); boom.setValue(0);
      Animated.timing(boom, { toValue: 1, duration: reduced ? 1 : 450, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      sound.play('shot'); feel('heavy'); await wait(450);
      const coins: Record<number, string> = {};
      for (const [reel, blast] of Object.entries(hits)) {
        reels[Number(reel)].progress++;
        if (blast !== '0') { running += Number(blast) * stakeOf; coins[Number(reel)] = cash(Number(blast) * stakeOf); sound.play('coins'); }
      }
      setPops(coins);
      setVault(reels.map(r => ({ ...r }))); setMeter(running); setVaultTotal(running - from); await wait(Object.keys(coins).length ? 900 : 600); setBlasting({}); setPops({});
      for (const safe of step.safes) {
        if (!alive.current) return running;
        const prize = safe.value * stakeOf;
        reels[safe.reel].collecting = true; setVault(reels.map(r => ({ ...r })));
        setPops({ [safe.reel]: cash(prize) }); setStatus(`${safe.name ?? TIER_NAME[safe.tier]} ${safe.name ? 'JACKPOT' : 'SAFE'} · ${cash(prize)}`);
        if (safe.name) { setJackpot(safe.name); sound.play('bigwin'); feel('win'); await show(`${safe.name} JACKPOT!`, 1600); } else { sound.play('coins'); feel('select'); }
        for (let i = 1; i <= 10 && !play.pace.hurried; i++) { setMeter(running + prize * i / 10); if (i % 2 === 0) sound.play('tick'); await wait(70); }
        running += prize; setMeter(running); setVaultTotal(running - from); await wait(400); setPops({}); setJackpot(null);
        reels[safe.reel].collecting = false;
        const next = step.next.find(n => n.reel === safe.reel);
        if (next) reels[safe.reel].tier = next.tier;
        setVault(reels.map(r => ({ ...r }))); await wait(350);
      }
      left = 3; setRespins(left); setStatus('RESPINS LEFT · 3');
    }
    setRespins(0); await wait(600);
    sound.play('bigwin'); await show(`VAULT WIN ${cash(running - from)}`, 2200);
    setVault(null);
    return running;
  }

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setWins([]); setShown(null); setSticksLit(false); setTeaseFrom(null); setStopped(0); setVault(null); setStatus('GOOD LUCK!');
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
      setScreen(round.base); await wait(spinMs);
      // The reels land left to right; with two DYNAMITE down, each reel that could bring the third hangs on, glowing.
      let dynamite = 0;
      for (let reel = 1; reel <= REELS; reel++) {
        if (!alive.current) return;
        if (dynamite === 2) {
          setTeaseFrom(reel - 1); setStatus('ONE MORE DYNAMITE OPENS THE VAULT'); sound.play('tease'); await wait(1200); setTeaseFrom(null); setStatus('GOOD LUCK!');
          if (!alive.current) return;
        }
        setStopped(reel); sound.play('reel-land'); await wait(reelStopMs);
        dynamite += Array.from({ length: ROWS }, (_, row) => round.base[row * REELS + reel - 1]).filter(cell => cell === DYNAMITE).length;
      }
      setTeaseFrom(null);
      let running = 0;
      const found = wayWins(round.base);
      if (found.length) {
        await wait(400); setWins(found); wayStake.current = data.stake;
        for (const w of found.slice(0, 6)) {
          if (!alive.current) return;
          setShown(w.symbol); running += w.pays * data.stake; setMeter(running);
          setStatus(`${w.reels}${NAMES[w.symbol] ? ` ${NAMES[w.symbol]}` : ` × ${w.symbol}`} · ${w.ways} ${w.ways === 1 ? 'WAY' : 'WAYS'} · ${cash(w.pays * data.stake)}`);
          feel('select'); sound.play('reel-land'); await wait(found.length > 3 ? 600 : 900);
        }
        setShown(null); running = found.reduce((sum, w) => sum + w.pays, 0) * data.stake; setMeter(running);
      }
      const sticks = round.base.filter(cell => cell === DYNAMITE).length;
      if (sticks >= 3) {
        const pays = SCATTER_PAYS[Math.min(sticks, 5) - 3] * data.stake;
        setSticksLit(true); setStatus(`${sticks} DYNAMITE · ${cash(pays)}`);
        running += pays; setMeter(running); sound.play('bigwin'); feel('heavy'); await wait(1500); setSticksLit(false);
      }
      if (round.vault) running = await playVault(round.vault.tiers, round.vault.steps, running, data.stake);
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : '3 DYNAMITE OPEN THE VAULT');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('3 DYNAMITE OPEN THE VAULT');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setStopped(REELS); setTeaseFrom(null); setDigging(false); setJackpot(null); } }
  }

  // After the round, the way wins keep taking turns until the next spin.
  useEffect(() => {
    if (busy || wins.length < 1 || reduced) return;
    let k = 0;
    const timer = setInterval(() => { setShown(wins[k % wins.length].symbol); k++; }, 1300);
    return () => clearInterval(timer);
  }, [busy, wins, reduced]);
  const drawn = shown === null ? wins : wins.filter(w => w.symbol === shown), showing = shown === null ? undefined : drawn[0];
  const lit = new Set(sticksLit ? screen.flatMap((cell, i) => cell === DYNAMITE ? [i] : []) : drawn.flatMap(w => w.cells));

  const shownStake = pending ? pending.stake : stake;
  return <GameShell game={game} play={{ ...play, stake: shownStake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET · 1,024 WAYS" value={shownStake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<>
      {banner && <Animated.View pointerEvents="none" style={[v.banner, { transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }], opacity: slam }]}><Text style={v.bannerText}>{banner}</Text></Animated.View>}
      <WinCelebration win={win} /><BigWin win={win} />
    </>}
    info={<>
      <PayRow label={<View style={v.special}><Image source={ART.DYNAMITE} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>3 / 4 / 5+ anywhere pay and open the vault.</Text></View>} pays={SCATTER_PAYS.map(x => cash(x * shownStake)).join(' / ')} />
      <PayRow label={<View style={v.special}><Image source={ART.WILD} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Wild on reels 2-5, for every symbol but DYNAMITE.</Text></View>} pays="WILD" />
      <PayRow label={<View style={v.special}><Image source={ART.SAFE_D} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={[s.small, { flexShrink: 1 }]}>Diamond safes hold MINI, MINOR, MAJOR or GRAND.</Text></View>} pays={cash(1000 * shownStake)} />
      {Object.entries(PAYS).map(([name, p]) => <PayRow key={name} label={<View style={v.special}><Image source={ART[name]} style={{ width: 40, height: 40 }} resizeMode="contain" /><Text style={s.small}>×3 / ×4 / ×5 a way</Text></View>}
        pays={p.map(x => cash(x * shownStake)).join(' / ')} />)}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      const cell = Math.max(32, Math.floor(Math.min((stage.height - 30) / ROWS, (stage.width - 230) / (REELS * 1.08))));
      const plaques = <View style={[v.jackpots, { height: cell * ROWS }]}>{jackpots.map(j => <View key={j.name} style={[v.jackpot, { borderColor: JACKPOT_COLOURS[j.name] }, jackpot === j.name && v.jackpotWon]}>
        <Text style={[v.jackpotName, { color: JACKPOT_COLOURS[j.name] }]}>{j.name}</Text><Text style={v.jackpotValue} numberOfLines={1} adjustsFontSizeToFit>{cash(j.x * shownStake)}</Text></View>)}</View>;
      return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {plaques}
        <MarqueeFrame colors={vault ? ['#ffd8a0', '#c05a0a', '#3a1402'] : ['#fff0c0', '#b8862a', '#3a2406']} bulb="#ffe0a0" excited={lit.size > 0 || !!vault} reduced={reduced}>
          <LinearGradient colors={vault ? ['#4a2a10', '#1e0e04'] : ['#f2ead6', '#d8ccb0']} style={v.cabinet}>
            {vault ? <View style={v.reels}>{vault.map((reel, r) => {
              const done = reel.progress >= 9, rocks = done ? 0 : ROCK - (reel.progress % ROCK), safeRow = reel.collecting ? ROWS - 1 : done ? -1 : ROWS - 1 - rocks;
              return <View key={r} style={[v.vaultReel, { width: cell * 1.08, height: cell * ROWS }]}>
                {Array.from({ length: ROWS }, (_, row) => <View key={row} style={[v.slot, { height: cell - 4 }]}>
                  {row > safeRow && row >= ROWS - rocks && !reel.collecting && <Image source={ART.ROCK} style={{ width: cell * .85, height: cell * .8 }} resizeMode="contain" />}
                  {digging && !done && row === ROWS - rocks && <OpenCell art={ART.DYNAMITE} size={cell} />}</View>)}
                {safeRow >= 0 && <View style={[v.safe, { top: safeRow * cell, height: cell, width: cell * 1.08 }, reel.collecting && v.collecting]}>
                  <Image source={ART[`SAFE_${reel.tier}`]} style={{ width: cell * .82, height: cell * .74 }} resizeMode="contain" />
                  <Text style={v.safeName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6}>{TIER_NAME[reel.tier]}</Text></View>}
                {blasting[r] !== undefined && <Animated.View style={[v.blast, { top: (ROWS - rocks) * cell, height: cell, width: cell * 1.08,
                  transform: [{ translateY: boom.interpolate({ inputRange: [0, 1], outputRange: [-cell, 0] }) }, { scale: boom.interpolate({ inputRange: [0, .7, 1], outputRange: [.6, 1.25, 1] }) }] }]}>
                  <View style={[v.flash, { width: cell * 1.2, height: cell * 1.2, borderRadius: cell }]} />
                  <Image source={ART.DYNAMITE} style={{ width: cell * .8, height: cell * .8 }} resizeMode="contain" /></Animated.View>}
                {pops[r] !== undefined && <View style={v.popWrap}><Text style={v.pop}>{pops[r]}</Text></View>}
                {done && <Text style={v.done}>EMPTY</Text>}
              </View>;
            })}</View>
            : <View style={v.reels}>{Array.from({ length: REELS }, (_, reel) => <SpinReel key={reel} index={reel} size={cell} width={cell * 1.08} reduced={reduced}
              strip={reel === 0 ? FIRST_STRIP : STRIP} spinning={busy && stopped <= reel} tease={busy && teaseFrom === reel && stopped <= reel}
              cells={Array.from({ length: ROWS }, (_, row) => screen[row * REELS + reel])} dim={lit.size > 0}
              special={symbol => symbol === DYNAMITE || symbol === WILD}
              lit={row => lit.has(row * REELS + reel) ? '#ffb21a' : null}
              style={{ backgroundColor: '#efe4c8' }}
              render={(symbol, size) => <Image source={ART[symbol] ?? ART['9']} style={{ width: size * .86, height: size * .86 }} resizeMode="contain" accessibilityLabel={symbol.toLowerCase()} />} />)}
              {/* The pay of the win on show, at the foot of its last reel. */}
              {showing && <View pointerEvents="none" style={[v.wayPay, { left: (showing.reels - 1) * (cell * 1.08 + 4), width: cell * 1.08 }]}><Text style={v.pop} numberOfLines={1} adjustsFontSizeToFit>{cash(showing.pays * wayStake.current)}</Text></View>}</View>}
          </LinearGradient>
        </MarqueeFrame>
        <View style={[v.respins, !vault && { opacity: 0 }]} accessibilityElementsHidden={!vault} importantForAccessibility={vault ? 'auto' : 'no-hide-descendants'}>
          <Text style={v.respinsLabel}>RESPINS</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>{[1, 2, 3].map(n => <View key={n} style={[v.light, n <= respins && v.lightOn]} />)}</View>
          <Text style={v.respinsLabel}>VAULT WIN</Text><Text style={v.respinsCount} numberOfLines={1} adjustsFontSizeToFit>{cash(vaultTotal)}</Text>
        </View>
      </View>;
    }}
  </GameShell>;
}

const v = StyleSheet.create({
  cabinet: { overflow: 'hidden', padding: 6, borderRadius: 10 },
  reels: { flexDirection: 'row', gap: 4, justifyContent: 'center', alignSelf: 'center' },
  special: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  jackpots: { justifyContent: 'space-around', width: 96 },
  jackpot: { alignItems: 'center', paddingVertical: 4, paddingHorizontal: 6, borderRadius: 10, borderWidth: 2, backgroundColor: '#1e0c04ee' },
  jackpotName: { fontSize: 11, fontWeight: '900', letterSpacing: 2 },
  jackpotValue: { color: '#fff', fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
  vaultReel: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#2a1606', gap: 4 },
  slot: { borderRadius: 8, backgroundColor: '#3a2210', alignItems: 'center', justifyContent: 'center' },
  safe: { position: 'absolute', left: 0, alignItems: 'center', justifyContent: 'center' },
  collecting: { transform: [{ scale: 1.06 }], shadowColor: '#ffd84a', shadowOpacity: 1, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
  safeName: { position: 'absolute', bottom: 2, left: 2, right: 2, textAlign: 'center', color: '#fff', fontWeight: '900', fontSize: 11, letterSpacing: 1, textShadowColor: '#000', textShadowRadius: 3 },
  blast: { position: 'absolute', left: 0, alignItems: 'center', justifyContent: 'center' },
  flash: { position: 'absolute', backgroundColor: '#ffb21acc' },
  popWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  pop: { color: '#fff', fontWeight: '900', fontSize: 15, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 2, borderColor: c.gold, backgroundColor: '#2a0e02ee', overflow: 'hidden' },
  done: { position: 'absolute', alignSelf: 'center', top: '45%', color: '#ffd84a99', fontWeight: '900', fontSize: 12, letterSpacing: 2 },
  respins: { width: 96, paddingHorizontal: 6, paddingVertical: 10, gap: 6, borderRadius: 14, borderWidth: 2, borderColor: '#ffb21a', backgroundColor: '#000000aa', alignItems: 'center' },
  light: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#3a1a06', borderWidth: 2, borderColor: '#b8762a' },
  lightOn: { backgroundColor: '#ffb01f', borderColor: '#ffe58a' },
  jackpotWon: { backgroundColor: '#7a3a00', transform: [{ scale: 1.08 }] },
  wayPay: { position: 'absolute', bottom: 6, alignItems: 'center' },
  respinsLabel: { color: '#ffd84a', fontWeight: '900', letterSpacing: 2, fontSize: 11 },
  respinsCount: { color: '#fff', fontWeight: '900', fontSize: 20 },
  banner: { position: 'absolute', alignSelf: 'center', top: '34%', maxWidth: '86%', paddingHorizontal: 26, paddingVertical: 10, borderRadius: 20, borderWidth: 4, borderColor: c.gold, backgroundColor: '#3a1406ee' },
  bannerText: { color: '#ffe58a', fontSize: 32, fontWeight: '900', fontStyle: 'italic', textAlign: 'center', textShadowColor: '#5a1a02', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
});
