import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from './theme';

/**
 * The lobby's seasonal look, set once in Admin → Site content → Seasonal look for the website and the app alike:
 * a string of lights, snow, and the days left to a date. The website's twin is frontend/src/LobbyShowcase.tsx.
 */
export type Season = { mode: 'OFF' | 'ON' | 'AUTO'; startsOn: string; endsOn: string; eyebrow: string; headline: string; body: string; countdownLabel: string; countdownTo: string };

const parse = (value: string) => { const [m, d] = (value || '').split('-').map(Number); return m * 100 + d; };
/** Whether it shows today: ON, or AUTO inside its dates (a range may cross the new year). */
export function seasonOn(season: Season | undefined, now = new Date()): season is Season {
  if (!season || season.mode === 'OFF') return false;
  if (season.mode === 'ON') return true;
  const today = (now.getMonth() + 1) * 100 + now.getDate(), from = parse(season.startsOn), to = parse(season.endsOn);
  return from <= to ? today >= from && today <= to : today >= from || today <= to;
}

/** The time left to the next midnight that is the given MM-DD, on one line. */
export function SeasonCountdown({ label, to }: { label: string; to: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);
  const [m, d] = to.split('-').map(Number);
  let date = new Date(now.getFullYear(), m - 1, d);
  if (date.getTime() < now.getTime()) date = new Date(now.getFullYear() + 1, m - 1, d);
  const left = Math.max(0, date.getTime() - now.getTime()) / 1000, two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  const text = `${two(left / 86400)}d ${two(left / 3600 % 24)}:${two(left / 60 % 60)}:${two(left % 60)}`;
  return <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} style={n.countdown}>{label ? `${label} ` : ''}<Text style={n.time}>{text}</Text></Text>;
}

const COLOURS = ['#ff3b5c', '#ffd23f', '#2ee57a', '#22b8ff', '#ff7ad9'];
const BULBS = Array.from({ length: 30 }, (_, i) => ({ colour: COLOURS[i % COLOURS.length], x: (i + .5) / 30 * 100, y: 5 + Math.sin(i / 29 * Math.PI * 6) * 4, group: i % 3 }));
/** Lights along the top of the room. Three groups twinkle in turn; still when motion is reduced. */
export function SeasonLights() {
  const reduced = useReducedMotion(), beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) { beat.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(beat, { toValue: 3, duration: 2700, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [reduced, beat]);
  const glow = [[.35, 1, 1, .35], [1, .35, 1, 1], [1, 1, .35, 1]].map(outputRange => beat.interpolate({ inputRange: [0, 1, 2, 3], outputRange }));
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={n.lights}>
    <View style={n.wire} />
    {BULBS.map((bulb, i) => <Animated.View key={i} style={[n.bulb, { left: `${bulb.x}%`, top: bulb.y, backgroundColor: bulb.colour, shadowColor: bulb.colour, opacity: reduced ? 1 : glow[bulb.group] }]} />)}
  </View>;
}

const FLAKES = Array.from({ length: 24 }, (_, i) => ({ x: (i * 61) % 100, size: 3 + (i * 7) % 4, lane: i % 4, at: ((i * 37) % 100) / 100, o: .35 + ((i * 11) % 5) / 10 }));
/** Snow over the room, never in the way of a tap: four sheets of flakes that fall at their own pace, and none when motion is reduced. */
export function Snowfall({ height }: { height: number }) {
  const reduced = useReducedMotion(), lanes = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (reduced) return;
    const loops = lanes.map((lane, i) => Animated.loop(Animated.timing(lane, { toValue: 1, duration: 9000 + i * 2300, easing: Easing.linear, useNativeDriver: true })));
    loops.forEach(loop => loop.start()); return () => loops.forEach(loop => loop.stop());
  }, [reduced, lanes]);
  if (reduced) return null;
  // Each sheet is drawn twice, one above the other, so it wraps round without a jump.
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={n.snow}>
    {lanes.map((lane, i) => <Animated.View key={i} style={{ position: 'absolute', left: 0, right: 0, top: -height, height: height * 2, transform: [{ translateY: lane.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) }] }}>
      {[0, 1].map(copy => FLAKES.filter(flake => flake.lane === i).map((flake, k) => <View key={`${copy}-${k}`} style={[n.flake, { left: `${flake.x}%`, top: (copy + flake.at) * height, width: flake.size, height: flake.size, opacity: flake.o }]} />))}
    </Animated.View>)}
  </View>;
}

const n = StyleSheet.create({
  lights: { position: 'absolute', top: 54, left: 0, right: 0, height: 24, zIndex: 4 },
  wire: { position: 'absolute', left: 0, right: 0, top: 6, height: 1.5, backgroundColor: '#2f5a3f' },
  bulb: { position: 'absolute', width: 8, height: 12, marginLeft: -4, borderRadius: 5, shadowOpacity: .9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 5 },
  snow: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', zIndex: 3 },
  flake: { position: 'absolute', borderRadius: 4, backgroundColor: '#ffffff' },
  countdown: { textAlign: 'center', color: '#ffd6e0', fontSize: 11, fontWeight: '800', letterSpacing: .6, marginHorizontal: 8 },
  time: { color: '#ffe45c', fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] },
});
