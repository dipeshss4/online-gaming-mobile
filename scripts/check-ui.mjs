/**
 * Checks the app's layout at phone size against the web preview, so a screen that scrolls sideways, text too
 * small to read, or a control too small to tap is caught before a device build.
 *
 *   npm start -- --web --port 8090          # in one terminal
 *   node scripts/check-ui.mjs               # in another (needs playwright: npx playwright install chromium)
 *
 * The whole run takes over ten minutes. PART=1 to PART=5 each run a fifth of it, and all five can run at once (give each
 * its own SHOT_DIR or the same one: no two write the same file but the sign-in and first lobby shots).
 *
 * The API is mocked here, so it needs no backend and no account. PREVIEW_URL and SHOT_DIR override the
 * defaults. It exits non-zero when it finds something, and writes a screenshot of every screen it visits.
 */
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:8090/'
const OUT = process.env.SHOT_DIR || 'ui-shots'
mkdirSync(OUT, { recursive: true })
// The shipped site content, so the mock serves what a real backend would. When this app is checked out on its
// own, the copy below the fallback is enough for a layout check.
let defaults
try { defaults = JSON.parse(readFileSync(new URL('../../src/main/resources/site-content-defaults.json', import.meta.url), 'utf8')) }
catch { defaults = { brand: { logoGlyph: '7', tagline: 'THE ORIGINAL COLLECTION', creditsLabel: 'DEMO CREDITS', demoBadge: 'DEMO PLAY', legalNotice: '18+ CONCEPT EXPERIENCE · DEMO CREDITS HAVE NO CASH VALUE', footerNote: 'Play for the experience. Demo credits only.' },
  signIn: { formKicker: "MEMBERS' ENTRANCE", loginTitle: 'Welcome back.', loginSubtitle: 'Your next game is waiting.', registerTitle: 'Join the floor.', registerSubtitle: 'Create your demo player account.', registrationClosed: 'New accounts are paused right now.' },
  lobby: { welcomeLabel: 'THE ORIGINAL COLLECTION', heroEnabled: true, featuredGameCode: 'HOT_7S', heroEyebrow: 'IN THE SPOTLIGHT', heroHeadline: 'A classic feeling.', heroAccent: 'A fresh spin.', heroBody: 'Discover {game} and find your rhythm.', heroNote: 'PLAY WITH DEMO CREDITS · NO CASH VALUE', heroArtLabel: 'ONLINE GAME ORIGINAL', quickLinkTitle: 'Your game. Your pace.', quickLinkBody: 'Original games, one demo wallet.', libraryEyebrow: 'FIND YOUR NEXT FAVORITE', defaultBadge: 'ONLINE GAME ORIGINAL' } } }
const PART = process.env.PART || ''
const part = n => !PART || PART === String(n)
const findings = []
let luxuryRounds = 0, luxuryFree = false, diamondRounds = 0, monsoonRounds = 0
const now = new Date().toISOString()

// The welcome pop-up and new-message pop-up are switched off until their own scenario, so they do not cover the
// screens the layout checks look at.
const site = { platformName: 'Online Game', supportEmail: 'support@example.com', currency: 'USD', registrationEnabled: true, maintenanceMode: false, content: { ...defaults, promo: { ...(defaults.promo || {}), enabled: false } } }
const promoOn = { enabled: true, imageId: '', title: 'WELCOME', intro: 'Your lucky floor is open', amount: '$20', amountLabel: 'BONUS', body: 'Spin the reels, chase the multiplier, and find the game that feels lucky tonight.', gameCode: 'HOT_7S', gameLine: "Let's try {game} first!", button: 'Play now' }
// Support chat (Support.tsx): one chat staff answered, with a screenshot on each side.
const supportTicket = { id: 's1', number: 1001, topic: 'DEPOSIT', subject: 'My deposit of 50 has not arrived', status: 'ANSWERED', createdAt: now, updatedAt: now, unread: true,
  lastMessage: 'Thanks, could you send the bank statement line too?' }
