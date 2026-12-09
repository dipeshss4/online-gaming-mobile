#!/usr/bin/env python3
"""
The app's and the website's sound, built from recorded sounds and music in free libraries:

  Kenney (CC0)                  cards, chips, clicks, glass, impacts, lasers, explosions, jingles   kenney.nl
  Mixkit Sound Effects Free     slot machines, payouts, jackpots, coins, bells, whooshes           mixkit.co/license
                                (commercial use and video games allowed, no credit needed; the sounds may not be
                                redistributed on their own, so only the finished files are kept in the repositories)
  OpenGameArt, CC0 only         every music loop                                                   opengameart.org

Writes:
  assets/sounds/*.wav                      the effects the app plays by name (src/sound.ts)
  assets/sounds/music/<track>.m4a          the music loops, shared by games of a kind and the lobby
  assets/sounds/stings/<name>.m4a          each game's opening sting and win jingle
  src/gameSounds.ts                        which loop, sting and jingle each game plays (generated)
  ../frontend/public/sounds/...            the same for the website, as .m4a, with ../frontend/src/gameSounds.ts
  assets/sounds/CREDITS.md                 where every sound came from, and its licence

  python3 scripts/make-library-sounds.py        (needs ffmpeg and numpy; macOS afconvert encodes the AAC)

Downloads go to scripts/.sound-cache (ignored by git). The same sources give the same files.
"""
import json, os, re, shutil, subprocess, sys, urllib.request, zipfile
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
WEB = os.path.abspath(os.path.join(ROOT, '../frontend'))
CACHE = os.path.join(ROOT, 'scripts/.sound-cache')
SR = 44100
os.makedirs(CACHE, exist_ok=True)

