import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { Game } from './api';
import { SymbolArt } from './WebLook';
import { TILE_RATIO, tileOf } from './casinoArt';

/**
 * The screen a game opens behind, as on the website: the Loot777x logo, the game's poster, a progress bar and a tip.
 * The game mounts underneath at once (the fish table fetches its drawing engine meanwhile) and shows when this fades.
 */
const MARK = require('../assets/brand/loot777x-mark.png');
const DURATION = 1500;
const GENERIC = ['Set a loss limit from your account to stay in control.', 'Every result is decided by our game server and kept in your history.', 'Turn the sound on for the full experience.'];
const BY_KIND: Record<string, string[]> = {
  FISH: ['Hold to keep firing. Lock sends every bullet to one creature.', 'Watch for the Tide Dragon: up to 500x.'],
  CRASH: ['Cash out before the flight ends.'],
  ROULETTE: ['Tap chips onto the table, then spin.'],
  CLASSIC_5L: ['A WILD or 2X fills its reel and locks it for a free respin.', 'Three JACKPOTs on a line pay 10x to 30x your bet.'],
  CLASSIC_3X3: ['A line pays when its three symbols match the paytable.'],
  STARS_STRIPES_7S: ['Red, white and blue 7s in that order pay 250x.', 'Any three of one colour pay: red, white or blue.'],
  DIAMOND_WILDS: ['Diamond wilds multiply: a 2X and a 3X make 6x.', 'Three diamonds pay three 7s, multiplied.'],
  WILD_BUFFALO: ['Three money bags pay 250x; any three BARs pay 15x.', 'Three gold coins: 10 free games with the doubling BULL.'],
  TEN_X_TRIPLE: ['2X, 3X, 5X and 10X wilds multiply every line they complete.', 'Three scatters: 7 free spins with a middle reel of wilds.'],
  PIAZZA_7S: ['Green, white and red 7s in that order pay 2,500x.', 'The colours in order pay 20x, and three blanks give your bet back.'],
  INFERNO_JACKPOT: ['The fourth reel multiplies your win up to 10x.', 'Three JACKPOT flames pay 1,000x your bet.'],
  HEXA_KENO: ['Mark up to 8 hexes; 10 of 40 are drawn.', 'Every win spins the HEX SPINNER: x1, x2 or x5 your win.'],
  STARBALL_KENO: ['The 20th ball is the STARBALL: on your number, your win is 4x.', 'Mark 1 to 10 numbers; more picks, bigger prizes.'],
  CASH_5X3: ['CASH coins land on reels one to four, each with a prize.', 'The VAULT on reel five collects every coin on the screen.'],
  RISE_5X6: ['Curtains rise on every reel: 3 to 6 rows, up to 7,776 ways.', 'BONUS on reels 2, 3 and 4 opens the pick screen: up to 20 free spins.'],
  HIT_5X3: ['HIT pays anywhere: five or more pay up to 500x your bet.', 'FREE on reels 1, 3 and 5 starts 10 free games.'],
  NUMBER_3: ['What you see is what you get: the reels make the number you win.', 'The multiplier reel multiplies it by up to 10.'],
  CLUSTER_6X5: ['Five or more of a gem touching up, down, left or right pay.', 'Winning gems shatter and the grid tumbles: every tumble raises the multiplier by 1.', 'Three MINE CARTs start free spins that begin at 5x and keep the multiplier.'],
  PANDA_5X3: ['30 lines pay left to right from the first reel.', 'A treasure POT on reels 1, 3 and 5 at once starts 5 free spins.', 'In free spins the WILD reel walks left, or reels 4 and 5 stay WILD if a WILD lands first.'],
  LINES_5X4: ['20 lines pay left to right from the first reel; bananas pay from two.', 'A monkey WILD doubles every line it is part of.', 'Three MAD MONKEYs anywhere start 10 free spins with every win tripled.'],
  SHAPED_6: ['Six reels of 5, 5, 4, 4, 2 and 2 rows pay 1,600 ways from the left.', 'Pick a titan beside the reels: it sets the free spins four TOWERs start.', 'In free spins the reels grow to 10,000 ways and wilds land as whole reels.'],
  LINES_30: ['30 lines pay left to right from the first reel; the bell is wild on every reel.', '777 on reels 2, 3 and 4 at once: 10 free games with every win doubled.', 'LUCKY on reels 2, 3 and 4 at once spins a bonus prize up to 2,000 line bets.'],
  WAYS_5X3: ['243 ways: symbols pay on adjacent reels from the left, once for every way.', 'Pick a dragon beside the reels: it sets the free games three COIN reels start.', 'Every dragon is worth the same on average; fewer games come with bigger multipliers.'],
  WAYS_5X4: ['1,024 ways: symbols pay on adjacent reels from the left.', 'Three DYNAMITE open the vault: dig down to the safes and the GRAND jackpot.'],
  WHEEL_5X3: ['Six or more WHEEL symbols spin the prize wheel, up to ×25.', 'Three TICKETs start 6 free games with a BIG symbol on reels 2-4.'],
  LINES_5X3: ['Fifteen lines pay left to right from the first reel.', 'Every DOUBLE wild in a win doubles it: two make it 4x.'],
  FIRE_LINK: ['Six or more fireballs start the Fire Link.', 'Fill all twenty cells for the GRAND: 1,000x your bet.'],
  // A game with its own words for a shared layout.
  SHERIFFS_GOLD: ['Six or more sheriff stars start the Gold Rush.', 'Fill all twenty cells for the GRAND: 1,000x your bet.'],
  KENO: ['Mark up to 10 numbers. Quick pick chooses for you.', 'More numbers marked: rarer, bigger wins, up to 10,000x.'],
};
const THEMES: Record<string, [string, string]> = { FISH: ['#1fa6d6', '#041630'], CRASH: ['#2f7dff', '#0a1030'], ROULETTE: ['#1fae6a', '#06180f'], GRID_3X3: ['#ff6a1a', '#1a0602'], FIRE_LINK: ['#ff5a1a', '#1a0402'], LINES_5X3: ['#e8c45a', '#14041c'], KENO: ['#22e1ff', '#0b0626'], CLASSIC_5L: ['#ff3a00', '#1a0204'] };
const kindOf = (game: Game) => game.engineType === 'CRASH' || game.code === 'ASCENT_CRASH' ? 'CRASH' : game.engine?.layout ?? 'REEL_3';

