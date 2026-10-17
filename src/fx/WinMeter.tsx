import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, TextStyle, View } from 'react-native';
import { sound } from '../sound';
import { useReducedMotion } from '../theme';

/**
 * The console's WIN meter as a cabinet runs it: when the amount goes up it rolls up to it (ticking as it climbs)
 * and the panel flashes; when a new round clears it, it drops straight to zero. A value that is not a number is
 * shown as it is. The amount it lands on is always the one it was given.
 */
export function WinMeter({ value, color, style }: { value: string; color: string; style?: TextStyle }) {
  const reduced = useReducedMotion();
  const target = Number(value.replace(/[^0-9.-]/g, '')), numeric = value.trim() !== '' && Number.isFinite(target);
  const decimals = (value.split('.')[1] ?? '').replace(/[^0-9]/g, '').length;
  const [shown, setShown] = useState(numeric ? target : 0);
  const from = useRef(numeric ? target : 0), roll = useRef(new Animated.Value(1)).current, flash = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!numeric) return;
    const start = from.current;
    from.current = target;
    if (target <= start || reduced) { roll.stopAnimation(); setShown(target); return; }
    // Bigger raises take a little longer, never more than a second.
    const length = Math.min(1000, 380 + (target - start) / Math.max(target, 1) * 600);
    let lastStep = 0;
    roll.setValue(0);
    const id = roll.addListener(({ value: t }) => {
      setShown(start + (target - start) * t);
      const step = Math.floor(t * 8); if (step > lastStep) { lastStep = step; sound.play('tick'); }
    });
    flash.setValue(1);
    const run = Animated.parallel([
      Animated.timing(roll, { toValue: 1, duration: length, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.timing(flash, { toValue: 0, duration: length + 500, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    run.start(() => setShown(target));
    return () => { run.stop(); roll.removeListener(id); setShown(target); };
  }, [value, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  return <View style={m.box}>
    <Animated.View pointerEvents="none" style={[m.flash, { backgroundColor: color, opacity: flash.interpolate({ inputRange: [0, 1], outputRange: [0, .35] }) }]} />
    <Animated.Text accessibilityLabel={`Win ${value}`} style={[style, { color, transform: [{ scale: flash.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }] }]}
      numberOfLines={1} adjustsFontSizeToFit>
      {numeric ? shown.toFixed(decimals) : value}
    </Animated.Text>
  </View>;
}

const m = StyleSheet.create({
  box: { paddingHorizontal: 6, alignSelf: 'stretch', alignItems: 'center' },
  flash: { ...StyleSheet.absoluteFill, borderRadius: 10 },
});
