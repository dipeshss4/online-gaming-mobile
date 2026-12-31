import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, PanResponder, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { randomUUID } from 'expo-crypto';
import { ApiError, Balance, Game, PlayResult, request } from './api';
import { clearPending, PendingBet, readPending, savePending } from './pendingBet';
import { s } from './styles';
import { BetBar } from './BetBar';
import { c, feel } from './theme';
import { Win, WinCelebration } from './WinCelebration';
import { BigWin } from './fx/BigWin';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';

/**
 * The scratch tickets in the app: Triple Match (nine prize spots and a Tripler box) and Lotería (a 4x4 tabla and ten
 * called cards). Buying a ticket is one bet, settled by the server at once; the ticket arrives covered in silver and
 * the player rubs the spots off with a finger (any spot the finger passes over clears) or reveals it all.
 */
export const supportsScratch = (game: Game) => ['SCRATCH_MATCH3', 'SCRATCH_LOTERIA'].includes(game.engine?.layout ?? '');
/** The cards and charms: our own drawings (scripts/draw-loteria.mjs). */
const ART: Record<string, number> = {
  EL_GALLO: require('../assets/scratch/EL_GALLO.png'),
  LA_DAMA: require('../assets/scratch/LA_DAMA.png'),
  EL_SOL: require('../assets/scratch/EL_SOL.png'),
  LA_LUNA: require('../assets/scratch/LA_LUNA.png'),
  LA_ESTRELLA: require('../assets/scratch/LA_ESTRELLA.png'),
  EL_CORAZON: require('../assets/scratch/EL_CORAZON.png'),
  LA_SIRENA: require('../assets/scratch/LA_SIRENA.png'),
  LA_ROSA: require('../assets/scratch/LA_ROSA.png'),
  EL_PESCADO: require('../assets/scratch/EL_PESCADO.png'),
  LA_SANDIA: require('../assets/scratch/LA_SANDIA.png'),
  EL_ARBOL: require('../assets/scratch/EL_ARBOL.png'),
  LA_CORONA: require('../assets/scratch/LA_CORONA.png'),
  EL_BARRIL: require('../assets/scratch/EL_BARRIL.png'),
  LA_MANO: require('../assets/scratch/LA_MANO.png'),
  EL_VALIENTE: require('../assets/scratch/EL_VALIENTE.png'),
  EL_GORRITO: require('../assets/scratch/EL_GORRITO.png'),
  LA_CALAVERA: require('../assets/scratch/LA_CALAVERA.png'),
  EL_ALACRAN: require('../assets/scratch/EL_ALACRAN.png'),
  LA_BANDERA: require('../assets/scratch/LA_BANDERA.png'),
  EL_MUSICO: require('../assets/scratch/EL_MUSICO.png'),
  LA_ARANA: require('../assets/scratch/LA_ARANA.png'),
  EL_PARAGUAS: require('../assets/scratch/EL_PARAGUAS.png'),
  EL_NOPAL: require('../assets/scratch/EL_NOPAL.png'),
  LA_CAMPANA: require('../assets/scratch/LA_CAMPANA.png'),
  STAR: require('../assets/scratch/STAR.png'),
  CLOVER: require('../assets/scratch/CLOVER.png'),
  HORSESHOE: require('../assets/scratch/HORSESHOE.png'),
  DIAMOND: require('../assets/scratch/DIAMOND.png'),
};
const NAMES: Record<string, string> = {
  EL_GALLO: 'El Gallo', LA_DAMA: 'La Dama', EL_SOL: 'El Sol', LA_LUNA: 'La Luna', LA_ESTRELLA: 'La Estrella', EL_CORAZON: 'El Corazón', LA_SIRENA: 'La Sirena', LA_ROSA: 'La Rosa', EL_PESCADO: 'El Pescado', LA_SANDIA: 'La Sandía', EL_ARBOL: 'El Árbol', LA_CORONA: 'La Corona', EL_BARRIL: 'El Barril', LA_MANO: 'La Mano', EL_VALIENTE: 'El Valiente', EL_GORRITO: 'El Gorrito', LA_CALAVERA: 'La Calavera', EL_ALACRAN: 'El Alacrán', LA_BANDERA: 'La Bandera', EL_MUSICO: 'El Músico', LA_ARANA: 'La Araña', EL_PARAGUAS: 'El Paraguas', EL_NOPAL: 'El Nopal', LA_CAMPANA: 'La Campana',
};
const CHARMS = ['STAR', 'CLOVER', 'DIAMOND', 'HORSESHOE'], CORNERS = [0, 3, 12, 15];
const LINES = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], [0, 5, 10, 15], [3, 6, 9, 12]];
const cash = (n: number) => n.toFixed(2);
/** The best pattern a tabla's marks make, as LoteriaScratchEngine.best reads it: its name, pay and cells. */
function bestPattern(marked: Set<number>): { name: string; pays: number; cells: number[] } | null {
  const done = LINES.map((line, i) => ({ line, i })).filter(({ line }) => line.every(cell => marked.has(cell))), cells = [...new Set(done.flatMap(d => d.line))];
  if (done.some(d => d.i === 8) && done.some(d => d.i === 9)) return { name: 'BIG X', pays: 100, cells };
  if (done.length >= 2) return { name: 'TWO LINES', pays: 25, cells };
  if (done.length) return done[0].i >= 8 ? { name: 'DIAGONAL', pays: 10, cells } : { name: 'LINE', pays: 4, cells };
  return CORNERS.every(cell => marked.has(cell)) ? { name: 'CORNERS', pays: 2, cells: CORNERS } : null;
}
const PATTERNS = [['CORNERS', 2], ['LINE', 4], ['DIAGONAL', 10], ['TWO LINES', 25], ['BIG X', 100]] as const;

