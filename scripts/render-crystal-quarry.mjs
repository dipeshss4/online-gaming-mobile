/**
 * Crystal Quarry's art, drawn as SVG and rendered to PNG/JPG in Chromium: the seven gems and the MINE CART (faceted
 * cuts shaded from one light at the top left), the lobby tile, the in-game scene and the logo. Change the drawing here
 * and re-run; never hand-edit the outputs.
 *
 *   node scripts/render-crystal-quarry.mjs        (from mobile/, with playwright resolvable from here)
 *
 * Writes assets/crystal-quarry/*.png, assets/{tiles,scenes,logos}/CRYSTAL_QUARRY.*, and the same under
 * ../frontend/public/art/. Prints the logo's aspect ratio for sceneArt.ts.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname), app = path.resolve(here, '..'), web = path.resolve(app, '../frontend/public/art')
const LIGHT = -Math.PI * 3 / 4   // the light comes from the top left

// ---- colour helpers
const hsl = (h, s, l) => `hsl(${h} ${s}% ${Math.max(0, Math.min(100, l)).toFixed(1)}%)`
/** A facet's lightness from the direction it faces: facing the light is bright, facing away is dark. */
const shade = (angle, base, range) => base + range * Math.cos(angle - LIGHT)
const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]
const poly = (points, fill, extra = '') => `<polygon points="${points.map(p => p.map(v => v.toFixed(2)).join(',')).join(' ')}" fill="${fill}" ${extra}/>`
const mid = (...ps) => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length]
const facing = (p, c) => Math.atan2(p[1] - c[1], p[0] - c[0])

/** A four-pointed sparkle. */
const sparkle = (x, y, r, o = 1) => `<g opacity="${o}"><path d="M${x} ${y - r} Q${x + r * .12} ${y - r * .12} ${x + r} ${y} Q${x + r * .12} ${y + r * .12} ${x} ${y + r} Q${x - r * .12} ${y + r * .12} ${x - r} ${y} Q${x - r * .12} ${y - r * .12} ${x} ${y - r}Z" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r * .18}" fill="#fff"/></g>`

/** A round brilliant from above: table, star, kite and girdle facets, each shaded by where it faces. */
function brilliant(cx, cy, R, hue, sat, base, { sides = 8, squash = 1 } = {}) {
  const c = [cx, cy], step = Math.PI * 2 / sides, out = []
  const P = (r, a) => { const [x, y] = pt(cx, cy, r, a); return [x, cy + (y - cy) * squash] }
  const table = Array.from({ length: sides }, (_, i) => P(R * .46, i * step - Math.PI / 2))
  const star = Array.from({ length: sides }, (_, i) => P(R * .74, (i + .5) * step - Math.PI / 2))
  const girdle = Array.from({ length: sides * 2 }, (_, i) => P(R, i * step / 2 - Math.PI / 2))
  for (let i = 0; i < sides; i++) {
    const t0 = table[i], t1 = table[(i + 1) % sides], s = star[i], sPrev = star[(i + sides - 1) % sides]
    const g0 = girdle[i * 2], g1 = girdle[i * 2 + 1], g2 = girdle[(i * 2 + 2) % (sides * 2)]
    out.push(poly([t0, t1, s], hsl(hue, sat, shade(facing(mid(t0, t1, s), c), base + 10, 22))))             // star facet
    out.push(poly([sPrev, t0, s, g0], hsl(hue, sat, shade(facing(mid(sPrev, t0, s, g0), c) + .5, base, 26)))) // kite
    out.push(poly([s, g0, g1], hsl(hue, sat, shade(facing(mid(s, g0, g1), c) - .3, base - 6, 24))))          // upper girdle
    out.push(poly([s, g1, g2], hsl(hue, sat, shade(facing(mid(s, g1, g2), c) + .3, base - 2, 24))))
  }
  out.push(poly(table, `url(#table-${hue})`))
  return `<defs><radialGradient id="table-${hue}" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="${hsl(hue, sat - 10, base + 34)}"/><stop offset=".6" stop-color="${hsl(hue, sat, base + 8)}"/><stop offset="1" stop-color="${hsl(hue, sat, base - 10)}"/></radialGradient></defs>`
    + `<g stroke="${hsl(hue, sat, base + 40)}" stroke-width="1.1" stroke-linejoin="round" stroke-opacity=".55">${out.join('')}</g>`
}

