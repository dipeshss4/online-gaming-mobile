import React, { useEffect, useRef } from 'react';
import { Animated, AppState, Image, StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useReducedMotion } from './theme';

const FILM = require('../assets/intro/login.mp4'), POSTER = require('../assets/intro/LOGIN_POSTER.jpg');
const RATIO = 16 / 9, WHEEL = .29;   // the film's shape, and how far across it the roulette wheel stands

/**
 * The film behind the sign-in form (scripts/render-login.py): a silent six-second loop of the roulette wheel turning in a rain of coins.
 * Its first frame lies under it as a picture, so there is never an empty screen, and is all that shows with reduced motion on.
 */
export function LoginFilm({ width, height }: { width: number; height: number }) {
  const reduced = useReducedMotion();
  // Sized by hand rather than by the player, which can only crop evenly: the wheel and the aces above it stay in view on every shape of screen.
  const filmWidth = Math.max(width, height * RATIO), filmHeight = filmWidth / RATIO;
  const left = width > height ? 0 : Math.max(width - filmWidth, Math.min(0, width / 2 - filmWidth * WHEEL));
  const box = { position: 'absolute' as const, width: filmWidth, height: filmHeight, left, top: (height - filmHeight) * .15 };
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#0b0314' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Image source={POSTER} style={box} resizeMode="cover" accessibilityIgnoresInvertColors />
    {!reduced && <Reel box={box} />}
  </View>;
}

function Reel({ box }: { box: { width: number; height: number; left: number; top: number; position: 'absolute' } }) {
  const shown = useRef(new Animated.Value(0)).current;
  const player = useVideoPlayer(FILM, p => { p.loop = true; p.muted = true; p.audioMixingMode = 'mixWithOthers'; p.play(); });
  // Started again once the view is there (the browser's player cannot start before it), and on coming back to the app.
  useEffect(() => { player.play(); const back = AppState.addEventListener('change', state => { if (state === 'active') player.play(); }); return () => back.remove(); }, [player]);
  return <Animated.View style={[box, { opacity: shown }]}>
    <VideoView player={player} style={{ width: box.width, height: box.height }} contentFit="cover" nativeControls={false} playsInline surfaceType="textureView"
      onFirstFrameRender={() => Animated.timing(shown, { toValue: 1, duration: 350, useNativeDriver: true }).start()} />
  </Animated.View>;
}
