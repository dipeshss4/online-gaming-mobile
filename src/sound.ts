import { AppState, Platform } from 'react-native';
import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { GAME_SOUNDS, SCENE_MUSIC } from './gameSounds';

/**
 * The app's sound: recorded effects and music from free libraries (scripts/make-library-sounds.py builds them;
 * assets/sounds/CREDITS.md lists every source), with music per scene and effects for spins, reels, wins and messages. The same settings as the website decide it — Admin → Site content
 * → Sound for the lobby and master volume, Admin → Games → Gameplay & sound for each game — and the player's
 * own switch wins over both. Each game also has a sound of its own (src/gameSounds.ts): its music, a sting as it
 * opens and its win jingle; a game without one plays its scene's music.
 */
export type Scene = 'lobby' | 'slots' | 'roulette' | 'crash' | 'fish';
export type SiteSound = { lobbyMusic: boolean; introSound: boolean; masterVolume: number };
export type GameSound = { enabled: boolean; music: boolean; effects: boolean; musicVolume: number; effectsVolume: number };
type Effect = 'chime' | 'spin' | 'reel-stop' | 'lose' | 'win-small' | 'win-good' | 'win-big' | 'crash' | 'cashout' | 'tap' | 'message' | 'fanfare' | 'intro' | 'shot' | 'coins' | 'reel-land' | 'tease' | 'bigwin' | 'tick' | GemNote | PegNote | 'slot-low' | 'slot-win' | 'slot-big' | 'card';
type GemNote = 'gem-1' | 'gem-2' | 'gem-3' | 'gem-4' | 'gem-5' | 'gem-6' | 'gem-7' | 'gem-8' | 'gem-9' | 'gem-10';
type PegNote = 'peg-1' | 'peg-2' | 'peg-3' | 'peg-4' | 'peg-5' | 'peg-6' | 'peg-7' | 'peg-8';

const EFFECTS: Record<Effect, number> = {
  chime: require('../assets/sounds/chime.wav'), spin: require('../assets/sounds/spin.wav'), 'reel-stop': require('../assets/sounds/reel-stop.wav'),
  lose: require('../assets/sounds/lose.wav'), 'win-small': require('../assets/sounds/win-small.wav'), 'win-good': require('../assets/sounds/win-good.wav'),
  'win-big': require('../assets/sounds/win-big.wav'), crash: require('../assets/sounds/crash.wav'), cashout: require('../assets/sounds/cashout.wav'),
  tap: require('../assets/sounds/tap.wav'), message: require('../assets/sounds/message.wav'), fanfare: require('../assets/sounds/fanfare.wav'),
  intro: require('../assets/sounds/intro.wav'), shot: require('../assets/sounds/shot.wav'), coins: require('../assets/sounds/coins.wav'),
  'reel-land': require('../assets/sounds/reel-land.wav'), tease: require('../assets/sounds/tease.wav'), bigwin: require('../assets/sounds/bigwin.wav'), tick: require('../assets/sounds/tick.wav'),
  'gem-1': require('../assets/sounds/gem-1.wav'), 'gem-2': require('../assets/sounds/gem-2.wav'), 'gem-3': require('../assets/sounds/gem-3.wav'),
  'gem-4': require('../assets/sounds/gem-4.wav'), 'gem-5': require('../assets/sounds/gem-5.wav'), 'gem-6': require('../assets/sounds/gem-6.wav'),
  'gem-7': require('../assets/sounds/gem-7.wav'), 'gem-8': require('../assets/sounds/gem-8.wav'), 'gem-9': require('../assets/sounds/gem-9.wav'),
  'gem-10': require('../assets/sounds/gem-10.wav'),
  'peg-1': require('../assets/sounds/peg-1.wav'), 'peg-2': require('../assets/sounds/peg-2.wav'), 'peg-3': require('../assets/sounds/peg-3.wav'),
  'peg-4': require('../assets/sounds/peg-4.wav'), 'peg-5': require('../assets/sounds/peg-5.wav'), 'peg-6': require('../assets/sounds/peg-6.wav'),
  'peg-7': require('../assets/sounds/peg-7.wav'), 'peg-8': require('../assets/sounds/peg-8.wav'),
  card: require('../assets/sounds/card.wav'), 'slot-low': require('../assets/sounds/slot-low.wav'), 'slot-win': require('../assets/sounds/slot-win.wav'), 'slot-big': require('../assets/sounds/slot-big.wav'),
};
const MUSIC: Record<Scene, number> = SCENE_MUSIC;
const FULL: GameSound = { enabled: true, music: true, effects: true, musicVolume: 70, effectsVolume: 80 };
const KEY = 'loot777x-sound';
/** The player's own volume (the speaker in a game's bar), 0–100, on top of the operator's master volume. */
const VOLUME_KEY = 'loot777x-volume';