/** An emerald cut: a rectangle with cut corners, stepped in three rings towards a flat table. */
function emeraldCut(cx, cy, w, h, hue, sat, base) {
  const ring = k => { const sx = w / 2 * k, sy = h / 2 * k, cut = Math.min(sx, sy) * .32
    return [[cx - sx + cut, cy - sy], [cx + sx - cut, cy - sy], [cx + sx, cy - sy + cut], [cx + sx, cy + sy - cut], [cx + sx - cut, cy + sy], [cx - sx + cut, cy + sy], [cx - sx, cy + sy - cut], [cx - sx, cy - sy + cut]] }
  const rings = [ring(1), ring(.8), ring(.6), ring(.42)], c = [cx, cy], out = []
  for (let r = 0; r < 3; r++) for (let i = 0; i < 8; i++) {
    const a = rings[r][i], b = rings[r][(i + 1) % 8], d = rings[r + 1][(i + 1) % 8], e = rings[r + 1][i]
    out.push(poly([a, b, d, e], hsl(hue, sat, shade(facing(mid(a, b), c) + r * .25, base + r * 5, 24 - r * 4))))
  }
  out.push(poly(rings[3], `url(#em-table)`))
  return `<defs><linearGradient id="em-table" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hsl(hue, sat - 10, base + 30)}"/><stop offset=".55" stop-color="${hsl(hue, sat, base + 6)}"/><stop offset="1" stop-color="${hsl(hue, sat, base - 8)}"/></linearGradient></defs>`
    + `<g stroke="${hsl(hue, sat, base + 38)}" stroke-width="1.1" stroke-linejoin="round" stroke-opacity=".5">${out.join('')}</g>`
}

/** Any outline faceted as triangles to an off-centre point, each shaded by where it faces. */
function radialCut(outline, centre, hue, sat, base, range = 26) {
  const out = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length], m = mid(a, b)
    out.push(poly([centre, a, b], hsl(hue, sat, shade(facing(m, centre), base, range) + (i % 2 ? 4 : -3))))
  }
  return `<g stroke="${hsl(hue, sat, base + 38)}" stroke-width="1" stroke-linejoin="round" stroke-opacity=".45">${out.join('')}</g>`
}

/** A trillion: a soft triangle cut into a centre table and fan facets. */
function trillion(cx, cy, R, hue, sat, base) {
  const corners = [0, 1, 2].map(i => pt(cx, cy + R * .08, R, -Math.PI / 2 + i * Math.PI * 2 / 3)), outline = []
  for (let i = 0; i < 3; i++) { const a = corners[i], b = corners[(i + 1) % 3], bulge = mid(a, b), out = pt(cx, cy + R * .08, R * .62, -Math.PI / 2 + (i + .5) * Math.PI * 2 / 3)
    outline.push(a, mid(a, mid(bulge, out)), out, mid(b, mid(bulge, out))) }
  const table = [0, 1, 2].map(i => pt(cx, cy + R * .08, R * .36, -Math.PI / 2 + i * Math.PI * 2 / 3))
  return radialCut(outline, [cx - R * .06, cy], hue, sat, base) + poly(table, hsl(hue, sat - 8, base + 22), `stroke="${hsl(hue, sat, base + 40)}" stroke-opacity=".5"`)
}