const supportThreadView = { ticket: supportTicket, messages: [
  { id: 'sm1', kind: 'PLAYER', author: 'You', body: 'My deposit of 50 has not arrived. Here is the receipt.', attachment: { id: 'sa1', width: 360, height: 640 }, createdAt: now },
  { id: 'sm2', kind: 'STAFF', author: 'Maya', body: 'Thanks, could you send the bank statement line too?', attachment: null, createdAt: now },
] }
// A 1×1 PNG: the screenshot is only there to be fetched with the token and drawn.
const supportPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const supportImageAuth = []
let inboxView = { unread: 0, messages: [{ id: 'm0', title: 'Welcome to the floor', body: 'Thanks for joining.', createdAt: now, read: true }] }
const inboxReads = []
const identity = { userId: 'u1', email: 'player@example.com', role: 'USER', permissions: [] }
const engine = {
  layout: 'REEL_3', symbols: ['7', 'BAR', 'CHERRY', 'LEMON', 'BELL'], payline: [0, 1, 2],
  rules: ['Three reels and one center payline.', 'Payouts are total returns, including the stake.'],
  paytable: [{ label: 'Three 7s', multiplier: 50 }, { label: 'Any other three matching', multiplier: 5 }, { label: 'First two reels matching', multiplier: 1.5 }]
}
let jadeSelection = null, titanSelection = null
const games = [
  { code: 'HOT_7S', name: 'Hot 7s', description: 'Turn up the heat on a classic three-reel cabinet.', minStake: 0.1, maxStake: 50, engineType: 'SLOT', featuredSymbol: '7', engine, presentation: { eyebrow: 'House original', tagline: 'Turn up the heat', badge: 'POPULAR', tileSubtitle: 'Slots · From 0.10 credits', collection: 'Originals' } },
  { code: 'FRUIT_RUSH', name: 'Fruit Rush', description: 'One line.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: 'SEVEN',
    engine: { layout: 'CLASSIC_3X3', symbols: ['STAR', 'BAR', 'SEVEN', 'DRAGON', 'MELON', 'GRAPE', 'PINEAPPLE', 'PLUM', 'ORANGE', 'LEMON', 'CHERRY', 'SCATTER'], payline: [], rules: ['One line.'], lines: [[3, 4, 5]],
      art: { freeSpins: '10,10,10', freeMultiplier: '3', freeNote: '3 or more anywhere: 10 medal games, every win x3' },
      paytable: [{ label: 'Three lucky stars', pattern: ['STAR', 'STAR', 'STAR'], multiplier: 250 }, { label: 'Three BARs', pattern: ['BAR', 'BAR', 'BAR'], multiplier: 100 }, { label: 'Three 7s', pattern: ['SEVEN', 'SEVEN', 'SEVEN'], multiplier: 75 }, { label: 'Three dragon fruit', pattern: ['DRAGON', 'DRAGON', 'DRAGON'], multiplier: 50 }, { label: 'Three watermelons', pattern: ['MELON', 'MELON', 'MELON'], multiplier: 15 }, { label: 'Three grapes', pattern: ['GRAPE', 'GRAPE', 'GRAPE'], multiplier: 10 }, { label: 'Three pineapples', pattern: ['PINEAPPLE', 'PINEAPPLE', 'PINEAPPLE'], multiplier: 5 }, { label: 'Three plums', pattern: ['PLUM', 'PLUM', 'PLUM'], multiplier: 4 }, { label: 'Three oranges', pattern: ['ORANGE', 'ORANGE', 'ORANGE'], multiplier: 3 }, { label: 'Three lemons', pattern: ['LEMON', 'LEMON', 'LEMON'], multiplier: 2 }, { label: 'Three cherries', pattern: ['CHERRY', 'CHERRY', 'CHERRY'], multiplier: 1 }] },
    presentation: { eyebrow: 'House original', tagline: 'A fresh spin', badge: 'NEW', tileSubtitle: '10 MEDAL GAMES · WINS X3', collection: 'Originals' } },
  { code: 'JADE_FORTUNE', name: 'Jade Fortune', description: '243 ways.', minStake: 0.3, maxStake: 30, engineType: 'WAYS_5X3', featuredSymbol: 'KOI',
    engine: { layout: 'WAYS_5X3', symbols: ['CRANE', 'LION', 'KOI', 'TURTLE', 'ENVELOPE', 'A', 'K', 'Q', 'J', '10', '9', 'WILD', 'COIN'], payline: [], rules: ['Five reels of three rows pay 243 ways.'], lines: [],
      art: { WHITE: '25:2/3/5', RED: '20:3/5/8', BLACK: '15:5/8/10', BLUE: '13:8/10/15', GOLD: '10:10/15/30' }, paytable: [] },
    presentation: { eyebrow: 'House original', tagline: 'Choose your dragon', badge: 'NEW · 243 WAYS', tileSubtitle: 'PICK YOUR DRAGON', collection: 'Originals' } },
  { code: 'CITRUS_COAST', name: 'Citrus Coast', description: '30 lines.', minStake: 0.3, maxStake: 30, engineType: 'LINES_30', featuredSymbol: 'CHERRY',
    engine: { layout: 'LINES_30', symbols: ['BAR', 'CHERRY', 'LEMON', 'PLUM', 'MELON', 'GRAPE', 'ORANGE', 'WILD', 'SEVENS', 'LUCKY'], payline: [], rules: ['Five reels of three rows and 30 lines.'], lines: [],
      art: { PRIZE_LUCKY: '2000', freeGames: '10', freeFactor: '2' }, paytable: [] },
    presentation: { eyebrow: 'House original', tagline: 'Thirty lines of fruit', badge: 'NEW', tileSubtitle: '30 LINES · 777 FREE GAMES', collection: 'Originals' } },
  { code: 'MIDNIGHT_BARS', name: 'Jungle Titan', description: '1,600 ways.', minStake: 0.3, maxStake: 30, engineType: 'SHAPED_6', featuredSymbol: 'WILD',
    engine: { layout: 'SHAPED_6', symbols: ['HELMET', 'AMBER', 'IDOL', 'CAMERA', 'SHIP', 'TOTEM', 'A', 'K', 'Q', 'J', '10', 'WILD', 'TOWER'], payline: [], rules: ['Six reels pay 1,600 ways.'], lines: [],
      art: { rows: '5,5,4,4,2,2', freeRows: '5,5,5,5,4,4', GREEN: '15', BLUE: '10', RED: '5' }, paytable: [] },
    presentation: { eyebrow: 'House original', tagline: 'Wake the titan', badge: 'NEW · 1,600 WAYS', tileSubtitle: 'PICK YOUR TITAN', collection: 'Originals' } },
  { code: 'SOLAR_SEVENS', name: 'Cheeky Monkey', description: '20 lines.', minStake: 0.2, maxStake: 40, engineType: 'LINES_5X4', featuredSymbol: 'WILD',
    engine: { layout: 'LINES_5X4', symbols: ['BANANA', 'TOUCAN', 'SNAKE', 'DRUM', 'TIKI', 'A', 'K', 'Q', 'J', '10', 'WILD', 'MADMONKEY'], payline: [], rules: ['Five reels of four rows and 20 lines.'], lines: [],
      art: { freeSpins: '10', freeFactor: '3' }, paytable: [] },
    presentation: { eyebrow: 'House original', tagline: 'Go bananas', badge: 'NEW · 20 LINES', tileSubtitle: 'MAD MONKEY FREE SPINS', collection: 'Originals' } },
  { code: 'BAMBOO_PANDA', name: 'Bamboo Panda', description: '30 lines.', minStake: 0.3, maxStake: 30, engineType: 'PANDA_5X3', featuredSymbol: 'WILD',
    engine: { layout: 'PANDA_5X3', symbols: ['PANDA', 'CHARM', 'SHOOTS', 'A', 'K', 'Q', 'J', '10', 'WILD', 'POT'], payline: [], rules: ['Five reels of three rows and 30 lines.'], lines: [],
      art: { freeSpins: '5' }, paytable: [] },
    presentation: { eyebrow: 'House original', tagline: 'The panda walks the reels', badge: 'NEW · WALKING WILDS', tileSubtitle: 'WALKING WILD FREE SPINS', collection: 'Originals' } },
  { code: 'ROULETTE', name: 'Roulette', description: 'European single-zero table with multi-bet tickets.', minStake: 0.1, maxStake: 100, engineType: 'ROULETTE', engine: { ...engine, layout: 'ROULETTE' }, presentation: { tileSubtitle: 'Table · From 0.10 credits' } },
  { code: 'DRAGON_TIDE', name: 'Dragon Tide', description: 'Fish-table shooter.', minStake: 0.1, maxStake: 10, engineType: 'FISH', featuredSymbol: 'DRAGON',
    engine: { layout: 'FISH', symbols: ['SHRIMP', 'SHARK', 'DRAGON'], payline: [0, 1], rules: ['Each bullet costs the bet when it hits a creature.'],
      paytable: [['SHRIMP', 'Shrimp', 2], ['CLOWNFISH', 'Clownfish', 3], ['PUFFER', 'Pufferfish', 5], ['ANGELFISH', 'Angelfish', 8], ['TURTLE', 'Sea Turtle', 12], ['LANTERN', 'Lanternfish', 15],
        ['OCTOPUS', 'Octopus', 20], ['STINGRAY', 'Stingray', 30], ['SWORDFISH', 'Swordfish', 50], ['SHARK', 'Great Shark', 80], ['WHALE', 'Golden Whale', 120]].map(([code, label, multiplier]) => ({ label, multiplier, pattern: [code, 'HIT'] }))
        .concat([100, 150, 200, 300, 500].map(x => ({ label: `Tide Dragon ${x}x`, multiplier: x, pattern: ['DRAGON', `HIT${x}`] }))) },
    presentation: { glyph: '🐉', tileSubtitle: 'Fish table · Up to 500x' } },
  { code: 'KRAKENS_DEEP', name: "Kraken's Deep", description: 'Fish-table shooter.', minStake: 0.1, maxStake: 10, engineType: 'FISH', featuredSymbol: 'DRAGON',
    engine: { layout: 'FISH', symbols: ['SHRIMP', 'SHARK', 'DRAGON'], payline: [0, 1], rules: ['Each bullet costs the bet when it hits a creature.'],
      paytable: [['SHRIMP', 'Shrimp', 2], ['CLOWNFISH', 'Clownfish', 3], ['PUFFER', 'Pufferfish', 5], ['ANGELFISH', 'Angelfish', 8], ['TURTLE', 'Sea Turtle', 12], ['LANTERN', 'Lanternfish', 15],
        ['OCTOPUS', 'Octopus', 20], ['STINGRAY', 'Stingray', 30], ['SWORDFISH', 'Swordfish', 50], ['SHARK', 'Great Shark', 80], ['WHALE', 'Golden Whale', 120]].map(([code, label, multiplier]) => ({ label, multiplier, pattern: [code, 'HIT'] }))
        .concat([100, 150, 200, 300, 500].map(x => ({ label: `Tide Dragon ${x}x`, multiplier: x, pattern: ['DRAGON', `HIT${x}`] }))) },
    presentation: { glyph: '🐉', tileSubtitle: 'Fish table · Up to 500x' } },
  { code: 'VEGAS_JACKPOT_DEVIL_HEART', name: 'Vegas Jackpot: Devil Heart', description: 'Five lines, locking wilds.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_5L', featuredSymbol: 'SEVEN',
    engine: { layout: 'CLASSIC_5L', symbols: ['SEVEN', 'BAR3', 'BAR2', 'BAR1', 'WILD', 'X2', 'JACKPOT', 'BLANK'], payline: [], rules: ['Three reels and five fixed lines.'], paytable: [],
      lines: [[3, 4, 5], [0, 1, 2], [6, 7, 8], [0, 4, 8], [6, 4, 2]] },
    presentation: { badge: 'HOT', tileSubtitle: 'JACKPOT 10X–30X' } },
  { code: 'SEVEN_STARS_DELUXE', name: 'Seven Stars Deluxe', description: 'Five reels, twenty lines, wilds and free spins.', minStake: 0.2, maxStake: 100, engineType: 'VIDEO_5X3', featuredSymbol: '7',
    engine: { layout: 'VIDEO_5X3', symbols: ['7', 'BAR', 'BELL', 'STAR', 'WATERMELON', 'GRAPE', 'ORANGE', 'LEMON', 'CHERRY', 'WILD', 'SCATTER'], payline: [],
      rules: ['Five reels, three rows and twenty fixed lines.', 'Three or more SCATTER symbols anywhere award 8 free spins. Every free-spin win pays double.'],
      // The server's twenty lines (VideoSlotRules.LINE_ROWS), as cell indexes into a screen.
      lines: [[1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],[0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,0],
        [2,1,1,1,2],[1,0,1,2,1],[1,2,1,0,1],[0,1,0,1,0],[2,1,2,1,2],[1,1,0,1,1],[1,1,2,1,1],[0,2,0,2,0],[2,0,2,0,2],[0,2,2,2,0]].map(rows => rows.map((row, reel) => row * 5 + reel)),
      paytable: [['7', 'Sevens', 10, 40, 200], ['BAR', 'Bars', 5, 20, 80], ['WILD', 'Wilds', 20, 100, 500]].flatMap(([code, label, ...pays]) => pays.map((multiplier, i) => ({ label: `${i + 3} ${label}`, multiplier, pattern: Array(i + 3).fill(code) }))) },
    presentation: { eyebrow: 'DELUXE SERIES', badge: 'NEW · VIDEO SLOT', tileSubtitle: '20 LINES · FREE SPINS' } },
  { code: 'GALAXY_KENO', name: 'Galaxy Keno', description: 'Mark up to ten numbers.', minStake: 0.1, maxStake: 2, engineType: 'KENO', featuredSymbol: 'STAR',
    engine: { layout: 'KENO', symbols: Array.from({ length: 80 }, (_, i) => String(i + 1)), payline: [], rules: ['Mark 1 to 10 numbers from 1 to 80, then play.'],
      paytable: [[1, 1, 3.8], [2, 2, 15.8], [3, 2, 2.5], [3, 3, 43]].map(([picks, hits, multiplier]) => ({ label: `${picks} picks, ${hits} hits`, multiplier, pattern: [`PICK${picks}`, `HIT${hits}`] })) },
    presentation: { glyph: '🎱', badge: 'NEW · KENO', tileSubtitle: 'UP TO 10,000X' } },
  { code: 'TRIPLE_MATCH_SCRATCH', name: 'Triple Match', description: 'Scratch ticket.', minStake: 0.1, maxStake: 5, engineType: 'SCRATCH', featuredSymbol: 'STAR',
    engine: { layout: 'SCRATCH_MATCH3', symbols: ['P1', 'P3', 'P10', 'P30', 'P100', 'X3'], payline: [], rules: ['Find three matching amounts to win.'],
      paytable: [['P100', 100], ['P30', 30], ['P10', 10], ['P3', 3], ['P1', 1]].map(([p, m]) => ({ label: `Three ${m}x`, multiplier: m, pattern: [p, p, p] })) },
    presentation: { badge: 'NEW · SCRATCHER', tileSubtitle: 'WIN UP TO 300X' } },
  { code: 'LOTERIA_SCRATCH', name: 'Lotería', description: 'Scratch ticket.', minStake: 0.1, maxStake: 15, engineType: 'SCRATCH', featuredSymbol: 'STAR',
    engine: { layout: 'SCRATCH_LOTERIA', symbols: [], payline: [], rules: ['Called cards on your tabla are marked.'], paytable: [{ label: 'The four corners', multiplier: 2, pattern: ['CORNERS'] }] },
    presentation: { badge: 'NEW · SCRATCHER', tileSubtitle: 'BIG X PAYS 100X' } },
  { code: 'BREAK_THE_BANK', name: 'Break the Bank', description: 'Fire Link.', minStake: 0.2, maxStake: 10, engineType: 'FIRE_LINK', featuredSymbol: '7',
    engine: { layout: 'FIRE_LINK', symbols: ['SEVEN', 'BAR', 'BELL', 'STAR', 'ORANGE', 'CHERRY', 'WILD', 'F1', 'F2', 'MINI'], payline: [], rules: ['Six fireballs start the Fire Link.'], paytable: [] },
    presentation: { badge: 'NEW · FIRE LINK', tileSubtitle: 'GRAND 1,000X' } },
  { code: 'STARS_STRIPES_7S', name: "Stars & Stripes 7s", description: 'Classic reels.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: '7',
    engine: { layout: 'CLASSIC_3X3', symbols: ['RED7', 'WHITE7', 'BLUE7', 'BAR3', 'BAR2', 'BAR1', 'BLANK'], payline: [], rules: ['Classic reels.'], lines: [[3, 4, 5]], paytable: [{ label: 'Red, white and blue 7s in order', pattern: ['RED7', 'WHITE7', 'BLUE7'], multiplier: 250 }, { label: 'Any three bars', pattern: ['BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3'], multiplier: 5 }] },
    presentation: { badge: 'NEW · CLASSIC' } },
  { code: 'WILD_BUFFALO', name: "Wild Buffalo", description: 'One line.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: 'BUFFALO',
    engine: { layout: 'CLASSIC_3X3', symbols: ['BAGS', 'BAR3', 'BAR2', 'BAR1', 'BUFFALO', 'A', 'K', 'Q', 'J', 'TEN', 'SCATTER'], payline: [], rules: ['One line.'], lines: [[3, 4, 5]],
      art: { freeSpins: '10,10,10', freeMultiplier: '1', freeNote: '3 or more anywhere: 10 free games with the BULL' },
      paytable: [{ label: 'Three BULLs', pattern: ['WILD2', 'WILD2', 'WILD2'], multiplier: 250 }, { label: 'Three money bags', pattern: ['BAGS', 'BAGS', 'BAGS'], multiplier: 250 },
        { label: 'Three triple BARs', pattern: ['BAR3', 'BAR3', 'BAR3'], multiplier: 100 }, { label: 'Three double BARs', pattern: ['BAR2', 'BAR2', 'BAR2'], multiplier: 75 },
        { label: 'Three single BARs', pattern: ['BAR1', 'BAR1', 'BAR1'], multiplier: 50 }, { label: 'Any three BARs', pattern: ['BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3'], multiplier: 15 },
        { label: 'Three buffalo', pattern: ['BUFFALO', 'BUFFALO', 'BUFFALO'], multiplier: 10 }, { label: 'Three aces', pattern: ['A', 'A', 'A'], multiplier: 5 },
        { label: 'Three kings', pattern: ['K', 'K', 'K'], multiplier: 4 }, { label: 'Three queens', pattern: ['Q', 'Q', 'Q'], multiplier: 3 },
        { label: 'Three jacks', pattern: ['J', 'J', 'J'], multiplier: 2 }, { label: 'Three 10s', pattern: ['TEN', 'TEN', 'TEN'], multiplier: 1 }] },
    presentation: { badge: 'BULL WILD' } },
  { code: 'QUICK_HIT', name: "Quick Hit", description: 'Rising curtains.', minStake: 0.2, maxStake: 20, engineType: 'RISE_5X6', featuredSymbol: 'QUICK',
    engine: { layout: 'RISE_5X6', symbols: ['INGOT', 'DRUM', 'CRACKER', 'PEACH', 'COIN', 'A', 'K', 'Q', 'J', '10', '9', 'QUICK', 'WILD', 'BONUS'], payline: [], rules: ['Curtains rise.'],
      lines: [], art: { quickPays: '1,3,10,40,100,500,1000', spins: '7,10,12,15,20' }, paytable: [] },
    presentation: { badge: '7,776 WAYS' } },
  { code: 'BLAZING_HIT', name: "Blazing Hit", description: 'Hits.', minStake: 0.25, maxStake: 25, engineType: 'HIT_5X3', featuredSymbol: '7',
    engine: { layout: 'HIT_5X3', symbols: ['G7', 'R7', 'BAR3', 'BAR2', 'BAR1', 'APPLE', 'CHERRY', 'LEMON', 'WILD', 'HIT', 'FREE'], payline: [], rules: ['Hits.'],
      lines: Array.from({ length: 25 }, (_, i) => [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2]][i % 5].map((row, reel) => row * 5 + reel)),
      art: { hitPays: '1,3,10,30,80,150,500', freeGames: '10' }, paytable: [] },
    presentation: { badge: 'HIT 500X' } },
  { code: 'SIMPLE_DOLLAR', name: "Simple Dollar", description: 'Numbers.', minStake: 0.1, maxStake: 20, engineType: 'NUMBER_3', featuredSymbol: '7',
    engine: { layout: 'NUMBER_3', symbols: ['1', '2', '5', '10', '0', '00', 'BLANK'], payline: [], rules: ['What you see is what you get.'], lines: [], art: { multipliers: '1,2,5,10' }, paytable: [] },
    presentation: { badge: 'NUMBER REELS' } },
  { code: 'DYNAMITE_VAULT', name: "Dynamite Vault", description: 'Vault.', minStake: 0.2, maxStake: 20, engineType: 'WAYS_5X4', featuredSymbol: '7',
    engine: { layout: 'WAYS_5X4', symbols: ['GOLD', 'CROOK', 'TYCOON', 'DRILL', 'BAG', 'A', 'K', 'Q', 'J', '10', '9', 'WILD', 'DYNAMITE'], payline: [], rules: ['Vault.'], lines: [],
      art: { MINI: '20', MINOR: '80', MAJOR: '200', GRAND: '1000' }, paytable: [] },
    presentation: { badge: 'GRAND 1,000X' } },
  { code: 'CARNIVAL_WHEEL', name: "Carnival Wheel 7s", description: 'Prize wheel.', minStake: 0.4, maxStake: 20, engineType: 'WHEEL_5X3', featuredSymbol: '7',
    engine: { layout: 'WHEEL_5X3', symbols: ['WILD', 'SEVEN', 'BAR3', 'BAR2', 'BAR1', 'CHERRY', 'DOLLAR', 'WHEEL', 'TICKET'], payline: [], rules: ['Prize wheel.'],
      lines: Array.from({ length: 40 }, (_, i) => [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2]][i % 5].map((row, reel) => row * 5 + reel)),
      art: { segments: '4,50,6,12.5,7.5,125,9,22.5,10,250,19,62.5,25' }, paytable: [] },
    presentation: { badge: 'PRIZE WHEEL' } },
  { code: 'TEN_X_TRIPLE', name: "10x Triple", description: 'Classic reels.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: '7',
    engine: { layout: 'CLASSIC_3X3', symbols: ['WILD10', 'WILD5', 'WILD3', 'WILD2', 'SEVEN', 'BELL', 'BAR3', 'BAR2', 'BAR1', 'BLANK', 'SCATTER'], payline: [], rules: ['Classic reels.'],
      lines: [[3, 4, 5], [0, 1, 2], [6, 7, 8], [0, 4, 8], [6, 4, 2]], art: { freeSpins: '7,7,7', freeMultiplier: '1', freeNote: '3 or more anywhere: 7 free spins, the middle reel all wilds' },
      paytable: [{ label: 'Three 10X wilds: grand jackpot', pattern: ['WILD10', 'WILD10', 'WILD10'], multiplier: 1000 },
        ...[0, 1, 2].map(at => ({ label: 'Mixed wilds, 10X the highest', pattern: [0, 1, 2].map(i => i === at ? 'WILD10' : 'WILD2|WILD3|WILD5|WILD10'), multiplier: 50 })),
        { label: 'Three 7s', pattern: ['SEVEN', 'SEVEN', 'SEVEN'], multiplier: 8 }, { label: 'Three double bars', pattern: ['BAR2', 'BAR2', 'BAR2'], multiplier: 1 },
        { label: 'Three single bars', pattern: ['BAR1', 'BAR1', 'BAR1'], multiplier: 0.5 }] },
    presentation: { badge: 'TRIPLE PAY' } },
  { code: 'PIAZZA_7S', name: "Piazza 7s", description: 'Classic reels.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: '7',
    engine: { layout: 'CLASSIC_3X3', symbols: ['GREEN7', 'WHITE7', 'RED7', 'BAR1', 'BAR2', 'BAR3', 'BLANK'], payline: [], rules: ['Classic reels.'], lines: [[3, 4, 5]], paytable: [{ label: 'Green, white and red 7s in order', pattern: ['GREEN7', 'WHITE7', 'RED7'], multiplier: 2500 }, { label: 'Any three 7s', pattern: ['GREEN7|WHITE7|RED7', 'GREEN7|WHITE7|RED7', 'GREEN7|WHITE7|RED7'], multiplier: 80 }, { label: 'Any green, any white, any red in order', pattern: ['GREEN7|BAR1', 'WHITE7|BAR2', 'RED7|BAR3'], multiplier: 20 }, { label: 'Any three bars', pattern: ['BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3'], multiplier: 5 }, { label: 'Three blanks', pattern: ['BLANK', 'BLANK', 'BLANK'], multiplier: 1 }] },
    presentation: { badge: 'NEW · CLASSIC' } },
  { code: 'DIAMOND_WILDS', name: "Diamond Wilds", description: 'Classic reels.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: '7',
    engine: { layout: 'CLASSIC_3X3', symbols: ['SEVEN', 'BAR3', 'BAR2', 'BAR1', 'CHERRY', 'BLANK', 'WILD2', 'WILD3', 'WILD5'], payline: [], rules: ['Classic reels.'], lines: [[3, 4, 5], [0, 1, 2], [6, 7, 8], [0, 4, 8], [6, 4, 2]], paytable: [{ label: 'Three 7s', pattern: ['SEVEN', 'SEVEN', 'SEVEN'], multiplier: 50 }, { label: 'Three cherries', pattern: ['CHERRY', 'CHERRY', 'CHERRY'], multiplier: 15 }, { label: 'Any three bars', pattern: ['BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3', 'BAR1|BAR2|BAR3'], multiplier: 5 }] },
    presentation: { badge: 'NEW · CLASSIC' } },
  { code: 'INFERNO_JACKPOT', name: "Inferno Jackpot", description: 'Classic reels.', minStake: 0.1, maxStake: 50, engineType: 'CLASSIC_3X3', featuredSymbol: '7',
    engine: { layout: 'CLASSIC_3X3', symbols: ['JACKPOT', 'FIRE7', 'SEVEN', 'BAR3', 'BAR2', 'BAR1', 'BLANK'], payline: [], rules: ['Classic reels.'], lines: [[3, 4, 5]], paytable: [{ label: 'Three JACKPOT flames', pattern: ['JACKPOT', 'JACKPOT', 'JACKPOT'], multiplier: 1000 }, { label: 'Three fire 7s', pattern: ['FIRE7', 'FIRE7', 'FIRE7'], multiplier: 100 }], art: { multipliers: '1,2,3,5,10' } },
    presentation: { badge: 'NEW · CLASSIC' } },
  { code: 'SHERIFFS_GOLD', name: "Sheriff's Gold", description: 'Hold and win in the West.', minStake: 0.2, maxStake: 10, engineType: 'FIRE_LINK', featuredSymbol: 'STAR',
    engine: { layout: 'FIRE_LINK', symbols: ['SEVEN', 'BAR', 'BELL', 'STAR', 'ORANGE', 'CHERRY', 'WILD', 'F1', 'F2', 'MINI'], payline: [], rules: ['Six sheriff stars start the Gold Rush.'], paytable: [] },
    presentation: { badge: 'NEW · HOLD & WIN', tileSubtitle: 'GRAND 1,000X' } },
  { code: 'MONEY_MONSOON', name: 'Money Monsoon', description: 'Cash rains; the vault collects.', minStake: 0.15, maxStake: 30, engineType: 'CASH_5X3', featuredSymbol: 'STAR',
    engine: { layout: 'CASH_5X3', symbols: ['CROWN', 'DIAMOND', 'GOLD', 'WATCH', 'CHIPS', 'DICE', 'CARDS', 'WILD', 'CASH', 'VAULT'], payline: [], rules: ['The VAULT collects every CASH coin.'], paytable: [] },
    presentation: { badge: 'NEW · CASH COLLECT', tileSubtitle: 'THE VAULT COLLECTS' } },
  { code: 'LUXURY_LIFE', name: 'Luxury Life', description: 'Fifteen lines, DOUBLE wilds.', minStake: 0.15, maxStake: 30, engineType: 'LINES_5X3', featuredSymbol: 'STAR',
    engine: { layout: 'LINES_5X3', symbols: ['YACHT', 'JET', 'LIMO', 'RING', 'WATCH', 'GOLD', 'COIN', 'SILVER', 'DOUBLE'], payline: [], rules: ['DOUBLE wilds double every win.'], paytable: [],
      lines: [[5, 6, 7, 8, 9], [0, 1, 2, 3, 4], [10, 11, 12, 13, 14], [0, 6, 12, 8, 4], [10, 6, 2, 8, 14], [0, 1, 7, 13, 14], [10, 11, 7, 3, 4], [5, 1, 2, 3, 9],
        [5, 11, 12, 13, 9], [0, 6, 7, 8, 4], [10, 6, 7, 8, 14], [5, 1, 7, 13, 9], [5, 11, 7, 3, 9], [0, 6, 2, 8, 4], [10, 6, 12, 8, 14]] },
    presentation: { badge: 'NEW · 15 LINES', tileSubtitle: 'DOUBLE WILDS' },
    settings: { pacing: { spinMs: 1600, reelStopMs: 180, turboAllowed: true, turboSpinMs: 700, turboReelStopMs: 60 }, autoplay: { enabled: true, maxRounds: 50, stopOnAnyWin: false, stopOnBigWin: true } } },
  { code: 'ASCENT_CRASH', name: 'Ascent Crash', description: 'Cash out before the climb ends.', minStake: 0.1, maxStake: 50, engineType: 'CRASH', presentation: { tileSubtitle: 'Arcade · From 0.10 credits' } }
]
const wallet = { balance: 125.5, currency: 'USD', held: 20, status: 'ACTIVE' }
const transactions = { items: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, type: i % 2 ? 'BET' : 'PAYOUT', amount: i % 2 ? -1.5 : 3.25, description: i % 2 ? 'Hot 7s stake' : 'Hot 7s payout', createdAt: now })), totalPages: 2 }
const bets = { items: Array.from({ length: 6 }, (_, i) => ({ betId: `b${i}`, gameCode: 'HOT_7S', stake: 1.5, payout: i % 3 ? 0 : 7.5, status: i % 3 ? 'LOST' : 'WON', settledAt: now })), totalPages: 2 }

const playHistory = {
  items: Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, kind: i === 2 ? 'CRASH' : 'ROUND', gameCode: i === 2 ? 'ASCENT_CRASH' : 'HOT_7S', gameName: i === 2 ? 'Ascent Crash' : 'Hot 7s',
    stake: 1.5, payout: i % 3 ? 0 : 7.5, multiplier: i % 3 ? 0 : 5, result: i % 3 ? 'LOSS' : 'WIN', outcome: null, symbols: i === 2 ? [] : ['7', 'BAR', 'CHERRY'],
    notes: i === 2 ? ['Panel 1: lost', 'Crashed at 1.42×'] : [], freeSpin: false, balanceAfter: 120, playedAt: now })),
  nextBefore: now,
  games: [{ code: 'HOT_7S', name: 'Hot 7s', rounds: 5, staked: 7.5, returned: 15, wins: 2, biggestReturn: 7.5, bestMultiplier: 5 },
    { code: 'ASCENT_CRASH', name: 'Ascent Crash', rounds: 1, staked: 1.5, returned: 0, wins: 0, biggestReturn: 0, bestMultiplier: 0 }],
  summary: { code: null, name: 'All games', rounds: 6, staked: 9, returned: 15, wins: 2, biggestReturn: 7.5, bestMultiplier: 5 }
}

const protectionView = {
  limits: [
    { kind: 'DEPOSIT_DAY', amount: 100, used: 40, remaining: 60, pendingAmount: null, pendingRemoval: false, pendingEffectiveAt: null },
    { kind: 'DEPOSIT_WEEK', amount: null, used: null, remaining: null, pendingAmount: null, pendingRemoval: false, pendingEffectiveAt: null },
    { kind: 'DEPOSIT_MONTH', amount: 500, used: 120, remaining: 380, pendingAmount: 900, pendingRemoval: false, pendingEffectiveAt: new Date(Date.now() + 86400000).toISOString() },
    { kind: 'LOSS_DAY', amount: 50, used: 12.5, remaining: 37.5, pendingAmount: null, pendingRemoval: false, pendingEffectiveAt: null },
    { kind: 'LOSS_WEEK', amount: null, used: null, remaining: null, pendingAmount: null, pendingRemoval: false, pendingEffectiveAt: null },
    { kind: 'LOSS_MONTH', amount: null, used: null, remaining: null, pendingAmount: null, pendingRemoval: false, pendingEffectiveAt: null }
  ],
  activeBreak: null, coolingHours: 24
}

