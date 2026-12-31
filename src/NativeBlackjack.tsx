import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import { Balance, Game, request } from './api';
import { BetBar } from './BetBar';
import { GameShell, PayRow, Rules } from './GameShell';
import { s } from './styles';
import { Tap } from './Tap';
import { sound } from './sound';

/**
 * Velvet 21 in the app: blackjack on six decks, 3 to 2. Every card comes from the server (/api/blackjack): DEAL starts
 * a hand, HIT / STAND / DOUBLE / SPLIT act on it, and the dealer's second card stays face down until the dealer's turn.
 * Each action carries the step it was taken at, so a double tap is applied once. A hand left open (the app closed or
 * the connection dropped) is picked up again when the game opens, and nothing is resent blindly.
 */
export const supportsBlackjack = (game: Game) => game.engine?.layout === 'BLACKJACK';

type Action = 'HIT' | 'STAND' | 'DOUBLE' | 'SPLIT';
type HandView = { cards: string[]; total: number; soft: boolean; stake: number; doubled: boolean; split: boolean; done: boolean; result: string | null; payout: number | null };
type Recent = { id: string; result: 'BLACKJACK' | 'WIN' | 'PUSH' | 'LOSE' | 'BUST'; totals: number[]; dealerTotal: number; multiplier: number; stake: number; payout: number };
type View21 = { id: string; status: 'PLAYING' | 'SETTLED'; dealer: string[]; holeHidden: boolean; dealerTotal: number; hands: HandView[]; active: number;
  actions: Action[]; seq: number; stake: number; payout: number | null; balance: number | null; currency: string | null };

const cash = (value: number) => `$${value.toFixed(2)}`;
const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME: Record<string, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const RANK: Record<string, string> = { T: '10' };
const RESULT: Record<string, string> = { BLACKJACK: 'BLACKJACK!', WIN: 'WIN', PUSH: 'PUSH', LOSE: 'LOSE', BUST: 'BUST' };
const ACTIONS: { action: Action; colors: [string, string]; dark?: boolean }[] = [
  { action: 'HIT', colors: ['#5ee08a', '#1a9a4a'] }, { action: 'STAND', colors: ['#ff7a7a', '#c41c2c'] },
  { action: 'DOUBLE', colors: ['#ffe58a', '#d89a1a'], dark: true }, { action: 'SPLIT', colors: ['#8ac8ff', '#2a6ad8'] }];
const totalLabel = (hand: { total: number; soft: boolean; done?: boolean }) => hand.soft && hand.total < 21 && !hand.done ? `${hand.total - 10}/${hand.total}` : String(hand.total);
const totalOf = (cards: string[]) => {
  let sum = 0, ace = false;
  for (const card of cards) { const r = 'A23456789TJQK'.indexOf(card[0]), v = r === 0 ? 1 : Math.min(r + 1, 10); sum += v; ace = ace || v === 1; }
  return ace && sum + 10 <= 21 ? sum + 10 : sum;
};