/** A heart cut: the outline sampled from a heart curve, faceted to a point above its middle. */
function heart(cx, cy, R, hue, sat, base) {
  const outline = Array.from({ length: 28 }, (_, i) => { const t = i / 28 * Math.PI * 2
    return [cx + R * .062 * 16 * Math.sin(t) ** 3, cy - R * .062 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) - R * .1] })
  const inner = outline.map(p => [cx + (p[0] - cx) * .45, cy - R * .06 + (p[1] - cy + R * .06) * .45])
  return radialCut(outline, [cx - R * .08, cy - R * .12], hue, sat, base) + poly(inner, hsl(hue, sat - 6, base + 18), `stroke="${hsl(hue, sat, base + 40)}" stroke-opacity=".5"`)
}

/** An amethyst cluster: hexagonal prisms with pointed tips, a lit face and a shadowed one. */
function amethyst(cx, cy, R) {
  const prism = (x, y, w, h, tilt, l) => {
    const t = Math.tan(tilt), top = [x + h * t, y - h], tip = [top[0] + w * .1, top[1] - w * .9]
    const L = [x - w / 2, y], M = [x, y + w * .16], Rr = [x + w / 2, y]
    const TL = [top[0] - w / 2, top[1]], TM = [top[0], top[1] + w * .16], TR = [top[0] + w / 2, top[1]]
    return poly([L, M, TM, TL], hsl(276, 60, l + 14)) + poly([M, Rr, TR, TM], hsl(272, 64, l - 4))
      + poly([TL, TM, tip], hsl(282, 50, l + 30)) + poly([TM, TR, tip], hsl(276, 60, l + 6))
  }
  return `<g stroke="#f0d8ff" stroke-width="1.2" stroke-opacity=".5" stroke-linejoin="round">`
    + prism(cx - R * .42, cy + R * .62, R * .42, R * .78, -.38, 36) + prism(cx + R * .44, cy + R * .64, R * .4, R * .7, .42, 34)
    + prism(cx + R * .02, cy + R * .7, R * .54, R * 1.06, .02, 40) + `</g>`
    + `<ellipse cx="${cx}" cy="${cy + R * .74}" rx="${R * .82}" ry="${R * .14}" fill="#3a1a4a"/>`
}

/** A gold nugget: a lumpy blob in polished gold with a few bright bumps. */
function nugget(cx, cy, R) {
  const lumps = [1, .86, .97, .8, 1.02, .9, .84, .98, .88, .95, .83, 1]
  const d = lumps.map((k, i) => pt(cx, cy, R * k, i / lumps.length * Math.PI * 2 - .2)).map((p, i, a) => { const n = a[(i + 1) % a.length], m = mid(p, n)
    return `${i ? '' : `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`} Q${(m[0] + (m[0] - cx) * .12).toFixed(1)} ${(m[1] + (m[1] - cy) * .12).toFixed(1)} ${n[0].toFixed(1)} ${n[1].toFixed(1)}` }).join(' ')
  const bump = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * .8}" fill="url(#gold-bump)"/>`
  return `<defs><radialGradient id="gold" cx="32%" cy="28%" r="80%"><stop offset="0" stop-color="#fff6c0"/><stop offset=".25" stop-color="#ffd64a"/><stop offset=".6" stop-color="#d89410"/><stop offset="1" stop-color="#6a3e04"/></radialGradient>
    <radialGradient id="gold-bump" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fffbe0"/><stop offset=".4" stop-color="#ffd84a"/><stop offset="1" stop-color="#b87a0a" stop-opacity="0"/></radialGradient></defs>
    <path d="${d} Z" fill="url(#gold)" stroke="#5a3404" stroke-width="2"/>`
    + bump(cx - R * .32, cy - R * .3, R * .3) + bump(cx + R * .26, cy - R * .12, R * .22) + bump(cx - R * .05, cy + R * .3, R * .26) + bump(cx + R * .42, cy + R * .34, R * .16)
    + `<path d="M${cx - R * .62} ${cy + R * .1} q${R * .3} ${R * .26} ${R * .7} ${R * .18}" stroke="#7a4a06" stroke-width="3" fill="none" opacity=".5"/>`
}