/** One withdrawal already under review, so the cancel path has something to act on. */
let withdrawals = [{ id: 'w-1', providerCode: 'SANDBOX_BANK', amount: 40, currency: 'USD', status: 'REQUESTED', failureReason: null, reviewNote: null, createdAt: now, completedAt: null }]
let payoutFails = 1
let liveMissing = false
// The access token lasts 15 minutes. These let the check play out what happens when it runs out mid-session.
let winningRound = false
const fishShots = []
const videoBets = []
const kenoBets = []
const scratchBets = []
const slotBets = []
// The daily wheel and the free spins it grants: off until its scenario switches it on.
let wheelOn = false, wheelSpun = 0, freeSpinList = []
// VIP: Silver, with a level-up only when its scenario asks for one.
let vipLevelUp = false
const vipLevels = [{ code: 'BRONZE', name: 'Bronze', points: 0, wheelBoost: 1 }, { code: 'SILVER', name: 'Silver', points: 100, wheelBoost: 1.25 }, { code: 'GOLD', name: 'Gold', points: 500, wheelBoost: 1.5 },
  { code: 'PLATINUM', name: 'Platinum', points: 2500, wheelBoost: 2 }, { code: 'DIAMOND', name: 'Diamond', points: 10000, wheelBoost: 3 }]
const wheelResult = { segment: 2, spins: 10, stake: 0.1, gameCode: 'HOT_7S', gameName: 'Hot 7s', grantId: 'g-wheel', expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), nextAt: new Date(Date.now() + 5 * 3600000).toISOString() }
const devilBets = []
let fishBalance = 125.5
let liveUnauthorized = 0
let refreshed = false
const liveAuth = []

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
page.on('pageerror', error => console.log('PAGE ERROR:', error.message))