/** A card that slides out of the shoe (top right) when it first shows, or turns over when {@code flip}. */
function Card({ card, width, delay, reduced, flip }: { card: string | null; width: number; delay: number; reduced: boolean; flip?: boolean }) {
  const arrive = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.timing(arrive, { toValue: 1, duration: flip ? 380 : 360, delay, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }).start();
  }, []);
  const height = width * 1.4, radius = width * .09;
  const motion = flip
    ? { transform: [{ scaleX: arrive }] }
    : { opacity: arrive, transform: [
        { translateX: arrive.interpolate({ inputRange: [0, 1], outputRange: [width * 4, 0] }) },
        { translateY: arrive.interpolate({ inputRange: [0, 1], outputRange: [-width * 2.4, 0] }) },
        { rotate: arrive.interpolate({ inputRange: [0, 1], outputRange: ['-28deg', '0deg'] }) }] };
  if (!card) return <Animated.View accessibilityLabel="Face-down card" style={[{ width, height, borderRadius: radius }, b.back, motion]}>
    <View style={[b.lattice, { borderRadius: radius * .6 }]} /><Text style={[b.backText, { fontSize: width * .3 }]}>21</Text>
  </Animated.View>;
  const rank = RANK[card[0]] ?? card[0], suit = SUIT[card[1]], red = card[1] === 'H' || card[1] === 'D', face = 'JQK'.includes(card[0]);
  const ink = red ? '#c4142c' : '#1c1c24', corner = { color: ink, fontSize: width * .2, lineHeight: width * .21 };
  return <Animated.View accessibilityLabel={`${rank} of ${SUIT_NAME[card[1]]}`} style={[{ width, height, borderRadius: radius }, b.card, motion]}>
    <Text style={[b.corner, corner, { top: width * .05, left: width * .07 }]}>{rank}{'\n'}{suit}</Text>
    {face ? <LinearGradient colors={['#ffe9a8', '#f3c94a', '#c8901a']} style={[b.face, { width: width * .6, height: width * .8, borderColor: ink }]}>
        <Text style={{ color: ink, fontSize: width * .44, fontWeight: '900' }}>{rank}</Text></LinearGradient>
      : <Text style={{ color: ink, fontSize: width * .5 }}>{suit}</Text>}
    <Text style={[b.corner, corner, { bottom: width * .05, right: width * .07, transform: [{ rotate: '180deg' }] }]}>{rank}{'\n'}{suit}</Text>
  </Animated.View>;
}