# ------------------------------------------------------------------ sources
KENNEY = {  # pack -> OpenGameArt zip
    'casino': 'https://opengameart.org/sites/default/files/kenney_casino-audio.zip',
    'interface': 'https://opengameart.org/sites/default/files/kenney_interfaceSounds.zip',
    'scifi': 'https://opengameart.org/sites/default/files/sci-fi_sounds.zip',
    'rpg': 'https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip',
    'jingles': 'https://opengameart.org/sites/default/files/jingleSounds_Kenney.zip',
}
KENNEY_PAGES = {
    'casino': 'https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips',
    'interface': 'https://opengameart.org/content/interface-sounds',
    'scifi': 'https://opengameart.org/content/sci-fi-sounds',
    'rpg': 'https://opengameart.org/content/50-rpg-sound-effects',
    'jingles': 'https://opengameart.org/content/85-short-music-jingles',
}
MIXKIT = {  # id -> title, as listed on mixkit.co
    1930: 'Slot machine random wheel', 2857: 'Gear fast lock tap', 576: 'Atmospheric wind drum roll swoosh',
    2020: 'Small win', 1992: 'Coin win notification', 1928: 'Slot machine win', 1991: 'Casino jackpot alarm and coins',
    1694: 'Short explosion', 1999: 'Gold coin prize', 1993: 'Clinking coins', 933: 'Bell notification',
    2067: 'Casino bling achievement', 2352: 'Magic glitter or particles', 2069: 'Winning a coin, video game',
    2021: 'Instant win', 2018: 'Winning notification', 2013: 'Game loot win', 2017: 'Winning swoosh',
    2060: 'Winning an extra bonus', 2058: 'Bonus earned in video game', 1938: 'Melodic bonus collect',
    2000: 'Melodic gold price', 1936: 'Magical coin win', 2016: 'Video game win', 2015: 'Winning chimes',
    2019: 'Ethereal fairy win sound', 866: 'Fairy arcade sparkle', 2038: 'Game treasure coin', 3217: 'Game coin touch',
    1986: 'Casino win notification', 1934: 'Payout award', 1980: 'Casino reward', 2065: 'Game bonus reached',
    1989: 'Money bag drop', 2059: 'Game level completed',
}
# OpenGameArt music, all CC0: name -> (title, author, file)
MUSIC = {
    'wednesday-night': ('Wednesday Night [Funk Fusion]', 'Zane Little Music', 'wednesday-night-funk-fusion', 'https://opengameart.org/sites/default/files/wednesday_night.wav'),
    'rhythm-factory': ('Rhythm Factory', 'Zane Little Music', 'rhythm-factory', 'https://opengameart.org/sites/default/files/rhythm_factory.wav'),
    'midnight-cruiser': ('Midnight Cruiser', 'Zane Little Music', 'midnight-cruiser', 'https://opengameart.org/sites/default/files/midnight_cruiser.wav'),
    'coffee-house': ('Coffee House Bump', 'oatcog', 'coffee-house-bump', 'https://opengameart.org/sites/default/files/little_cafe_0.wav'),
    'mister-blues': ('Mister Blues', 'iamoneabe', 'mister-blues', 'https://opengameart.org/sites/default/files/mister_blues_0.mp3'),
    'funky-house': ('Funky House', 'Of Far Different Nature', 'funky-house', 'https://opengameart.org/sites/default/files/Of%20Far%20Different%20Nature%20-%20Funky%20House%20%28CC0%29.wav'),
    'heavy-heist': ('Heavy Heist', 'bertsz', 'heavy-heist', 'https://opengameart.org/sites/default/files/LD40%20Heavy%20Heist.flac'),
    'island': ('Feel Good Island Loop', 'antumdeluge', 'feel-good-island-loop', 'https://opengameart.org/sites/default/files/feel_good_island_loop.flac'),
    'reggae': ('Reggae', 'pro-sensory', 'reggae', 'https://opengameart.org/sites/default/files/regea_0.mp3'),
    'disco': ('Funky Disco Beats to Boogie/Woogie to', 'Fupi', 'funky-disco-beats-to-boogiewoogie-to', 'https://opengameart.org/sites/default/files/funkydiscobeatstoboogieslashwoogieto.flac'),
    'hot-springs': ('Hot Springs Town', 'kistol', 'hot-springs-town', 'https://opengameart.org/sites/default/files/hot_spring_town.flac'),
    'oriental': ('Asianoriental1', 'tozan', 'asianoriental1', 'https://opengameart.org/sites/default/files/asianoriental1_0.ogg'),
    'lasso-lady': ('Lasso Lady (seamless loop)', 'congusbongus', 'lasso-lady-seamless-loop', 'https://opengameart.org/sites/default/files/lassolady_4.ogg'),
    'spaghetti-western': ('Spaghetti Western', 'Spring Spring', 'spaghetti-western', 'https://opengameart.org/sites/default/files/spagetti%20western_0.ogg'),
    'underwater': ('Underwater Theme', 'Spring Spring', 'underwater-theme-1', 'https://opengameart.org/sites/default/files/underwater%20theme%202nd%20variation%20%28my%20preferred%29_1.ogg'),
    'deep-sea': ('Deep Sea', 'umplix', 'deep-sea', 'https://opengameart.org/sites/default/files/deep_sea.wav'),
    'winning-race': ('Winning the Race', 'section31', 'winning-the-race', 'https://opengameart.org/sites/default/files/S31-Winning%20the%20Race.ogg'),
    'midnight-drive': ('Midnight Drive', 'congusbongus', 'midnight-drive', 'https://opengameart.org/sites/default/files/midnight_drive.ogg'),
    'virtual-rush': ('Virtual Rush', 'vitalezzz', 'virtual-rush', 'https://opengameart.org/sites/default/files/virtual_rush_0.wav'),
    'party-sector': ('Party Sector', 'Joth', 'party-sector', 'https://opengameart.org/sites/default/files/Party%20Sector.mp3'),
    'circus': ('Taking you to the Circus', 'pro-sensory', 'taking-you-to-the-circus', 'https://opengameart.org/sites/default/files/taking_you_to_the_circus_mastered_0.mp3'),
    'gypsy': ('GypsyAlex', 'pro-sensory', 'gypsyalex', 'https://opengameart.org/sites/default/files/GypsyAlex%20_0.mp3'),
    'arcade-metal': ('Synth/Metal Climax Theme', 'gradoa', 'synthmetal-climax-theme', 'https://opengameart.org/sites/default/files/Arcade%20Metal_0.ogg'),
    'pursuit': ('Determined Pursuit (epic orchestra loop)', 'emmama', 'determined-pursuit-epic-orchestra-loop', 'https://opengameart.org/sites/default/files/determined_pursuit_loop.wav'),
    'crystal-cave': ('Crystal Cave', 'pro-sensory', 'crystal-cave', 'https://opengameart.org/sites/default/files/crystal_cave.mp3'),
    'signal-pursuit': ('Signal Pursuit', 'vitalezzz', 'signal-pursuit', 'https://opengameart.org/sites/default/files/signal_pursuit.wav'),
    'triumphant': ('Triumphant', 'emmama', 'triumphant', 'https://opengameart.org/sites/default/files/triumphant_0.mp3'),
}
SEAMLESS = {'island', 'lasso-lady', 'pursuit'}  # published as loops: used whole, no crossfade
LOOP_MAX = 95.0  # seconds of each track kept, to keep the app small