await page.route('**/api/**', async route => {
  const url = new URL(route.request().url())
  const path = url.pathname
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
  const json = data => route.fulfill({ json: data, headers })
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  if (path === '/api/site') return json(site)
  if (path === '/api/inbox') return json(inboxView)
  if (path === '/api/support/tickets') return json({ tickets: [supportTicket], unread: supportTicket.unread ? 1 : 0 })
  if (path === '/api/support/tickets/s1') { supportTicket.unread = false; return json(supportThreadView) }
  if (path.startsWith('/api/support/attachments/')) { supportImageAuth.push(route.request().headers()['authorization'] || ''); return route.fulfill({ body: supportPng, contentType: 'image/png', headers }) }
  if (path === '/api/daily-wheel') return json({ enabled: wheelOn, available: wheelOn && !wheelSpun, nextAt: wheelResult.nextAt, gameCode: 'HOT_7S', gameName: 'Hot 7s', stake: 0.1, expiresInDays: 7,
    segments: [{ spins: 3, weight: 50, chance: 50 }, { spins: 5, weight: 30, chance: 30 }, { spins: 10, weight: 15, chance: 15 }, { spins: 25, weight: 5, chance: 5 }], today: wheelSpun ? wheelResult : null })
  if (path === '/api/daily-wheel/spin') {
    wheelSpun++
    freeSpinList = [{ id: 'g-wheel', gameCode: 'HOT_7S', gameName: 'Hot 7s', stake: 0.1, totalSpins: 10, remainingSpins: 10, expiresAt: wheelResult.expiresAt, status: 'ACTIVE' }]
    return json(wheelResult)
  }
  if (path === '/api/free-spins') return json(freeSpinList)
  if (path === '/api/vip') { const up = vipLevelUp; vipLevelUp = false
    return json({ code: up ? 'GOLD' : 'SILVER', name: up ? 'Gold' : 'Silver', rank: up ? 2 : 1, points: up ? 620 : 240, next: vipLevels[up ? 3 : 2], progress: up ? 6 : 35, levels: vipLevels, levelUp: up, wheelBoosted: true }) }
  if (path.startsWith('/api/inbox/')) { inboxReads.push(path); return route.fulfill({ status: 204, headers }) }
  if (path === '/api/auth/login' || path === '/api/auth/register') return json({ ...identity, accessToken: 'preview-token' })
  if (path === '/api/auth/refresh') {
    if (!route.request().headers()['x-session-refresh']) return route.fulfill({ status: 400, json: { message: 'Missing X-Session-Refresh header' }, headers })
    refreshed = true
    return json({ ...identity, accessToken: 'renewed-token' })
  }
  if (path === '/api/auth/me') return json(identity)
  if (path === '/api/games') return json(games)
  if (path === '/api/wallet') return json(wallet)
  if (path === '/api/wallet/transactions') return json(transactions)
  if (path === '/api/bets') return json(bets)
  if (path === '/api/bets/history') return json(playHistory)
  if (path === '/api/live') liveAuth.push(route.request().headers()['authorization'] || '')
  // An expired access token: the app must renew and retry rather than let the floor go quiet.
  if (path === '/api/live' && liveUnauthorized-- > 0) return route.fulfill({ status: 401, json: { message: 'Token expired' }, headers })
  // A backend older than the floor answers this with 401/404. The app must say so, not show a blank space.
  if (path === '/api/live' && liveMissing) return route.fulfill({ status: 404, json: { message: 'No handler' }, headers })
  if (path === '/api/live') return json({
    you: 'ref-me', scoreboardAt: now,
    totals: { rounds: 169, staked: 240.2, biggestMultiplier: 20, players: 5, minutes: 1440 },
    scoreboard: [{ player: 'Nora', gameName: 'Hot 7s', stake: 2, payout: 40, multiplier: 20, settledAt: now }],
    rounds: [{ betId: 'r1', player: null, playerRef: 'ref-x', gameCode: 'HOT_7S', gameName: 'Hot 7s', stake: 1, payout: 0, multiplier: 0, settledAt: now }]
  })
  if (path === '/api/protection') {
    if (route.request().method() !== 'GET') return json(protectionView)   // saving returns the new view
    return json(protectionView)
  }
  if (path.startsWith('/api/protection/')) return json(protectionView)
  if (path === '/api/payments/methods') return json({ demoCredits: true, methods: [
    { providerCode: 'STRIPE', displayName: 'Card (Stripe)', deposits: true, withdrawals: true, currency: 'USD', minAmount: 1, maxAmount: 1000, sandbox: true, payoutAccountRequired: true },
    { providerCode: 'SANDBOX_BANK', displayName: 'Sandbox Bank Transfer', deposits: true, withdrawals: true, currency: 'USD', minAmount: 25, maxAmount: 5000, sandbox: true, payoutAccountRequired: false }
  ] })
  if (path === '/api/payments/withdrawals') {
    if (route.request().method() === 'GET') return json(withdrawals)
    // A withdrawal is money: the first attempt is refused so the retry can be checked for a reused requestId.
    if (payoutFails-- > 0) return route.fulfill({ status: 500, json: { message: 'The provider did not answer.' }, headers })
    const body = JSON.parse(route.request().postData() || '{}')
    const made = { id: 'w-new', providerCode: body.providerCode, amount: body.amount, currency: 'USD', status: 'REQUESTED', failureReason: null, reviewNote: null, createdAt: now, completedAt: null }
    withdrawals = [made, ...withdrawals]
    return json(made)
  }
  if (path.startsWith('/api/payments/withdrawals/') && path.endsWith('/cancel')) {
    const id = path.split('/').at(-2)
    withdrawals = withdrawals.map(item => item.id === id ? { ...item, status: 'CANCELLED', completedAt: now } : item)
    return json(withdrawals.find(item => item.id === id))
  }
  if (path.startsWith('/api/payments/payout-accounts/')) {
    if (path.endsWith('/onboarding')) return json({ url: 'https://connect.stripe.com/setup/e/test_link' })
    if (path.endsWith('/dashboard')) return json({ url: 'https://connect.stripe.com/express/test_dashboard' })
    return json({ providerCode: 'STRIPE', status: 'NONE', detail: null, sandbox: true, updatedAt: null })
  }
  if (path.startsWith('/api/games/') && path.endsWith('/play')) {
    // A paying round when the scenario asks for one, so the win celebration can be checked.
    const body = JSON.parse(route.request().postData() || '{}')
    if (path === '/api/games/SOLAR_SEVENS/play') {
      // Four tikis through a WILD on the middle line (30 x 2 = 60 line bets), three MAD MONKEYs (200), then ten free
      // spins, the first with five bananas on the top line at triple.
      const base = ['MADMONKEY', 'K', 'Q', 'J', 'A', 'TIKI', 'WILD', 'TIKI', 'TIKI', 'Q', '10', 'J', 'MADMONKEY', 'K', 'A', 'Q', 'A', '10', 'J', 'MADMONKEY']
      const bananas = ['K', 'Q', 'J', 'A', '10', 'BANANA', 'BANANA', 'BANANA', 'BANANA', 'BANANA', 'Q', 'J', 'A', 'K', 'TIKI', 'A', '10', 'K', 'Q', 'J']
      const plain = ['K', 'Q', 'J', 'A', '10', 'A', '10', 'K', 'Q', 'J', 'Q', 'J', 'A', 'K', 'TIKI', '10', 'K', 'Q', 'J', 'A']
      const symbols = [...base, 'FREE:10', ...bananas, '+0', ...Array.from({ length: 9 }, () => [...plain, '+0']).flat()]
      return json({ requestId: body.requestId, betId: 'cm1', gameCode: 'SOLAR_SEVENS', symbols, stake: body.stake, payout: 16.3, balance: 236.0, currency: 'USD', outcome: 'JACKPOT', multiplier: 81.5 })
    }
    if (path === '/api/games/BAMBOO_PANDA/play') {
      // Four pandas on the middle line (50 line bets) and a POT on reels 1, 3 and 5; then five free spins that stay:
      // a WILD on reel 4 joins reel 5, and the first pays five pandas through the two WILD reels (500).
      const base = ['POT', 'K', 'Q', 'J', 'A', 'PANDA', 'PANDA', 'PANDA', 'PANDA', 'Q', '10', 'J', 'POT', 'K', 'POT']
      const first = ['K', 'Q', 'A', 'WILD', 'WILD', 'PANDA', 'PANDA', 'PANDA', 'WILD', 'WILD', '10', '10', 'Q', 'WILD', 'WILD']
      const plain = ['K', 'Q', 'A', 'WILD', 'WILD', 'J', '10', 'Q', 'WILD', 'WILD', 'A', 'K', 'J', 'WILD', 'WILD']
      const symbols = [...base, 'FREE:5', 'W:3,4', ...first, '+0', ...Array.from({ length: 4 }, () => ['W:3,4', ...plain, '+0']).flat()]
      return json({ requestId: body.requestId, betId: 'bp1', gameCode: 'BAMBOO_PANDA', symbols, stake: body.stake, payout: 5.5, balance: 225.2, currency: 'USD', outcome: 'BIG_WIN', multiplier: 18.33 })
    }
    if (path === '/api/games/ROULETTE/play') {
      // The ball drops into 19: RED pays even money.
      return json({ requestId: body.requestId, betId: 'rl1', gameCode: 'ROULETTE', symbols: ['19', 'RED', 'ODD', 'HIGH', 'MULTI:1', `red:${body.stake}:${body.stake * 2}`], stake: body.stake, payout: Math.round(body.stake * 200) / 100, balance: 220.1, currency: 'USD', outcome: 'SMALL_WIN', multiplier: 2 })
    }
    if (path === '/api/games/DRAGON_TIDE/play') {
      fishShots.push(body)
      const multiplier = fishShots.length % 2 ? ({ SHRIMP: 2, CLOWNFISH: 3, PUFFER: 5 }[body.selection] ?? 0) : 0
      fishBalance = Math.round((fishBalance - body.stake + body.stake * multiplier) * 100) / 100
      return json({ requestId: body.requestId, betId: `f${fishShots.length}`, gameCode: 'DRAGON_TIDE', symbols: [body.selection, multiplier ? 'HIT' : 'MISS'], stake: body.stake,
        payout: Math.round(body.stake * multiplier * 100) / 100, balance: fishBalance, currency: 'USD', outcome: multiplier ? 'SMALL_WIN' : 'LOSS', multiplier, walletSequence: 100 + fishShots.length })
    }
    if (path === '/api/games/VEGAS_JACKPOT_DEVIL_HEART/play') {
      devilBets.push(body)
      // First spin: a WILD on reel 2 fills it and locks; 7 · WILD · 7 on the middle line pays 12 line bets, then the
      // respin pays the middle line again (7 · WILD · 7) for 24 line bets in all: 4.8x the bet.
      if (devilBets.length === 1) {
        const base = ['BAR1', 'WILD', 'BLANK', 'SEVEN', 'WILD', 'SEVEN', 'BLANK', 'WILD', 'BAR2']
        const respin = ['BAR3', 'WILD', 'BLANK', 'SEVEN', 'WILD', 'SEVEN', 'BLANK', 'WILD', 'BAR1']
        return json({ requestId: body.requestId, betId: 'd1', gameCode: 'VEGAS_JACKPOT_DEVIL_HEART', symbols: [...base, ...respin], stake: body.stake,
          payout: 0.48, balance: 125.88, currency: 'USD', outcome: 'BIG_WIN', multiplier: 4.8 })
      }
      // Second spin: three JACKPOTs on the top line win the 20x jackpot (a WILD reel would cross every line, so no lock here).
      const screen = ['JACKPOT', 'JACKPOT', 'JACKPOT', 'BAR1', 'SEVEN', 'BAR2', 'BLANK', 'BAR3', 'BLANK']
      return json({ requestId: body.requestId, betId: 'd2', gameCode: 'VEGAS_JACKPOT_DEVIL_HEART', symbols: [...screen, 'JP20'], stake: body.stake,
        payout: 2, balance: 127.78, currency: 'USD', outcome: 'JACKPOT', multiplier: 20 })
    }
    if (path === '/api/games/MONEY_MONSOON/play' && monsoonRounds++ > 0) {
      // Six coins start the storm; the first respin drops two more on reel four, then three empty respins: 29 bets.
      const screen = ['CASH:1', 'DICE', 'CASH:2', 'CARDS', 'VAULT', 'CASH:5', 'CASH:1', 'CHIPS', 'CASH:3', 'GOLD', 'WATCH', 'CASH:2', 'DICE', 'CARDS', 'CROWN']
      return json({ requestId: body.requestId, betId: 'mm2', gameCode: 'MONEY_MONSOON', symbols: [...screen, 'STORM', 'R', '3:CASH:10', '13:CASH:5', 'R', 'R', 'R'], stake: body.stake,
        payout: Math.round(29 * body.stake * 100) / 100, balance: 179.15, currency: 'USD', outcome: 'JACKPOT', multiplier: 29 })
    }
    if (path === '/api/games/MONEY_MONSOON/play') {
      // Three coins (5x, 2x and 25x the bet) and the VAULT on reel five: it collects 32 bets; no line pays.
      const screen = ['CASH:5', 'DICE', 'CARDS', 'CHIPS', 'GOLD', 'WATCH', 'CASH:2', 'DICE', 'CARDS', 'VAULT', 'CHIPS', 'GOLD', 'WATCH', 'CASH:25', 'DICE']
      return json({ requestId: body.requestId, betId: 'mm1', gameCode: 'MONEY_MONSOON', symbols: screen, stake: body.stake,
        payout: Math.round(32 * body.stake * 100) / 100, balance: 174.8, currency: 'USD', outcome: 'JACKPOT', multiplier: 32 })
    }
    if (path === '/api/games/LUXURY_LIFE/play' && luxuryFree) {
      // Three KEYs (2x the bet) start 10 upgrade spins at 2x; the second lands three DOUBLEs, which turn the coins into
      // silver from then on, and the third pays three silver on the top line at 2x: 5 line bets x2, 2.67x in all.
      luxuryFree = false
      const quiet = ['COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER', 'YACHT', 'COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER']
      const gems = ['COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'DOUBLE', 'YACHT', 'DOUBLE', 'JET', 'CASH', 'GOLD', 'LIMO', 'DOUBLE', 'SILVER']
      const upgraded = quiet.map(cell => cell === 'COIN' ? 'SILVER' : cell)
      const paying = ['SILVER', 'SILVER', 'SILVER', 'JET', 'RING', 'WATCH', 'GOLD', 'YACHT', 'CASH', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER']
      const base = ['KEY', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER', 'KEY', 'COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'KEY']
      return json({ requestId: body.requestId, betId: 'llfree', gameCode: 'LUXURY_LIFE', stake: body.stake, payout: Math.round(8 / 3 * body.stake * 100) / 100, balance: 170.25, currency: 'USD',
        outcome: 'BIG_WIN', multiplier: 2.67, symbols: [...base, 'FREE:10', ...Array.from({ length: 10 }, (_, i) => i === 0 ? quiet : i === 1 ? gems : i === 2 ? paying : upgraded).flat()] })
    }
    if (path === '/api/games/LUXURY_LIFE/play' && luxuryRounds++ > 0) {
      // After the first round, quiet losses: the autoplay run plays on through them.
      return json({ requestId: body.requestId, betId: `ll${luxuryRounds}`, gameCode: 'LUXURY_LIFE', stake: body.stake, payout: 0, balance: 170, currency: 'USD', outcome: 'LOSS', multiplier: 0,
        symbols: ['COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER', 'YACHT', 'COIN', 'JET', 'RING', 'GOLD', 'LIMO', 'WATCH', 'SILVER'] })
    }
    if (path === '/api/games/LUXURY_LIFE/play') {
      // Five yachts on the middle line with a DOUBLE (x2: 1,000 line bets), three coins on the top, and line 14 (COIN, DOUBLE, COIN).
      const screen = ['COIN', 'COIN', 'COIN', 'JET', 'RING', 'YACHT', 'DOUBLE', 'YACHT', 'YACHT', 'YACHT', 'SILVER', 'GOLD', 'WATCH', 'LIMO', 'GOLD']
      return json({ requestId: body.requestId, betId: 'll1', gameCode: 'LUXURY_LIFE', symbols: screen, stake: body.stake,
        payout: 10.12, balance: 177.07, currency: 'USD', outcome: 'JACKPOT', multiplier: 67.47 })
    }
    if (path === '/api/games/MIDNIGHT_BARS/play') {
      // TOWERs on reels 1, 2, 3 and 5 with a way of four HELMETs (45 units = 0.45 at 0.30); then the picked titan's
      // free spins, the first with reel 2 all WILD for six kings over five ways.
      titanSelection = body.selection
      const base = ['TOWER', 'HELMET', 'A', 'K', 'Q', 'J', 'K', 'HELMET', 'TOWER', '10', 'HELMET', 'TOWER', 'A', 'Q', 'K', 'A', 'J', 'HELMET', 'TOWER', 'Q', '10', 'J']
      const wild = ['A', 'K', 'Q', 'J', '10', 'WILD', 'WILD', 'WILD', 'WILD', 'WILD', 'Q', 'K', 'J', 'A', '10', 'J', 'K', 'A', 'Q', 'TOTEM', 'A', 'K', 'Q', 'J', '10', 'K', 'A', 'Q']
      const plain = ['A', 'K', 'Q', 'J', '10', 'J', '10', 'K', 'A', 'Q', 'Q', 'J', '10', 'K', 'A', 'K', 'A', 'J', '10', 'Q', 'J', 'Q', 'K', 'A', '10', 'K', 'A', 'Q']
      const spins = { GREEN: 15, BLUE: 10, RED: 5 }[body.selection] ?? 15
      const symbols = [...base, `FREE:${body.selection}:${spins}`, ...wild, ...Array.from({ length: spins - 1 }, () => plain).flat()]
      return json({ requestId: body.requestId, betId: 'jt1', gameCode: 'MIDNIGHT_BARS', symbols, stake: body.stake, payout: 6.12, balance: 225.82, currency: 'USD', outcome: 'JACKPOT', multiplier: 20.4 })
    }
    if (path === '/api/games/CITRUS_COAST/play') {
      // Lemons x4 through a bell on the middle line, LUCKY on reels 2-4 (bonus: BAR, 800 line bets), 777 on reels 2-4
      // (ten free games); the first free game three melons on the middle line at double.
      const base = ['ORANGE', 'LUCKY', 'SEVENS', 'LUCKY', 'GRAPE', 'LEMON', 'WILD', 'LEMON', 'LEMON', 'PLUM', 'CHERRY', 'SEVENS', 'LUCKY', 'SEVENS', 'BAR']
      const melons = ['ORANGE', 'GRAPE', 'PLUM', 'CHERRY', 'BAR', 'MELON', 'MELON', 'MELON', 'GRAPE', 'ORANGE', 'CHERRY', 'PLUM', 'ORANGE', 'GRAPE', 'LEMON']
      const plain = ['ORANGE', 'GRAPE', 'PLUM', 'CHERRY', 'BAR', 'CHERRY', 'BAR', 'GRAPE', 'PLUM', 'ORANGE', 'LEMON', 'PLUM', 'ORANGE', 'GRAPE', 'MELON']
      const symbols = [...base, 'BONUS:5,9,15', 'FREE:10', ...melons, '+0', ...Array.from({ length: 9 }, () => [...plain, '+0']).flat()]
      return json({ requestId: body.requestId, betId: 'cc1', gameCode: 'CITRUS_COAST', symbols, stake: body.stake, payout: 4.64, balance: 224.34, currency: 'USD', outcome: 'JACKPOT', multiplier: 15.47 })
    }
    if (path === '/api/games/JADE_FORTUNE/play') {
      // COINs on reels 1-3 start the free games, envelopes x4 pay two ways through the WILDs; the dragon is the one picked.
      // The first free game: four KOI through a WILD at x15, and envelopes on reels 1 and 5 for x20.
      jadeSelection = body.selection
      const base = ['COIN', 'Q', 'WILD', 'Q', 'K', 'ENVELOPE', 'COIN', 'LION', 'WILD', 'J', 'Q', 'ENVELOPE', 'COIN', 'ENVELOPE', 'A']
      const koi = ['KOI', 'KOI', 'WILD', 'KOI', 'A', 'ENVELOPE', '9', 'K', '10', 'ENVELOPE', 'J', 'Q', 'TURTLE', 'J', 'CRANE']
      const plain = ['A', 'K', 'Q', 'J', '10', '9', 'CRANE', 'LION', 'TURTLE', 'KOI', 'K', 'A', '9', 'Q', 'J']
      const symbols = [...base, `FREE:${body.selection}:10`, ...koi, 'X:15', 'E:20', '+0', ...Array.from({ length: 9 }, () => [...plain, 'X:10', 'E:0', '+0']).flat()]
      return json({ requestId: body.requestId, betId: 'jf1', gameCode: 'JADE_FORTUNE', symbols, stake: body.stake, payout: Math.round(93.4 * body.stake * 100) / 100, balance: 248.02, currency: 'USD', outcome: 'JACKPOT', multiplier: 93.4 })
    }
    if (path === '/api/games/FRUIT_RUSH/play') {
      // Three watermelons on the line and three BONUS bells; then ten medal games, the first with a medal completing three cherries.
      const base = ['SCATTER', 'GRAPE', 'CHERRY', 'MELON', 'MELON', 'MELON', 'LEMON', 'SCATTER', 'SCATTER']
      const medal = ['PLUM', 'BAR', 'ORANGE', 'CHERRY', 'WILD1', 'CHERRY', 'SEVEN', 'GRAPE', 'DRAGON']
      const plain = ['PLUM', 'BAR', 'ORANGE', 'CHERRY', 'GRAPE', 'SEVEN', 'SEVEN', 'GRAPE', 'DRAGON']
      const symbols = [...base, 'FREE:10', ...medal, ...Array.from({ length: 9 }, () => plain).flat()]
      return json({ requestId: body.requestId, betId: 'fr1', gameCode: 'FRUIT_RUSH', symbols, stake: body.stake, payout: Math.round(18 * body.stake * 100) / 100, balance: 221.7, currency: 'USD', outcome: 'BIG_WIN', multiplier: 18 })
    }
    if (path === '/api/games/WILD_BUFFALO/play') {
      // Three aces on the line and three gold coins; then ten free games, the first with a BULL doubling three buffalo.
      const base = ['SCATTER', 'K', 'BAR1', 'A', 'A', 'A', 'J', 'SCATTER', 'SCATTER']
      const bull = ['TEN', 'Q', 'J', 'BUFFALO', 'WILD2', 'BUFFALO', 'K', 'BAR2', 'A']
      const plain = ['TEN', 'Q', 'J', 'K', 'J', 'BAR1', 'A', 'BAR2', 'TEN']
      const symbols = [...base, 'FREE:10', ...bull, ...Array.from({ length: 9 }, () => plain).flat()]
      return json({ requestId: body.requestId, betId: 'wb1', gameCode: 'WILD_BUFFALO', symbols, stake: body.stake, payout: Math.round(25 * body.stake * 100) / 100, balance: 222.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 25 })
    }
    if (path === '/api/games/QUICK_HIT/play') {
      // Curtains at 3, 5, 4, 6 and 3 rows; five QUICKs, BONUS on reels 2-4 and INGOTs across; the pick screen finds 7 first, then 7 free spins.
      const screen = columns => Array.from({ length: 30 }, (_, i) => { const reel = i % 5, row = Math.floor(i / 5), at = row - (6 - columns[reel].length); return at < 0 ? '-' : columns[reel][at] })
      const base = screen([['INGOT', 'QUICK', 'A'], ['K', 'QUICK', 'BONUS', 'INGOT', 'Q'], ['BONUS', 'INGOT', 'QUICK', '9'], ['J', 'QUICK', 'BONUS', 'INGOT', '10', 'QUICK'], ['PEACH', 'K', 'J']])
      const plain = screen([['A', 'K', 'Q'], ['J', '10', '9', 'A'], ['K', 'Q', 'J', '10', '9'], ['A', 'K', 'Q', 'J', '10', '9'], ['DRUM', 'COIN', 'PEACH']])
      const symbols = [...base, 'PICK:10,7,15,7,12,10,7', 'FREE:7', ...Array.from({ length: 7 }, () => plain).flat()]
      return json({ requestId: body.requestId, betId: 'qh1', gameCode: 'QUICK_HIT', symbols, stake: body.stake, payout: Math.round(12 * body.stake * 100) / 100, balance: 212.4, currency: 'USD', outcome: 'BIG_WIN', multiplier: 12 })
    }
    if (path === '/api/games/BLAZING_HIT/play') {
      // Five red 7s across the middle, three HITs and FREE on reels 1, 3, 5; then ten free games, one with two HITs.
      const base = ['FREE', 'HIT', 'FREE', 'CHERRY', 'FREE', 'R7', 'R7', 'WILD', 'R7', 'R7', 'LEMON', 'HIT', 'APPLE', 'HIT', 'BAR1']
      const plain = ['CHERRY', 'LEMON', 'APPLE', 'BAR1', 'BAR2', 'LEMON', 'APPLE', 'BAR3', 'CHERRY', 'G7', 'APPLE', 'BAR2', 'LEMON', 'BAR1', 'CHERRY']
      const hits = ['CHERRY', 'HIT', 'APPLE', 'HIT', 'BAR2', 'LEMON', 'APPLE', 'BAR3', 'CHERRY', 'G7', 'APPLE', 'BAR2', 'LEMON', 'BAR1', 'CHERRY']
      const symbols = [...base, 'FREE:10', ...hits, ...Array.from({ length: 9 }, () => plain).flat()]
      return json({ requestId: body.requestId, betId: 'bh1', gameCode: 'BLAZING_HIT', symbols, stake: body.stake, payout: Math.round(15 * body.stake * 100) / 100, balance: 220.5, currency: 'USD', outcome: 'BIG_WIN', multiplier: 15 })
    }
    if (path === '/api/games/SIMPLE_DOLLAR/play') {
      // 1 · 0 · 0 makes 100, times the 2x multiplier reel: 200x the bet.
      return json({ requestId: body.requestId, betId: 'sd1', gameCode: 'SIMPLE_DOLLAR', symbols: ['1', '0', '0', 'X:2'], stake: body.stake,
        payout: Math.round(200 * body.stake * 100) / 100, balance: 210.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 200 })
    }
    if (path === '/api/games/DYNAMITE_VAULT/play') {
      // GOLD on reels 1-3 with a WILD, three DYNAMITE, then the vault: coins, a bronze safe, a silver one and a diamond MAJOR.
      const base = ['GOLD', 'WILD', 'GOLD', 'K', 'DYNAMITE', 'A', 'Q', 'J', 'DYNAMITE', '9', 'DYNAMITE', 'K', 'BAG', 'Q', 'J', '10', 'A', 'DRILL', 'CROOK', 'TYCOON']
      const symbols = [...base, 'VAULT:B,S,B,B,S', 'R:0,-,0.5,-,-', 'R:-,-,-,-,-', 'R:0,0,-,-,1', 'R:0.75,-,0,-,-', 'SAFE:0:B:3', 'NEXT:0:S', 'R:-,0,-,0,-', 'R:-,0.5,-,-,-',
        'SAFE:1:S:6', 'NEXT:1:D', 'R:-,0,-,-,-', 'R:-,0,-,-,-', 'R:-,1.25,-,-,-', 'SAFE:1:D:200:MAJOR', 'NEXT:1:G', 'R:-,-,-,-,-', 'R:-,-,-,-,-', 'R:-,-,-,-,-']
      return json({ requestId: body.requestId, betId: 'dv1', gameCode: 'DYNAMITE_VAULT', symbols, stake: body.stake, payout: Math.round(216.95 * body.stake * 100) / 100, balance: 200.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 216.95 })
    }
    if (path === '/api/games/CARNIVAL_WHEEL/play') {
      // 7-7-7 across the middle, six WHEELs (x1 on 12.50), three TICKETs; free games: a BIG 7, a BIG MYSTERY (x2 on 4.00), then plain.
      const base = ['SEVEN', 'WHEEL', 'TICKET', 'WHEEL', 'TICKET', 'SEVEN', 'SEVEN', 'SEVEN', 'WHEEL', 'CHERRY', 'TICKET', 'WHEEL', 'WHEEL', 'BAR1', 'WHEEL']
      const free = (big, outer) => [`BIG:${big}`, ...Array.from({ length: 15 }, (_, i) => (i % 5 === 0 || i % 5 === 4) ? outer[Math.floor(i / 5)] : big)]
      const symbols = [...base, 'WHEEL:1:3', 'FREE:6', ...free('SEVEN', ['SEVEN', 'CHERRY', 'BAR1']), ...free('MYSTERY', ['DOLLAR', 'CHERRY', 'BAR2']), 'WHEEL:2:0',
        ...Array.from({ length: 4 }, () => free('DOLLAR', ['BAR1', 'CHERRY', 'WHEEL'])).flat()]
      return json({ requestId: body.requestId, betId: 'cw1', gameCode: 'CARNIVAL_WHEEL', symbols, stake: body.stake, payout: Math.round(31.2 * body.stake * 100) / 100, balance: 160.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 31.2 })
    }
    if (path === '/api/games/TEN_X_TRIPLE/play') {
      // 7, 10X, 7 across the middle (80), wilds alone on top (50, unmultiplied) and a 10X in both diagonals: 175 line bets, 35x.
      return json({ requestId: body.requestId, betId: 'tx1', gameCode: 'TEN_X_TRIPLE', symbols: ['WILD2', 'WILD10', 'WILD5', 'SEVEN', 'WILD10', 'SEVEN', 'BAR1', 'BLANK', 'BAR2'], stake: body.stake,
        payout: Math.round(35 * body.stake * 100) / 100, balance: 150.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 35 })
    }
    if (path === '/api/games/PIAZZA_7S/play') {
      // Green, white and red in order (a green 7, a double bar, a red 7): the colours in order, 20x.
      return json({ requestId: body.requestId, betId: 'pz1', gameCode: 'PIAZZA_7S', symbols: ['BAR3', 'BLANK', 'WHITE7', 'GREEN7', 'BAR2', 'RED7', 'BLANK', 'BAR1', 'BLANK'], stake: body.stake,
        payout: Math.round(20 * body.stake * 100) / 100, balance: 150.5, currency: 'USD', outcome: 'BIG_WIN', multiplier: 20 })
    }
    if (path === '/api/games/STARS_STRIPES_7S/play') {
      // Red, white and blue in order on the line: 250x.
      return json({ requestId: body.requestId, betId: 'ss1', gameCode: 'STARS_STRIPES_7S', symbols: ['BLANK', 'BAR1', 'BLANK', 'RED7', 'WHITE7', 'BLUE7', 'BAR2', 'BLANK', 'BAR3'], stake: body.stake,
        payout: Math.round(250 * body.stake * 100) / 100, balance: 150.5, currency: 'USD', outcome: 'JACKPOT', multiplier: 250 })
    }
    if (path === '/api/games/DIAMOND_WILDS/play' && diamondRounds++ > 0) {
      // Three scatters start eight free spins; the first lands three 7s (50 line bets, a fifth of the bet, doubled): 20x.
      const blank = Array(9).fill('BLANK')
      const symbols = ['SCATTER', 'BAR1', 'BLANK', 'BLANK', 'BLANK', 'SCATTER', 'BAR2', 'SCATTER', 'BLANK', 'FREE:8',
        'BLANK', 'BAR1', 'BLANK', 'SEVEN', 'SEVEN', 'SEVEN', 'BAR2', 'BLANK', 'BLANK', ...Array.from({ length: 7 }, () => blank).flat()]
      return json({ requestId: body.requestId, betId: `dw${diamondRounds}`, gameCode: 'DIAMOND_WILDS', symbols, stake: body.stake,
        payout: Math.round(20 * body.stake * 100) / 100, balance: 129.4, currency: 'USD', outcome: 'BIG_WIN', multiplier: 20 })
    }
    if (path === '/api/games/DIAMOND_WILDS/play') {
      // A 2X diamond between two 7s on the middle line: 50 line bets doubled, a fifth of the bet each: 20x.
      return json({ requestId: body.requestId, betId: 'dw1', gameCode: 'DIAMOND_WILDS', symbols: ['BLANK', 'BAR1', 'BAR3', 'SEVEN', 'WILD2', 'SEVEN', 'CHERRY', 'BLANK', 'BAR2'], stake: body.stake,
        payout: Math.round(20 * body.stake * 100) / 100, balance: 127.4, currency: 'USD', outcome: 'BIG_WIN', multiplier: 20 })
    }
    if (path === '/api/games/INFERNO_JACKPOT/play') {
      // Three fire 7s and a 5x on the multiplier reel: 500x.
      return json({ requestId: body.requestId, betId: 'ij1', gameCode: 'INFERNO_JACKPOT', symbols: ['BLANK', 'BAR1', 'BLANK', 'FIRE7', 'FIRE7', 'FIRE7', 'BAR2', 'BLANK', 'SEVEN', 'X:5'], stake: body.stake,
        payout: Math.round(500 * body.stake * 100) / 100, balance: 175.4, currency: 'USD', outcome: 'JACKPOT', multiplier: 500 })
    }
    if (path === '/api/games/SHERIFFS_GOLD/play') {
      // The same round as Break the Bank's below, in the West: seven stars start the Gold Rush and a MAJOR drops in.
      const base = ['F2', 'BELL', 'F5', 'CHERRY', 'MINI', 'ORANGE', 'F1', 'STAR', 'F3', 'BAR', 'CHERRY', 'F10', 'BELL', 'SEVEN', 'ORANGE', 'STAR', 'BAR', 'F8', 'CHERRY', 'BELL']
      return json({ requestId: body.requestId, betId: 'sg1', gameCode: 'SHERIFFS_GOLD', symbols: [...base, 'LINK', 'R', '13:MAJOR', '1:F5', 'R', 'R', 'R'], stake: body.stake,
        payout: 41.8, balance: 167.1, currency: 'USD', outcome: 'JACKPOT', multiplier: 209 })
    }
    if (path === '/api/games/BREAK_THE_BANK/play') {
      // Seven fireballs start the Fire Link; one respin lands two more (a MAJOR among them), then three blanks.
      const base = ['F2', 'BELL', 'F5', 'CHERRY', 'MINI', 'ORANGE', 'F1', 'STAR', 'F3', 'BAR', 'CHERRY', 'F10', 'BELL', 'SEVEN', 'ORANGE', 'STAR', 'BAR', 'F8', 'CHERRY', 'BELL']
      return json({ requestId: body.requestId, betId: 'fl1', gameCode: 'BREAK_THE_BANK', symbols: [...base, 'LINK', 'R', '13:MAJOR', '1:F5', 'R', 'R', 'R'], stake: body.stake,
        payout: 41.8, balance: 167.1, currency: 'USD', outcome: 'JACKPOT', multiplier: 209 })
    }
    if (path === '/api/games/LOTERIA_SCRATCH/play') {
      // The four corners of the tabla are among the calls: 2x.
      const tabla = ['EL_GALLO', 'LA_DAMA', 'EL_SOL', 'LA_LUNA', 'LA_ESTRELLA', 'EL_CORAZON', 'LA_SIRENA', 'LA_ROSA', 'EL_PESCADO', 'LA_SANDIA', 'EL_ARBOL', 'LA_CORONA', 'EL_BARRIL', 'LA_MANO', 'EL_VALIENTE', 'EL_GORRITO']
      const calls = ['EL_GALLO', 'LA_LUNA', 'EL_BARRIL', 'EL_GORRITO', 'LA_CALAVERA', 'EL_ALACRAN', 'LA_ROSA', 'EL_MUSICO', 'LA_ARANA', 'EL_NOPAL']
      return json({ requestId: body.requestId, betId: 'l1', gameCode: 'LOTERIA_SCRATCH', symbols: [...tabla, ...calls], stake: body.stake, payout: .2, balance: 125.6, currency: 'USD', outcome: 'SMALL_WIN', multiplier: 2 })
    }
    if (path === '/api/games/TRIPLE_MATCH_SCRATCH/play') {
      scratchBets.push(body)
      // Three 10x spots and a 3X in the Tripler box: 30x the ticket.
      return json({ requestId: body.requestId, betId: 's1', gameCode: 'TRIPLE_MATCH_SCRATCH', symbols: ['P10', 'P1', 'P3', 'P10', 'P30', 'P1', 'P3', 'P10', 'P100', 'X3'], stake: body.stake,
        payout: 3, balance: 128.4, currency: 'USD', outcome: 'BIG_WIN', multiplier: 30 })
    }
    if (path === '/api/games/GALAXY_KENO/play') {
      kenoBets.push(body)
      const drawn = [42, 3, 7, 55, 19, 61, 70, 12, 33, 28, 80, 1, 64, 50, 45, 9, 77, 22, 36, 58].map(String)
      return json({ requestId: body.requestId, betId: 'k1', gameCode: 'GALAXY_KENO', symbols: [body.selection, ...drawn], stake: body.stake, payout: 4.3, balance: 129.6, currency: 'USD', outcome: 'BIG_WIN', multiplier: 43 })
    }
    if (path === '/api/games/SEVEN_STARS_DELUXE/play') {
      videoBets.push(body)
      // Three 7s on the middle line and three scatters on the top row, then eight free spins: the first pays three BARs.
      const quiet = rows => [0, 1, 2].flatMap(row => [0, 1, 2, 3, 4].map(reel => rows[reel][row]))
      const blanks = [['CHERRY', 'LEMON', 'GRAPE'], ['BELL', 'ORANGE', 'STAR'], ['WATERMELON', 'LEMON', 'CHERRY'], ['GRAPE', 'BELL', 'ORANGE'], ['STAR', 'CHERRY', 'LEMON']]
      const base = ['SCATTER', 'BAR', 'SCATTER', 'BELL', 'SCATTER', '7', '7', '7', 'LEMON', 'CHERRY', 'BELL', 'CHERRY', 'LEMON', 'BAR', 'GRAPE']
      const bars = quiet(blanks); bars[5] = bars[6] = bars[7] = 'BAR'
      const symbols = [...base, ...bars, ...Array.from({ length: 7 }, () => quiet(blanks))].flat()
      return json({ requestId: body.requestId, betId: 'v1', gameCode: 'SEVEN_STARS_DELUXE', symbols, stake: body.stake, payout: 4, balance: 129.3, currency: 'USD', outcome: 'BIG_WIN', multiplier: 20 })
    }
    slotBets.push(body)
    if (winningRound) return json({ requestId: body.requestId, betId: `b-win-${Date.now()}`, gameCode: 'HOT_7S', symbols: ['7', '7', '7'], stake: 1, payout: 50, balance: 174.5, currency: 'USD', outcome: 'WIN', multiplier: 50 })
    return json({ requestId: body.requestId, betId: 'b9', gameCode: 'HOT_7S', symbols: ['7', '7', 'BAR'], stake: 1, payout: 0, balance: 124.5, currency: 'USD', outcome: 'LOSS', multiplier: 0 })
  }
  // GET lists the player's flights; POST launches one.
  if (path === '/api/crash') return route.request().method() === 'GET' ? json([]) : json({ id: 'c1', status: 'WAITING', multiplier: 1, serverTime: now, startedAt: now, tickets: [], growthRate: 0.07 })
  return json({ items: [], totalPages: 0 })
})

/** 40px is the tap-target floor and 11px the text floor; below those a phone becomes guesswork. */
const audit = async label => {
  const problems = await page.evaluate(() => {
    const found = new Set()
    const label = el => (el.getAttribute('data-testid') || el.className || el.tagName).toString().slice(0, 40)
    if (document.documentElement.scrollWidth > innerWidth + 1) found.add(`PAGE scrolls sideways (${document.documentElement.scrollWidth}px)`)
    for (const el of document.querySelectorAll('div[role=button], button, a, [tabindex="0"]')) {
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const box = el.getBoundingClientRect()
      if (box.height > 0 && box.height < 40 && el.innerText?.trim())
        found.add(`SMALL_TAP "${el.innerText.trim().slice(0, 22)}" ${Math.round(box.height)}px`)
    }
    // Artwork that bleeds inside a clipped box, and anything in a sideways carousel, is meant to be there.
    const contained = el => {
      for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent)
        if (style.overflow !== 'visible' || style.overflowX !== 'visible' || style.overflowY !== 'visible') return true
      }
      return false
    }
    // A tag that grows while it is lit (a paying line's number, a won jackpot) spills over its column without being cut:
    // measured again with the growing taken away, so anything too wide by itself is still found.
    const onlyGrown = el => {
      const grown = [...el.querySelectorAll('*')].filter(child => new DOMMatrixReadOnly(getComputedStyle(child).transform).a > 1.001)
      const before = grown.map(child => child.style.transform)
      grown.forEach(child => { child.style.transform = 'none' })
      const fits = grown.length > 0 && el.scrollWidth <= el.clientWidth + 1
      grown.forEach((child, i) => { child.style.transform = before[i] })
      return fits
    }
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect()
      if (box.width > 0 && box.right > innerWidth + 1 && getComputedStyle(el).position !== 'fixed' && !contained(el))
        found.add(`OFFSCREEN ${label(el)} right=${Math.round(box.right)}`)
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX === 'visible' && !contained(el) && !onlyGrown(el))
        found.add(`CLIPPED ${label(el)} ${el.scrollWidth}/${el.clientWidth}`)
    }
    // Text people actually have to read.
    for (const el of document.querySelectorAll('div, span, p')) {
      if (!el.children.length && el.innerText?.trim()) {
        const size = parseFloat(getComputedStyle(el).fontSize)
        if (size && size < 11) found.add(`TINY_TEXT ${size}px "${el.innerText.trim().slice(0, 22)}"`)
      }
    }
    return [...found]
  })
  await page.screenshot({ path: `${OUT}/${label}.png`, fullPage: true })
  if (problems.length) findings.push(`${label}: ${problems.join('; ')}`)
  console.log(`## ${label}` + (problems.length ? '\n  ' + problems.slice(0, 12).join('\n  ') : '  (clean)'))
}