export function NativeBlackjack({ game, token, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [hand, setHand] = useState<View21 | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reduced, setReduced] = useState(false);
  const [banner, setBanner] = useState<{ text: string; gold: boolean } | null>(null);
  /** Bumped for every new deal, so the cards of a new hand mount (and slide in) afresh. */
  const [round, setRound] = useState(0);
  const [recent, setRecent] = useState<Recent[]>([]);
  const alive = useRef(true), lock = useRef(false), bannerId = useRef(0);
  const slam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    // A hand left open is picked up where it stopped; until then no new deal can be sent.
    request<View21 | null>('/api/blackjack/current', token)
      .then(open => { if (alive.current && open) { setHand(open); setRound(r => r + 1); } })
      .catch(() => { if (alive.current) setError('Cannot check for an open hand. Reopen the game to try again.'); })
      .finally(() => { if (alive.current) setReady(true); });
    loadRecent();
    return () => { alive.current = false; };
  }, [token]);

  const playing = hand?.status === 'PLAYING';
  function loadRecent() { request<Recent[]>('/api/blackjack/recent', token).then(items => { if (alive.current) setRecent(items); }).catch(() => {}); }
  const cardsOf = (view: View21 | null) => view ? view.dealer.length + view.hands.reduce((n, h) => n + h.cards.length, 0) : 0;

  async function settled(next: View21) {
    const paid = next.payout ?? 0, results = next.hands.map(h => h.result), id = ++bannerId.current;
    const blackjack = results.includes('BLACKJACK');
    const text = blackjack ? 'BLACKJACK!' : paid > next.stake ? `${cash(paid)} WON` : paid === next.stake && paid > 0 ? (results.length === 1 ? 'PUSH' : `${cash(paid)} BACK`)
      : results.every(r => r === 'BUST') ? 'BUST' : 'DEALER WINS';
    setBanner({ text, gold: paid > next.stake }); slam.setValue(0);
    Animated.spring(slam, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    sound.result(next.stake > 0 ? paid / next.stake : 0);
    onSettled();
    loadRecent();
    await new Promise(resolve => setTimeout(resolve, reduced ? 300 : 1700));
    if (alive.current && bannerId.current === id) setBanner(null);
  }

  async function run(step: () => Promise<View21>, fresh = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const next = await step();
      if (!alive.current) return;
      if (fresh) setRound(r => r + 1);
      // A flick for every card that came out of the shoe, one after another as they slide in.
      const dealt = Math.max(1, cardsOf(next) - (fresh ? 0 : cardsOf(hand)));
      if (next.status !== 'SETTLED' || reduced) for (let i = 0; i < dealt; i++) setTimeout(() => { if (alive.current) sound.play('card'); }, i * 280);
      // The hand is over on the server, but it is played out here first: your card, the dealer's hole card, then each card
      // the dealer draws. Results, WIN and the balance wait for the last one, so nothing is given away.
      if (next.status === 'SETTLED' && !reduced) {
        const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms)), before = fresh ? null : hand;
        const open: View21 = { ...next, status: 'PLAYING', active: -1, actions: [], hands: next.hands.map(h => ({ ...h, result: null, payout: null })) };
        if (!before || next.hands.some((h, i) => h.cards.length > (before.hands[i]?.cards.length ?? 0))) {
          setHand({ ...open, dealer: next.dealer.slice(0, 1), dealerTotal: totalOf(next.dealer.slice(0, 1)), holeHidden: true });
          sound.play('card'); await pause(before ? 650 : 1250);
        }
        for (let n = 2; n <= next.dealer.length && alive.current; n++) {
          setHand({ ...open, dealer: next.dealer.slice(0, n), dealerTotal: totalOf(next.dealer.slice(0, n)), holeHidden: false });
          sound.play('card'); await pause(620);
        }
        if (!alive.current) return;
      }
      setHand(next);
      if (next.balance != null) setWallet(w => ({ ...(w ?? { currency: next.currency ?? 'USD' }), balance: next.balance!, currency: next.currency ?? w?.currency ?? 'USD' }));
      if (next.status === 'SETTLED') void settled(next);
    } catch (cause) {
      if (!alive.current) return;
      setError(cause instanceof Error ? cause.message : 'Connection interrupted');
      // Where the hand really is: the server's word, not the screen's.
      try { const now = hand ? await request<View21>(`/api/blackjack/${hand.id}`, token) : await request<View21 | null>('/api/blackjack/current', token); if (alive.current && now) setHand(now); } catch { /* keep the table */ }
      try { const b = await request<Balance>('/api/wallet', token); if (alive.current) setWallet(b); } catch { /* keep the last balance */ }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function deal() {
    if (!ready || playing) return;
    if (wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    bannerId.current++; setBanner(null); sound.play('spin');
    void run(() => request<View21>('/api/blackjack', token, { requestId: randomUUID(), stake }), true);
  }
  function act(action: Action) {
    if (!hand) return;
    const extra = action === 'DOUBLE' || action === 'SPLIT' ? hand.hands[hand.active]?.stake ?? 0 : 0;
    if (wallet && extra > wallet.balance) { setError(`Insufficient balance to ${action.toLowerCase()}.`); return; }
    void run(() => request<View21>(`/api/blackjack/${hand.id}/action`, token, { action, seq: hand.seq }));
  }

  const status = playing && hand!.active < 0 ? (hand!.holeHidden ? 'GOOD LUCK!' : `DEALER HAS ${hand!.dealerTotal}`) : playing
    ? hand!.hands.length > 1 ? `HAND ${hand!.active + 1} OF ${hand!.hands.length} · ${totalLabel(hand!.hands[hand!.active])}` : `YOUR ${totalLabel(hand!.hands[0])} · DEALER SHOWS ${hand!.dealerTotal}`
    : hand ? 'SET YOUR BET AND DEAL AGAIN' : 'SET YOUR BET AND PRESS DEAL';
  const dealer: (string | null)[] = hand ? (hand.holeHidden ? [hand.dealer[0], null] : hand.dealer) : [];

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : undefined}
    bet={<BetBar inline label="BET" value={stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || playing} />}
    win={cash(hand?.status === 'SETTLED' ? hand.payout ?? 0 : 0)}
    spin={{ busy, label: 'DEAL', accessibilityLabel: 'Deal', onPress: deal, disabled: busy || !ready || playing }}
    controls={playing ? <View style={b.actions}>{ACTIONS.map(({ action, colors, dark }) => {
      const allowed = !busy && hand!.actions.includes(action);
      return <Tap key={action} haptic="select" accessibilityLabel={action} disabled={!allowed} onPress={() => act(action)} style={[b.actWrap, !allowed && { opacity: .4 }]}>
        <LinearGradient colors={colors} style={b.act}><Text style={[b.actText, dark && { color: '#2a1600' }]}>{action}</Text></LinearGradient></Tap>;
    })}</View> : undefined}
    overlay={banner && <Animated.View pointerEvents="none" style={[b.banner, banner.gold && b.bannerGold, { opacity: slam, transform: [{ scale: slam.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) }] }]}>
      <Text style={[b.bannerText, banner.gold && { color: '#2a1600' }]}>{banner.text}</Text></Animated.View>}
    info={<>
      {game.engine?.paytable.map(line => <PayRow key={line.label} label={line.label} pays={cash(line.multiplier * stake)} />)}
      <Text style={s.small}>Paid back on a {cash(stake)} bet, your bet included.</Text>
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      // Two rows of cards (dealer, then the player's hands) and the felt's line between them.
      const hands = hand?.hands.length ?? 1;
      const strip = recent.length > 0 ? 30 : 0, fit = Math.max(0, Math.floor((stage.width - 40) / 56));
      const width = Math.max(34, Math.min(150, (stage.height - 64 - strip) / 2 / 1.4 - 6, stage.width / (hands > 1 ? 7.5 : 5)));
      const overlap = -width * .42;
      return <LinearGradient colors={['#2f9a63', '#13643c', '#073a22']} style={[b.felt, { width: stage.width - 8, height: stage.height - 6 }]}>
        <View style={b.row} accessibilityLabel="Dealer's hand">
          <View style={b.cards}>{dealer.map((card, i) => <View key={`${round}-d${i}-${card ?? 'back'}`} style={i ? { marginLeft: overlap } : undefined}>
            <Card card={card} width={width} reduced={reduced} flip={i === 1 && !!card}
              delay={hand?.seq === 0 && hand.holeHidden ? i * 300 + 150 : 0} /></View>)}</View>
          {hand && <Text style={b.total}>{hand.holeHidden ? hand.dealerTotal : totalOf(hand.dealer)}</Text>}
        </View>
        <Text style={b.arc} numberOfLines={1} adjustsFontSizeToFit>BLACKJACK PAYS 3 TO 2 · DEALER STANDS ON ALL 17s</Text>
        <View style={[b.row, { gap: hands > 1 ? 18 : 0 }]} accessibilityLabel="Your hands">
          {!hand && <View style={[b.spot, { width: width * 1.2, height: width * 1.2, borderRadius: width * .6 }]}><Text style={b.spotText}>{cash(stake)}</Text></View>}
          {hand?.hands.map((h, i) => {
            const current = playing && hand.active === i, lost = !!h.result && !['WIN', 'BLACKJACK', 'PUSH'].includes(h.result);
            return <View key={`${round}-h${i}`} style={[b.hand, current && b.handCurrent]}>
              <View style={[b.cards, lost && { opacity: .6 }]}>{h.cards.map((card, j) => <View key={`${j}-${card}`} style={j ? { marginLeft: overlap } : undefined}>
                <Card card={card} width={width} reduced={reduced} delay={hand.seq === 0 && j < 2 ? j * 300 : 0} /></View>)}</View>
              <View style={b.under}><Text style={b.total}>{totalLabel(h)}</Text><Text style={b.chip}>{h.doubled ? 'DOUBLED ' : ''}{cash(h.stake)}</Text></View>
              {h.result && <Text style={[b.result, (h.result === 'WIN' || h.result === 'BLACKJACK') && b.resultWin]}>{RESULT[h.result]}{h.payout ? ` · ${cash(h.payout)}` : ''}</Text>}
            </View>;
          })}
        </View>
        {strip > 0 && <View style={b.recent} accessibilityLabel="Your last hands, newest first">
          {recent.slice(0, fit).map((r, i) => {
            const lost = r.result === 'LOSE' || r.result === 'BUST';
            return <View key={r.id} style={[b.recentChip, r.result === 'BLACKJACK' && b.recentBj, lost && b.recentLost, i === 0 && b.recentNewest]}
              accessibilityLabel={`${r.result.toLowerCase()}, ${r.totals.join(' and ')} against ${r.dealerTotal}`}>
              <Text style={[b.recentText, r.result === 'BLACKJACK' && { color: '#2a1600' }, lost && { color: '#ff9aa8' }]} numberOfLines={1}>
                {r.result === 'BLACKJACK' ? 'BJ' : r.result === 'PUSH' ? 'PUSH' : r.payout > 0 ? `${r.multiplier.toFixed(2)}×` : r.result}</Text></View>;
          })}
        </View>}
      </LinearGradient>;
    }}
  </GameShell>;
}