# ------------------------------------------------------------------ the games
# code -> (music, open sting, win jingle). Stings and jingles are named 'k:<kenney jingle>' or 'm:<mixkit id>'.
GAMES = {
    'HOT_7S': ('rhythm-factory', 'k:SAX10', 'm:1986'),
    'SEVEN_STARS_DELUXE': ('rhythm-factory', 'k:NES09', 'm:2015'),
    'QUICK_HIT': ('rhythm-factory', 'k:HIT16', 'm:2021'),
    'LUXURY_LIFE': ('midnight-cruiser', 'k:SAX15', 'm:2000'),
    'DIAMOND_WILDS': ('midnight-cruiser', 'k:SAX16', 'm:2019'),
    'VELVET_21': ('coffee-house', 'k:SAX00', 'm:1938'),
    'ROULETTE': ('coffee-house', 'k:SAX08', 'm:1934'),
    'MIDNIGHT_BARS': ('mister-blues', 'k:SAX11', 'm:2013'),
    'SIMPLE_DOLLAR': ('funky-house', 'k:SAX09', 'm:1999'),
    'MONEY_MONSOON': ('funky-house', 'k:SAX06', 'm:1936'),
    'HEXA_KENO': ('funky-house', 'k:NES08', 'm:2058'),
    'DYNAMITE_VAULT': ('heavy-heist', 'k:HIT11', 'm:1980'),
    'BREAK_THE_BANK': ('heavy-heist', 'k:HIT06', 'm:1989'),
    'FRUIT_RUSH': ('island', 'k:STEEL00', 'm:2018'),
    'CITRUS_COAST': ('reggae', 'k:STEEL16', 'm:2017'),
    'SOLAR_SEVENS': ('disco', 'k:STEEL15', 'm:2016'),
    'TRIPLE_MATCH_SCRATCH': ('disco', 'k:PIZZA16', 'm:2020'),
    'JADE_FORTUNE': ('hot-springs', 'k:STEEL06', 'm:2060'),
    'BAMBOO_PANDA': ('hot-springs', 'k:PIZZA15', 'm:2069'),
    'LUCKY_FIRE_BLITZ': ('oriental', 'k:HIT04', 'm:2065'),
    'WILD_BUFFALO': ('lasso-lady', 'k:HIT00', 'm:1992'),
    'SHERIFFS_GOLD': ('spaghetti-western', 'k:STEEL10', 'm:2038'),
    'DRAGON_TIDE': ('underwater', 'k:STEEL11', 'm:866'),
    'KRAKENS_DEEP': ('deep-sea', 'k:STEEL09', 'm:3217'),
    'SHARK_FRENZY': ('winning-race', 'k:NES03', 'm:2069'),
    'GALAXY_KENO': ('midnight-drive', 'k:NES10', 'm:2018'),
    'STARBALL_KENO': ('midnight-drive', 'k:NES01', 'm:2015'),
    'ASCENT_CRASH': ('virtual-rush', 'k:NES04', 'm:1999'),
    'TEN_X_TRIPLE': ('party-sector', 'k:NES02', 'm:2021'),
    'CARNIVAL_WHEEL': ('circus', 'k:PIZZA00', 'm:1934'),
    'COIN_CLIMB': ('circus', 'k:PIZZA11', 'm:2069'),
    'PIAZZA_7S': ('gypsy', 'k:PIZZA06', 'm:2000'),
    'LOTERIA_SCRATCH': ('gypsy', 'k:PIZZA10', 'm:2020'),
    'BLAZING_HIT': ('arcade-metal', 'k:HIT07', 'm:2016'),
    'INFERNO_JACKPOT': ('arcade-metal', 'k:HIT16', 'm:1986'),
    'VEGAS_JACKPOT_DEVIL_HEART': ('pursuit', 'k:HIT11', 'm:2065'),
    'CRYSTAL_QUARRY': ('crystal-cave', 'k:PIZZA09', 'm:2019'),
    'PRISM_DROP': ('crystal-cave', 'k:NES16', 'm:866'),
    'GEM_SWEEP': ('signal-pursuit', 'k:NES06', 'm:1938'),
    'STARS_STRIPES_7S': ('triumphant', 'k:HIT06', 'm:1992'),
}
# The scene loops (the lobby, and any game without its own sound).
SCENES = {'lobby': 'wednesday-night', 'slots': 'rhythm-factory', 'roulette': 'coffee-house', 'crash': 'virtual-rush', 'fish': 'underwater'}


