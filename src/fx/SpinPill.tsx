import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Tap } from '../Tap';
import { useReducedMotion } from '../theme';

/**
 * SPIN as the game rooms draw it: a wide green pill with SPIN in big letters and HOLD FOR AUTO under it, breathing
 * while it waits. While the round plays it turns red and reads STOP. Holding it opens autoplay where that is allowed.
 */
export function SpinPill({ label, height, busy, disabled, holdForAuto, accessibilityLabel, onPress, onLongPress }: {
  label: string; height: number; busy?: boolean; disabled?: boolean; holdForAuto?: boolean; accessibilityLabel?: string;
  onPress: () => void; onLongPress?: () => void;
}) {
  const reduced = useReducedMotion(), breathe = useRef(new Animated.Value(0)).current;
  const stop = label.startsWith('STOP') || busy;
  useEffect(() => {
    if (reduced || stop || disabled) { breathe.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start(); return () => loop.stop();
  }, [reduced, stop, disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Wide enough for HOLD FOR AUTO under SPIN when it shows.
  const width = height * (holdForAuto ? 2.9 : 2.4);
  const colours = stop ? ['#ff8a7a', '#e0241a', '#7a0806'] as const : ['#b8ff8a', '#26b81a', '#0a5a06'] as const;
  return <View style={{ width: width + 8, height: height + 8, alignItems: 'center', justifyContent: 'center' }}>
    {!disabled && <Animated.View pointerEvents="none" style={[p.halo, { width: width + 8, height: height + 8, borderRadius: height,
      backgroundColor: stop ? '#ff3a2a' : '#5aff3a', opacity: breathe.interpolate({ inputRange: [0, 1], outputRange: [.15, .45] }) }]} />}
    <Tap haptic="heavy" accessibilityLabel={accessibilityLabel ?? label} disabled={disabled} onPress={onPress} onLongPress={onLongPress}
      style={[p.pill, { width, height, borderRadius: height / 2 }, disabled && !busy && { opacity: .55 }]}>
      <LinearGradient colors={colours} start={{ x: .5, y: 0 }} end={{ x: .5, y: 1 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['#ffffff99', '#ffffff00']} style={[p.gloss, { width: width * .86, height: height * .42, borderRadius: height }]} />
      <Text style={[p.label, { fontSize: label.length > 5 ? height * .32 : height * .46 }]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
      {holdForAuto && !stop && <Text style={[p.hold, { fontSize: Math.max(11, height * .16) }]} numberOfLines={1}>HOLD FOR AUTO</Text>}
    </Tap>
  </View>;
}

const p = StyleSheet.create({
  halo: { position: 'absolute' },
  pill: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#f4ffd8',
    shadowColor: '#000', shadowOpacity: .5, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 8 },
  gloss: { position: 'absolute', top: 3 },
  label: { color: '#fff', fontWeight: '900', letterSpacing: 2, lineHeight: undefined, textShadowColor: '#0a3a04', textShadowRadius: 3, textShadowOffset: { width: 0, height: 2 } },
  hold: { color: '#eaffd8', fontWeight: '800', letterSpacing: 1, marginTop: -2 },
});
