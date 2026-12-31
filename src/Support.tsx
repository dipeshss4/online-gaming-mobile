import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { PickedImage, SupportMessage, SupportOverview, SupportThread, SupportTopic, support } from './api';
import { onOpenSupport } from './notifications';
import { Tap } from './Tap';
import { c, feel } from './theme';

/**
 * Help & support, as on the website: the player's chats with staff, a new one on a topic with an optional
 * screenshot, and the conversation. The app has no live stream, so an open chat asks for news every few seconds
 * and the button's count every minute; a reply also arrives as a push that opens the chat it is about.
 */

const TOPICS: { value: SupportTopic; label: string; hint: string }[] = [
  { value: 'DEPOSIT', label: 'Deposit', hint: 'Money that has not arrived' },
  { value: 'WITHDRAWAL', label: 'Withdrawal', hint: 'Cashing out and payouts' },
  { value: 'GAME', label: 'Game problem', hint: 'A game froze or paid wrong' },
  { value: 'ACCOUNT', label: 'Account', hint: 'Sign-in, profile, limits' },
  { value: 'OTHER', label: 'Something else', hint: 'Anything we can help with' },
];
const STATUS: Record<SupportThread['ticket']['status'], { label: string; color: string }> = {
  OPEN: { label: 'Waiting for us', color: c.gold }, ANSWERED: { label: 'We replied', color: c.win }, CLOSED: { label: 'Closed', color: c.faint },
};
const LIST_MS = 60_000, THREAD_MS = 6_000, MAX_ACTIVE = 3;

type Screen = { kind: 'list' } | { kind: 'new' } | { kind: 'thread'; id: string };

const when = (iso: string) => {
  const date = new Date(iso);
  return date.toLocaleString(undefined, new Date().toDateString() === date.toDateString()
    ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** Lets the player pick a screenshot or photo. Nothing is asked of the camera; the system picker needs no permission. */
async function pickImage(): Promise<PickedImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: false });
  if (result.canceled || !result.assets.length) return null;
  const asset = result.assets[0];
  const type = asset.mimeType ?? 'image/jpeg';
  const extension = type.split('/')[1] ?? 'jpg';
  return { uri: asset.uri, name: asset.fileName ?? `screenshot.${extension}`, type, file: Platform.OS === 'web' ? asset.file ?? null : null };
}