/** The MINE CART: a riveted iron-banded wooden tub on two wheels, heaped with gems. */
function cart(cx, cy, R) {
  const top = cy - R * .08, bottom = cy + R * .5, w1 = R * .98, w2 = R * .74
  const gem = (x, y, r, hue, sat, base) => `<g transform="translate(${x} ${y})">${brilliant(0, 0, r, hue, sat, base, { squash: .8 })}</g>`
  const wheel = x => `<g><circle cx="${x}" cy="${bottom + R * .06}" r="${R * .2}" fill="#2a2a32" stroke="#8a8a98" stroke-width="5"/><circle cx="${x}" cy="${bottom + R * .06}" r="${R * .07}" fill="#c8c8d4"/>
    ${[0, 1, 2, 3].map(i => `<line x1="${x}" y1="${bottom + R * .06}" x2="${pt(x, bottom + R * .06, R * .17, i * Math.PI / 2 + .4)[0]}" y2="${pt(x, bottom + R * .06, R * .17, i * Math.PI / 2 + .4)[1]}" stroke="#8a8a98" stroke-width="3"/>`).join('')}</g>`
  const planks = [0, 1, 2, 3].map(i => { const y0 = top + (bottom - top) * i / 4, y1 = top + (bottom - top) * (i + 1) / 4, k0 = w1 - (w1 - w2) * i / 4, k1 = w1 - (w1 - w2) * (i + 1) / 4
    return poly([[cx - k0, y0], [cx + k0, y0], [cx + k1, y1], [cx - k1, y1]], i % 2 ? '#8a4a1e' : '#9c5826', 'stroke="#4a2008" stroke-width="2"') }).join('')
  const band = y => { const k = w1 - (w1 - w2) * (y - top) / (bottom - top); return `<rect x="${cx - k - 3}" y="${y - 7}" width="${2 * k + 6}" height="14" rx="4" fill="url(#iron)"/>${[-.8, -.3, .3, .8].map(f => `<circle cx="${cx + k * f}" cy="${y}" r="3.6" fill="#e8e8f0"/>`).join('')}` }
  return `<defs><linearGradient id="iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d0d0dc"/><stop offset=".5" stop-color="#6a6a78"/><stop offset="1" stop-color="#3a3a46"/></linearGradient></defs>`
    + gem(cx - R * .5, top - R * .02, R * .26, 0, 80, 46) + gem(cx + R * .48, top - R * .04, R * .24, 210, 85, 46) + gem(cx - R * .1, top - R * .16, R * .3, 50, 90, 52)
    + gem(cx + R * .16, top - R * .3, R * .24, 140, 70, 40) + gem(cx - R * .34, top - R * .26, R * .2, 280, 55, 50)
    + planks + band(top + 8) + band(bottom - 10) + wheel(cx - w2 * .62) + wheel(cx + w2 * .62)
    + `<text x="${cx}" y="${cy + R * .3}" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="${R * .2}" fill="#ffe58a" stroke="#4a2008" stroke-width="3" paint-order="stroke" letter-spacing="2">FREE</text>`
}

