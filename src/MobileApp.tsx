import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { API_URL, ApiError, Auth, Balance, Game, Identity, Page, onRenewed, request, session, STORE_CODE, Transaction } from './api';
import { HistoryScreen } from './GameHistory';
import { s } from './styles';
import { NativeSlots, supportsNativeSlots } from './NativeSlots';
import { NativeRoulette } from './NativeRoulette';
import { NativeCrash } from './NativeCrash';
import { StripeDeposit } from './StripeDeposit';
import { PlayLimits } from './PlayLimits';
import { Withdraw } from './Withdraw';
import { FloorBoards, FloorTotals, useFloor } from './FloorNow';
import { AuthLook, Brand, Site, WebLobby } from './WebLook';
import { Tap } from './Tap';
import { Feel, c, grad } from './theme';
import { LinearGradient } from 'expo-linear-gradient';
import { LobbySkeleton } from './Skeleton';
import { sound, Scene } from './sound';
import { InboxButton, PromoPopup, SoundToggle } from './Popups';
import { SupportButton } from './Support';
import { NotificationSettings, PushPrompt } from './PushUI';
import { DailyWheelButton } from './DailyWheel';
import { VipChip } from './Vip';
import * as push from './notifications';
import { NativeFishTable, supportsFishTable } from './NativeFishTable';
import { GameLoading } from './GameLoading';
import { AppIntro } from './AppIntro';
import * as SplashScreen from 'expo-splash-screen';
import { NativeVideoSlot, supportsVideoSlot } from './NativeVideoSlot';
import { VaultLobby } from './VaultLobby';
import { NativeKeno, supportsKeno } from './NativeKeno';
import { NativeFireLink, supportsFireLink } from './NativeFireLink';
import { NativeLuxuryLife, supportsLuxuryLife } from './NativeLuxuryLife';
import { NativeCarnivalWheel, supportsCarnivalWheel } from './NativeCarnivalWheel';
import { NativeDynamiteVault, supportsDynamiteVault } from './NativeDynamiteVault';
import { NativeJadeFortune, supportsJadeFortune } from './NativeJadeFortune';
import { NativeCitrusCoast, supportsCitrusCoast } from './NativeCitrusCoast';
import { NativeJungleTitan, supportsJungleTitan } from './NativeJungleTitan';
import { NativeCheekyMonkey, supportsCheekyMonkey } from './NativeCheekyMonkey';
import { NativeBambooPanda, supportsBambooPanda } from './NativeBambooPanda';
import { NativeCrystalQuarry, supportsCrystalQuarry } from './NativeCrystalQuarry';
import { NativeBlackjack, supportsBlackjack } from './NativeBlackjack';
import { NativeCoinClimb, supportsCoinClimb } from './NativeCoinClimb';
import { NativeGemSweep, supportsGemSweep } from './NativeGemSweep';
import { NativePrismDrop, supportsPrismDrop } from './NativePrismDrop';
import { NativeSimpleDollar, supportsSimpleDollar } from './NativeSimpleDollar';
import { NativeBlazingHit, supportsBlazingHit } from './NativeBlazingHit';
import { NativeQuickHit, supportsQuickHit } from './NativeQuickHit';
import { NativeMoneyMonsoon, supportsMoneyMonsoon } from './NativeMoneyMonsoon';
import { NativeClassicThree, supportsClassicThree } from './NativeClassicThree';
import { NativeScratch, supportsScratch } from './NativeScratch';
import { NativeDevilHeart, supportsDevilHeart } from './NativeDevilHeart';