export function SupportButton({ token }: { token: string }) {
  const [overview, setOverview] = useState<SupportOverview | null>(null);
  const [open, setOpen] = useState(false);
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });

  // An older server has no support chat; an answer of the wrong shape is ignored rather than allowed to break the header.
  const load = useCallback(async () => {
    try { const next = await support.mine(token); if (Array.isArray(next?.tickets)) setOverview(next); } catch { /* the badge stays as it was */ }
  }, [token]);
  useEffect(() => {
    onOpenSupport(ticketId => { setOpen(true); setScreen(ticketId ? { kind: 'thread', id: ticketId } : { kind: 'list' }); });
    return () => onOpenSupport(null);
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, LIST_MS);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => { clearInterval(timer); listener.remove(); };
  }, [load]);

  const unread = overview?.unread ?? 0;
  const active = overview?.tickets.filter(ticket => ticket.status !== 'CLOSED').length ?? 0;
  const close = () => { setOpen(false); void load(); };

  return <>
    <Tap haptic="select" accessibilityLabel={unread ? `Support, ${unread} new ${unread === 1 ? 'reply' : 'replies'}` : 'Help and support'}
      onPress={() => { setOpen(true); setScreen({ kind: 'list' }); }} style={st.button}>
      <Text style={st.buttonIcon}>?</Text>
      {unread > 0 && <View style={st.badge}><Text style={st.badgeText}>{unread > 9 ? '9+' : unread}</Text></View>}
    </Tap>
    <Modal transparent visible={open} animationType="slide" onRequestClose={close} supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
      <KeyboardAvoidingView style={st.shade} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessible={false} onPress={close} style={{ flex: 1, minHeight: 40 }} />
        <LinearGradient colors={['#2b1456', '#150732']} style={st.sheet}>
          <View style={st.head}>
            {screen.kind !== 'list' && <Tap haptic="select" accessibilityLabel="Back to your chats" onPress={() => { setScreen({ kind: 'list' }); void load(); }} style={st.iconButton}>
              <Text style={st.iconText}>‹</Text>
            </Tap>}
            <Text accessibilityRole="header" style={st.title} numberOfLines={1}>{screen.kind === 'new' ? 'New chat' : screen.kind === 'thread' ? 'Support chat' : 'Help & support'}</Text>
            <Tap haptic="select" accessibilityLabel="Close" onPress={close} style={st.iconButton}><Text style={st.iconText}>×</Text></Tap>
          </View>
          {screen.kind === 'list' && <ScrollView contentContainerStyle={st.body}>
            <Text style={st.lead}>Tell us what's wrong and our team will reply here. You'll also get a notification when we answer.</Text>
            <Tap haptic="select" disabled={active >= MAX_ACTIVE} onPress={() => setScreen({ kind: 'new' })} style={[st.primary, active >= MAX_ACTIVE && st.disabled]}>
              <Text style={st.primaryText}>Start a new chat</Text>
            </Tap>
            {active >= MAX_ACTIVE && <Text style={st.muted}>You have {MAX_ACTIVE} open chats. Continue in one of them below.</Text>}
            {!overview ? <ActivityIndicator color={c.gold} /> : overview.tickets.length > 0 && <>
              <Text style={st.section}>YOUR CHATS</Text>
              {overview.tickets.map(ticket => <Tap key={ticket.id} haptic="select" onPress={() => setScreen({ kind: 'thread', id: ticket.id })}
                accessibilityLabel={`${ticket.subject}, ${STATUS[ticket.status].label}${ticket.unread ? ', new reply' : ''}`} style={[st.row, ticket.unread && st.rowUnread]}>
                <View style={st.rowTop}>
                  {ticket.unread && <View style={st.dot} />}
                  <Text style={st.rowTitle} numberOfLines={1}>{ticket.subject}</Text>
                  <Text style={st.time}>{when(ticket.updatedAt)}</Text>
                </View>
                <View style={st.rowTop}>
                  <Text style={[st.status, { color: STATUS[ticket.status].color }]}>{STATUS[ticket.status].label}</Text>
                  {ticket.lastMessage && <Text style={st.preview} numberOfLines={1}>{ticket.lastMessage}</Text>}
                </View>
              </Tap>)}
            </>}
          </ScrollView>}
          {screen.kind === 'new' && <NewChat token={token} onOpened={opened => { setScreen({ kind: 'thread', id: opened.ticket.id }); void load(); }} />}
          {screen.kind === 'thread' && <Conversation key={screen.id} token={token} id={screen.id} onChanged={() => void load()} />}
        </LinearGradient>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}