# ------------------------------------------------------------------ fetching and decoding
def fetch(url, name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print('  download', url)
        with urllib.request.urlopen(url, timeout=300) as response, open(path + '.part', 'wb') as out:
            shutil.copyfileobj(response, out)
        os.replace(path + '.part', path)
    return path


def kenney(pack, stem):
    folder = os.path.join(CACHE, 'kenney-' + pack)
    if not os.path.isdir(folder):
        with zipfile.ZipFile(fetch(KENNEY[pack], f'kenney-{pack}.zip')) as z:
            for member in z.namelist():  # extract audio only, and never outside the folder
                if member.lower().endswith(('.ogg', '.wav')) and '..' not in member:
                    target = os.path.join(folder, os.path.basename(member))
                    os.makedirs(folder, exist_ok=True)
                    with z.open(member) as src, open(target, 'wb') as dst:
                        shutil.copyfileobj(src, dst)
    for ext in ('.ogg', '.wav'):
        path = os.path.join(folder, stem + ext)
        if os.path.exists(path):
            return path
    raise FileNotFoundError(f'{pack}/{stem}')


def mixkit(number):
    return fetch(f'https://assets.mixkit.co/active_storage/sfx/{number}/{number}.wav', f'mixkit-{number}.wav')


def decode(path, channels=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', str(channels), '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    return x.reshape(-1, channels) if channels > 1 else x


def source(ref):
    kind, name = ref.split(':', 1)
    if kind == 'm':
        return decode(mixkit(int(name)))
    if kind == 'k':
        return decode(kenney('jingles', 'jingles_' + name))
    pack, stem = name.split('/', 1)
    return decode(kenney(pack, stem))


# ------------------------------------------------------------------ shaping
def trim(x, start=0.0, end=None, gate=0.003):
    """The part from start to end (seconds), with silence before the first sound cut away."""
    x = x[int(start * SR):int(end * SR) if end else None]
    loud = np.where(np.abs(x) > gate)[0]
    return x[loud[0]:loud[-1] + 1] if len(loud) else x


def fade(x, inn=0.003, out=0.04):
    x = x.copy()
    a, b = min(len(x), int(inn * SR)), min(len(x), int(out * SR))
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b) ** 2
    return x


def pitch(x, ratio):
    """Up (ratio > 1) or down by resampling, which shortens or lengthens the sound with it."""
    if abs(ratio - 1) < 1e-6: return x
    positions = np.arange(0, len(x) - 1, ratio)
    return np.interp(positions, np.arange(len(x)), x)


def peak(x, level=0.89):
    m = np.max(np.abs(x)) or 1
    return x * (level / m)


def mix(length, *parts):
    """Layers (at seconds, sound, gain) into one buffer."""
    out = np.zeros(int(length * SR))
    for at, sound, gain in parts:
        i = int(at * SR)
        n = min(len(sound), len(out) - i)
        if n > 0: out[i:i + n] += sound[:n] * gain
    return out


def loudness(x):
    """Integrated loudness in LUFS, measured by ffmpeg's EBU R128 meter."""
    tmp = os.path.join(CACHE, '_measure.wav')
    write_wav(tmp, x)
    err = subprocess.run(['ffmpeg', '-v', 'info', '-i', tmp, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', err)[-1])


def limit(x, ceiling=0.95):
    """A soft ceiling: untouched below 80% of it, gently rounded above."""
    knee = ceiling * 0.8
    y = x.copy()
    over = np.abs(y) > knee
    y[over] = np.sign(y[over]) * (knee + (ceiling - knee) * np.tanh((np.abs(y[over]) - knee) / (ceiling - knee)))
    return y


def write_wav(path, x):
    x = np.clip(x, -1, 1)
    channels = 1 if x.ndim == 1 else x.shape[1]
    pcm = (x * 32767).astype('<i2').tobytes()
    with open(path, 'wb') as f:
        f.write(b'RIFF' + (36 + len(pcm)).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little'))
        f.write((1).to_bytes(2, 'little') + channels.to_bytes(2, 'little') + SR.to_bytes(4, 'little'))
        f.write((SR * 2 * channels).to_bytes(4, 'little') + (2 * channels).to_bytes(2, 'little') + (16).to_bytes(2, 'little'))
        f.write(b'data' + len(pcm).to_bytes(4, 'little') + pcm)


def write_m4a(path, x, bitrate):
    tmp = path + '.wav'
    write_wav(tmp, x)
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(bitrate), '-q', '127', tmp, path], check=True)
    os.remove(tmp)


# ------------------------------------------------------------------ the effects
def effects():
    glass = trim(source('x:interface/glass_001'))
    tick = trim(source('x:interface/tick_004'))
    gem_notes = [659, 784, 880, 1047, 1175, 1319, 1568, 1760, 2093, 2349]
    fx = {
        'tap': fade(trim(source('x:interface/click_001')), out=.01),
        'chime': fade(glass, out=.08),
        'spin': fade(trim(source('m:1930'), .05, 2.45), .02, .35),
        'reel-land': fade(trim(source('m:2857'), 0, .32), out=.06),
        'reel-stop': fade(trim(source('x:scifi/impactMetal_000'), 0, .4), out=.12),
        'tease': fade(trim(source('m:576'), 1.0, 2.9), .3, .3),
        'lose': fade(trim(source('x:interface/drop_004')), out=.05) * .55,
        'win-small': fade(trim(source('m:2020')), out=.2),
        'win-good': fade(trim(source('m:1992'), 0, 2.2), out=.4),
        'win-big': fade(trim(source('m:1928'), 0, 3.4), out=.6),
        'bigwin': fade(trim(source('m:1991'), 0, 4.6), out=.8),
        'crash': fade(trim(source('m:1694')), out=.3),
        'cashout': fade(trim(source('m:1999')), out=.3),
        'coins': fade(trim(source('m:1993')), out=.15),
        'shot': fade(trim(source('x:scifi/laserSmall_000')), out=.05) * .7,
        'message': fade(trim(source('m:933'), 0, 1.3), out=.4),
        'fanfare': fade(trim(source('m:2067')), out=.5),
        'tick': fade(tick, out=.01) * .7,
        'card': fade(trim(source('x:casino/card-place-1')), out=.03),
        'slot-low': fade(trim(source('x:interface/drop_002')), out=.04) * .6,
        'slot-win': fade(trim(source('m:2069')), out=.15),
        'slot-big': fade(trim(source('m:2021')), out=.2),
    }
    for i, note in enumerate(gem_notes):  # a glass note a pentatonic step higher for each gem
        fx[f'gem-{i + 1}'] = fade(pitch(glass, note / 880), out=.06)
    for i in range(8):  # pegs: a tick that climbs toward the slots
        fx[f'peg-{i + 1}'] = fade(pitch(tick, 1 + i * .09), out=.01) * .6
    # The app's opening, on AppIntro's beats: the rise, the landing at 0.8 s, the coins, the glitter, the bling.
    rise = fade(trim(source('m:576'), .2, 2.2), .1, .05)
    fx['intro'] = fade(mix(4.4,
        (0.0, pitch(rise, 1.0)[:int(.8 * SR)], .7),
        (0.78, trim(source('x:scifi/lowFrequency_explosion_000')), .9),
        (0.80, trim(source('x:scifi/impactMetal_001')), .5),
        (0.75, trim(source('m:1993')), .8),
        (1.60, trim(source('m:2352'), 1.0), 1.4),
        (1.90, trim(source('m:2067')), .9)), out=.6)
    return {name: peak(sound, .89 if name not in ('lose', 'tick', 'shot', 'slot-low') else .6) for name, sound in fx.items()}


def music(name):
    title, author, _, url = MUSIC[name]
    x = decode(fetch(url, 'music-' + name + os.path.splitext(url)[1].replace('%20', '')), channels=2)
    mono = np.abs(x).mean(1)
    loud = np.where(mono > 0.004)[0]
    x = x[loud[0]:loud[-1] + 1]  # the silence at either end would be a gap in the loop
    if name in SEAMLESS and len(x) <= LOOP_MAX * SR:
        loop = x
    else:
        # Cut to length, then lay the last few seconds over the start so the end runs into the beginning unheard.
        keep = min(len(x), int(LOOP_MAX * SR))
        overlap = int(4 * SR)
        body = x[:keep].copy()
        tail = body[-overlap:]
        body = body[:-overlap]
        ramp = np.linspace(0, 1, overlap)[:, None]
        body[:overlap] = body[:overlap] * np.sqrt(ramp) + tail * np.sqrt(1 - ramp)
        loop = body
    gain = 10 ** ((-16 - loudness(loop)) / 20)
    return limit(loop * gain)


# ------------------------------------------------------------------ writing
def main():
    sounds = os.path.join(ROOT, 'assets/sounds')
    web = os.path.join(WEB, 'public/sounds') if os.path.isdir(os.path.join(WEB, 'src')) else None
    for folder in ('music', 'stings'):
        shutil.rmtree(os.path.join(sounds, folder), ignore_errors=True); os.makedirs(os.path.join(sounds, folder))
        if web: shutil.rmtree(os.path.join(web, folder), ignore_errors=True); os.makedirs(os.path.join(web, folder))
    if web: os.makedirs(os.path.join(web, 'sfx'), exist_ok=True)

    print('effects')
    for name, sound in effects().items():
        write_wav(os.path.join(sounds, name + '.wav'), sound)
        if web: write_m4a(os.path.join(web, 'sfx', name + '.m4a'), sound, 96000)
        print(f'  {name:10s} {len(sound) / SR:4.2f}s')
    if web: shutil.copy(os.path.join(web, 'sfx', 'intro.m4a'), os.path.join(web, 'intro.m4a'))

    print('music')
    for name in sorted({m for m, _, _ in GAMES.values()} | set(SCENES.values())):
        loop = music(name)
        write_m4a(os.path.join(sounds, 'music', name + '.m4a'), loop, 96000)
        if web: shutil.copy(os.path.join(sounds, 'music', name + '.m4a'), os.path.join(web, 'music', name + '.m4a'))
        print(f'  {name:18s} {len(loop) / SR:5.1f}s')

    print('stings')
    stings = sorted({s for _, o, w in GAMES.values() for s in (o, w)})
    for ref in stings:
        sound = fade(trim(source(ref)), out=.25)
        if len(sound) > 3.2 * SR: sound = fade(sound[:int(3.2 * SR)], out=.5)
        sound = peak(sound, .85)
        file = ref.replace(':', '-')
        write_m4a(os.path.join(sounds, 'stings', file + '.m4a'), sound, 96000)
        if web: shutil.copy(os.path.join(sounds, 'stings', file + '.m4a'), os.path.join(web, 'stings', file + '.m4a'))

    # The tables both apps read.
    req = lambda path: f"require('../assets/sounds/{path}')"
    lines = [f"  {code}: {{ music: {req(f'music/{m}.m4a')}, open: {req('stings/' + o.replace(':', '-') + '.m4a')}, win: {req('stings/' + w.replace(':', '-') + '.m4a')} }},"
             for code, (m, o, w) in GAMES.items()]
    scenes = ', '.join(f"{k}: {req(f'music/{v}.m4a')}" for k, v in SCENES.items())
    styles = {code: f'{MUSIC[m][0]} by {MUSIC[m][1]}' for code, (m, _, _) in GAMES.items()}
    with open(os.path.join(ROOT, 'src/gameSounds.ts'), 'w') as f:
        f.write(f"""// Generated by scripts/make-library-sounds.py: do not edit by hand.
/** Each game's own sound: its music loop, the sting when it opens, and its win jingle. */
export type GameSoundSet = {{ music: number; open: number; win: number }};
export const GAME_SOUNDS: Record<string, GameSoundSet> = {{
{chr(10).join(lines)}
}};
/** The scene loops: the lobby, and any game without a sound of its own. */
export const SCENE_MUSIC = {{ {scenes} }};
/** The music each game plays, for the admin and the docs. */
export const GAME_STYLES: Record<string, string> = {json.dumps(styles, indent=2)};
""")
    if web:
        table = {code: {'music': f'/sounds/music/{m}.m4a', 'open': f"/sounds/stings/{o.replace(':', '-')}.m4a", 'win': f"/sounds/stings/{w.replace(':', '-')}.m4a"}
                 for code, (m, o, w) in GAMES.items()}
        with open(os.path.join(WEB, 'src/gameSounds.ts'), 'w') as f:
            f.write(f"""// Generated by mobile/scripts/make-library-sounds.py: do not edit by hand.
/** Each game's own sound: its music loop, the sting when it opens, and its win jingle. */
export const GAME_SOUNDS: Readonly<Record<string, {{ music: string; open: string; win: string }}>> = {json.dumps(table, indent=2)}
/** The scene loops: the lobby, and any game without a sound of its own. */
export const SCENE_MUSIC: Readonly<Record<string, string>> = {json.dumps({k: f'/sounds/music/{v}.m4a' for k, v in SCENES.items()})}
""")
    credits()
    print('done')


def credits():
    used_mixkit = sorted({int(r[2:]) for _, o, w in GAMES.values() for r in (o, w) if r.startswith('m:')} |
                         {1930, 2857, 576, 2020, 1992, 1928, 1991, 1694, 1999, 1993, 933, 2067, 2352, 2069, 2021})
    rows = [f'| {MUSIC[k][0]} | {MUSIC[k][1]} | CC0 | https://opengameart.org/content/{MUSIC[k][2]} |' for k in sorted(MUSIC)]
    text = f"""# Sound credits

Every sound in the app and on the website comes from a free library that allows commercial use without credit.
We list them anyway. `mobile/scripts/make-library-sounds.py` downloads and builds them.

## Music (OpenGameArt, CC0 1.0: public domain)

| Track | Author | Licence | Page |
|---|---|---|---|
{chr(10).join(rows)}

## Sound effects

- **Kenney** (CC0 1.0): {', '.join(f'[{k}]({v})' for k, v in KENNEY_PAGES.items())}.
- **Mixkit**, under the [Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree): commercial use and use
  in video games allowed, no credit needed. The sounds may not be redistributed on their own, so only the finished game
  files are kept here. Used: {', '.join(f'{MIXKIT.get(i, i)} ({i})' for i in used_mixkit)}.
"""
    for folder in (os.path.join(ROOT, 'assets/sounds'), os.path.join(WEB, 'public/sounds')):
        if os.path.isdir(folder):
            with open(os.path.join(folder, 'CREDITS.md'), 'w') as f: f.write(text)


if __name__ == '__main__':
    sys.exit(main())