/** Every symbol, drawn in a 256 square with a soft glow in the gem's colour behind it. */
const SYMBOLS = {
  DIAMOND: { glow: '#cfefff', draw: () => brilliant(128, 128, 104, 200, 30, 74) + sparkle(76, 64, 22) + sparkle(182, 150, 12, .8) },
  GOLD: { glow: '#ffd84a', draw: () => nugget(128, 132, 96) + sparkle(92, 92, 16) },
  RUBY: { glow: '#ff3a5a', draw: () => heart(128, 136, 108, 352, 85, 42) + sparkle(84, 84, 16) },
  EMERALD: { glow: '#3aff8a', draw: () => emeraldCut(128, 128, 170, 196, 150, 75, 34) + sparkle(74, 60, 16) },
  TOPAZ: { glow: '#ffa23a', draw: () => trillion(128, 128, 118, 30, 95, 50) + sparkle(98, 70, 14) },
  SAPPHIRE: { glow: '#3a8aff', draw: () => brilliant(128, 128, 104, 222, 85, 40, { squash: .78, sides: 10 }) + sparkle(82, 90, 15) },
  AMETHYST: { glow: '#c65aff', draw: () => amethyst(128, 128, 104) + sparkle(150, 52, 13) },
  CART: { glow: '#ffd84a', draw: () => cart(128, 150, 104) },
}
const symbolSvg = ({ glow, draw }) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs><radialGradient id="glow"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset=".55" stop-color="${glow}" stop-opacity=".12"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
  <filter id="drop" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity=".55"/></filter></defs>
  <circle cx="128" cy="128" r="124" fill="url(#glow)"/><g filter="url(#drop)">${draw()}</g></svg>`

/** The cave: deep purple rock walls lit by crystal light from below, with gems glinting in the walls. */
function caveSvg(w, h, seed = 7) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const rocks = Array.from({ length: 26 }, () => { const x = rnd() * w, edge = rnd() < .5, y = edge ? rnd() * h * .3 : h - rnd() * h * .28, r = 60 + rnd() * 160
    return `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * (.5 + rnd() * .4)}" fill="hsl(${262 + rnd() * 20} 30% ${8 + rnd() * 10}%)" opacity=".9"/>` }).join('')
  const crystals = Array.from({ length: 22 }, () => { const x = rnd() < .5 ? rnd() * w * .22 : w - rnd() * w * .22, y = h * .25 + rnd() * h * .65, r = 18 + rnd() * 46
    const hue = [276, 200, 150, 352, 30][Math.floor(rnd() * 5)]
    return `<g transform="translate(${x} ${y}) rotate(${-40 + rnd() * 80})" opacity="${.55 + rnd() * .45}"><polygon points="0,${-r * 1.6} ${r * .42},${-r * .6} ${r * .32},${r * .4} ${-r * .32},${r * .4} ${-r * .42},${-r * .6}" fill="hsl(${hue} 70% 50%)" stroke="hsl(${hue} 80% 80%)" stroke-width="2"/>
      <polygon points="0,${-r * 1.6} ${r * .42},${-r * .6} 0,${-r * .4}" fill="hsl(${hue} 70% 72%)"/></g>` }).join('')
  const glints = Array.from({ length: 40 }, () => `<circle cx="${rnd() * w}" cy="${rnd() * h}" r="${1 + rnd() * 3}" fill="#fff" opacity="${.2 + rnd() * .6}"/>`).join('')
  return `<defs><radialGradient id="cave" cx="50%" cy="78%" r="75%"><stop offset="0" stop-color="#5a2a8a"/><stop offset=".45" stop-color="#2a1048"/><stop offset="1" stop-color="#0a0418"/></radialGradient>
    <radialGradient id="shaft" cx="50%" cy="0%" r="70%"><stop offset="0" stop-color="#b8e8ff" stop-opacity=".35"/><stop offset="1" stop-color="#b8e8ff" stop-opacity="0"/></radialGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="2"/></filter></defs>
    <rect width="${w}" height="${h}" fill="url(#cave)"/><rect width="${w}" height="${h}" fill="url(#shaft)"/>
    <g filter="url(#soft)">${rocks}</g>${crystals}${glints}`
}

