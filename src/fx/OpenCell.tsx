import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../theme';

/**
 * An open cell during a hold-and-spin respin: the prize symbol races down through it, dimmed, until the respin lands.
 * {@code last}: the only cell left, which alone decides the top prize; it runs slower, brighter and framed in gold.
 * It fills its parent.
 */
export function OpenCell({ art, size, last }: { art: number; size: number; last?: boolean }) {
  const reduced = useReducedMotion(), run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(run, { toValue: 1, duration: last ? 500 : 300, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [reduced, last]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, o.cell, last && o.last]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    <Animated.View style={{ position: 'absolute', top: -size, opacity: last ? .75 : .38, transform: [{ translateY: run.interpolate({ inputRange: [0, 1], outputRange: [0, size] }) }] }}>
      {[0, 1].map(i => <Image key={i} source={art} style={{ width: size * .9, height: size }} resizeMode="contain" />)}
    </Animated.View>
  </View>;
}

const o = StyleSheet.create({
  cell: { overflow: 'hidden', alignItems: 'center', borderRadius: 6 },
  last: { borderWidth: 3, borderColor: '#ffe45c', backgroundColor: '#ffe45c22' },
});