/** A spot under silver coating; it fades away when {@code revealed} turns true. */
function Spot({ revealed, width, height, lit, children }: { revealed: boolean; width: number; height: number; lit?: boolean; children: React.ReactNode }) {
  const coat = useRef(new Animated.Value(revealed ? 0 : 1)).current;
  useEffect(() => { Animated.timing(coat, { toValue: revealed ? 0 : 1, duration: revealed ? 260 : 0, useNativeDriver: true }).start(); }, [revealed]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={[n.spot, { width, height }, lit && n.lit]}>
    <View style={n.under}>{children}</View>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: coat }]}>
      <LinearGradient colors={['#e2e6ee', '#9aa1b2', '#f2f4f8', '#8a91a3']} locations={[0, .45, .55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* A narrow card has no room for the whole word at a size that can be read. */}
      <Text numberOfLines={1} style={[n.coatText, { fontSize: Math.max(11, Math.min(height * .14, width * .15)) }]}>{width < 72 ? 'RUB' : 'SCRATCH'}</Text>
    </Animated.View>
  </View>;
}

function LoteriaCard({ card, width, height, marked, called }: { card: string; width: number; height: number; marked?: boolean; called?: boolean }) {
  // A small card shows its picture alone; its name would be too small to read.
  const name = NAMES[card] ?? card, named = width >= 70;
  return <View style={[n.card, { width, height }, called && { borderColor: '#0b6b3a' }]}>
    <Image source={ART[card]} style={{ position: 'absolute', top: 0, left: 0, width: width - 4, height: height - (named ? 20 : 4) }} resizeMode="cover" accessibilityLabel={name} />
    {named && <Text style={[n.cardName, { fontSize: Math.max(11, width * .12) }]} numberOfLines={1} adjustsFontSizeToFit>{name}</Text>}
    {marked && <View style={[n.bean, { width: width * .44, height: width * .44, borderRadius: width, top: height * .22 }]} />}
  </View>;
}

