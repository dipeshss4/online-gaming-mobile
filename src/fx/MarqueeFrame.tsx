import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, LayoutChangeEvent, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * A cabinet frame with marquee bulbs running round it: a heavy polished bezel in the game's colours (lit along the
 * top, shaded at the bottom, inside a thin gold rim), bulbs that chase slowly while the game waits and race (and flash
 * together) on a win. Wraps the reels, board or table.
 */
export function MarqueeFrame({ colors, bulb = '#ffe9a0', excited = false, reduced, style, children }: {
  colors: [string, string, string]; bulb?: string; excited?: boolean; reduced?: boolean; style?: ViewStyle | ViewStyle[]; children: React.ReactNode;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const chase = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    chase.setValue(0);
    const run = Animated.loop(Animated.timing(chase, { toValue: 1, duration: excited ? 420 : 1600, easing: Easing.linear, useNativeDriver: true }));
    run.start(); return () => run.stop();
  }, [excited, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const measure = (e: LayoutChangeEvent) => { const { width, height } = e.nativeEvent.layout; if (Math.abs(width - box.w) > 1 || Math.abs(height - box.h) > 1) setBox({ w: width, h: height }); };
  // Bulbs every ~18px along the slim bezel, in three phases so they appear to chase round.
  const gap = 18, inset = 3.5, bulbs: { x: number; y: number; phase: number }[] = [];
  if (box.w > 0) {
    const across = Math.max(2, Math.round((box.w - inset * 2) / gap)), down = Math.max(2, Math.round((box.h - inset * 2) / gap));
    let n = 0;
    for (let i = 0; i <= across; i++) bulbs.push({ x: inset + i * (box.w - inset * 2) / across, y: inset, phase: n++ % 3 });
    for (let i = 1; i <= down; i++) bulbs.push({ x: box.w - inset, y: inset + i * (box.h - inset * 2) / down, phase: n++ % 3 });
    for (let i = across - 1; i >= 0; i--) bulbs.push({ x: inset + i * (box.w - inset * 2) / across, y: box.h - inset, phase: n++ % 3 });
    for (let i = down - 1; i >= 1; i--) bulbs.push({ x: inset, y: inset + i * (box.h - inset * 2) / down, phase: n++ % 3 });
  }
  const phaseOpacity = (phase: number) => reduced ? .9 : chase.interpolate({
    inputRange: [0, .33, .34, .66, .67, 1],
    outputRange: phase === 0 ? [1, 1, .25, .25, .25, .25] : phase === 1 ? [.25, .25, 1, 1, .25, .25] : [.25, .25, .25, .25, 1, 1],
  });
  return <View style={[f.root, style]} onLayout={measure}>
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, f.bezel]} />
    {/* The polish: light catching the top of the bezel, shadow under it. */}
    <LinearGradient pointerEvents="none" colors={['#ffffff70', '#ffffff00', '#00000000', '#00000066']} locations={[0, .35, .6, 1]} style={[StyleSheet.absoluteFill, f.polish]} />
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {bulbs.map((b, i) => <Animated.View key={i} style={[f.bulb, { left: b.x - 2.5, top: b.y - 2.5, backgroundColor: bulb, shadowColor: bulb, opacity: phaseOpacity(b.phase) }]} />)}
    </View>
    <View style={f.inner}>{children}</View>
  </View>;
}

const f = StyleSheet.create({
  // A slim bezel, as the game rooms frame their reels: the reels get the room.
  root: { padding: 7, borderRadius: 14, shadowColor: '#000', shadowOpacity: .7, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 12 },
  bezel: { borderRadius: 14, borderWidth: 2, borderColor: '#ffe58a' },
  polish: { borderRadius: 14 },
  bulb: { position: 'absolute', width: 5, height: 5, borderRadius: 3, shadowOpacity: 1, shadowRadius: 4, shadowOffset: { width: 0, height: 0 }, elevation: 2 },
  inner: { borderRadius: 9, overflow: 'hidden', backgroundColor: '#05010c', padding: 1, borderWidth: 1.5, borderColor: '#2a1604' },
});