const b = StyleSheet.create({
  felt: { alignSelf: 'center', alignItems: 'center', justifyContent: 'space-around', borderRadius: 22, borderWidth: 4, borderColor: '#b8892a', paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  cards: { flexDirection: 'row', alignItems: 'flex-end' },
  card: { backgroundColor: '#fbf8f0', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: .45, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  corner: { position: 'absolute', fontWeight: '800', textAlign: 'center' },
  face: { alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 2 },
  back: { backgroundColor: '#5a1446', borderWidth: 3, borderColor: '#f4efe4', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  lattice: { position: 'absolute', top: 6, left: 6, right: 6, bottom: 6, borderWidth: 1, borderColor: '#ffe08a88', backgroundColor: '#7a2a62' },
  backText: { color: '#ffe08a', fontWeight: '900' },
  arc: { color: '#ffe08acc', fontWeight: '800', fontSize: 11, letterSpacing: 1.5, paddingHorizontal: 12, paddingVertical: 3, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#ffe08a55' },
  hand: { alignItems: 'center', gap: 4, padding: 5, borderRadius: 14, borderWidth: 2, borderColor: 'transparent' },
  handCurrent: { borderColor: '#ffe08a', backgroundColor: '#ffe08a18' },
  under: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  total: { color: '#fff', fontWeight: '900', fontSize: 14, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, borderWidth: 2, borderColor: '#ffe08a', backgroundColor: '#06150ccc', overflow: 'hidden' },
  chip: { color: '#fff', fontWeight: '900', fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 2, borderStyle: 'dashed', borderColor: '#fff', backgroundColor: '#c4142c', overflow: 'hidden' },
  result: { position: 'absolute', top: '30%', alignSelf: 'center', color: '#ddd', fontWeight: '900', fontSize: 15, letterSpacing: 1.5, paddingHorizontal: 10, paddingVertical: 3,
    borderRadius: 8, borderWidth: 2, borderColor: '#888', backgroundColor: '#0a0a14dd', overflow: 'hidden', transform: [{ rotate: '-6deg' }] },
  resultWin: { color: '#ffe08a', borderColor: '#ffe08a' },
  recent: { flexDirection: 'row', gap: 4, overflow: 'hidden' },
  recentChip: { minWidth: 50, height: 24, paddingHorizontal: 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#06140c', borderWidth: 1, borderColor: '#ffe08a66' },
  recentBj: { backgroundColor: '#f0b52a', borderColor: '#fff3b0' },
  recentLost: { borderColor: '#ff7a8a77', backgroundColor: '#2a0812' },
  recentNewest: { borderWidth: 2, borderColor: '#ffe08a' },
  recentText: { color: '#ffe08a', fontWeight: '800', fontSize: 11 },
  spot: { alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#ffe08a77', backgroundColor: '#ffffff0a' },
  spotText: { color: '#ffe08a', fontWeight: '900' },
  actions: { flex: 1, flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  actWrap: { flex: 1, maxWidth: 140 },
  act: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: '#ffffff66' },
  actText: { color: '#fff', fontWeight: '900', fontSize: 15, letterSpacing: 1 },
  banner: { position: 'absolute', alignSelf: 'center', top: '38%', paddingHorizontal: 28, paddingVertical: 10, borderRadius: 18, borderWidth: 3, borderColor: '#8fe0b0', backgroundColor: '#04120aee' },
  bannerGold: { backgroundColor: '#f0b52a', borderColor: '#fff3b0' },
  bannerText: { color: '#fff', fontWeight: '900', fontSize: 34, letterSpacing: 2 },
});