const saved = (key: string) => ({
  async read() { try { return Platform.OS === 'web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key); } catch { return null; } },
  async write(value: string) { try { if (Platform.OS === 'web') localStorage.setItem(key, value); else await SecureStore.setItemAsync(key, value); } catch { /* remembered for this run only */ } },
});
const store = saved(KEY), volumeStore = saved(VOLUME_KEY);

class SoundDirector {
  private on = true;
  private site: SiteSound = { lobbyMusic: true, introSound: true, masterVolume: 80 };
  private mix: GameSound = FULL;
  private scene: Scene | null = null;
  private music: AudioPlayer | null = null;
  private musicKey: string | null = null;
  /** The open game with a sound of its own, and its sting and win players. */
  private game: string | null = null;
  private gamePlayers = new Map<string, AudioPlayer>();
  private ducked = 0;
  private duckTimer: ReturnType<typeof setTimeout> | null = null;
  // Reel stops land a few hundred milliseconds apart, so they get a player each instead of cutting each other off.
  private effects = new Map<Effect, AudioPlayer[]>();
  private turn = new Map<Effect, number>();
  private listeners = new Set<(on: boolean) => void>();
  private volume = 100;
  private volumeListeners = new Set<(volume: number) => void>();
  private started = false;

  /** Loads the player's choice and sets up playback. Sound is on until the player turns it off. */
  async start() {
    if (this.started) return;
    this.started = true;
    this.on = (await store.read()) !== 'off';
    const savedVolume = await volumeStore.read(), volume = Number(savedVolume);
    if (savedVolume !== null && Number.isFinite(volume) && volume >= 0 && volume <= 100) this.volume = volume;
    this.emit(); this.emitVolume();
    try { await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }); } catch { /* the defaults still play */ }
    AppState.addEventListener('change', state => { if (state === 'active') this.applyMusic(); else this.music?.pause(); });
  }

  isOn() { return this.on; }
  subscribe(listener: (on: boolean) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { for (const listener of this.listeners) listener(this.on); }

  getVolume() { return this.volume; }
  subscribeVolume(listener: (volume: number) => void) { this.volumeListeners.add(listener); return () => { this.volumeListeners.delete(listener); }; }
  private emitVolume() { for (const listener of this.volumeListeners) listener(this.volume); }

  /** The player's volume, 0–100, remembered on this device. Music follows at once; the next effect plays at it. */
  async setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(100, Math.round(volume)));
    this.emitVolume();
    this.applyMusic();
    if (this.on) this.play('tick');
    await volumeStore.write(String(this.volume));
  }

  async setOn(on: boolean) {
    this.on = on;
    this.emit();
    await store.write(on ? 'on' : 'off');
    this.applyMusic();
    if (on) this.play('chime');
  }

  /** Site-wide sound, from /api/site. */
  configureSite(site?: Partial<SiteSound> | null) {
    if (site) this.site = { ...this.site, ...site };
    this.applyMusic();
  }

  /** Where the player is. A game brings its own mix; the lobby uses the site's. */
  setScene(scene: Scene | null, game?: { code?: string; settings?: { sound?: GameSound } } | null) {
    this.scene = scene;
    this.mix = scene && scene !== 'lobby' ? game?.settings?.sound ?? FULL : FULL;
    const own = scene && scene !== 'lobby' && game?.code && GAME_SOUNDS[game.code] ? game.code : null;
    const opened = own && own !== this.game;
    if (own !== this.game) { for (const player of this.gamePlayers.values()) release(player); this.gamePlayers.clear(); }
    this.game = own;
    // The game's sting plays over its music, which waits underneath until the sting has had its moment.
    if (opened && this.playGame('open')) this.duck(2600);
    this.applyMusic();
  }

  // ---- effects
  play(effect: Effect) {
    if (!this.on || !this.mix.enabled || !this.mix.effects) return;
    const volume = this.level() * this.mix.effectsVolume / 100;
    if (volume <= 0) return;
    try {
      const pool = this.effects.get(effect) ?? [];
      const size = effect === 'reel-stop' || effect === 'reel-land' || effect === 'tap' || effect === 'tick' || effect === 'card' || effect.startsWith('peg-') ? 3 : 1;
      let index = this.turn.get(effect) ?? 0;
      if (!pool[index]) { pool[index] = createAudioPlayer(EFFECTS[effect]); this.effects.set(effect, pool); }
      this.turn.set(effect, (index + 1) % size);
      const player = pool[index];
      player.volume = volume;
      void player.seekTo(0).then(() => player.play(), () => player.play());
    } catch { /* a missing sound never stops play */ }
  }
  /** A gem found in Gem Sweep: a note a step higher for each gem of the round, up to the tenth. */
  gem(count: number) { this.play(`gem-${Math.max(1, Math.min(10, count))}` as GemNote); }
  /** A peg hit by a Prism Drop ball on row {@code row} of {@code rows}: a tick that climbs toward the slots. */
  peg(row: number, rows: number) { this.play(`peg-${1 + Math.round(7 * row / Math.max(1, rows - 1))}` as PegNote); }
  /** A Prism Drop ball in its slot: a knock below the bet, a chord at or above it, a bigger one from 10×. */
  slot(multiplier: number) { this.play(multiplier < 1 ? 'slot-low' : multiplier >= 10 ? 'slot-big' : 'slot-win'); }
  /** The round's result: the game's own win jingle (or a fanfare that grows with the multiplier), a soft tone for a loss. */
  result(multiplier: number) {
    if (multiplier > 0 && multiplier < 10 && this.playGame('win')) return;
    this.play(multiplier <= 0 ? 'lose' : multiplier >= 10 ? 'win-big' : multiplier >= 2 ? 'win-good' : 'win-small');
  }
  /** One of the open game's own sounds. False when there is none or effects are off, so the caller can fall back. */
  private playGame(kind: 'open' | 'win') {
    const set = this.game ? GAME_SOUNDS[this.game] : null;
    if (!set || !this.on || !this.mix.enabled || !this.mix.effects) return false;
    const volume = this.level() * this.mix.effectsVolume / 100;
    if (volume <= 0) return false;
    try {
      let player = this.gamePlayers.get(kind);
      if (!player) { player = createAudioPlayer(set[kind]); this.gamePlayers.set(kind, player); }
      player.volume = volume;
      const ready = player;
      void ready.seekTo(0).then(() => ready.play(), () => ready.play());
      return true;
    } catch { return false; }
  }
  /** Lowers the music for a moment, under a sting. */
  private duck(ms: number) {
    this.ducked = .3;
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => { this.ducked = 0; this.duckTimer = null; this.applyMusic(); }, ms);
  }
  /** The site's welcome sound, when the site has it switched on. */
  welcome() { if (this.site.introSound) this.play('fanfare'); }

  // ---- music
  private level() { return Math.max(0, Math.min(100, this.site.masterVolume)) / 100 * .9 * this.volume / 100; }
  private applyMusic() {
    const scene = this.scene;
    const wanted = this.on && scene && (scene === 'lobby' ? this.site.lobbyMusic : this.mix.enabled && this.mix.music) ? scene : null;
    if (!wanted) { this.music?.pause(); return; }
    try {
      const own = wanted !== 'lobby' && this.game ? GAME_SOUNDS[this.game] : null;
      const key = own ? `game:${this.game}` : wanted;
      if (this.musicKey !== key || !this.music) {
        release(this.music);
        this.music = createAudioPlayer(own ? own.music : MUSIC[wanted]);
        this.music.loop = true;
        this.musicKey = key;
      }
      this.music.volume = this.level() * (wanted === 'lobby' ? .5 : this.mix.musicVolume / 100) * .6 * (this.ducked || 1);
      this.music.play();
    } catch { /* music is decoration */ }
  }
}

export const sound = new SoundDirector();

/**
 * Stops a player and frees it. On Android a released player that was playing keeps on playing (a looping track
 * forever), so every player is paused before it is removed: otherwise each lobby and game visit would leave its music
 * running underneath the next.
 */
function release(player: AudioPlayer | null | undefined) {
  if (!player) return;
  try { player.pause(); } catch { /* already stopped */ }
  try { player.remove(); } catch { /* already released */ }
}

/** The player's volume, 0–100, for the sound panel. */
export function useSoundVolume() {
  const [volume, setVolume] = useState(sound.getVolume());
  useEffect(() => sound.subscribeVolume(setVolume), []);
  return volume;
}

/** The player's sound switch, for the speaker button. */
export function useSoundOn() {
  const [on, setOn] = useState(sound.isOn());
  useEffect(() => sound.subscribe(setOn), []);
  return on;
}