function NewChat({ token, onOpened }: { token: string; onOpened: (thread: SupportThread) => void }) {
  const [topic, setTopic] = useState<SupportTopic | null>(null);
  const [message, setMessage] = useState('');
  const [image, setImage] = useState<{ picked: PickedImage; id: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function attach() {
    setError('');
    try {
      const picked = await pickImage();
      if (!picked) return;
      setImage({ picked, id: null });
      const uploaded = await support.upload(token, picked);
      setImage(current => current && current.picked.uri === picked.uri ? { ...current, id: uploaded.id } : current);
    } catch (caught) { setImage(null); setError(caught instanceof Error ? caught.message : 'The screenshot could not be attached.'); }
  }

  async function send() {
    if (!topic || !message.trim() || busy || (image && !image.id)) return;
    setBusy(true); setError('');
    try { onOpened(await support.open(token, { topic, message: message.trim(), attachmentId: image?.id ?? null })); feel('select'); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Your message was not sent. Try again.'); }
    finally { setBusy(false); }
  }

  const ready = !!topic && !!message.trim() && !busy && !(image && !image.id);
  return <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
    <Text style={st.label}>What do you need help with?</Text>
    <View style={st.topics}>{TOPICS.map(item => <Tap key={item.value} haptic="select" accessibilityRole="radio" accessibilityState={{ selected: topic === item.value }}
      onPress={() => setTopic(item.value)} style={[st.topic, item.value === 'OTHER' && st.topicWide, topic === item.value && st.topicChosen]}>
      <Text style={st.topicLabel}>{item.label}</Text>
      <Text style={st.topicHint}>{item.hint}</Text>
    </Tap>)}</View>
    <Text style={st.label}>Describe the problem</Text>
    <TextInput value={message} onChangeText={setMessage} multiline maxLength={2000} accessibilityLabel="Describe the problem"
      placeholder="What happened, and when? Include amounts, the game, or anything else that helps." placeholderTextColor={c.faint} style={[st.input, st.inputTall]} />
    {image ? <View style={st.pending}>
      <Image source={{ uri: image.picked.uri }} style={st.pendingImage} />
      <Text style={st.pendingText} numberOfLines={1}>{image.id ? image.picked.name : 'Uploading…'}</Text>
      <Tap haptic="select" accessibilityLabel="Remove screenshot" onPress={() => setImage(null)} style={st.iconButton}><Text style={st.iconText}>×</Text></Tap>
    </View> : <Tap haptic="select" onPress={() => void attach()} style={st.secondary}><Text style={st.secondaryText}>Add a screenshot</Text></Tap>}
    {!!error && <Text style={st.error} accessibilityRole="alert">{error}</Text>}
    <Tap haptic="select" disabled={!ready} onPress={() => void send()} style={[st.primary, !ready && st.disabled]}>
      <Text style={st.primaryText}>{busy ? 'Sending…' : 'Send to support'}</Text>
    </Tap>
  </ScrollView>;
}

function Conversation({ token, id, onChanged }: { token: string; id: string; onChanged: () => void }) {
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [image, setImage] = useState<{ picked: PickedImage; id: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const seen = useRef(0);

  const load = useCallback(async () => {
    try {
      const next = await support.thread(token, id);
      if (!next?.ticket || !Array.isArray(next.messages)) throw new Error('This chat could not be loaded.');
      setThread(next); setError('');
      if (next.messages.length !== seen.current) { seen.current = next.messages.length; onChanged(); }
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'This chat could not be loaded.'); }
  }, [token, id, onChanged]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, THREAD_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function attach() {
    try {
      const picked = await pickImage();
      if (!picked) return;
      setImage({ picked, id: null });
      const uploaded = await support.upload(token, picked);
      setImage(current => current && current.picked.uri === picked.uri ? { ...current, id: uploaded.id } : current);
    } catch (caught) { setImage(null); setError(caught instanceof Error ? caught.message : 'The screenshot could not be attached.'); }
  }

  async function send() {
    const text = body.trim();
    if (busy || (!text && !image?.id) || (image && !image.id)) return;
    setBusy(true); setError('');
    try { setThread(await support.reply(token, id, { body: text, attachmentId: image?.id ?? null })); setBody(''); setImage(null); onChanged(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Your message was not sent. Try again.'); }
    finally { setBusy(false); }
  }

  if (!thread) return <View style={st.body}>{error ? <Text style={st.error}>{error}</Text> : <ActivityIndicator color={c.gold} />}</View>;
  const { ticket } = thread;
  const canSend = !busy && (!!body.trim() || !!image?.id) && !(image && !image.id);
  return <View style={st.thread}>
    <View style={st.threadHead}>
      <Text style={st.threadSubject} numberOfLines={2}>{ticket.subject}</Text>
      <Text style={st.muted}>#{ticket.number} · {TOPICS.find(t => t.value === ticket.topic)?.label} · <Text style={{ color: STATUS[ticket.status].color, fontWeight: '800' }}>{STATUS[ticket.status].label}</Text></Text>
    </View>
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={st.log} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
      {thread.messages.map(message => <Line key={message.id} token={token} message={message} />)}
    </ScrollView>
    {ticket.status === 'CLOSED' && <Text style={st.closed}>This chat is closed. Writing again reopens it.</Text>}
    {!!error && <Text style={st.error} accessibilityRole="alert">{error}</Text>}
    {image && <View style={st.pending}>
      <Image source={{ uri: image.picked.uri }} style={st.pendingImage} />
      <Text style={st.pendingText} numberOfLines={1}>{image.id ? 'Screenshot ready' : 'Uploading…'}</Text>
      <Tap haptic="select" accessibilityLabel="Remove screenshot" onPress={() => setImage(null)} style={st.iconButton}><Text style={st.iconText}>×</Text></Tap>
    </View>}
    <View style={st.compose}>
      <Tap haptic="select" accessibilityLabel="Attach a screenshot" onPress={() => void attach()} style={st.attach}><Text style={st.attachText}>＋</Text></Tap>
      <TextInput value={body} onChangeText={setBody} multiline maxLength={2000} placeholder="Write a message…" placeholderTextColor={c.faint}
        accessibilityLabel="Write a message" style={[st.input, st.composeInput]} />
      <Tap haptic="select" disabled={!canSend} onPress={() => void send()} style={[st.send, !canSend && st.disabled]}><Text style={st.sendText}>{busy ? '…' : 'Send'}</Text></Tap>
    </View>
    {ticket.status !== 'CLOSED' && <Tap haptic="select" onPress={() => void support.close(token, id).then(closed => { setThread(closed); onChanged(); }).catch(() => undefined)} style={st.link}>
      <Text style={st.linkText}>Problem solved? Close this chat</Text>
    </Tap>}
  </View>;
}

function Line({ token, message }: { token: string; message: SupportMessage }) {
  if (message.kind === 'SYSTEM') return <Text style={st.note}>{message.body} · {when(message.createdAt)}</Text>;
  const own = message.kind === 'PLAYER';
  const attachment = message.attachment;
  return <View style={[st.line, own ? st.lineOwn : st.lineOther]}>
    <View style={[st.bubble, own ? st.bubbleOwn : st.bubbleOther]}>
      {attachment && <Shot token={token} id={attachment.id} ratio={Math.max(0.4, Math.min(2.5, attachment.width / Math.max(1, attachment.height)))} />}
      {!!message.body && <Text style={[st.bubbleText, own && { color: c.goldInk }]}>{message.body}</Text>}
    </View>
    <Text style={st.meta}>{own ? '' : `${message.author ?? 'Support team'} · `}{when(message.createdAt)}</Text>
  </View>;
}

/** A screenshot in the conversation, loaded with the session's token (see support.image). */
function Shot({ token, id, ratio }: { token: string; id: string; ratio: number }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    support.image(token, id).then(data => { if (alive) setUri(data); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [token, id]);
  if (failed) return <View style={[st.shot, st.shotFailed]}><Text style={st.muted}>Screenshot could not be loaded</Text></View>;
  return <View style={[st.shot, { aspectRatio: ratio }]}>
    {uri ? <Image accessibilityLabel="Screenshot" source={{ uri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      : <ActivityIndicator color={c.faint} style={{ flex: 1 }} />}
  </View>;
}

const st = StyleSheet.create({
  button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  buttonIcon: { color: c.gold, fontSize: 20, fontWeight: '900', width: 28, height: 28, lineHeight: 26, textAlign: 'center', borderRadius: 14, borderWidth: 2, borderColor: c.gold },
  badge: { position: 'absolute', right: 2, top: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.pink, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.ink },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  shade: { flex: 1, backgroundColor: '#06011ab3' },
  sheet: { height: '88%', width: '100%', maxWidth: 760, alignSelf: 'center', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: '#b56cff66', paddingTop: 10, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: c.line },
  title: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '800', paddingHorizontal: 6 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconText: { color: '#fff', fontSize: 28, lineHeight: 30 },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  lead: { color: c.muted, fontSize: 14, lineHeight: 21 },
  muted: { color: c.faint, fontSize: 12 },
  section: { color: c.faint, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, marginTop: 6 },
  primary: { minHeight: 48, borderRadius: 14, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryText: { color: c.goldInk, fontWeight: '900', fontSize: 15 },
  disabled: { opacity: 0.45 },
  secondary: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: c.lineStrong, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: c.text, fontWeight: '700' },
  row: { borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: '#ffffff08', padding: 12, gap: 6 },
  rowUnread: { borderColor: '#ffd23f99', backgroundColor: '#ffd23f14' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.gold },
  rowTitle: { flex: 1, color: '#fff', fontWeight: '700', fontSize: 15 },
  time: { color: c.faint, fontSize: 11 },
  status: { fontSize: 12, fontWeight: '800' },
  preview: { flex: 1, color: c.muted, fontSize: 13 },
  label: { color: '#fff', fontWeight: '800', fontSize: 15 },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: { flexBasis: '47%', flexGrow: 1, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: '#ffffff08', padding: 10, gap: 2 },
  topicWide: { flexBasis: '100%' },
  topicChosen: { borderColor: c.gold, backgroundColor: '#ffd23f1c' },
  topicLabel: { color: '#fff', fontWeight: '800' },
  topicHint: { color: c.faint, fontSize: 12 },
  input: { borderRadius: 12, borderWidth: 1, borderColor: c.lineStrong, backgroundColor: '#0b0420', color: c.text, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10 },
  inputTall: { minHeight: 120, textAlignVertical: 'top' },
  error: { color: c.bad, backgroundColor: '#ff5a4a22', borderRadius: 10, padding: 10, marginHorizontal: 12, fontSize: 13 },
  pending: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, padding: 6, borderRadius: 12, backgroundColor: '#ffffff10' },
  pendingImage: { width: 44, height: 44, borderRadius: 8 },
  pendingText: { flex: 1, color: c.text, fontSize: 13 },
  thread: { flex: 1 },
  threadHead: { paddingHorizontal: 16, paddingVertical: 10, gap: 4, borderBottomWidth: 1, borderBottomColor: c.line },
  threadSubject: { color: '#fff', fontSize: 16, fontWeight: '800' },
  log: { padding: 14, gap: 10 },
  note: { alignSelf: 'center', color: c.faint, fontSize: 12, paddingVertical: 2 },
  line: { maxWidth: '84%', gap: 3 },
  lineOwn: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  lineOther: { alignSelf: 'flex-start' },
  bubble: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, gap: 8 },
  bubbleOwn: { backgroundColor: c.gold, borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: '#ffffff16', borderBottomLeftRadius: 4 },
  bubbleText: { color: c.text, fontSize: 15, lineHeight: 21 },
  shot: { width: 220, maxWidth: '100%', borderRadius: 10, overflow: 'hidden', backgroundColor: '#0006' },
  shotFailed: { height: 60, alignItems: 'center', justifyContent: 'center', padding: 8 },
  meta: { color: c.faint, fontSize: 11 },
  closed: { color: c.muted, fontSize: 13, textAlign: 'center', marginHorizontal: 12, marginBottom: 6, padding: 8, borderRadius: 10, backgroundColor: '#ffffff0d' },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: c.line },
  attach: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.lineStrong, alignItems: 'center', justifyContent: 'center' },
  attachText: { color: c.text, fontSize: 20 },
  composeInput: { flex: 1, minHeight: 44, maxHeight: 120 },
  send: { height: 44, borderRadius: 12, backgroundColor: c.gold, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: c.goldInk, fontWeight: '900' },
  link: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, marginBottom: 6 },
  linkText: { color: c.gold, fontSize: 13, textDecorationLine: 'underline' },
});