/** The app scrolls inside its own view, so a screenshot stops at the fold unless the view is scrolled first. */
const toTheBottom = async () => {
  for (let pass = 0; pass < 4; pass++) {
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('div'))
        if (el.scrollHeight > el.clientHeight + 40) el.scrollTop = el.scrollHeight
    })
    await page.waitForTimeout(400)
  }
}

await page.goto(PREVIEW, { waitUntil: 'networkidle' })
// The app opens with its intro: the coin, LOOT 777X and the tagline, then it fades into the app by itself.
const intro = page.getByRole('button', { name: 'Skip intro' })
if (!await intro.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) findings.push('intro: the app did not open with its intro')
else {
  await page.waitForTimeout(2600)
  await page.screenshot({ path: `${OUT}/00-intro.png` })
  if (!await page.getByText('THE ORIGINAL COLLECTION').first().isVisible().catch(() => false)) findings.push('intro: the tagline never appeared')
  await intro.waitFor({ state: 'detached', timeout: 6000 }).catch(() => findings.push('intro: it did not hand over to the app on its own'))
  console.log('## intro  (plays, then fades into the app)')
}
await page.waitForTimeout(3000)
await audit('01-sign-in')

await page.getByPlaceholder(/email/i).fill('player@example.com').catch(() => {})
await page.locator('input[type=password], input[secureTextEntry]').first().fill('password123').catch(() => {})
await page.getByText(/^(Sign in|Sign In)$/).first().click().catch(() => {})
await page.waitForTimeout(2500)
await audit('02-lobby')
await page.getByLabel('Play Roulette').first().scrollIntoViewIfNeeded().catch(() => {})
await page.screenshot({ path: `${OUT}/02b-lobby-cards.png` })
await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {})

// The floor is the first thing on the lobby, so it is seen without scrolling past the games.
const floorText = await page.locator('body').innerText()
for (const expected of ['rounds · last 24h', 'staked', "TODAY'S BIGGEST WINS".replace("'", '\u2019'), 'ON THE FLOOR']) {
  if (!floorText.includes(expected)) findings.push(`lobby is missing "${expected}" from the floor`)
}
console.log('## floor on the lobby  (totals, biggest wins, recent rounds)')

// Each part starts and ends in the lobby, so any of them can run alone (PART=1 to 5).
if (part(1)) {
// A game opens in its own screen; check the one most players will open first.
const tile = page.getByLabel('Play Hot 7s').first()
if (await tile.count()) { await tile.click().catch(() => {}); await page.waitForTimeout(2500); await audit('06-slots') }
// Leave the game before the tabs are checked; without this the later screenshots are still the game.
const back = page.getByLabel('Back to lobby').first()
if (await back.count()) { await back.click(); await page.waitForTimeout(1500) }
await page.getByText('All Games').first().waitFor({ timeout: 15000 })

for (const [label, tabName, expected] of [['03-wallet', 'Wallet', 'Your wallet'], ['04-history', 'History', 'Every round you have played']]) {
  await page.getByText(tabName, { exact: true }).last().click()
  await page.getByText(expected).first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(800)
  await audit(label)
}

// Taking money out. The cashier's panes sit behind the wallet tab, in the order the web wallet uses.
await page.getByText('Wallet', { exact: true }).last().click()
await page.getByText('Your wallet').first().waitFor({ timeout: 15000 })
await page.getByRole('tab', { name: 'Withdraw' }).click()
await page.getByLabel('Withdraw with Sandbox Bank Transfer').waitFor({ timeout: 15000 })

// Stripe pays into an account the player sets up first, and is the method offered first — so it must ask for
// that setup, and must not ask for an amount it has no way to pay.
await page.getByText('Set up payouts with Stripe').waitFor({ timeout: 10000 })
if (await page.getByLabel('Withdrawal amount').count()) findings.push('Stripe asks for an amount before payouts are set up')
await toTheBottom()
await audit('10-payout-setup')
console.log('## payout setup  (amount hidden until the processor can pay)')

await page.getByLabel('Withdraw with Sandbox Bank Transfer').click()
await page.getByLabel('Withdrawal amount').waitFor({ timeout: 10000 })
await toTheBottom()
await audit('09-withdraw')

// Below the method's minimum, the app says so rather than letting the server refuse it.
await page.getByLabel('Withdrawal amount').fill('5')
await page.getByText('The smallest withdrawal is 25.00 USD.').waitFor({ timeout: 10000 })
// More than the balance is the mistake players actually make: within the method's range, but not theirs.
await page.getByLabel('Withdrawal amount').fill('200')
await page.getByText('You have 125.50 USD available.').waitFor({ timeout: 10000 })
console.log('## withdrawal limits  (below the minimum and above the balance are both refused here)')

// The first request fails at the provider; the retry must carry the SAME requestId, or one withdrawal becomes two.
await page.getByLabel('Withdrawal amount').fill('40')
const firstTry = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/payments/withdrawals'), { timeout: 10000 })
await page.getByRole('button', { name: 'Request withdrawal' }).click()
const firstBody = JSON.parse((await firstTry).postData() || '{}')
await page.getByText('The provider did not answer.').waitFor({ timeout: 10000 })
const retry = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/payments/withdrawals'), { timeout: 10000 })
await page.getByRole('button', { name: 'Request withdrawal' }).click()
const retryBody = JSON.parse((await retry).postData() || '{}')
if (firstBody.providerCode !== 'SANDBOX_BANK' || firstBody.amount !== 40) findings.push(`withdrawal sent ${JSON.stringify(firstBody)}`)
if (!firstBody.requestId) findings.push('withdrawal sent no requestId')
if (firstBody.requestId !== retryBody.requestId) findings.push('a retried withdrawal sent a new requestId, so it could be paid twice')
await page.getByText('is on hold until it is reviewed and paid.').waitFor({ timeout: 10000 })
console.log('## withdrawal request  (POST once, retried with the same requestId)')

// Until staff review it, the player can take it back.
const cancelled = page.waitForRequest(r => r.url().includes('/api/payments/withdrawals/') && r.url().endsWith('/cancel'), { timeout: 10000 })
await page.getByRole('button', { name: 'Cancel withdrawal of 40.00 USD' }).first().click()
await cancelled
await page.getByText('The money is available again.').waitFor({ timeout: 10000 })
console.log('## withdrawal cancel  (POST /api/payments/withdrawals/{id}/cancel)')

// The app scrolls inside its own view, so a full-page screenshot stops at the fold. Check what is below it too.
await page.getByRole('tab', { name: 'Limits' }).click()
await page.getByText('Your limits').first().waitFor({ timeout: 15000 })
await toTheBottom()
await audit('08-play-limits')

// Saving a limit must reach the server as the API expects it: a PUT for that window, carrying the amount.
const saved = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes('/api/protection/limits/'), { timeout: 10000 })
await page.getByRole('textbox', { name: 'Deposits in 24 hours limit' }).fill('25')
await page.getByRole('button', { name: 'Save Deposits in 24 hours limit' }).click()
const request = await saved
if (!request.url().endsWith('/api/protection/limits/DEPOSIT_DAY')) findings.push(`limit save went to ${request.url()}`)
if (JSON.parse(request.postData() || '{}').amount !== 25) findings.push(`limit save sent ${request.postData()}`)
console.log('## limit save  (PUT /api/protection/limits/DEPOSIT_DAY {"amount":25})')

// Removing one sends the same call with no amount, which is how the server is told to drop it.
const removed = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes('/api/protection/limits/'), { timeout: 10000 })
await page.getByRole('button', { name: 'Remove Deposits in 24 hours limit' }).click()
if (JSON.parse((await removed).postData() || '{}').amount !== null) findings.push('limit removal did not send a null amount')
console.log('## limit removal  (PUT with {"amount":null})')

// A self-exclusion must ask first: the button alone must not start it.
await page.getByRole('button', { name: 'Self-exclude for 1 year' }).click()
await page.getByText('Self-exclude for 1 year?').waitFor({ timeout: 10000 })
const started = page.waitForRequest(request => request.url().includes('/api/protection/break'), { timeout: 10000 })
await page.getByText('Yes, start it').click()
const breakBody = JSON.parse((await started).postData() || '{}')
if (breakBody.kind !== 'SELF_EXCLUSION' || breakBody.duration !== '1y') findings.push(`break sent ${JSON.stringify(breakBody)}`)
console.log('## break confirmation  (asks first, then POST /api/protection/break)')

// The app has its own landscape layout (a phone turned sideways, and the game screens).
await page.setViewportSize({ width: 844, height: 390 })
await page.waitForTimeout(1500)
// The checks above left the app on the wallet, so this is what sideways looks like there.
await audit('07-landscape-wallet')

await page.getByText('Home', { exact: true }).last().click()
await page.getByText('All Games').first().waitFor({ timeout: 15000 })
await page.waitForTimeout(800)
await audit('07b-landscape-lobby')

