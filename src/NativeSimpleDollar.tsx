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
import { GameShell, Rules } from './GameShell';
import { usePace } from './playControls';

/**
 * Simple Dollar in the app: what you see is what you get. The round comes from the server (SimpleDollarEngine):
 * [reel1, reel2, reel3, X:m]. The three number reels spin together in glowing rings and stop left to right; a number
 * made glows gold, the multiplier reel spins and lands, and the win counts up in big gold digits across the reels.
 */
export const supportsSimpleDollar = (game: Game) => game.engine?.layout === 'NUMBER_3';
const DIGITS: Record<string, number> = {
  '0': require('../assets/simple-dollar/D0.png'), '00': require('../assets/simple-dollar/D00.png'), '1': require('../assets/simple-dollar/D1.png'),
  '2': require('../assets/simple-dollar/D2.png'), '5': require('../assets/simple-dollar/D5.png'), '10': require('../assets/simple-dollar/D10.png'),
};
const MULTS: Record<string, number> = {
  '1': require('../assets/simple-dollar/X1.png'), '2': require('../assets/simple-dollar/X2.png'), '5': require('../assets/simple-dollar/X5.png'), '10': require('../assets/simple-dollar/X10.png'),
};
const STRIPS = [['1', '2', '5', '10', '1', '2'], ['0', '1', '2', '5', '0', '1'], ['0', '00', '0', '00', '0', '00']];
const cash = (n: number) => n.toFixed(2);
function numberOf(a: string, b: string, cc: string) {
  if (a === 'BLANK') return { value: 0, used: 0 };
  if (b === 'BLANK') return { value: Number(a), used: 1 };
  return cc === 'BLANK' ? { value: Number(a + b), used: 2 } : { value: Number(a + b + cc), used: 3 };
}