/** CRYSTAL QUARRY in faceted gold-and-amethyst lettering. */
function logoSvg(w, h) {
  return `<defs><linearGradient id="face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".38" stop-color="#ffe58a"/><stop offset=".52" stop-color="#d08a10"/><stop offset=".7" stop-color="#ffd84a"/><stop offset="1" stop-color="#fff0b0"/></linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8b8ff"/><stop offset=".5" stop-color="#7a2ab8"/><stop offset="1" stop-color="#2a0848"/></linearGradient>
    <filter id="logo-drop" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#000" flood-opacity=".7"/></filter></defs>
    <g filter="url(#logo-drop)" font-family="'Titan One','Arial Black',Impact,sans-serif" font-weight="900" text-anchor="middle" font-size="${h * .74}" letter-spacing="${h * .03}">
      <text x="${w / 2}" y="${h * .8}" fill="none" stroke="url(#rim)" stroke-width="${h * .16}" stroke-linejoin="round">CRYSTAL QUARRY</text>
      <text x="${w / 2}" y="${h * .8}" fill="url(#face)" stroke="#5a2a04" stroke-width="${h * .02}">CRYSTAL QUARRY</text></g>
    ${sparkle(w * .14, h * .22, h * .16)}${sparkle(w * .86, h * .3, h * .12, .85)}`
}

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })
await page.goto('about:blank')
/** Renders an SVG (its outer element written here) at w by h; transparent unless jpeg. */
async function render(svg, w, h, outs, type = 'png') {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(`<!doctype html><html><head><link href="https://fonts.googleapis.com/css2?family=Titan+One&display=block" rel="stylesheet">
    <style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  const shot = await page.screenshot({ type, omitBackground: type === 'png', ...(type === 'jpeg' ? { quality: 86 } : {}), clip: { x: 0, y: 0, width: w, height: h } })
  for (const out of outs) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, shot) }
}

for (const [name, symbol] of Object.entries(SYMBOLS))
  await render(symbolSvg(symbol), 256, 256, [`${app}/assets/crystal-quarry/${name}.png`, `${web}/crystal-quarry/${name}.png`])

const LOGO_W = 900, LOGO_H = 120
await render(`<svg xmlns="http://www.w3.org/2000/svg" width="${LOGO_W}" height="${LOGO_H}">${logoSvg(LOGO_W, LOGO_H)}</svg>`, LOGO_W, LOGO_H,
  [`${app}/assets/logos/CRYSTAL_QUARRY.png`, `${web}/logos/CRYSTAL_QUARRY.png`])

// The in-game scene: the cave, darker in the middle where the grid sits.
await render(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">${caveSvg(1600, 900)}
  <rect width="1600" height="900" fill="url(#centre)"/><defs><radialGradient id="centre"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".7" stop-color="#000" stop-opacity="0"/></radialGradient></defs></svg>`,
  1600, 900, [`${app}/assets/scenes/CRYSTAL_QUARRY.jpg`, `${web}/scenes/CRYSTAL_QUARRY.jpg`], 'jpeg')

// The lobby tile: the cave, a heap of gems round the cart, and the logo across the bottom.
const place = (name, x, y, size, rot = 0) => `<g transform="translate(${x - size / 2} ${y - size / 2}) rotate(${rot} ${size / 2} ${size / 2}) scale(${size / 256})">${symbolSvg(SYMBOLS[name]).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`
await render(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="600">${caveSvg(720, 600, 11)}
  ${place('AMETHYST', 120, 250, 200, -12)}${place('SAPPHIRE', 600, 240, 180, 10)}${place('CART', 360, 270, 330)}${place('DIAMOND', 210, 120, 150, -8)}
  ${place('RUBY', 520, 110, 140, 12)}${place('EMERALD', 610, 400, 130, 14)}${place('GOLD', 110, 410, 130)}${place('TOPAZ', 360, 90, 110)}
  <rect y="430" width="720" height="170" fill="url(#foot)"/><defs><linearGradient id="foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a0418" stop-opacity="0"/><stop offset=".5" stop-color="#0a0418" stop-opacity=".85"/></linearGradient></defs>
  <g transform="translate(20 470)">${logoSvg(680, 92)}</g></svg>`, 720, 600, [`${app}/assets/tiles/CRYSTAL_QUARRY.jpg`, `${web}/tiles/CRYSTAL_QUARRY.jpg`], 'jpeg')

await browser.close()
console.log(`logo ratio ${(LOGO_W / LOGO_H).toFixed(3)}`)
