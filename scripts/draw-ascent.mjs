// Draws Ascent Crash's sky, plane and burst for the app (assets/ascent), the same drawings the website makes in
// CrashArcade.tsx. Change them here and run it again:
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/draw-ascent.mjs   (from mobile/)
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright')
const OUT = fileURLToPath(new URL('../assets/ascent/', import.meta.url))
const defs = `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0a0a2e"/><stop offset=".55" stop-color="#3a1a6a"/><stop offset=".85" stop-color="#c0487a"/><stop offset="1" stop-color="#ff9a5a"/></linearGradient>
<linearGradient id="metal" x2="0" y2="1"><stop stop-color="#fcfcf0"/><stop offset=".35" stop-color="#c3d2df"/><stop offset=".55" stop-color="#f5faff"/><stop offset="1" stop-color="#5c728c"/></linearGradient>
<linearGradient id="wing" x2="1" y2="1"><stop stop-color="#ff5a7a"/><stop offset="1" stop-color="#a01040"/></linearGradient>
<linearGradient id="flame"><stop stop-color="#ffb01f" stop-opacity="0"/><stop offset=".6" stop-color="#ffb01f"/><stop offset="1" stop-color="#fff6c8"/></linearGradient><filter id="soft"><feGaussianBlur stdDeviation="9"/></filter></defs>`
const stars = Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 173 + 29) % 840}" cy="${(i * 71 + 20) % 230}" r="${i % 5 ? .8 : 1.7}" fill="#fff" opacity="${.3 + i % 4 * .18}"/>`).join('')
const plane = `<path d="M-22 -5L-49 -49L-34 -47L16 -6Z" fill="url(#wing)" stroke="#ffd0dc"/><path d="M-64 -5Q-10 -17 36 -12Q63 -7 78 0Q63 11 28 12L-48 8L-68 1Z" fill="url(#metal)" stroke="#a0b3c5"/>
<path d="M-60 -4L-76 -28L-64 -28L-44 -6Z" fill="url(#wing)"/><path d="M-6 6L-34 34L-20 34L22 8Z" fill="url(#wing)" stroke="#ffd0dc" stroke-width=".8"/><path d="M33 -10L48 -7L57 -2L34 -3Z" fill="#173647"/>${[-25, -12, 1, 14].map(x => `<circle cx="${x}" cy="-5" r="3" fill="#294957"/>`).join('')}`
const ART = {
  SKY: [840, 400, '0 0 840 400', `<rect width="840" height="400" fill="url(#sky)"/>${stars}<path d="M0 350L75 290L140 320L255 252L325 300L410 246L520 316L600 270L715 328L805 272L840 294V400H0Z" fill="#3a1a5a"/><path d="M0 386L90 343L160 366L265 314L350 376L458 324L555 364L650 332L760 378L840 334V400Z" fill="#1c0c34"/><g filter="url(#soft)" opacity=".28" fill="#ffd8f0"><ellipse cx="80" cy="256" rx="150" ry="16"/><ellipse cx="660" cy="210" rx="140" ry="13"/><ellipse cx="420" cy="300" rx="170" ry="15"/></g>`, 2],
  PLANE: [160, 100, '-80 -55 160 100', plane, 2],
  FLYING: [160, 100, '-80 -55 160 100', `<path d="M-52 -6Q-66 -10 -80 0Q-66 10 -52 6Z" fill="url(#flame)"/>${plane}`, 2],
  BURST: [140, 140, '-70 -70 140 140', `<circle r="58" fill="none" stroke="#ffd394" stroke-width="4" opacity=".6"/><circle r="42" fill="#f96c29" opacity=".9"/><circle r="28" fill="#ffba55"/><circle r="14" fill="#fff0b8"/>${Array.from({ length: 14 }, (_, i) => `<path transform="rotate(${i * 360 / 14})" d="M46 0L66 0" stroke="${i % 2 ? '#ffc878' : '#ff6a3a'}" stroke-width="5" stroke-linecap="round"/>`).join('')}`, 2],
}
await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()
for (const [name, [w, h, box, body, scale]] of Object.entries(ART)) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale })
  await page.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${w}" height="${h}" style="display:block">${defs}${body}</svg></body>`)
  await writeFile(`${OUT}${name}.png`, await page.screenshot({ omitBackground: true })); await page.close()
}
await browser.close()