// The daily wheel: its button glows above the dock, the wheel stops on the server's segment, the prize opens its
// game, and that game's spin plays the free spin (the grant's id at the grant's stake, not the bet bar's).
wheelOn = true
// Leaving the room and coming back loads the wheel's state afresh.
await page.getByLabel('Account', { exact: true }).first().click()
await page.getByText('Home', { exact: true }).last().click()
await page.getByLabel('Spin the daily wheel').first().waitFor({ timeout: 15000 }).catch(() => findings.push('daily wheel: no button in the lobby'))
await page.getByLabel('Spin the daily wheel').first().click()
await page.getByText('BONUS WHEEL', { exact: true }).waitFor({ timeout: 5000 }).catch(() => findings.push('daily wheel: the wheel did not open'))
await page.waitForTimeout(400)
await audit('07c-daily-wheel')
await page.getByLabel('Spin the wheel').click()
await page.getByText('10 FREE SPINS', { exact: true }).waitFor({ timeout: 12000 }).catch(() => findings.push('daily wheel: the prize was not shown'))
if (wheelSpun !== 1) findings.push(`daily wheel: ${wheelSpun} spin requests`)
await page.screenshot({ path: `${OUT}/07d-daily-wheel-won.png` })
await page.getByLabel('Play Hot 7s now').click()
await page.getByLabel('Free spin, 10 left').waitFor({ timeout: 15000 }).catch(() => findings.push('free spins: the game did not offer its free spins'))
await page.getByText('the stake is on us', { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => findings.push('free spins: no banner'))
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await audit('07e-free-spins')
const beforeFree = slotBets.length
await page.getByLabel('Free spin, 10 left').click()
await page.getByLabel(/Free spin, 9 left|Spin$/).first().waitFor({ timeout: 15000 }).catch(() => {})
const freeBet = slotBets[beforeFree]
if (!freeBet || freeBet.freeSpinGrantId !== 'g-wheel' || freeBet.stake !== 0.1) findings.push(`free spins: the spin sent ${JSON.stringify(freeBet)}`)
console.log(`## daily wheel and free spins  (one spin, 10 free spins, played with grant ${freeBet?.freeSpinGrantId} at ${freeBet?.stake})`)
freeSpinList = []; wheelOn = false
await page.getByLabel('Back to lobby').first().click()
await page.getByText('All Games').first().waitFor({ timeout: 15000 }).catch(() => {})

// VIP: the chip shows the level; reaching a new one is celebrated once; the chip opens the ladder.
vipLevelUp = true
await page.getByLabel('Account', { exact: true }).first().click()
await page.getByText('Home', { exact: true }).last().click()
await page.getByLabel('You reached Gold').waitFor({ timeout: 10000 }).catch(() => findings.push('vip: no level-up celebration'))
await page.waitForTimeout(500)
await audit('07f-vip-level-up')
await page.getByLabel('Awesome').click()
await page.getByLabel(/^VIP Gold, 6% to Platinum/).first().click().catch(() => findings.push('vip: no VIP chip'))
await page.getByText('1,880', { exact: true }).waitFor({ timeout: 5000 }).catch(() => findings.push('vip: the ladder did not show the points to go'))
await page.waitForTimeout(600)
await audit('07g-vip-ladder')
await page.getByLabel('Close', { exact: true }).last().click()
console.log('## vip  (level-up celebrated once, chip, ladder with points to go)')

// A phone held sideways is how this app is played. The game must be the larger half of that screen: the two
// columns were once decided by flex ratios that Android and the browser divided differently, and the game
// ended up the smaller side on a real device.
await page.getByLabel('Play Hot 7s').first().click()
await page.getByLabel('Back to lobby').first().waitFor({ timeout: 15000 })
await page.waitForTimeout(1200)
const stage = await page.evaluate(() => {
  const reels = [1, 2, 3].map(n => document.querySelector(`[aria-label^="Reel ${n}"]`)).filter(Boolean)
  if (reels.length < 3) return null
  const boxes = reels.map(el => el.getBoundingClientRect())
  return { right: Math.round(Math.max(...boxes.map(b => b.right))), height: Math.round(boxes[0].height), width: innerWidth }
})
if (!stage) findings.push('the slot reels were not found on the landscape game screen')
else {
  if (stage.right < stage.width * 0.55) findings.push(`the game is the smaller half in landscape (reels end at ${stage.right} of ${stage.width})`)
  if (stage.height < 190) findings.push(`the reels are only ${stage.height}px tall in landscape`)
  console.log(`## landscape game  (reels ${stage.height}px tall, stage reaches ${stage.right} of ${stage.width})`)
}
await audit('13-landscape-game')

// The bet is set with − and + either side of BET, and the picker behind the amount (every allowed bet, MIN and MAX), as
// on the cabinets: nobody types a number.
const shownBet = async () => (await page.getByLabel(/^Bet [0-9.]+, choose a bet$/).first().getAttribute('aria-label')).match(/[0-9.]+/)[0]
await page.getByLabel(/^Bet [0-9.]+, choose a bet$/).first().click()
await page.getByLabel('Maximum bet, from the picker').first().click()
if (await shownBet() !== '50.00') findings.push(`bet bar: MAX set ${await shownBet()}, not the game's 50.00`)
await page.getByLabel(/^Bet [0-9.]+, choose a bet$/).first().click()
await page.getByLabel('Minimum bet, from the picker').first().click()
if (await shownBet() !== '0.10') findings.push(`bet bar: MIN set ${await shownBet()}`)
await page.getByLabel('Increase bet').first().click()
if (await shownBet() !== '0.20') findings.push(`bet bar: + went to ${await shownBet()}, not the next size 0.20`)
await page.getByLabel(/^Bet [0-9.]+, choose a bet$/).first().click()
await page.getByLabel('Bet 1.00', { exact: true }).click()
if (await shownBet() !== '1.00') findings.push(`bet bar: picking 1.00 set ${await shownBet()}`)
await page.waitForTimeout(600)
const bar = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Maximum bet"],[aria-label="Minimum bet"],[aria-label="Increase bet"],[aria-label="Decrease bet"]')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width), Math.round(r.height)] }))
if (bar.some(([left, right, w, h]) => left < 0 || right > (page.viewportSize()?.width ?? 9999) || w < 40 || h < 40)) findings.push(`bet bar: a button is cut off or small ${JSON.stringify(bar)}`)
await audit('13b-bet-bar')
console.log('## bet bar  (MAX 50.00, MIN 0.10, + 0.20, picker 1.00)')

// Winning has to look like winning. The reels stop one at a time, so this waits for the whole round.
winningRound = true
await page.getByRole('button', { name: 'Spin', exact: true }).click()
// The tease: 7 · 7 on the first two reels, so the last reel spins on, glowing, before it lands.
await page.waitForTimeout(1600)
await page.screenshot({ path: `${OUT}/14a-tease.png` })
// 50x the bet is an EPIC WIN: the show opens as BIG WIN, climbs to MEGA and EPIC as the amount rolls up to the
// server's payout; the first tap skips the count, the second collects.
await page.getByText('BIG WIN', { exact: true }).first().waitFor({ timeout: 20000 }).catch(() => findings.push('big win: the show did not open on BIG WIN'))
await page.getByText('MEGA WIN', { exact: true }).first().waitFor({ timeout: 8000 }).catch(() => findings.push('big win: the title did not climb to MEGA WIN'))
await page.getByText('EPIC WIN').first().waitFor({ timeout: 20000 })
if (slotBets.at(-1)?.stake !== 1) findings.push(`bet bar: the spin sent stake ${slotBets.at(-1)?.stake}, not the 1.00 picked`)
await page.waitForTimeout(1200)
await page.screenshot({ path: `${OUT}/14b-epic-win.png` })
await page.getByText('50.00').first().waitFor({ timeout: 10000 })
await audit('14-win')
console.log('## win celebration  (EPIC WIN show, amount rolls up to 50.00)')
await page.getByRole('button', { name: /EPIC WIN: 50.00. Tap to (skip the count|collect)/ }).click()
await page.getByRole('button', { name: /EPIC WIN: 50.00. Tap to collect/ }).click({ timeout: 3000 }).catch(() => findings.push('big win: the first tap did not finish the count'))
await page.getByText('EPIC WIN').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => findings.push('big win: tapping did not collect'))
console.log('## win celebration clears  (tap to collect)')
winningRound = false

// Dragon Tide, the fish table, drawn with Skia: it fills the sideways screen, and firing at a creature is a bet on it.
await page.getByLabel('Back to lobby').first().click()
await page.getByText('All Games').first().waitFor({ timeout: 15000 })
await page.getByLabel('Play Dragon Tide').first().click()
// Every game opens behind the branded loading screen: the logo, the game's name and a progress bar that moves.
await page.getByTestId('game-loading').waitFor({ timeout: 10000 })
const readings = []
let loadingText = ''
for (let i = 0; i < 6; i++) {
  const text = await page.getByTestId('game-loading').innerText().catch(() => '')
  const match = /(\d+)%/.exec(text); if (match) readings.push(Number(match[1]))
  if (!loadingText) loadingText = text
  if (i === 1) await page.screenshot({ path: `${OUT}/19a-game-loading.png` })
  await page.waitForTimeout(150)
}
if (!/LOOT777X/.test(loadingText)) findings.push('game loading: the Loot777x logo is missing')
if (!(readings.length >= 2 && readings[readings.length - 1] > readings[0])) findings.push(`game loading: the progress did not move (${readings.join(', ')})`)
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 10000 }).catch(() => findings.push('game loading: the loading screen never left'))
const loadingNow = readings.join('→')
console.log(`## game loading screen  (logo, progress ${loadingNow}%, then gone)`)
await page.getByLabel('Back to games').waitFor({ timeout: 30000 })
await page.waitForFunction(() => document.querySelector('canvas')?.getBoundingClientRect().height > 0, null, { timeout: 30000 })
await page.waitForTimeout(2500)
const table = await page.evaluate(() => { const box = document.querySelector('canvas').getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height) } })
if (table.height < 360 || table.width < 640) findings.push(`the fish table is only ${table.width}x${table.height} on a phone held sideways`)
await audit('19-fish-table')
const box = await page.locator('canvas').first().boundingBox()
await page.mouse.move(box.x + box.width * .5, box.y + box.height * .4)
await page.mouse.down()
for (let i = 0; i < 40 && fishShots.length < 3; i++) await page.waitForTimeout(250)
await page.mouse.up()
await page.waitForTimeout(1200)
if (!fishShots.length) findings.push('fish table: holding on the table fired no bet at a creature')
for (const shot of fishShots) if (!shot.selection || shot.stake !== 0.1 || !/^[0-9a-f-]{36}$/.test(shot.requestId)) findings.push(`fish table: a malformed bet ${JSON.stringify(shot)}`)
await page.getByTestId('fish-balance').filter({ hasText: fishBalance.toFixed(2) }).waitFor({ timeout: 10000 }).catch(() => findings.push(`fish table: the credits did not show ${fishBalance.toFixed(2)} after the shots`))
await audit('20-fish-table-play')
await page.getByLabel('Paytable and rules').click()
await page.getByText('×100–500').waitFor({ timeout: 5000 }).catch(() => findings.push('fish table: the paytable does not show the dragon'))
await audit('21-fish-paytable')
await page.getByLabel('Close').last().click()
console.log(`## fish table  (${table.width}x${table.height}, ${fishShots.length} bets on ${[...new Set(fishShots.map(s => s.selection))].join(', ')})`)
await page.getByLabel('Back to games').click()
await page.getByText('All Games').first().waitFor({ timeout: 15000 })

// The five-reel video slot opens behind the loading screen and plays: a round, then the free spins its scatters award.
await page.getByLabel('Play Seven Stars Deluxe').first().click()
await page.getByTestId('game-loading').waitFor({ timeout: 10000 })
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 10000 }).catch(() => findings.push('video slot: the loading screen never left'))
await page.getByLabel(/^Reel 5:/).waitFor({ timeout: 15000 }).catch(() => findings.push('video slot: the five reels did not show'))
const reels = await page.evaluate(() => [...document.querySelectorAll('[aria-label^="Reel "]')].map(el => { const box = el.getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height) } }))
if (reels.length !== 5 || reels.some(reel => reel.width < 40 || reel.height < 120)) findings.push(`video slot: the reels are ${JSON.stringify(reels)}`)
await audit('22-video-slot')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('8 FREE SPINS', { exact: true }).waitFor({ timeout: 20000 }).catch(() => findings.push('video slot: three scatters did not announce the free spins'))
await page.screenshot({ path: `${OUT}/23a-video-free-spins.png` })
await page.getByText(/WIN 4\.00/).first().waitFor({ timeout: 40000 }).catch(() => findings.push('video slot: the round never showed the server\'s return'))
await page.getByText('129.30').first().waitFor({ timeout: 5000 }).catch(() => findings.push('video slot: the balance did not move to the server\'s'))
if (videoBets.length !== 1 || videoBets[0].stake !== 0.2 || !/^[0-9a-f-]{36}$/.test(videoBets[0].requestId)) findings.push(`video slot: the bets sent were ${JSON.stringify(videoBets)}`)
await audit('23-video-slot-played')
console.log(`## video slot  (${reels.length} reels ${reels[0]?.width}x${reels[0]?.height}, one bet, 8 free spins, return 4.00)`)
await page.getByLabel('Back to lobby').first().click()
await page.getByText('All Games').first().waitFor({ timeout: 15000 })

// Vegas Jackpot: Devil Heart: a WILD reel locks for a free respin, and three JACKPOTs win the jackpot.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel('Play Vegas Jackpot: Devil Heart').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => findings.push('devil heart: the loading screen never left'))
await page.getByLabel(/^Reel 3:/).waitFor({ timeout: 15000 }).catch(() => findings.push('devil heart: the reels did not show'))
await audit('27-devil-heart')
await page.getByRole('button', { name: 'Spin' }).click()
await page.getByText('LOCKED').first().waitFor({ timeout: 15000 }).catch(() => findings.push('devil heart: the WILD reel did not lock'))
await page.getByText('WILD LOCKED · FREE RESPIN!').waitFor({ timeout: 5000 }).catch(() => findings.push('devil heart: no respin announced'))
await page.screenshot({ path: `${OUT}/27a-devil-locked.png` })
await page.getByText('WIN 0.48').waitFor({ timeout: 20000 }).catch(() => findings.push("devil heart: the respin round never showed the server's 0.48"))
await page.getByRole('button', { name: 'Spin' }).click()
await page.getByText('20× BET').waitFor({ timeout: 20000 }).catch(() => findings.push('devil heart: the jackpot was not shown'))
await page.screenshot({ path: `${OUT}/27b-devil-jackpot.png` })
await page.getByText('WIN 2.00').waitFor({ timeout: 20000 }).catch(() => findings.push("devil heart: the jackpot round never showed the server's 2.00"))
if (devilBets.length !== 2 || devilBets.some(bet => bet.stake !== 0.1 || !/^[0-9a-f-]{36}$/.test(bet.requestId)) || devilBets[0].requestId === devilBets[1].requestId) findings.push(`devil heart: the bets sent were ${JSON.stringify(devilBets)}`)
await audit('28-devil-heart-played')
console.log('## devil heart  (WILD reel locked, respin, 0.48; then a 20x jackpot, 2.00)')
await page.getByLabel('Back to lobby').first().click()
await page.getByRole('tab', { name: 'ALL GAMES' }).click()

// The lobby's dock files games by kind, as the game rooms do: keno sits under OTHER, the fish table under FISHING.
await page.getByRole('tab', { name: 'OTHER' }).click()
await page.getByLabel('Play Galaxy Keno').first().waitFor({ timeout: 5000 }).catch(() => findings.push('lobby: keno is not under OTHER'))
if (await page.getByLabel('Play Hot 7s').count()) findings.push('lobby: a slot shows under OTHER')
await audit('24-lobby-other')
await page.getByRole('tab', { name: 'FISHING' }).click()
await page.getByLabel('Play Dragon Tide').first().waitFor({ timeout: 5000 }).catch(() => findings.push('lobby: the fish table is not under FISHING'))
// Kraken's Deep: another fish table in its own look (violet abyss, tinted creatures, the Kraken as its boss).
await page.getByLabel("Play Kraken's Deep").first().click({ timeout: 5000 }).catch(() => findings.push("lobby: Kraken's Deep is not under FISHING"))
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByText('‹ Lobby').waitFor({ timeout: 20000 }).catch(() => findings.push("kraken's deep: the table did not open"))
await page.waitForTimeout(2500)
await audit('20b-krakens-deep')
await page.getByText('‹ Lobby').click()
console.log("## kraken's deep  (its own fish table opens from FISHING)")
await page.getByRole('tab', { name: 'OTHER' }).click()

}