export function NativeScratch({ game, token, userId, initialBalance, onClose, onSettled }: { game: Game; token: string; userId: string; initialBalance: Balance | null; onClose: () => void; onSettled: () => void }) {
  const loteria = game.engine?.layout === 'SCRATCH_LOTERIA';
  const [stake, setStake] = useState(game.minStake), [wallet, setWallet] = useState(initialBalance);
  const [pending, setPending] = useState<PendingBet | null>(null), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [ticket, setTicket] = useState<PlayResult | null>(null), [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [win, setWin] = useState<Win | null>(null);
  const alive = useRef(true), lock = useRef(false), settled = useRef<PlayResult | null>(null);
  // Where each spot is on screen (page coordinates), so a finger dragged across the ticket clears what it touches.
  const frames = useRef<Map<number, { x: number; y: number; w: number; h: number }>>(new Map());
  const refs = useRef<Map<number, View | null>>(new Map());
  useEffect(() => {
    alive.current = true;
    readPending(userId).then(value => { if (alive.current) { setPending(value); setReady(true); } }).catch(() => setError('Cannot read saved bet. Play is locked to prevent duplicate bets.'));
    return () => { alive.current = false; };
  }, [userId]);
  const all = !!ticket && revealed.size >= 10;

  // The win and the balance land once the ticket is fully scratched.
  useEffect(() => {
    if (!all || !settled.current) return;
    const data = settled.current; settled.current = null;
    setWallet(current => current ? { ...current, balance: data.balance, currency: data.currency } : current);
    feel(data.payout > 0 ? 'win' : 'tap'); sound.result(data.payout > 0 ? data.multiplier : 0);
    if (data.payout > 0) setWin({ payout: data.payout, stake: data.stake, multiplier: data.multiplier, currency: data.currency, id: data.betId });
    onSettled();
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps

  const reveal = (i: number) => setRevealed(previous => previous.has(i) ? previous : (sound.play('tap'), new Set(previous).add(i)));
  const measureAll = () => refs.current.forEach((view, i) => view?.measure((_x, _y, w, h, px, py) => frames.current.set(i, { x: px, y: py, w, h })));
  const touch = (x: number, y: number) => frames.current.forEach((f, i) => { if (x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) reveal(i); });
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: event => { measureAll(); touch(event.nativeEvent.pageX, event.nativeEvent.pageY); },
    onPanResponderMove: event => touch(event.nativeEvent.pageX, event.nativeEvent.pageY),
  })).current;

  async function buy() {
    if (lock.current || !ready || (pending && pending.gameCode !== game.code)) return;
    if (!pending && wallet && stake > wallet.balance) { setError('Insufficient available balance.'); return; }
    lock.current = true; setBusy(true); setError(''); setWin(null);
    let submitted = false;
    try {
      const bet = pending || { gameCode: game.code, requestId: randomUUID(), stake };
      await savePending(userId, bet); setPending(bet); submitted = true;
      sound.play('chime');
      const data = await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`, token, { requestId: bet.requestId, stake: bet.stake });
      if (data.requestId !== bet.requestId || data.gameCode !== game.code || data.symbols.length !== (loteria ? 26 : 10)) throw new Error('Unexpected result. Keep this request for reconciliation.');
      await clearPending(userId); setPending(null);
      if (!alive.current) return;
      opening.current = 0; settled.current = data; setTicket(data); setRevealed(new Set());
    } catch (e) {
      if (!alive.current) return;
      if (!pending && e instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(e.status)) await clearPending(userId).then(() => setPending(null)).catch(() => {});
      feel('warn'); setError(`${e instanceof Error ? e.message : 'Unable to play'}${submitted ? ' If a bet is pending, use Recover with the same request ID.' : ''}`);
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }

  const symbols = ticket?.symbols ?? [];
  // Triple Match: the amounts open so far. Three alike light at once; two alike say what one more would pay.
  const openPrizes = symbols.slice(0, 9).filter((_, i) => revealed.has(i)), countOf = (p: string) => openPrizes.filter(x => x === p).length;
  const amounts = [...new Set(openPrizes)].sort((x, y) => Number(y.slice(1)) - Number(x.slice(1)));
  const matched = loteria ? undefined : amounts.find(p => countOf(p) >= 3), pair = loteria ? undefined : amounts.find(p => countOf(p) === 2);
  const tripled = revealed.has(9) && symbols[9] === 'X3', prize = (code: string) => cash(Number(code.slice(1)) * (ticket?.stake ?? stake));
  const tabla = symbols.slice(0, 16), calls = symbols.slice(16);
  const calledNow = new Set(calls.filter((_, i) => revealed.has(i)));
  const marked = new Set(tabla.map((card, i) => calledNow.has(card) ? i : -1).filter(i => i >= 0));
  const pattern = loteria && ticket ? bestPattern(marked) : null, lit = new Set(pattern?.cells ?? []);
  const status = !ticket ? 'BUY A TICKET TO PLAY' : all ? (ticket.payout > 0 ? `${pattern ? `${pattern.name} · ` : tripled ? 'TRIPLED · ' : ''}YOU WON ${cash(ticket.payout)}!` : 'NOT A WINNER · TRY AGAIN')
    : pattern ? `${pattern.name} · ${cash(pattern.pays * ticket.stake)}` : matched ? `THREE ${prize(matched)}${tripled ? ' × 3' : ''}` : pair && openPrizes.length < 9 ? `ONE MORE ${prize(pair)} WINS IT`
    : loteria && revealed.size ? `${marked.size} ON YOUR TABLA` : 'RUB THE SILVER TO SCRATCH';
  const opening = useRef(0);
  /** Opens what is left one spot after another; a second press opens it all at once. */
  async function revealAll() {
    const open = () => setRevealed(new Set(Array.from({ length: 10 }, (_, i) => i)));
    if (opening.current) { opening.current = 0; open(); return; }
    const mine = opening.current = Date.now();
    for (let i = 0; i < 10; i++) {
      if (!alive.current || opening.current !== mine) return;
      if (!revealed.has(i)) { reveal(i); await new Promise(resolve => setTimeout(resolve, i === 8 ? 420 : 170)); }
    }
    opening.current = 0;
  }
  const setRef = (i: number) => (view: View | null) => { refs.current.set(i, view); };

  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      : pending && !busy ? `Pending: ${pending.gameCode} · ${cash(pending.stake)}. ${pending.gameCode !== game.code ? 'Open that game to recover the ticket.' : 'BUY resends this exact ticket, not a new one.'}` : undefined}
    bet={<BetBar inline label="TICKET PRICE" value={pending ? pending.stake : stake} onChange={setStake} min={game.minStake} max={game.maxStake} disabled={busy || !!pending || (!!ticket && !all)} />}
    win={cash(all && ticket ? ticket.payout : 0)}
    spin={ticket && !all
      ? { label: 'OPEN', accessibilityLabel: 'Reveal all', onPress: () => void revealAll() }
      : { busy, label: busy ? 'BUY' : pending ? 'RECOVER' : 'BUY', accessibilityLabel: pending ? 'Recover ticket' : 'Buy ticket', onPress: buy, disabled: busy || !ready || (!!pending && pending.gameCode !== game.code) }}
    overlay={<><WinCelebration win={win} /><BigWin win={win} /></>}
    info={<>
      {game.engine?.paytable?.map((line, i) => <PayRow key={i} label={line.label} pays={`${line.multiplier}×`} />)}
      {!loteria && <PayRow label="3X in the Tripler box" pays="×3" />}
      <Rules rules={game.engine?.rules} />
    </>}>
    {stage => {
      if (!loteria) {
        // Nine spots and the Tripler box, as big as the stage allows.
        const cell = Math.floor(Math.min((stage.height - 76) / 3, (stage.width * .6) / 3.5));
        return <LinearGradient colors={['#2a63e8', '#1a46bd']} style={n.ticket} {...pan.panHandlers}>
          <View style={n.art}><Text style={n.artSmall}>INSTANT</Text><Text style={[n.artTitle, { fontSize: cell * .42 }]}>TRIPLE</Text><Text style={[n.artTitle, n.artGold, { fontSize: cell * .42 }]}>MATCH</Text>
            <Text style={n.artNote}>Find a 3X to win{'\n'}TRIPLE the prize</Text><Text style={n.upTo}>WIN UP TO {cash(300 * (ticket?.stake ?? stake))}</Text></View>
          <View style={[n.grid, { width: cell * 1.15 * 3 + 6 * 2 + 16 + 6 }]}>{Array.from({ length: 9 }, (_, i) => <View key={i} ref={setRef(i)} collapsable={false}>
            <Spot revealed={!ticket || revealed.has(i)} width={cell * 1.15} height={cell} lit={!!matched && revealed.has(i) && symbols[i] === matched}>
              {ticket ? <Text style={[n.prize, { fontSize: cell * .26 }]}>{prize(symbols[i])}</Text> : <Image source={ART[CHARMS[i % 4]]} style={{ width: cell * .66, height: cell * .66 }} resizeMode="contain" />}</Spot></View>)}</View>
          <View style={{ alignItems: 'center', gap: 4 }}><Text style={n.boxLabel}>TRIPLER BOX</Text>
            <View ref={setRef(9)} collapsable={false}><Spot revealed={!ticket || revealed.has(9)} width={cell * 1.1} height={cell * 1.1} lit={!!matched && tripled}>
              <LinearGradient colors={['#ffb01f', '#ff7a1a']} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                {!ticket || symbols[9] === 'X3' ? <Text style={[n.x3, { fontSize: cell * .4 }]}>3X</Text> : <Image source={ART[symbols[9]]} style={{ width: cell * .7, height: cell * .7 }} resizeMode="contain" />}</LinearGradient></Spot></View>
            <Text style={n.boxNote}>Match 3 to win</Text></View>
        </LinearGradient>;
      }
      // Lotería: the tabla beside the ten called cards.
      const cardW = Math.floor(Math.min((stage.height - 102) / 4 / 1.3, stage.width * .3 / 4));
      const callW = Math.floor(Math.min((stage.height - 114) / 2 / 1.3, (stage.width - cardW * 4 - 80) / 5.4));
      return <LinearGradient colors={['#0b6b3a', '#06401f']} style={n.ticket} {...pan.panHandlers}>
        <View style={n.tabla}><Text style={n.loTitle}>¡LOTERÍA!</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: cardW * 4 + 12, gap: 4 }}>{Array.from({ length: 16 }, (_, i) => <View key={i}>
            {ticket ? <LoteriaCard card={tabla[i]} width={cardW} height={cardW * 1.3} marked={marked.has(i)} /> : <View style={[n.card, { width: cardW, height: cardW * 1.3 }]}><Image source={ART[Object.keys(NAMES)[(i * 7) % 24]]} style={{ width: cardW - 4, height: cardW * 1.3 - 4, opacity: .35 }} resizeMode="cover" /></View>}
            {/* Drawn over the card, so lighting it never moves the grid. */}
            {lit.has(i) && <View pointerEvents="none" style={n.litCard} />}</View>)}</View></View>
        <View style={{ gap: 6, alignItems: 'center' }}><Text style={n.callsLabel}>CALLED CARDS</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: callW * 5 + 24, gap: 6 }}>{Array.from({ length: 10 }, (_, i) => <View key={i} ref={setRef(i)} collapsable={false}>
            <Spot revealed={!ticket || revealed.has(i)} width={callW} height={callW * 1.3}>{ticket ? <LoteriaCard card={calls[i]} width={callW} height={callW * 1.3} called /> : <Text style={n.back}>¡L!</Text>}</Spot></View>)}</View>
          <View style={{ flexDirection: 'row', gap: 4 }}>{PATTERNS.map(([name, pays]) => { const on = pattern?.name === name; return <View key={name} style={[n.pay, on && n.payOn]}>
            <Text style={[n.payName, on && { color: '#3b1600' }]} numberOfLines={1}>{name}</Text><Text style={[n.payValue, on && { color: '#3b1600' }]} numberOfLines={1}>{cash(pays * (ticket?.stake ?? stake))}</Text></View>; })}</View></View>
      </LinearGradient>;
    }}
  </GameShell>;
}

const n = StyleSheet.create({
  ticket: { userSelect: 'none', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 12, borderRadius: 18, borderWidth: 3, borderColor: c.gold },
  art: { alignItems: 'flex-start', gap: 2, maxWidth: 170 },
  artSmall: { color: '#cfe6ff', fontSize: 11, fontWeight: '800', letterSpacing: 3 },
  artTitle: { color: '#fff', fontWeight: '900', fontStyle: 'italic', textShadowColor: '#b0105a', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 0 },
  artGold: { color: c.gold, textShadowColor: '#b06a0f' },
  artNote: { color: '#fff', fontWeight: '800', fontSize: 12 },
  upTo: { marginTop: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 2, borderColor: c.gold, color: '#ffe45c', fontWeight: '900', fontSize: 11, overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: 14, borderWidth: 3, borderColor: '#ffb01f', backgroundColor: '#0b2a7a' },
  spot: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff8e6', borderWidth: 2, borderColor: '#ffffff55' },
  under: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  coatText: { position: 'absolute', alignSelf: 'center', top: '42%', color: '#6a7184', fontWeight: '900' },
  lit: { borderColor: c.gold, borderWidth: 3, borderRadius: 10, shadowColor: c.gold, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  litCard: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 4, borderColor: '#ffb800', borderRadius: 4 },
  prize: { color: '#b0105a', fontWeight: '900' },
  boxLabel: { color: c.gold, fontWeight: '900', letterSpacing: 2, fontSize: 11 },
  boxNote: { color: '#fff', fontWeight: '800', fontSize: 11 },
  x3: { color: '#fff', fontWeight: '900', textShadowColor: '#b0105a', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 0 },
  tabla: { padding: 8, borderRadius: 12, backgroundColor: '#fff7e0', borderWidth: 3, borderColor: '#c0187a', alignItems: 'center', gap: 4 },
  loTitle: { color: '#c0187a', fontWeight: '900', fontStyle: 'italic', fontSize: 22, letterSpacing: 2 },
  card: { alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden', borderRadius: 4, borderWidth: 2, borderColor: '#e3462a', backgroundColor: '#fffdf5' },
  cardName: { color: '#2a1a0a', fontWeight: '900', textTransform: 'uppercase', paddingHorizontal: 2 },
  bean: { position: 'absolute', alignSelf: 'center', backgroundColor: '#a0400a', borderWidth: 2, borderColor: '#ffb08a', opacity: .92 },
  back: { color: '#c0187a', fontWeight: '900', fontStyle: 'italic', fontSize: 20, alignSelf: 'center', marginTop: '30%' },
  callsLabel: { color: '#ffe45c', fontWeight: '900', letterSpacing: 2, fontSize: 12 },
  pay: { minWidth: 56, paddingHorizontal: 4, paddingVertical: 3, borderRadius: 9, borderWidth: 1.5, borderColor: '#ffd23f55', backgroundColor: '#04301a', alignItems: 'center' },
  payOn: { backgroundColor: '#ffd23f', borderColor: '#ffffff' },
  payName: { color: '#d8ffe4', fontSize: 11, fontWeight: '800' }, payValue: { color: '#ffe45c', fontSize: 13, fontWeight: '900' },
});