type Tab = 'Discover' | 'Wallet' | 'Activity' | 'Account';
/** The cashier's panes, in the order the web wallet uses them. */
type Cash = 'Deposit' | 'Withdraw' | 'Activity' | 'Limits';
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
function Button({ title, onPress, disabled = false, haptic }: { title: string; onPress: () => void; disabled?: boolean; haptic?: Feel }) {
  return <Tap haptic={haptic} disabled={disabled} onPress={onPress} style={s.button}><LinearGradient colors={grad.cta} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /><Text style={s.buttonText}>{title}</Text></Tap>;
}
function Field({ value, set, placeholder, secret = false }: { value: string; set: (v: string) => void; placeholder: string; secret?: boolean }) {
  return <TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor="#8893a7" value={value} onChangeText={set} secureTextEntry={secret} autoCapitalize="none" autoCorrect={false} keyboardType={placeholder === 'Email address' ? 'email-address' : 'default'} style={s.input} />;
}
const sceneOf = (game: Game): Scene => game.code === 'ASCENT_CRASH' || game.engineType === 'CRASH' ? 'crash' : game.engine?.layout === 'ROULETTE' ? 'roulette' : game.engine?.layout === 'FISH' ? 'fish' : 'slots';
// The system splash (the coin on the intro's dark stage) stays up until the intro has drawn its first frame, so
// there is no white flash between them.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// The app loads behind its intro (AppIntro), which plays once each time the app is opened and fades into it.
export default function App() {
  const [intro, setIntro] = useState(true);
  return <SafeAreaProvider><Main />{intro && <AppIntro onStart={() => void SplashScreen.hideAsync().catch(() => undefined)} onDone={() => setIntro(false)} />}</SafeAreaProvider>;
}
function Main() {
  const {width,height}=useWindowDimensions();
  const landscape=width>height;
  const [token, setToken] = useState<string | null>(null), [identity, setIdentity] = useState<Identity | null>(null);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [register, setRegister] = useState(false);
  const [tab, setTab] = useState<Tab>('Discover'), [games, setGames] = useState<Game[]>([]), [balance, setBalance] = useState<Balance | null>(null);
  const [cash, setCash] = useState<Cash>('Deposit');
  // One poll for the floor, shown in two places: the pulse above the games, the boards below them.
  const floor = useFloor(token || '');
  const [transactions, setTransactions] = useState<Transaction[]>([]), [loads, setLoads] = useState(0);
  const [search, setSearch] = useState(''), [selected, setSelected] = useState<Game | null>(null);
  const [currentPassword, setCurrentPassword] = useState(''), [newPassword, setNewPassword] = useState('');
  const generation = useRef(0);
  const [site, setSite] = useState<Site | null>(null);
  // The branded loading screen a game opens behind (GameLoading), shown each time a game is chosen.
  const [opening, setOpening] = useState<string | null>(null);
  const openGame = (game: Game) => { setOpening(game.code); setSelected(game); };
  const [siteError, setSiteError] = useState('');
  async function loadSite() { try { setSite(await request<Site>('/api/site')); setSiteError(''); } catch (e) { setSiteError(e instanceof ApiError && e.status === 404 && STORE_CODE ? 'This app’s store is not open right now. Please contact the store.' : e instanceof ApiError && [401,404].includes(e.status) ? 'The configured backend does not expose the public site configuration required by this mobile version. Deploy the compatible backend before signing in.' : 'Cannot load site branding. Please retry.'); } }
  // Sound follows the player around: the lobby's music, then each game's own.
  useEffect(() => { void sound.start(); }, []);
  useEffect(() => { sound.configureSite(site?.content.sound); }, [site]);
  useEffect(() => { sound.setScene(!token ? null : selected ? sceneOf(selected) : 'lobby', selected); }, [token, selected]);
  useEffect(() => { void loadSite(); const listener = AppState.addEventListener('change', state => { if (state === 'active') void loadSite(); }); return () => listener.remove(); }, []);
  async function clearSession() {
    generation.current++;
    setToken(null); setIdentity(null); setBalance(null); setGames([]); setTransactions([]); setSelected(null); setCurrentPassword(''); setNewPassword(''); setPassword(''); setTab('Discover');
    await session.clear();
  }
  // The session renews itself in api.ts; this keeps the token held here in step with it.
  useEffect(() => { onRenewed(next => setToken(next)); return () => onRenewed(null); }, []);
  useEffect(() => { session.read().then(async saved => {
    if (saved) { const me = await request<Identity>('/api/auth/me', saved); setIdentity(me); setToken(saved); }
  }).catch(async e => { if (e instanceof ApiError && e.status === 401) await session.clear(); setError(e.message); }).finally(() => setReady(true)); }, []);
  async function load() {
    if (!token) return;
    const version = ++generation.current;
    setBusy(true); setError('');
    try {
      const me = await request<Identity>('/api/auth/me', token);
      const data = await Promise.all([
        request<Game[]>('/api/games', token), request<Balance>('/api/wallet', token),
        request<Page<Transaction>>('/api/wallet/transactions?page=0&size=20', token),
      ]);
      if (version !== generation.current) return;
      setIdentity(me); setGames(data[0]); setBalance(data[1]); setTransactions(data[2].items); setLoads(n => n + 1);
    } catch (e) {
      if (version !== generation.current) return;
      if (e instanceof ApiError && e.status === 401) await clearSession();
      setError(e instanceof Error ? e.message : 'Unable to load account');
    } finally { setBusy(false); }
  }
  useEffect(() => { if (token) void load(); }, [token]);
  useEffect(() => { const listener = AppState.addEventListener('change', state => { if (state === 'active' && token) void load(); }); return () => listener.remove(); }, [token]);
  async function authenticate() {
    if (!email.trim() || password.length < 8) { setError('Enter your email and a password of at least 8 characters.'); return; }
    setBusy(true); setError('');
    try { const auth = await request<Auth>(`/api/auth/${register ? 'register' : 'login'}`, null, { email: email.trim(), password }); await session.save(auth.accessToken); setIdentity(auth); setToken(auth.accessToken); setPassword(''); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  /** Signs this phone out. The phone forgets the session even if the server cannot be reached, so Log out always works. */
  // Live notifications: keep this phone registered while signed in, and route a tapped one to where it points.
  useEffect(() => { if (token) void push.refresh(token); }, [token]);
  useEffect(() => push.onTap((destination, url) => {
    setSelected(null);
    if (destination === 'wallet') setTab('Wallet');
    else {
      setTab('Discover');
      if (destination === 'inbox') setTimeout(() => push.openInbox(), 400);
      if (destination === 'support') setTimeout(() => push.openSupport(push.supportTicketOf(url)), 400);
    }
  }), []);
  async function logout() {
    setBusy(true); setError('');
    // This phone stops getting the account's notifications before the session ends.
    if (token) await push.unregister(token);
    try { await request('/api/auth/logout', token, {}); } catch { /* the session still ends here; the server's expires on its own */ }
    finally { await clearSession(); setBusy(false); }
  }
  /** Signs out every device and browser on the account. Only reported as done once the server confirms it. */
  async function logoutEverywhere() {
    setBusy(true); setError('');
    try { if (token) await push.unregister(token); await request('/api/auth/logout-all', token, {}); await clearSession(); }
    catch (e) { if (e instanceof ApiError && e.status === 401) await clearSession(); else setError('Could not sign out your other devices. Check your connection and try again.'); }
    finally { setBusy(false); }
  }
  function confirm(title: string, message: string, action: string, run: () => Promise<void>) {
    if (Platform.OS === 'web') { if (window.confirm(`${title}\n${message}`)) void run(); }
    else Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: () => void run() }]);
  }
  const confirmLogout = () => confirm('Log out?', 'You will need your email and password to sign in again.', 'Log out', logout);
  const confirmLogoutEverywhere = () => confirm('Sign out all devices?', 'This signs you out on every phone and browser, including the website.', 'Sign out all', logoutEverywhere);
  async function changePassword() {
    if (newPassword.length < 12 || newPassword.length > 72) { setError('New password must be 12–72 characters.'); return; }
    setBusy(true); setError('');
    try { await request('/api/auth/password', token, { currentPassword, newPassword }); await clearSession(); setError('Password changed. Please sign in again.'); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (!site) return <SafeAreaView style={s.root}><View style={s.content}><Text style={s.muted}>{siteError || 'Loading…'}</Text>{!!siteError && <Button title="Retry" onPress={loadSite}/>}</View></SafeAreaView>;
  // A restored session is checked with the server before anything is shown. That pause used to be a bare
  // spinner; the app's own chrome plus the shape of the lobby makes it read as opening rather than stalling.
  if (!ready) return <SafeAreaView style={s.root}><StatusBar style="light" />
    <View style={[s.header,landscape&&{paddingVertical:7}]}><Brand site={site}/><ActivityIndicator color={c.gold} /></View>
    <View style={s.content}><LobbySkeleton landscape={landscape}/></View></SafeAreaView>;
  return <SafeAreaView style={s.root}><StatusBar style="light" /><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {!token ? <AuthLook site={site}>
      {/* Sideways there is little height: the fields' own hints stand in for their labels, so Sign In needs no scrolling. */}
      {!landscape && <Text style={s.kicker}>{site.content.signIn.formKicker}</Text>}
      <Text style={[s.title,{fontFamily:Platform.OS==='android'?'serif':'Georgia',fontSize:landscape?24:32}]}>{register ? site.content.signIn.registerTitle : site.content.signIn.loginTitle}</Text><Text style={s.muted}>{register ? site.content.signIn.registerSubtitle : site.content.signIn.loginSubtitle}</Text>
      {!landscape && <Text style={s.kicker}>EMAIL ADDRESS</Text>}<Field value={email} set={setEmail} placeholder="Email address" />{!landscape && <Text style={s.kicker}>PASSWORD</Text>}<Field value={password} set={setPassword} placeholder="Password" secret />
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {register&&!site.registrationEnabled&&<Text style={s.error}>{site.content.signIn.registrationClosed}</Text>}
      <Button title={busy ? 'Processing…' : register ? 'Create Account' : 'Sign In'} onPress={authenticate} disabled={busy||(register&&!site.registrationEnabled)} />
      <Tap haptic="select" disabled={busy} onPress={() => { setRegister(!register); setError(''); }} style={s.inlineButton}><Text style={s.link}>{register ? 'Already registered? Sign in' : 'New here? Create an account'}</Text></Tap>
    </AuthLook> : landscape && tab === 'Discover' && identity ? <>
      {/* Sideways, the lobby is the whole screen, as in the game rooms players know; wallet, history and account sit behind its icons. */}
      <VaultLobby site={site} games={games} balance={balance} playerId={identity.userId} token={token} floor={floor} loading={busy} error={error} onRetry={load} onPlay={openGame}
        onWallet={() => setTab('Wallet')} onHistory={() => setTab('Activity')} onAccount={() => setTab('Account')} />
      {games.length > 0 && <PromoPopup promo={site.content.promo} email={identity.email} games={games} onPlay={openGame}/>}
      {games.length > 0 && !!token && <PushPrompt token={token} />}
    </> : <>
      <View style={[s.header,landscape&&{paddingVertical:7}]}><Brand site={site}/><View style={{flexDirection:'row',alignItems:'center'}}><SoundToggle/><SupportButton token={token}/><InboxButton token={token}/></View><Tap haptic="select" accessibilityLabel="Open wallet" onPress={()=>setTab('Wallet')} style={s.pill}><Text style={s.small}>{site.content.brand.creditsLabel}</Text><Text style={s.accent}>{balance ? `${money(balance.balance)} ${balance.currency}` : 'Wallet —'}</Text></Tap></View>
      <View style={{flex:1,flexDirection:landscape?'row-reverse':'column'}}><ScrollView style={{flex:1}} key={tab} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={busy} onRefresh={load} tintColor="#efd49b" />}>
        {!!error && <View style={s.card}><Text accessibilityRole="alert" style={s.error}>{error}</Text><Button title="Retry" onPress={load} disabled={busy} /></View>}
        {tab === 'Discover' && <>{!!token && <FloorTotals floor={floor} currency={balance?.currency || 'USD'} />}{!!token && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}><VipChip token={token} />{games.length > 0 && <DailyWheelButton token={token} games={games} onPlay={openGame} />}</View>}{!games.length && busy ? <LobbySkeleton landscape={landscape}/> : <WebLobby site={site} games={games} onPlay={openGame}/>}{!!identity && games.length > 0 && <PromoPopup promo={site.content.promo} email={identity.email} games={games} onPlay={openGame}/>}{!!token && games.length > 0 && <PushPrompt token={token} />}{!!token && <FloorBoards floor={floor} />}{!landscape&&<Button title="＋ Load funds · Stripe test" onPress={()=>setTab('Wallet')}/>}</>}
        {tab === 'Wallet' && <>
          <Text style={s.title}>Your wallet</Text>
          <View style={[s.hero]}><Text style={s.kicker}>AVAILABLE BALANCE</Text><Text style={s.heroTitle}>{balance ? money(balance.balance) : '—'}</Text><Text style={s.accent}>{balance?.currency || ''} · {balance?.status || 'Account wallet'}</Text>
            {/* Money held for a withdrawal under review is still the player's; it just cannot be staked. */}
            {!!balance?.held && <Text style={s.muted}>Held for withdrawal: {money(balance.held)} — not available to play with.</Text>}</View>
          {/* Two by two on a phone: "Withdraw" needs its own width, and a lone button on a second row reads as a mistake. */}
          <View style={s.buttonRow}>{(['Deposit', 'Withdraw', 'Activity', 'Limits'] as Cash[]).map(pane =>
            <Tap key={pane} haptic="select" accessibilityRole="tab" accessibilityState={{ selected: cash === pane }} onPress={() => setCash(pane)}
              style={[s.secondary, { flexGrow: 1, minWidth: '46%' }, cash === pane && { borderColor: c.gold, backgroundColor: c.surfaceLift }]}>
              <Text style={s.secondaryText}>{pane}</Text></Tap>)}</View>
          {cash === 'Deposit' && identity && <StripeDeposit token={token} userId={identity.userId} onRefresh={()=>{void load();}}/>}
          {cash === 'Withdraw' && <Withdraw token={token} balance={balance} onChanged={()=>{void load();}} />}
          {cash === 'Activity' && <><Text style={s.title}>Recent transactions</Text><Text style={s.small}>Latest 20 entries · Pull to refresh</Text>{transactions.map(t => <View style={s.row} key={t.id}><View style={s.grow}><Text style={s.gameName}>{t.description || t.type}</Text><Text style={s.small}>{new Date(t.createdAt).toLocaleString()}</Text></View><Text style={t.type === 'CREDIT' ? s.accent : s.muted}>{t.type === 'CREDIT' ? '+' : '−'}{money(t.amount)}</Text></View>)}{!transactions.length && <Text style={s.muted}>No transactions yet.</Text>}</>}
          {cash === 'Limits' && <PlayLimits token={token} currency={balance?.currency || 'USD'} onChanged={()=>{void load();}} />}
        </>}
        {tab === 'Activity' && token && <HistoryScreen token={token} games={games} refresh={loads} />}
        {tab === 'Account' && <><Text style={s.title}>Your account</Text><View style={s.card}><Text style={s.gameName}>{identity?.email}</Text><Text style={s.accent}>{identity?.role}</Text><Text style={s.small}>Access is controlled by your backend. Admin management remains in the web panel.</Text></View>{!!token && <NotificationSettings token={token} />}<Button title={busy ? 'Signing out…' : '⏻  Log out'} disabled={busy} haptic="heavy" onPress={confirmLogout} /><Text style={s.title}>Security</Text><Text style={s.muted}>Changing your password signs out all devices.</Text><Field value={currentPassword} set={setCurrentPassword} placeholder="Current password" secret /><Field value={newPassword} set={setNewPassword} placeholder="New password (12–72 characters)" secret /><Button title="Update password" onPress={changePassword} disabled={busy || !currentPassword || !newPassword} /><Text style={s.small}>Lost a phone, or signed in somewhere you shouldn't have? This ends every session on the account.</Text><Tap haptic="warn" disabled={busy} onPress={confirmLogoutEverywhere} style={[s.secondary, s.danger, busy && s.disabled]}><Text style={s.dangerText}>Sign out all devices</Text></Tap></>}
      </ScrollView><View style={[s.tabs,landscape&&{width:76,flexDirection:'column',borderRightWidth:1,borderRightColor:'#b56cff40',paddingVertical:8}]}>{(['Discover', 'Wallet', 'Activity', 'Account'] as Tab[]).map((t, i) => <Tap haptic="select" accessibilityRole="tab" accessibilityState={{ selected: tab === t }} key={t} onPress={() => setTab(t)} style={[s.tab,landscape&&{flex:0,flexShrink:0,minHeight:72,paddingVertical:10}]}><View style={[s.tabMark, tab === t && s.tabMarkOn]}/><Text style={[s.tabIcon, tab === t && s.accent]}>{['⌂', '▤', '◷', '◎'][i]}</Text><Text style={[s.small, tab === t && s.accent]}>{t==='Discover'?'Home':t==='Activity'?'History':t}</Text></Tap>)}</View></View>
    </>}
    <Modal supportedOrientations={['landscape-left','landscape-right']} visible={!!selected} animationType="slide" onRequestClose={() => { if (!selected || !(supportsNativeSlots(selected) || supportsFishTable(selected) || selected.engine?.layout === 'ROULETTE' || selected.code === 'ASCENT_CRASH' || supportsVideoSlot(selected) || supportsKeno(selected) || supportsDevilHeart(selected) || supportsFireLink(selected) || supportsLuxuryLife(selected) || supportsCarnivalWheel(selected) || supportsDynamiteVault(selected) || supportsJadeFortune(selected) || supportsCitrusCoast(selected) || supportsJungleTitan(selected) || supportsCheekyMonkey(selected) || supportsBambooPanda(selected) || supportsCrystalQuarry(selected) || supportsBlackjack(selected) || supportsCoinClimb(selected) || supportsGemSweep(selected) || supportsPrismDrop(selected) || supportsSimpleDollar(selected) || supportsBlazingHit(selected) || supportsQuickHit(selected) || supportsMoneyMonsoon(selected) || supportsClassicThree(selected) || supportsScratch(selected))) setSelected(null); }}><SafeAreaView style={s.root}>{selected && opening === selected.code && <GameLoading key={`loading-${selected.code}`} game={selected} legal={site?.content.brand.legalNotice} onDone={() => setOpening(null)} />}{selected && token && identity && supportsFishTable(selected) ? <NativeFishTable key={selected.code} game={selected} token={token} initialBalance={balance} onClose={()=>{setSelected(null);void load();}} onSettled={()=>{}}/> : selected && token && identity && selected.code === 'ASCENT_CRASH' ? <NativeCrash key={selected.code} game={selected} token={token} userId={identity.userId} balance={balance} onClose={()=>{setSelected(null);void load();}} onSettled={()=>{void load();}}/> : selected && token && identity && selected.engine?.layout === 'ROULETTE' ? <NativeRoulette key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={()=>{setSelected(null);void load();}} onSettled={()=>{void load();}}/> : selected && token && identity && supportsDevilHeart(selected) ? <NativeDevilHeart key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsScratch(selected) ? <NativeScratch key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsClassicThree(selected) ? <NativeClassicThree key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsMoneyMonsoon(selected) ? <NativeMoneyMonsoon key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsQuickHit(selected) ? <NativeQuickHit key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsBlazingHit(selected) ? <NativeBlazingHit key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsSimpleDollar(selected) ? <NativeSimpleDollar key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsDynamiteVault(selected) ? <NativeDynamiteVault key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsBambooPanda(selected) ? <NativeBambooPanda key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsCoinClimb(selected) ? <NativeCoinClimb key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsGemSweep(selected) ? <NativeGemSweep key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsPrismDrop(selected) ? <NativePrismDrop key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsBlackjack(selected) ? <NativeBlackjack key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsCrystalQuarry(selected) ? <NativeCrystalQuarry key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsCheekyMonkey(selected) ? <NativeCheekyMonkey key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsJungleTitan(selected) ? <NativeJungleTitan key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsCitrusCoast(selected) ? <NativeCitrusCoast key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsJadeFortune(selected) ? <NativeJadeFortune key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsCarnivalWheel(selected) ? <NativeCarnivalWheel key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsLuxuryLife(selected) ? <NativeLuxuryLife key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsFireLink(selected) ? <NativeFireLink key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsKeno(selected) ? <NativeKeno key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsVideoSlot(selected) ? <NativeVideoSlot key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : selected && token && identity && supportsNativeSlots(selected) ? <NativeSlots key={selected.code} game={selected} token={token} userId={identity.userId} initialBalance={balance} onClose={() => { setSelected(null); void load(); }} onSettled={() => { void load(); }} /> : <ScrollView contentContainerStyle={s.content}><Button title="← Back to games" onPress={() => setSelected(null)} /><Text style={s.heroTitle}>{selected?.name}</Text><Text style={s.muted}>{selected?.description}</Text><View style={s.card}><Text style={s.kicker}>SERVER STAKE LIMITS</Text><Text style={s.title}>{selected?.minStake} – {selected?.maxStake}</Text></View>{selected?.engine?.rules?.map((rule, i) => <Text key={i} style={s.muted}>• {rule}</Text>)}<View style={s.card}><Text style={s.gameName}>Native game screen · Coming next</Text><Text style={s.muted}>This milestone supports browsing only. No stake is placed and no wallet balance is changed from this screen.</Text></View></ScrollView>}</SafeAreaView></Modal>
  </KeyboardAvoidingView></SafeAreaView>;
}