if (!part(1)) { await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(1500) }
if (part(2)) {
// Break the Bank: seven fireballs start the Fire Link, a MAJOR drops in, the respins run out, and the total pays.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel('Play Break the Bank').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel(/^Reel 5:/).waitFor({ timeout: 15000 }).catch(() => findings.push('fire link: the five reels did not show'))
await audit('32-fire-link')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('FIRE LINK!').waitFor({ timeout: 15000 }).catch(() => findings.push('fire link: no FIRE LINK banner'))
await page.getByText(/RESPINS LEFT/).waitFor({ timeout: 10000 }).catch(() => findings.push('fire link: the respins did not start'))
await page.getByLabel('MAJOR jackpot').first().waitFor({ timeout: 10000 }).catch(() => findings.push('fire link: the MAJOR never dropped in'))
await page.screenshot({ path: `${OUT}/32a-fire-link-feature.png` })
await page.getByText('WIN 41.80').waitFor({ timeout: 20000 }).catch(() => findings.push("fire link: the round never showed the server's 41.80"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('33-fire-link-done')
console.log('## fire link  (seven fireballs, a MAJOR drops in, respins run out, 41.80)')
await page.getByLabel('Back to lobby').first().click()

// Sheriff's Gold: the same hold-and-spin in the West: the stars start the Gold Rush, a MAJOR star drops in, 41.80.
await page.getByLabel("Play Sheriff's Gold").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel(/^Reel 5:/).waitFor({ timeout: 15000 }).catch(() => findings.push("sheriff's gold: the five reels did not show"))
await audit('41-sheriffs-gold')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('GOLD RUSH!').waitFor({ timeout: 15000 }).catch(() => findings.push("sheriff's gold: no GOLD RUSH banner"))
await page.getByLabel('MAJOR jackpot').first().waitFor({ timeout: 15000 }).catch(() => findings.push("sheriff's gold: the MAJOR never dropped in"))
await page.screenshot({ path: `${OUT}/41a-sheriffs-gold-rush.png` })
await page.getByText('WIN 41.80').waitFor({ timeout: 20000 }).catch(() => findings.push("sheriff's gold: the round never showed the server's 41.80"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('42-sheriffs-gold-done')
console.log("## sheriff's gold  (seven stars, the Gold Rush, a MAJOR star, 41.80)")
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Stars & Stripes 7s").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Stars & Stripes 7s: the game did not open"))
await audit('43-stars-stripes')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^RED, WHITE AND BLUE 7S IN ORDER · /).first().waitFor({ timeout: 15000 }).catch(() => findings.push("Stars & Stripes 7s: never showed ^RED, WHITE AND BLUE 7S IN ORDER · "))
await page.screenshot({ path: `${OUT}/43-stars-stripesa.png` })
await page.getByText('WIN 25.00').waitFor({ timeout: 20000 }).catch(() => findings.push("Stars & Stripes 7s: the round never showed the server's 25.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('43-stars-stripes-done')
console.log('## stars & stripes  (red, white and blue in order, 250x, 25.00)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Wild Buffalo").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Wild Buffalo: the game did not open"))
await audit('53-wild-buffalo')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/THREE ACES/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Wild Buffalo: three aces never paid"))
await page.screenshot({ path: `${OUT}/53-wild-buffalo-aces.png` })
await page.getByText('10 FREE SPINS').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Wild Buffalo: the free games never started"))
await page.getByText(/THREE BUFFALO/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Wild Buffalo: the BULL never completed three buffalo"))
await audit('53-wild-buffalo-free')
await page.getByText('WIN 2.50').waitFor({ timeout: 90000 }).catch(() => findings.push("Wild Buffalo: the round never showed the server's 2.50"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('53-wild-buffalo-done')
console.log('## wild buffalo  (pay boards, three aces, three coins, ten free games with the BULL, 2.50)')
await page.getByLabel('Back to lobby').first().click()

// Cheeky Monkey: four tikis doubled by a WILD, three MAD MONKEYs, ten free spins with five bananas at triple.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Cheeky Monkey").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Cheeky Monkey: the game did not open"))
await audit('59-cheeky-monkey')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/3 MAD MONKEYS · 2\.00/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Cheeky Monkey: three MAD MONKEYs never paid 2.00"))
await page.getByText(/4 TIKIS · LINE 1 · 0\.60 · WILD ×2/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Cheeky Monkey: the WILD never doubled four tikis to 0.60"))
await page.getByText('10 FREE SPINS').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Cheeky Monkey: the free spins never started"))
await page.getByText(/5 BANANAS · LINE 1 · 30\.00 \(×3\)/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Cheeky Monkey: five bananas never paid 30.00 at triple"))
await audit('59-cheeky-monkey-free')
await page.getByText('WIN 16.30').waitFor({ timeout: 90000 }).catch(() => findings.push("Cheeky Monkey: the round never showed the server's 16.30"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('59-cheeky-monkey-done')
console.log('## cheeky monkey  (20 lines, WILD doubles four tikis, three MAD MONKEYs, ten free spins, five bananas x3, 16.30)')
await page.getByLabel('Back to lobby').first().click()

// Bamboo Panda: four pandas, POTs on reels 1, 3 and 5, five free spins where reels 4 and 5 stay WILD, five pandas.
await page.getByLabel("Play Bamboo Panda").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Bamboo Panda: the game did not open"))
await audit('60-bamboo-panda')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/4 PANDAS · LINE 1 · 0\.50/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Bamboo Panda: four pandas never paid 0.50"))
await page.getByText('5 FREE SPINS').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Bamboo Panda: the free spins never started"))
await page.getByText('REELS 4 + 5 STAY WILD').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Bamboo Panda: reels 4 and 5 never stayed WILD"))
await page.getByText(/5 PANDAS · LINE 1 · 5\.00/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Bamboo Panda: five pandas through the WILD reels never paid 5.00"))
await audit('60-bamboo-panda-free')
await page.getByText('WIN 5.50').waitFor({ timeout: 90000 }).catch(() => findings.push("Bamboo Panda: the round never showed the server's 5.50"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('60-bamboo-panda-done')
console.log('## bamboo panda  (30 lines, four pandas, POTs on 1/3/5, five free spins with reels 4 + 5 WILD, five pandas, 5.50)')
await page.getByLabel('Back to lobby').first().click()

// Roulette: a chip on RED, the wheel spins and the ball runs, drops and lands in 19.
await page.getByRole('tab', { name: 'OTHER' }).click().catch(() => {})
await page.getByLabel("Play Roulette").first().click().catch(() => findings.push("Roulette: the game did not open"))
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Bet RED').first().click().catch(() => findings.push("Roulette: RED could not be bet"))
await audit('58-roulette')
await page.getByLabel('Spin').first().click()
for (const step of [1, 2, 3, 4, 5]) { await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/58-roulette-spin-${step}.png` }) }
await page.getByText(/19 RED · WIN/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Roulette: the result 19 RED never showed"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('58-roulette-done')
console.log('## roulette  (chip on RED, wheel and ball, lands in 19)')
await page.getByLabel('Back to lobby').first().click().catch(() => {})

// Jungle Titan: pick the RED titan, four TOWERs, four HELMETs, five free spins with a whole wild reel.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Jungle Titan").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Jungle Titan: the game did not open"))
await page.getByRole('radio', { name: /RED titan/ }).click().catch(() => findings.push("Jungle Titan: the RED titan could not be picked"))
await audit('57-jungle-titan')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/4 TOWERS · 0\.45/).first().waitFor({ timeout: 25000 }).catch(() => findings.push("Jungle Titan: four TOWERs never paid 0.45"))
await page.getByText(/4 HELMETS · 1 WAY · 0\.45/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Jungle Titan: four HELMETs never paid 0.45"))
await page.getByText('5 FREE SPINS').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Jungle Titan: the RED titan's five free spins never started"))
await page.getByText(/6 × K · 5 WAYS · 1\.50/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Jungle Titan: the wild reel never paid six kings over five ways"))
await audit('57-jungle-titan-free')
await page.getByText('WIN 6.12').waitFor({ timeout: 90000 }).catch(() => findings.push("Jungle Titan: the round never showed the server's 6.12"))
if (titanSelection !== 'RED') findings.push(`Jungle Titan: the play sent titan ${titanSelection}, not RED`)
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('57-jungle-titan-done')
console.log('## jungle titan  (shaped reels, RED sent, four towers, four helmets, five free spins, wild reel six kings, 6.12)')
await page.getByLabel('Back to lobby').first().click()

// Citrus Coast: lemons x4 through a bell, the LUCKY bonus pulled three times (BAR, bell, LUCKY), ten free games at double.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Citrus Coast").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Citrus Coast: the game did not open"))
await audit('56-citrus-coast')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/4 LEMONS · LINE 1 · 0\.70/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Citrus Coast: four lemons through the bell never paid 0.70"))
for (let pull = 0; pull < 3; pull++) await page.getByRole('button', { name: 'Pull the lever' }).click({ timeout: 20000 }).catch(() => findings.push(`Citrus Coast: lever pull ${pull + 1} failed`))
await page.getByText(/LUCKY BONUS · 2\.00 · TOTAL 3\.80/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Citrus Coast: the bonus never totalled 3.80 (BAR, bell, LUCKY)"))
await audit('56-citrus-coast-bonus')
await page.getByText(/3 MELONS · LINE 1 · 0\.14 \(×2\)/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Citrus Coast: three melons never paid double in a free game"))
await audit('56-citrus-coast-free')
await page.getByText('WIN 4.64').waitFor({ timeout: 90000 }).catch(() => findings.push("Citrus Coast: the round never showed the server's 4.64"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('56-citrus-coast-done')
console.log('## citrus coast  (30 lines, lemons x4 through a bell, LUCKY bonus three pulls 3.80, ten free games at double, 4.64)')
await page.getByLabel('Back to lobby').first().click()

}

if (part(3)) {
// Jade Fortune: pick the GOLD dragon, COINs on three reels, envelopes x4 two ways, ten free games with four KOI at x15.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Jade Fortune").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Jade Fortune: the game did not open"))
await page.getByRole('radio', { name: /GOLD dragon/ }).click().catch(() => findings.push("Jade Fortune: the GOLD dragon could not be picked"))
await audit('55-jade-fortune')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/3 COIN REELS/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Jade Fortune: three COIN reels never paid"))
await page.getByText(/4 ENVELOPES · 2 WAYS/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Jade Fortune: envelopes x4 never paid two ways"))
await page.screenshot({ path: `${OUT}/55-jade-fortune-ways.png` })
await page.getByText('10 FREE GAMES').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Jade Fortune: the free games never started"))
await page.getByText(/4 KOI · 1 WAY · 18\.00 \(WILD ×15\)/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Jade Fortune: four KOI never paid x15 through the WILD"))
await audit('55-jade-fortune-free')
await page.getByText('WIN 28.02').waitFor({ timeout: 90000 }).catch(() => findings.push("Jade Fortune: the round never showed the server's 28.02"))
if (jadeSelection !== 'GOLD') findings.push(`Jade Fortune: the play sent dragon ${jadeSelection}, not GOLD`)
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('55-jade-fortune-done')
console.log('## jade fortune  (243 ways, GOLD dragon sent, three coin reels, envelopes two ways, ten free games, koi ×15, 28.02)')
await page.getByLabel('Back to lobby').first().click()

// Fruit Rush: the paytable panel, three watermelons sliced, three BONUS bells, ten medal games with a medal completing cherries ×3.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Fruit Rush").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Fruit Rush: the game did not open"))
await audit('54-fruit-rush')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/THREE WATERMELONS/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Fruit Rush: three watermelons never paid"))
await page.waitForTimeout(450)
await page.screenshot({ path: `${OUT}/54-fruit-rush-slice.png` })
await page.getByText('10 MEDAL GAMES').first().waitFor({ timeout: 30000 }).catch(() => findings.push("Fruit Rush: the medal games never started"))
await page.getByText(/THREE CHERRIES.*×3/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Fruit Rush: the medal never completed three cherries at ×3"))
await audit('54-fruit-rush-medal')
await page.getByText('WIN 1.80').waitFor({ timeout: 90000 }).catch(() => findings.push("Fruit Rush: the round never showed the server's 1.80"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('54-fruit-rush-done')
console.log('## fruit rush  (paytable panel, three watermelons sliced, three bells, ten medal games, cherries ×3, 1.80)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Quick Hit").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Quick Hit: the game did not open"))
await audit('52-quick-hit')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('5 QUICK HIT').first().waitFor({ timeout: 20000 }).catch(() => findings.push("Quick Hit: five QUICKs never paid"))
await page.screenshot({ path: `${OUT}/52-quick-hit-5.png` })
await page.getByText('PICK A BOX · FIND 3 TO WIN').waitFor({ timeout: 30000 }).catch(() => findings.push("Quick Hit: the pick screen never opened"))
await page.getByLabel('Box 1', { exact: true }).click({ timeout: 5000 }).catch(() => findings.push("Quick Hit: a pick box could not be tapped"))
await audit('52-quick-hit-pick')
await page.getByText(/^7 FREE SPINS$/).first().waitFor({ timeout: 40000 }).catch(() => findings.push("Quick Hit: the pick never awarded 7 free spins"))
await page.waitForTimeout(3500)
await audit('52-quick-hit-free')
await page.getByText('WIN 2.40').waitFor({ timeout: 90000 }).catch(() => findings.push("Quick Hit: the round never showed the server's 2.40"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('52-quick-hit-done')
console.log('## quick hit  (curtains, five QUICKs, BONUS pick screen, seven free spins, 2.40)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Blazing Hit").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Blazing Hit: the game did not open"))
await audit('51-blazing')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('OF A').first().waitFor({ timeout: 20000 }).catch(() => findings.push("Blazing Hit: 5 OF A KIND never slammed in"))
await page.screenshot({ path: `${OUT}/51-blazing-5.png` })
await page.getByText(/10 FREE GAMES/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Blazing Hit: the free games never started"))
await page.waitForTimeout(4000)
await audit('51-blazing-free')
await page.getByText('WIN 3.75').waitFor({ timeout: 90000 }).catch(() => findings.push("Blazing Hit: the round never showed the server's 3.75"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('51-blazing-done')
console.log('## blazing hit  (5 of a kind, three HITs, ten free games, 3.75)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Simple Dollar").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Simple Dollar: the game did not open"))
await audit('50-simple-dollar')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^100 × 2 × /).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Simple Dollar: the number 100 × 2 never showed"))
await page.screenshot({ path: `${OUT}/50-simple-dollar-win.png` })
await page.getByText('WIN 20.00').waitFor({ timeout: 30000 }).catch(() => findings.push("Simple Dollar: the round never showed the server's 20.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('50-simple-dollar-done')
console.log('## simple dollar  (1 · 0 · 0 × 2: 200x, 20.00)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Dynamite Vault").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Dynamite Vault: the game did not open"))
await audit('49-vault')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^3 GOLD BARS · 1 WAY · /).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Dynamite Vault: the GOLD way win never showed"))
await page.screenshot({ path: `${OUT}/49-vault-ways.png` })
await page.getByText(/THE VAULT IS OPEN/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Dynamite Vault: the vault never opened"))
await page.waitForTimeout(7000)
await audit('49-vault-respins')
await page.getByText(/MAJOR JACKPOT/).first().waitFor({ timeout: 60000 }).catch(() => findings.push("Dynamite Vault: the MAJOR jackpot never showed"))
await page.screenshot({ path: `${OUT}/49-vault-jackpot.png` })
await page.getByText('WIN 43.39').waitFor({ timeout: 60000 }).catch(() => findings.push("Dynamite Vault: the round never showed the server's 43.39"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('49-vault-done')
console.log('## dynamite vault  (ways, three dynamite, the vault: safes, a MAJOR jackpot, 43.39)')
await page.getByLabel('Back to lobby').first().click()

}

if (part(4)) {
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Carnival Wheel 7s").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Carnival Wheel: the game did not open"))
await audit('48-carnival')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^LINE \d+ · /).first().waitFor({ timeout: 15000 }).catch(() => findings.push("Carnival Wheel: no line win shown"))
await page.screenshot({ path: `${OUT}/48-carnival-line.png` })
await page.getByText(/YOU'VE WON A WHEEL SPIN/).first().waitFor({ timeout: 20000 }).catch(() => findings.push("Carnival Wheel: the wheel never started"))
await page.waitForTimeout(4500)
await page.screenshot({ path: `${OUT}/48-carnival-wheel.png` })
await page.getByText(/YOU'VE WON 6 FREE GAMES/).first().waitFor({ timeout: 30000 }).catch(() => findings.push("Carnival Wheel: no free games"))
await page.getByText(/^FREE GAME 1 OF 6/).first().waitFor({ timeout: 15000 }).catch(() => findings.push("Carnival Wheel: free game 1 never showed"))
await page.waitForTimeout(2500)
await page.screenshot({ path: `${OUT}/48-carnival-big.png` })
await page.getByText('WIN 12.48').waitFor({ timeout: 90000 }).catch(() => findings.push("Carnival Wheel: the round never showed the server's 12.48"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('48-carnival-done')
console.log('## carnival wheel  (lines, the wheel x1, free games with a BIG 7 and a MYSTERY wheel x2, 12.48)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play 10x Triple").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("10x Triple: the game did not open"))
await audit('47-ten-x')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^THREE 7S · 1\.60/).first().waitFor({ timeout: 15000 }).catch(() => findings.push("10x Triple: a 10X did not multiply three 7s to 1.60"))
await page.getByText(/^MIXED WILDS, 10X THE HIGHEST · 1\.00/).first().waitFor({ timeout: 15000 }).catch(() => findings.push("10x Triple: wilds alone did not pay 1.00 unmultiplied"))
await page.screenshot({ path: `${OUT}/47-ten-x-line.png` })
await page.getByText('WIN 3.50').waitFor({ timeout: 20000 }).catch(() => findings.push("10x Triple: the round never showed the server's 3.50"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('47-ten-x-done')
console.log('## 10x triple  (wilds multiply, wilds alone pay their own table, 35x, 3.50)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Piazza 7s").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Piazza 7s: the game did not open"))
await audit('46-piazza')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^ANY GREEN, ANY WHITE, ANY RED IN ORDER · /).first().waitFor({ timeout: 15000 }).catch(() => findings.push("Piazza 7s: never showed the colours in order"))
await page.screenshot({ path: `${OUT}/46-piazza-line.png` })
await page.getByText('WIN 2.00').waitFor({ timeout: 20000 }).catch(() => findings.push("Piazza 7s: the round never showed the server's 2.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('46-piazza-done')
console.log('## piazza 7s  (green, white and red in order, 20x, 2.00)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Diamond Wilds").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Diamond Wilds: the game did not open"))
await audit('44-diamond-wilds')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^THREE 7S · /).first().waitFor({ timeout: 15000 }).catch(() => findings.push("Diamond Wilds: never showed ^THREE 7S · "))
await page.screenshot({ path: `${OUT}/44-diamond-wildsa.png` })
await page.getByText('WIN 2.00').waitFor({ timeout: 20000 }).catch(() => findings.push("Diamond Wilds: the round never showed the server's 2.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('44-diamond-wilds-done')
console.log('## diamond wilds  (a 2X diamond doubles three 7s, 2.00)')
// Free spins (the next round, same game): three scatters start eight, the first pays three 7s doubled, 2.00.
await page.getByRole('button', { name: 'Spin', exact: true }).click({ timeout: 15000 })
await page.getByText('8 FREE SPINS').first().waitFor({ timeout: 15000 }).catch(() => findings.push('diamond wilds: the free spins were never announced'))
await page.getByText(/^FREE SPIN 1 \/ 8|^THREE 7S · .*\(×2\)/).first().waitFor({ timeout: 15000 }).catch(() => findings.push('diamond wilds: free spin 1 never played'))
await page.screenshot({ path: `${OUT}/44b-diamond-free-spins.png` })
await page.getByText('WIN 2.00').waitFor({ timeout: 40000 }).catch(() => findings.push("diamond wilds: the free spins never showed the server's 2.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('44c-diamond-free-spins-done')
console.log('## diamond wilds free spins  (three scatters, 8 free spins, three 7s doubled, 2.00)')
await page.getByLabel('Back to lobby').first().click()

await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel("Play Inferno Jackpot").first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Inferno Jackpot: the game did not open"))
await audit('45-inferno-jackpot')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('×5 MULTIPLIER!').first().waitFor({ timeout: 15000 }).catch(() => findings.push("Inferno Jackpot: never showed ×5 MULTIPLIER!"))
await page.screenshot({ path: `${OUT}/45-inferno-jackpota.png` })
await page.getByText('WIN 50.00').waitFor({ timeout: 20000 }).catch(() => findings.push("Inferno Jackpot: the round never showed the server's 50.00"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('45-inferno-jackpot-done')
console.log('## inferno jackpot  (three fire 7s, the reel lands 5x, 50.00)')
await page.getByLabel('Back to lobby').first().click()

// Luxury Life: five yachts and a DOUBLE on the middle line; each paying line is drawn in turn, then MEGA WIN and 10.12.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel('Play Luxury Life').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push('luxury life: the game did not open'))
await audit('34-luxury-life')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText(/^LINE 1 · /).waitFor({ timeout: 15000 }).catch(() => findings.push('luxury life: line 1 was never shown'))
await page.screenshot({ path: `${OUT}/34a-luxury-life-line.png` })
await page.getByText('MEGA WIN').first().waitFor({ timeout: 15000 }).catch(() => findings.push('luxury life: no MEGA WIN banner'))
await page.getByText('WIN 10.12').waitFor({ timeout: 20000 }).catch(() => findings.push("luxury life: the round never showed the server's 10.12"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('35-luxury-life-done')
console.log('## luxury life  (five yachts with a DOUBLE, three lines drawn, MEGA WIN, 10.12)')

// The round controls: TURBO switches on; SPIN becomes STOP during a round; AUTO runs rounds back to back until STOP.
await page.getByLabel('Turbo off').click().catch(() => findings.push('controls: no TURBO button'))
await page.getByLabel('Turbo on').waitFor({ timeout: 3000 }).catch(() => findings.push('controls: TURBO did not switch on'))
const beforeSkip = luxuryRounds
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByLabel('Skip to the result').click({ timeout: 3000 }).catch(() => findings.push('controls: SPIN did not become STOP during the round'))
await page.getByRole('button', { name: 'Spin', exact: true }).waitFor({ timeout: 4000 }).catch(() => findings.push('controls: STOP did not end the round quickly'))
if (luxuryRounds !== beforeSkip + 1) findings.push(`controls: STOP placed ${luxuryRounds - beforeSkip} bets instead of 1`)
await page.getByLabel('Autoplay', { exact: true }).click().catch(() => findings.push('controls: no AUTO button'))
await page.getByText('AUTOPLAY', { exact: true }).waitFor({ timeout: 3000 }).catch(() => findings.push('controls: the autoplay picker did not open'))
await page.waitForTimeout(500)
await audit('36-autoplay-picker')
const beforeAuto = luxuryRounds
await page.getByLabel('Autoplay 10 rounds').click()
for (let i = 0; i < 40 && luxuryRounds < beforeAuto + 3; i++) await page.waitForTimeout(250)
if (luxuryRounds < beforeAuto + 3) findings.push(`controls: autoplay played ${luxuryRounds - beforeAuto} rounds in 10s`)
await page.screenshot({ path: `${OUT}/36a-autoplay-running.png` })
await page.getByLabel(/^Stop autoplay/).first().click().catch(() => findings.push('controls: no STOP while autoplay ran'))
await page.waitForTimeout(3500)
const settled = luxuryRounds
await page.waitForTimeout(2500)
if (luxuryRounds !== settled) findings.push('controls: autoplay kept betting after STOP')
console.log(`## round controls  (turbo on, STOP rushed a round, autoplay played ${settled - beforeAuto} rounds and stopped)`)
await page.getByLabel('Turbo on').click().catch(() => {})

// Free spins: three KEYs glow, 10 UPGRADE SPINS, three DOUBLEs turn the coins to silver, the third spin's line shows ×2,
// and the server's total lands.
luxuryFree = true
await page.getByRole('button', { name: 'Spin', exact: true }).click()
// KEYs on reels 1 and 3: reels 4 and 5 hang on, glowing, before they land.
await page.waitForTimeout(1500)
await page.screenshot({ path: `${OUT}/37-anticipation.png` })
await page.getByText('10 UPGRADE SPINS', { exact: true }).waitFor({ timeout: 15000 }).catch(() => findings.push('free spins: no 10 UPGRADE SPINS banner'))
await page.screenshot({ path: `${OUT}/37-free-spins-banner.png` })
await page.getByText('COINS BECOME SILVER').first().waitFor({ timeout: 30000 }).catch(() => findings.push('free spins: three DOUBLEs did not upgrade the coins to silver'))
await page.getByLabel('0 of 3 diamonds to the next upgrade, 1 upgrade made').waitFor({ timeout: 5000 }).catch(() => findings.push('free spins: the tray did not show the upgrade'))
await page.screenshot({ path: `${OUT}/37b-diamond-tray.png` })
await page.getByText(/^UPGRADE SPIN 3 \/ 10/).first().waitFor({ timeout: 30000 }).catch(() => findings.push('free spins: the counter never reached 3 / 10'))
await page.getByText(/\(×2\)$/).first().waitFor({ timeout: 15000 }).catch(() => findings.push('free spins: the paying line was not marked ×2'))
await page.screenshot({ path: `${OUT}/37a-free-spin-line.png` })
await page.getByText('WIN 0.40').waitFor({ timeout: 60000 }).catch(() => findings.push("free spins: the round never showed the server's 0.40"))
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('38-free-spins-done')
console.log('## luxury life free spins  (three KEYs, 10 upgrade spins at 2x, three diamonds turn coins to silver, a ×2 line, 0.40)')
await page.getByLabel('Back to lobby').first().click()

}

if (part(5)) {
// Money Monsoon: three coins on reels one to four and the VAULT on reel five; it takes each coin and the round pays 4.80.
await page.getByRole('tab', { name: 'SLOTS' }).click()
await page.getByLabel('Play Money Monsoon').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Spin').first().waitFor({ timeout: 15000 }).catch(() => findings.push('money monsoon: the game did not open'))
await audit('39-money-monsoon')
await page.getByRole('button', { name: 'Spin', exact: true }).click()
await page.getByText('VAULT COLLECT!').first().waitFor({ timeout: 15000 }).catch(() => findings.push('money monsoon: the vault never collected'))
await page.waitForTimeout(900)
await page.screenshot({ path: `${OUT}/39a-money-monsoon-collect.png` })
await page.getByText('WIN 4.80').waitFor({ timeout: 20000 }).catch(() => findings.push("money monsoon: the round never showed the server's 4.80"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('40-money-monsoon-done')
console.log('## money monsoon  (three coins, the VAULT collects 32 bets, 4.80)')
// The next round is a storm: six coins lock, two drop in, the respins run out and the vault takes the board, 4.35.
await page.getByRole('button', { name: 'Spin', exact: true }).click({ timeout: 15000 })
await page.getByText('MONEY STORM!').first().waitFor({ timeout: 15000 }).catch(() => findings.push('money monsoon: the storm was never announced'))
await page.getByText(/^RESPINS LEFT · /).first().waitFor({ timeout: 10000 }).catch(() => findings.push('money monsoon: the storm respins did not show'))
await page.waitForTimeout(1500)
await page.screenshot({ path: `${OUT}/40b-money-storm.png` })
await page.getByText('WIN 4.35').waitFor({ timeout: 40000 }).catch(() => findings.push("money monsoon: the storm never showed the server's 4.35"))
await page.getByRole('button', { name: /Tap to skip the count/ }).click({ timeout: 8000 }).catch(() => {})
await page.getByRole('button', { name: /Tap to collect/ }).click({ timeout: 8000 }).catch(() => {})
await audit('40c-money-storm-done')
console.log('## money storm  (six coins lock, two drop in, the vault takes 29 bets, 4.35)')
await page.getByLabel('Back to lobby').first().click()
await page.getByRole('tab', { name: 'OTHER' }).click()

// Triple Match: buy a ticket, rub the silver off with a drag, reveal the rest; the win lands when it is all scratched.
await page.getByLabel('Play Triple Match').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Buy ticket').waitFor({ timeout: 15000 })
await page.getByLabel('Buy ticket').click()
await page.getByText('RUB THE SILVER TO SCRATCH').waitFor({ timeout: 10000 }).catch(() => findings.push('scratch: the ticket did not arrive covered'))
const ticketBox = await page.getByText('SCRATCH', { exact: true }).first().boundingBox()
if (ticketBox) { await page.mouse.move(ticketBox.x - 30, ticketBox.y + 10); await page.mouse.down(); for (let i = 0; i <= 10; i++) await page.mouse.move(ticketBox.x - 30 + i * 40, ticketBox.y + 10 + (i % 2) * 30); await page.mouse.up() }
await page.screenshot({ path: `${OUT}/30a-scratching.png` })
await page.getByLabel('Reveal all').click({ timeout: 3000 }).catch(() => {})   // the drag may already have cleared it all
await page.getByText('YOU WON 3.00!').waitFor({ timeout: 10000 }).catch(() => findings.push("scratch: the ticket never showed the server's 3.00"))
if (scratchBets.length !== 1 || !/^[0-9a-f-]{36}$/.test(scratchBets[0].requestId)) findings.push(`scratch: the bets sent were ${JSON.stringify(scratchBets)}`)
await audit('30-scratch')
console.log('## scratch ticket  (bought, scratched by drag, revealed, three 10x tripled: 3.00)')
await page.getByLabel('Back to lobby').first().click()
await page.getByRole('tab', { name: 'OTHER' }).click()
await page.getByLabel('Play Lotería').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
await page.getByLabel('Buy ticket').click({ timeout: 15000 })
await page.getByLabel('Reveal all').click({ timeout: 10000 })
await page.getByText('YOU WON 0.20!').waitFor({ timeout: 10000 }).catch(() => findings.push("lotería: the ticket never showed the server's 0.20"))
await page.waitForTimeout(2500)
await audit('31-loteria')
console.log('## lotería  (tabla marked by the calls, four corners: 0.20)')
await page.getByLabel('Back to lobby').first().click()
await page.getByRole('tab', { name: 'OTHER' }).click()

// Galaxy Keno: mark three numbers, play, watch twenty balls; the ticket sent is the numbers marked.
await page.getByLabel('Play Galaxy Keno').first().click()
await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => findings.push('keno: the loading screen never left'))
await page.getByLabel('Keno board').waitFor({ timeout: 15000 })
for (const n of [42, 7, 19]) await page.getByLabel(`Number ${n}`, { exact: true }).click()
const board = await page.getByLabel('Keno board').boundingBox()
// The board reshapes to the screen (16 by 5 on a short phone held sideways); what matters is a ball big enough to tap.
const ball = await page.getByLabel('Number 42', { exact: false }).first().boundingBox()
if (!board || !ball || ball.height < 40 || board.width > 844) findings.push(`keno: balls are ${Math.round(ball?.height)}px on a board ${Math.round(board?.width)}x${Math.round(board?.height)}`)
await audit('25-keno-marked')
await page.getByRole('button', { name: /^PLAY$/ }).click()
await page.getByText('3 HITS · WIN 4.30').waitFor({ timeout: 20000 }).catch(() => findings.push('keno: the result never showed the server\'s return'))
if (kenoBets.length !== 1 || kenoBets[0].selection !== '7-19-42' || kenoBets[0].stake !== 0.1 || !/^[0-9a-f-]{36}$/.test(kenoBets[0].requestId)) findings.push(`keno: the bets sent were ${JSON.stringify(kenoBets)}`)
await audit('26-keno-played')
console.log(`## keno  (board ${Math.round(board?.width)}x${Math.round(board?.height)}, ticket ${kenoBets[0]?.selection}, 3 hits, return 4.30)`)
// STOP during the draw: the twenty balls come out at once, still one ticket, still the server's result.
await page.getByRole('button', { name: /^PLAY$/ }).click()
await page.getByLabel('Skip to the result').click({ timeout: 3000 }).catch(() => findings.push('keno: PLAY did not become STOP during the draw'))
const skipped = Date.now()
await page.getByText('3 HITS · WIN 4.30').waitFor({ timeout: 4000 }).catch(() => findings.push('keno: STOP did not finish the draw quickly'))
if (Date.now() - skipped > 2500) findings.push(`keno: the draw took ${Date.now() - skipped}ms after STOP`)
if (kenoBets.length !== 2) findings.push(`keno: STOP placed ${kenoBets.length - 1} tickets instead of 1`)
console.log('## keno STOP  (the draw finished at once, one ticket)')
await page.getByLabel('Back to lobby').first().click()
await page.getByRole('tab', { name: 'ALL GAMES' }).click()

// Every game, in the game-room frame, on an iPad held sideways and on a phone held upright: the game takes most of
// the screen, the console is one bar, and nothing spills or shrinks below a usable size.
for (const [size, viewport] of [['ipad', { width: 1180, height: 820 }], ['portrait', { width: 390, height: 844 }]]) {
  await page.setViewportSize(viewport)
  await page.waitForTimeout(600)
  for (const [name, code] of [['Hot 7s', 'hot7s'], ['Seven Stars Deluxe', 'video'], ['Vegas Jackpot: Devil Heart', 'devil'], ['Galaxy Keno', 'keno'], ['Roulette', 'roulette'], ['Ascent Crash', 'crash']]) {
    const allTab = page.getByRole('tab', { name: 'ALL GAMES' })
    if (await allTab.count()) await allTab.click()
    else await page.getByText('Home', { exact: true }).last().click().catch(() => {})
    await page.getByLabel(`Play ${name}`).first().click({ timeout: 15000 })
    await page.getByTestId('game-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
    if (!await page.getByLabel('Game information').waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) {
      await page.screenshot({ path: `${OUT}/29-${size}-${code}-missing.png` }); findings.push(`${size} ${code}: the game screen did not open`)
      await page.getByLabel('Back to lobby').first().click({ timeout: 3000 }).catch(() => {}); continue
    }
    await page.waitForTimeout(700)
    const used = await page.evaluate(() => {
      const pick = [...document.querySelectorAll('[aria-label^="Reel "],[aria-label="Keno board"],[aria-label^="Bet number-"],[aria-label^="Bet Number"]')]
      const boxes = (pick.length ? pick : []).map(el => el.getBoundingClientRect())
      if (!boxes.length) return null
      const top = Math.min(...boxes.map(b => b.top)), bottom = Math.max(...boxes.map(b => b.bottom)), left = Math.min(...boxes.map(b => b.left)), right = Math.max(...boxes.map(b => b.right))
      return { height: Math.round(bottom - top), width: Math.round(right - left) }
    })
    if (used && code !== 'crash' && used.height < viewport.height * (size === 'ipad' ? .5 : .25) && used.width < viewport.width * .8)
      findings.push(`${size} ${code}: the game is only ${used.width}x${used.height} of ${viewport.width}x${viewport.height}`)
    await audit(`29-${size}-${code}`)
    await page.getByLabel('Game information').click()
    await page.getByText('RETURN TO GAME').waitFor({ timeout: 5000 }).catch(() => findings.push(`${size} ${code}: the info button did not open the paytable`))
    if (code === 'devil') await page.screenshot({ path: `${OUT}/29-${size}-devil-info.png` })
    await page.getByText('RETURN TO GAME').click().catch(() => {})
    await page.getByLabel('Back to lobby').first().click()
    await page.waitForTimeout(600)
    console.log(`## ${size} ${code}  (${used ? `${used.width}x${used.height}` : 'drawn'} of ${viewport.width}x${viewport.height})`)
  }
}
await page.setViewportSize({ width: 844, height: 390 })
await page.waitForTimeout(600)

// An expired token must not kill the floor: the app renews the session and the data keeps coming.
liveUnauthorized = 1
liveAuth.length = 0
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(PREVIEW, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 5000 }).catch(() => {})
await page.getByRole('button', { name: 'Skip intro' }).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
await page.waitForTimeout(3000)
const enterAgain = page.getByRole('button', { name: /Continue quietly|Enter with sound|Skip intro/ }).first()
if (await enterAgain.count()) { await enterAgain.click(); await page.waitForTimeout(1500) }
await page.getByPlaceholder(/email/i).fill('player@example.com').catch(() => {})
await page.locator('input[type=password], input[secureTextEntry]').first().fill('password123').catch(() => {})
await page.getByText(/^(Sign in|Sign In)$/).first().click().catch(() => {})
await page.getByText('rounds · last 24h').waitFor({ timeout: 20000 })
if (!refreshed) findings.push('an expired token did not trigger POST /api/auth/refresh')
if (!liveAuth.includes('Bearer renewed-token')) findings.push(`the floor was not retried with the renewed token (saw ${JSON.stringify(liveAuth)})`)
await audit('12-floor-after-renewal')
console.log('## session renewal  (expired token renewed, floor retried and shown)')

// A server without the live floor must explain itself. Silence reads as "the feature is missing".
liveMissing = true
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(PREVIEW, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 5000 }).catch(() => {})
await page.getByRole('button', { name: 'Skip intro' }).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
await page.waitForTimeout(3000)
const enter = page.getByRole('button', { name: /Continue quietly|Enter with sound|Skip intro/ }).first()
if (await enter.count()) { await enter.click(); await page.waitForTimeout(1500) }
await page.getByPlaceholder(/email/i).fill('player@example.com').catch(() => {})
await page.locator('input[type=password], input[secureTextEntry]').first().fill('password123').catch(() => {})
await page.getByText(/^(Sign in|Sign In)$/).first().click().catch(() => {})
await page.getByText('All Games').first().waitFor({ timeout: 20000 })
await page.getByText('does not provide live activity').waitFor({ timeout: 15000 })
await audit('11-floor-unavailable')
console.log('## floor unavailable  (says the server has no live activity instead of showing nothing)')

// A broadcast and the welcome offer: the offer first, then the new message, one at a time; then the inbox.
liveMissing = false
site.content = { ...site.content, promo: promoOn }
inboxView = { unread: 1, messages: [{ id: 'm1', title: 'Weekend bonus is live', body: 'Every deposit this weekend gets 20% extra credits. Good luck on the floor!', createdAt: now, read: false }, ...inboxView.messages] }
await page.goto(PREVIEW, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 5000 }).catch(() => {})
await page.getByRole('button', { name: 'Skip intro' }).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
await page.waitForTimeout(2500)
await page.getByPlaceholder(/email/i).fill('player@example.com').catch(() => {})
await page.locator('input[type=password], input[secureTextEntry]').first().fill('password123').catch(() => {})
await page.getByText(/^(Sign in|Sign In)$/).first().click().catch(() => {})
await page.getByText('WELCOME', { exact: true }).waitFor({ timeout: 20000 })
await page.waitForTimeout(900)
if (await page.getByText('Weekend bonus is live').count()) findings.push('welcome-popup: the new message opened on top of the welcome offer')
if (!(await page.getByText('Hot 7s', { exact: true }).count())) findings.push('welcome-popup: the offer does not name its game')
await audit('15-welcome-popup')
await page.getByRole('button', { name: 'Close', exact: true }).first().click()
await page.getByText('Weekend bonus is live').waitFor({ timeout: 10000 })
await page.waitForTimeout(600)
await audit('16-new-message')
await page.getByText('Got it', { exact: true }).click()
await page.waitForTimeout(600)
if (!inboxReads.some(path => path.endsWith('/m1/read'))) findings.push('new-message: "Got it" did not mark the message read')
// Help & support: the header button shows the unread reply; the chat list and the conversation fit a phone.
const helpButton = page.getByRole('button', { name: 'Support, 1 new reply' }).first()
if (!await helpButton.waitFor({ timeout: 10000 }).then(() => true).catch(() => false)) findings.push('support: the header has no Help button counting the unread reply')
else {
  await helpButton.click()
  await page.getByText('Help & support', { exact: true }).waitFor({ timeout: 10000 })
  await page.waitForTimeout(500)
  await audit('17-support-list')
  await page.getByText('My deposit of 50 has not arrived', { exact: true }).first().click()
  await page.getByText('Thanks, could you send the bank statement line too?').last().waitFor({ timeout: 10000 })
  await page.getByLabel('Screenshot').first().waitFor({ timeout: 10000 }).catch(() => findings.push('support: the screenshot in the chat was not drawn'))
  await page.waitForTimeout(500)
  await audit('17b-support-chat')
  if (!supportImageAuth.some(value => value.startsWith('Bearer '))) findings.push('support: the screenshot was requested without the bearer token')
  await page.getByRole('button', { name: 'Close', exact: true }).last().click()
  await page.waitForTimeout(500)
  console.log('## support chat  (Help button with unread count, chat list, conversation with a screenshot)')
}
await page.getByRole('button', { name: /^Inbox/ }).first().click()
await page.getByText('Welcome to the floor').waitFor({ timeout: 10000 })
await page.waitForTimeout(500)
await audit('17-inbox')
await page.getByRole('button', { name: 'Close', exact: true }).first().click()
const soundButton = page.getByRole('button', { name: /Turn sound off/ }).first()
if (!(await soundButton.count())) findings.push('sound: no sound switch in the header')
else { await soundButton.click(); await page.waitForTimeout(300); if (!(await page.getByRole('button', { name: /Turn sound on/ }).count())) findings.push('sound: the switch did not turn sound off') }
console.log('## welcome offer, new message, inbox and sound switch')

// Log out: in plain sight on the Account tab, asks first, tells the server, and lands on the sign-in screen.
await page.getByRole('tab', { name: /Account/ }).first().click()
await page.getByText('Your account').waitFor({ timeout: 10000 })
await page.waitForTimeout(400)
await audit('18-account')
const loggedOut = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/auth/logout'), { timeout: 10000 })
page.once('dialog', dialog => dialog.accept())
await page.getByText('⏻  Log out', { exact: true }).click()
await loggedOut
await page.getByText('Welcome back.').waitFor({ timeout: 10000 })
console.log('## log out  (asks first, POST /api/auth/logout, back to sign-in)')

}

await browser.close()

if (findings.length) {
  console.error('\nFAIL\n' + findings.map(line => '  ' + line).join('\n'))
  process.exitCode = 1
} else {
  if (PART) console.log(`\nPASS: part ${PART} of 5`)
  else console.log(`\nPASS: sign-in, lobby, support chat, slots, wallet, withdraw, history, landscape (lobby, wallet, game), the Dragon Tide fish table, the video slot with free spins, the lobby's categories, keno, Devil Heart's locking respin and jackpot, welcome offer, new message, inbox, sound switch and log out fit a phone. Screenshots in ${OUT}/.`)
}