export function GameLoading({ game, legal, onDone }: { game: Game; legal?: string; onDone: () => void }) {
  const { width, height } = useWindowDimensions(), landscape = width > height;
  const kind = kindOf(game), [glow, deep] = THEMES[kind] ?? ['#b84dff', '#12052b'];
  const tips = [...(BY_KIND[game.code] ?? BY_KIND[kind] ?? []), ...(game.engine?.rules ?? []).slice(0, 2), ...GENERIC];
  const [tip, setTip] = useState(() => Math.floor(Math.random() * tips.length));
  const [percent, setPercent] = useState(0);
  const progress = useRef(new Animated.Value(0)).current, fade = useRef(new Animated.Value(1)).current;
  const float = useRef(new Animated.Value(0)).current, pop = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    let reduced = false;
    const id = progress.addListener(({ value }) => setPercent(Math.round(value * 100)));
    const rotate = setInterval(() => setTip(current => (current + 1) % tips.length), 2200);
    const bob = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(float, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true })]));
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { reduced = value; if (!value) bob.start(); });
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
    // Fast to begin with, then easing into the finish, like a download.
    Animated.timing(progress, { toValue: 1, duration: DURATION, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => {
      Animated.timing(fade, { toValue: 0, duration: reduced ? 0 : 320, useNativeDriver: true }).start(() => done.current());
    });
    return () => { progress.removeListener(id); clearInterval(rotate); bob.stop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const poster = landscape ? Math.min(120, height * .3) : Math.min(170, width * .42);
  // The game's rendered tile when it has one (wider, its name drawn in), else its symbol on a poster.
  const tile = game.presentation?.tileImageId ? null : tileOf(game), tileWidth = landscape ? Math.min(200, height * .36) : Math.min(260, width * .66);
  const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return <Animated.View style={[st.root, { opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [1.04, 1] }) }] }]}>
    <View style={st.fill100} accessible role="progressbar" aria-label={`Loading ${game.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} testID="game-loading">
    <LinearGradient colors={[glow + 'aa', deep, deep]} locations={[0, .55, 1]} start={{ x: .5, y: .35 }} end={{ x: .5, y: 1 }} style={StyleSheet.absoluteFill} />
    <View style={[st.center, landscape && st.centerWide]}>
      <Animated.View style={[st.logo, { transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }) }] }]}>
        <Image source={MARK} style={{ width: landscape ? 52 : 64, height: landscape ? 52 : 64 }} accessibilityIgnoresInvertColors />
        <Text style={[st.word, landscape && { fontSize: 30 }]}>LOOT<Text style={st.wordGold}>777X</Text></Text>
      </Animated.View>
      <View style={[st.body, landscape && st.bodyWide]}>
        {tile ? <Animated.View style={[st.poster, { width: tileWidth, height: tileWidth / TILE_RATIO, transform: [{ scale: pop }] }]}>
          <Image source={tile} style={{ width: tileWidth, height: tileWidth / TILE_RATIO }} resizeMode="cover" accessibilityIgnoresInvertColors />
        </Animated.View> : <Animated.View style={[st.poster, { width: poster, height: poster, transform: [{ scale: pop }] }]}>
          <LinearGradient colors={['#ff3c7a', '#b0105a', '#3a0730']} style={StyleSheet.absoluteFill} />
          <Text style={st.glyphFallback}>{kind === 'FISH' ? '🐉' : kind === 'CRASH' ? '🚀' : kind === 'KENO' ? '🎱' : ''}</Text>
          {!['FISH', 'CRASH', 'KENO'].includes(kind) && <SymbolArt symbol={game.featuredSymbol || '7'} size={poster * .72} />}
        </Animated.View>}
        <View style={[st.info, landscape && { alignItems: 'flex-start' }]}>
          <Text style={[st.name, landscape && { fontSize: 24 }]} numberOfLines={1}>{game.name}</Text>
          <View style={st.bar}>
            <Animated.View style={[st.fill, { width: barWidth }]}><LinearGradient colors={['#ff8a00', '#ffd54a', '#fff6c2']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} /></Animated.View>
            <Text style={st.percent}>{percent}%</Text>
          </View>
          <Text style={st.status}>{percent < 100 ? 'LOADING GAME…' : 'READY!'}</Text>
          <Text style={[st.tip, landscape && { textAlign: 'left' }]} numberOfLines={2}><Text style={st.tipBadge}> TIP </Text>  {tips[tip % tips.length]}</Text>
        </View>
      </View>
    </View>
    {!!legal && <Text style={st.legal} numberOfLines={1}>{legal}</Text>}
    </View>
  </Animated.View>;
}

const st = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: '#12052b', padding: 16 },
  fill100: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 16 },
  center: { alignItems: 'center', gap: 18, width: '100%', maxWidth: 520 },
  centerWide: { maxWidth: 760, gap: 10 },
  logo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  word: { color: '#ffffff', fontSize: 38, fontWeight: '900', letterSpacing: 1, textShadowColor: '#ffb800', textShadowRadius: 14, textShadowOffset: { width: 0, height: 0 } },
  wordGold: { color: '#ffcf2e' },
  body: { alignItems: 'center', gap: 16, width: '100%' },
  bodyWide: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
  poster: { borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#ffd54a' },
  glyphFallback: { position: 'absolute', fontSize: 64 },
  info: { alignItems: 'center', gap: 10, flexShrink: 1 },
  name: { color: '#ffffff', fontSize: 30, fontWeight: '900', letterSpacing: .5, textShadowColor: '#6b21a8', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 0 },
  bar: { width: 300, maxWidth: '100%', height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#ffd54a', backgroundColor: 'rgba(0,0,0,.45)', padding: 3, justifyContent: 'center' },
  fill: { height: '100%', borderRadius: 9, overflow: 'hidden' },
  percent: { position: 'absolute', alignSelf: 'center', color: '#ffffff', fontSize: 13, lineHeight: 16, fontWeight: '900', textShadowColor: '#3a1400', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  status: { color: '#ffe68a', fontSize: 12, letterSpacing: 2.5, fontWeight: '700' },
  tip: { color: '#e6d8ff', fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 420 },
  tipBadge: { backgroundColor: '#ffd54a', color: '#3a1400', fontWeight: '900', fontSize: 11 },
  legal: { position: 'absolute', bottom: 14, left: 16, right: 16, textAlign: 'center', color: 'rgba(255,255,255,.55)', fontSize: 11 },
});