/** One number reel: a ring (round, shield or round) with its digit; spinning, the digits race through it. */
function NumberReel({ cell, spinning, lit, size, shape, reduced }: { cell: string; spinning: boolean; lit: boolean; size: number; shape: number; reduced: boolean }) {
  const run = useRef(new Animated.Value(0)).current, glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!spinning || reduced) { run.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(run, { toValue: 1, duration: 280, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [spinning, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!lit || reduced) { glow.setValue(lit ? 1 : 0); return; }
    const beat = Animated.loop(Animated.sequence([Animated.timing(glow, { toValue: 1, duration: 300, useNativeDriver: true }), Animated.timing(glow, { toValue: .4, duration: 300, useNativeDriver: true })]), { iterations: 4 });
    beat.start(); return () => beat.stop();
  }, [lit, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const radius = shape === 1 ? { borderTopLeftRadius: size * .18, borderTopRightRadius: size * .18, borderBottomLeftRadius: size * .5, borderBottomRightRadius: size * .5 } : { borderRadius: size };
  const strip = STRIPS[shape];
  return <View style={[n.reel, radius, { width: size, height: size * 1.1 }, spinning && n.spinning, lit && n.lit]}>
    {spinning
      ? <Animated.View style={{ transform: [{ translateY: run.interpolate({ inputRange: [0, 1], outputRange: [0, -size * .8 * 3] }) }] }}>
          {[...strip, ...strip].map((d, i) => <Image key={i} source={DIGITS[d]} style={{ width: size * .7, height: size * .8, opacity: .6 }} resizeMode="contain" />)}
        </Animated.View>
      : cell === 'BLANK' ? <View style={[n.blank, { width: size * .14, height: size * .14 }]} />
      : <Animated.View style={{ transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }}>
          <Image source={DIGITS[cell]} style={{ width: size * .78, height: size * .82 }} resizeMode="contain" accessibilityLabel={cell} />
        </Animated.View>}
  </View>;
}

export function NativeSimpleDollar({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [cells, setCells] = useState(['1', '0', '0']), [spinning, setSpinning] = useState([false, false, false]);
  const [mult, setMult] = useState('10'), [multSpinning, setMultSpinning] = useState(false), [lit, setLit] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [meter, setMeter] = useState(0), [win, setWin] = useState<Win | null>(null), [status, setStatus] = useState('WHAT YOU SEE IS WHAT YOU GET');
  const alive = useRef(true), lock = useRef(false), multRun = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    return () => { alive.current = false; };
  }, [userId]);
  useEffect(() => {
    if (!multSpinning || reduced) { multRun.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(multRun, { toValue: 1, duration: 320, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [multSpinning, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const play = usePace(game), wait = play.pace.wait;

  async function spin() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; play.pace.begin(); setBusy(true); setError(''); setWin(null); setMeter(0); setLit(0); setCount(null); setStatus('GOOD LUCK');
    setSpinning([true, true, true]);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('spin');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length < 4) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      const [a, b, cc, x] = data.symbols;
      await wait(1800);
      for (let reel = 0; reel < 3; reel++) {
        if (!alive.current) return;
        setCells(previous => previous.map((cell, i) => i === reel ? data.symbols[reel] : cell));
        setSpinning(previous => previous.map((value, i) => i === reel ? false : value));
        sound.play('reel-land'); feel('select'); await wait(480);
      }
      const made = numberOf(a, b, cc);
      if (made.value > 0) {
        setLit(made.used); sound.play('chime'); await wait(600);
        setMultSpinning(true); sound.play('tease'); await wait(1600);
        setMult(x.slice(2)); setMultSpinning(false); sound.play('reel-stop'); feel('heavy'); await wait(400);
        setStatus(`${made.value} × ${x.slice(2)} × ${cash(data.stake)}`);
        for (let i = 1; i <= 14; i++) { if (!alive.current) return; setCount(data.payout * i / 14); setMeter(data.payout * i / 14); if (i % 2 === 0) sound.play('tick'); await wait(85); }
        await wait(800);
      }
      if (!alive.current) return;
      setMeter(data.payout); setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
      setStatus(data.payout > 0 ? `WIN ${cash(data.payout)}` : 'WHAT YOU SEE IS WHAT YOU GET');
      feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
      if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
      play.pace.report({ payout: data.payout, stake: data.stake, multiplier: data.multiplier });
      onSettled();
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setStatus('WHAT YOU SEE IS WHAT YOU GET');
      setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) { setBusy(false); setSpinning([false, false, false]); setMultSpinning(false); } }
  }

  const shownStake = pending ? pending.stake : stake;
  return <GameShell game={game} play={{ ...play, stake: shownStake }} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the round.' : 'SPIN resends this exact bet, not a new one.'}` : undefined}
    bet={<BetBar inline label="TOTAL BET" value={shownStake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending} />}
    win={cash(meter)}
    spin={{ busy, label: pending ? 'RECOVER' : 'SPIN', accessibilityLabel: pending ? 'Recover bet' : 'Spin', onPress: spin, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<><WinCelebration win={win} /><BigWin win={win} /></>}
    info={<Rules rules={game.engine?.rules} />}>
    {stage => {
      const size = Math.max(60, Math.floor(Math.min((stage.height - 40) / 1.1, (stage.width - 60) / 4.4)));
      return <MarqueeFrame colors={['#d8ffd0', '#1a8a3a', '#04200c']} bulb="#e8ffd0" excited={lit > 0} reduced={reduced}>
        <LinearGradient colors={['#0c2a18', '#04120a']} style={n.cabinet}>
          <View style={n.row}>
            {cells.map((cell, reel) => <NumberReel key={reel} cell={cell} spinning={spinning[reel]} lit={!spinning[reel] && reel < lit} size={size} shape={reel} reduced={reduced} />)}
            <View style={[n.mult, { width: size, height: size * 1.12 }, multSpinning && n.spinning, lit > 0 && !multSpinning && n.lit]}>
              {multSpinning
                ? <Animated.View style={{ transform: [{ translateY: multRun.interpolate({ inputRange: [0, 1], outputRange: [0, -size * .9 * 2] }) }] }}>
                    {['1', '2', '5', '10', '1', '2'].map((m, i) => <Image key={i} source={MULTS[m]} style={{ width: size * .86, height: size * .9, opacity: .7 }} resizeMode="contain" />)}
                  </Animated.View>
                : <Image source={MULTS[mult]} style={{ width: size * .9, height: size }} resizeMode="contain" accessibilityLabel={`${mult} times`} />}
            </View>
          </View>
          {count !== null && <View pointerEvents="none" style={n.countWrap}><Text style={[n.count, { fontSize: size * .42 }]}>{cash(count)}</Text></View>}
        </LinearGradient>
      </MarqueeFrame>;
    }}
  </GameShell>;
}

const n = StyleSheet.create({
  cabinet: { padding: 12, borderRadius: 10 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  reel: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', borderWidth: 5, borderColor: '#2ab45a' },
  mult: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#000', borderWidth: 5, borderColor: '#d8b44a' },
  spinning: { borderColor: '#6affd8', shadowColor: '#6affd8', shadowOpacity: 1, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 8 },
  lit: { borderColor: '#ffd84a', shadowColor: '#ffd84a', shadowOpacity: 1, shadowRadius: 18, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
  blank: { transform: [{ rotate: '45deg' }], borderWidth: 2, borderColor: '#2ab45a66' },
  countWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8 },
  count: { color: c.gold, fontWeight: '900', fontStyle: 'italic', textShadowColor: '#5a3a00', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
});
