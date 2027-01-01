// The share card for /weather, drawn from the latest reading
// (src/pages/og/weather.png.ts): the temperature, a word for the weather, the
// last day's line, and the sky as it is. Paper by day, and dark at night. It's
// a still of what weather-scene.ts draws on the page.
import { dateOf, timeText } from './clock.ts'
import { film } from './film.ts'
import { Print, type Color, type Ink, type Stamp } from './png.ts'
import { moonAt, placeOf, project, sunAt } from './sky.ts'
import { figures, stars } from './stars.ts'
import { degrees, type Units } from './units.ts'

export const WIDTH = 1200
export const HEIGHT = 630
const MARGIN = 80
const HORIZON = 548
const INK: Ink = 0
const BLUE: Ink = 1
const WARM: Ink = 2

const PAPER = { paper: [251, 251, 252], inks: [[23, 24, 28], [43, 63, 208], [244, 146, 68]] } as const
const NIGHT = { paper: [23, 23, 22], inks: [[233, 232, 228], [154, 168, 255], [244, 158, 92]] } as const

/** What the card is drawn from. */
export interface CardWeather {
  at: number
  temp: number
  /** "and raining". */
  word: string
  rain: number
  wind: number
  gust: number
  dir: number
  sun: number | null
  /** The last 24 hours, evenly spaced. */
  temps: (number | null)[]
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Every piece of lettering the card can need, by style. The build draws them (scripts/card-type.mjs). */
export const LETTERING = {
  number: [...'0123456789-°'],
  word: ['Raining', 'Drizzling', 'Windy', 'Sunny', 'Cloudy', 'Breezy', 'Damp', 'Still', 'Cold', 'Chilly', 'Cool', 'Mild', 'Warm', 'Hot'],
  words: [' at my place in the Bay Area'],
  mark: ['armstr'],
  ng: ['.ng'],
  small: [...MONTHS.map((month) => `${month} `), ...'0123456789:', ', ', ' am', ' pm'],
}

const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
const ramp = (n: number, a: number, b: number) => {
  const t = clamp((n - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Random, but the same for the same reading. */
function chances(seed: number) {
  let s = seed % 2147483647 || 1
  return (a = 0, b = 1) => a + (b - a) * ((s = (s * 48271) % 2147483647) / 2147483647)
}

export const isNight = (at: number) => sunAt(at).height < -6

/** Everything that's still, and `move`, which draws the rest at a point in its loop, from 0 to 1. */
function compose(weather: CardWeather, type: Record<string, Stamp>, units: Units) {
  const print = new Print(WIDTH, HEIGHT)
  const moving: ((t: number) => void)[] = []
  const { at, rain } = weather
  const some = chances(Math.round(at / 60_000))
  const sun = sunAt(at)
  const dark = isNight(at)
  const wet = rain > 0

  const measure = (style: string, pieces: string[], spacing = 0) =>
    pieces.reduce((sum, piece) => sum + (type[`${style}/${piece}`]?.advance ?? 0) + spacing, 0)
  const write = (style: string, pieces: string[], x: number, y: number, ink: Ink, alpha = 1, spacing = 0) => {
    for (const piece of pieces) {
      const shape = type[`${style}/${piece}`]
      if (!shape) continue
      print.stamp(shape, x, y, ink, alpha)
      x += shape.advance + spacing
    }
    return x
  }

  // The words, measured first so the sky can keep out of their way.
  const number = [...degrees(weather.temp, units)]
  const numberRight = MARGIN + measure('number', number, -6)
  const word = weather.word.replace('and ', '')
  const line = [word[0].toUpperCase() + word.slice(1)]
  const [, month, day] = dateOf(at).split('-').map(Number)
  const [clock, half] = timeText(at).split(' ')
  const when = [`${MONTHS[month - 1]} `, ...String(day), ', ', ...clock, ` ${half}`]
  const whenLeft = WIDTH - MARGIN - measure('small', when)
  const lineRight = MARGIN + measure('word', line) + measure('words', LETTERING.words)
  const quiet = [
    { left: MARGIN, right: MARGIN + 130, top: 44, bottom: 88 },
    { left: whenLeft, right: WIDTH - MARGIN, top: 44, bottom: 88 },
    { left: MARGIN, right: lineRight, top: 428, bottom: 494 },
  ]
  const isQuiet = (x: number, y: number, room = 10) =>
    quiet.some((q) => x > q.left - room && x < q.right + room && y > q.top - room && y < q.bottom + room)

  // The sky, looking south, with south a little right of the number.
  const SCALE = 330
  const SOUTH = 790
  const spot = (place: { height: number; around: number }) => {
    const p = project(place)
    return p && { x: SOUTH + p.x * SCALE, y: HORIZON - p.y * SCALE }
  }
  /** The sun and moon stay in the open part of the picture. */
  const inOpen = (p: { x: number; y: number }, r: number) => ({
    x: clamp(p.x, Math.max(numberRight + r * 1.7, 640), WIDTH - MARGIN - r),
    y: clamp(p.y, 112 + r * 1.3, 330),
  })

  const night = (1 - ramp(sun.height, -13, -5)) * (wet ? 0 : 1)
  const moon = moonAt(at)
  const moonR = 50
  const moonSpot = dark && !wet && moon.height > 0 && moon.lit > 0.02 ? spot(moon) : undefined
  const moonAtPage = moonSpot && inOpen(moonSpot, moonR)
  if (night > 0.02) {
    const spots = stars.map(({ ra, dec }) => {
      const place = placeOf(ra, dec, at)
      return place.height > -4 ? spot(place) : undefined
    })
    for (const { lines } of figures)
      for (const figure of lines)
        for (let i = 1; i < figure.length; i++) {
          const [a, b] = [spots[figure[i - 1]], spots[figure[i]]]
          if (!a || !b) continue
          const far = Math.hypot(b.x - a.x, b.y - a.y)
          if (far < 24 || far > SCALE * 1.2 || Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > WIDTH) continue
          const [x, y] = [((b.x - a.x) / far) * 10, ((b.y - a.y) / far) * 10]
          print.line(a.x + x, a.y + y, b.x - x, b.y - y, INK, 0.3 * night, 1.2)
        }
    stars.forEach(({ magnitude }, i) => {
      const p = spots[i]
      if (moonAtPage && p && Math.hypot(p.x - moonAtPage.x, p.y - moonAtPage.y) < moonR * 1.9) return
      if (!p || p.x < -12 || p.x > WIDTH + 12 || p.y < -12 || p.y > HORIZON - 6) return
      const bright = clamp((4.6 - magnitude) / 5.2)
      const alpha = night * ramp(HORIZON - p.y, 0, 70) * (0.4 + 0.6 * bright ** 0.7)
      if (magnitude < 2.7) {
        const r = 6 + 13 * bright ** 1.5
        if (isQuiet(p.x, p.y, r)) return
        const [phase, turns] = [some(), some() < 0.5 ? 1 : 2]
        moving.push((t) => {
          const shine = 0.72 + 0.28 * Math.cos((t * turns + phase) * Math.PI * 2)
          for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) print.line(p.x, p.y, p.x + x * r * shine, p.y + y * r * shine, INK, alpha * shine, r * 0.3, 0.2)
        })
      }
      print.disc(p.x, p.y, 1 + bright * 2.2, INK, alpha)
    })
    // Words get bare paper under them.
    for (const q of quiet)
      for (let y = q.top - 4; y < q.bottom + 4; y++) print.pixels.fill(0, y * WIDTH + q.left - 10, y * WIDTH + Math.round(q.right) + 10)
  }
  if (moonAtPage && moonSpot) drawMoon(moonAtPage, moonSpot)

  let sunSpot: { x: number; y: number } | undefined
  if (!dark) {
    // Dawn and dusk: warm along the horizon.
    const dusk = ramp(sun.height, -9, -2) * (1 - ramp(sun.height, 2, 12)) * (wet ? 0.3 : 1)
    if (dusk > 0.02)
      for (let y = 250; y < HEIGHT; y++) {
        const level = y < HORIZON ? ((y - 250) / (HORIZON - 250)) ** 2 : 1 - (y - HORIZON) / (HEIGHT - HORIZON)
        for (let x = 0; x < WIDTH; x++) print.dot(x, y, WARM, 0.3 * dusk * level)
      }
    const p = sun.height > -3 && !wet ? spot(sun) : undefined
    // A little blue overhead, except around the sun's own light.
    if (!p) for (let y = 0; y < 330; y++) {
      const alpha = 0.085 * (1 - y / 330) ** 1.4 * (1 - 0.6 * dusk)
      for (let x = 0; x < WIDTH; x++) print.dot(x, y, BLUE, alpha)
    }
    if (p) drawSun((sunSpot = inOpen(p, 52)))
  }

  // The day's line, along the bottom.
  const known = weather.temps.filter((temp) => temp !== null)
  const [lo, hi] = [Math.min(...known), Math.max(...known)]
  const room = Math.max(hi - lo, 6)
  const lineY = (temp: number) => 566 - ((temp - (lo + hi) / 2) / room) * 44
  const end = WIDTH - MARGIN
  const lineX = (i: number) => MARGIN + (i / (weather.temps.length - 1)) * (end - MARGIN)
  weather.temps.forEach((temp, i) => {
    const before = weather.temps[i - 1]
    if (i && temp !== null && typeof before === 'number') print.line(lineX(i - 1), lineY(before), lineX(i), lineY(temp), INK, 0.9, 2.2)
  })
  const now = weather.temps.at(-1)
  if (typeof now === 'number') {
    print.clear(end, lineY(now), 12)
    print.disc(end, lineY(now), 7, BLUE, 1)
    // A ring goes out from now, twice a loop.
    moving.push((t) => {
      const u = (t * 2) % 1
      if (u > 0.02) print.disc(end, lineY(now), 7 + 15 * u ** 0.7, BLUE, 0.55 * (1 - u) ** 1.5, 1.8)
    })
  }

  const blowing = Math.max(weather.wind, weather.gust * 0.6)
  if (blowing >= (wet ? 15 : 8)) drawWind(blowing)
  if (wet) drawRain()
  else if (word === 'cloudy') drawClouds()
  else if (word === 'damp') drawMist()

  // And the words over all of it.
  const mark = write('mark', ['armstr'], MARGIN, 76, INK)
  write('ng', ['.ng'], mark, 76, BLUE)
  write('small', when, whenLeft, 75, INK, 0.66)
  write('number', number, MARGIN - 8, 396, INK, 1, -6)
  const landings = wet ? findLandings() : []
  if (wet) moving.push((t) => splashes(landings, t))
  write('words', LETTERING.words, write('word', line, MARGIN, 474, BLUE), 474, INK)

  const { paper, inks } = dark ? NIGHT : PAPER
  print.locked = true
  return {
    print,
    colors: { paper: [...paper] as Color, inks: inks.map((ink) => [...ink]) as [Color, Color, Color] },
    move: (t: number) => moving.forEach((draw) => draw(t)),
  }

  // ------------------------------------------------------------------------

  /** As bright as the light the station measures, out of a clear sky's. */
  function drawSun({ x, y }: { x: number; y: number }) {
    const clear = 1000 * Math.max(0.03, Math.sin((sun.height * Math.PI) / 180))
    const shine = weather.sun === null ? 0.7 : clamp(weather.sun / clear, 0.15, word === 'damp' ? 0.35 : 1)
    const r = 46
    print.glow(x, y, 190 + 190 * shine, WARM, 0.42 * shine)
    // The rays turn as far as the next ones like them, so the loop has no seam.
    moving.push((t) => {
      for (let i = 0; i < 32; i++) {
        const turn = ((i + t * 2) / 32) * Math.PI * 2
        const long = 1.46 + (i % 2 ? 0.14 : 0.42) * shine
        const [c, s] = [Math.cos(turn) * r, Math.sin(turn) * r]
        print.line(x + c * 1.28, y + s * 1.28, x + c * long, y + s * long, WARM, 0.3 + 0.7 * shine, 1.8)
      }
    })
    print.disc(x, y, r, WARM, 0.35 + 0.65 * shine)
  }

  /** Colin's photo of the moon, in its phase and the right way up. */
  function drawMoon({ x, y }: { x: number; y: number }, real: { x: number; y: number }) {
    const photo = type['moon/']
    const top = spot(moon.north)
    const light = spot(sun)
    if (!photo || !top) return
    print.clear(x, y, moonR * 1.9)
    print.glow(x, y, moonR * 4.2, INK, 0.16 * moon.lit)
    print.clear(x, y, moonR)
    const tilt = Math.atan2(top.x - real.x, real.y - top.y)
    const toward = light ? Math.atan2(light.y - real.y, light.x - real.x) : moon.waxing ? 0 : Math.PI
    const [ct, st, cl, sl] = [Math.cos(tilt), Math.sin(tilt), Math.cos(toward), Math.sin(toward)]
    const half = photo.width / 2
    for (let dy = -moonR; dy <= moonR; dy++)
      for (let dx = -moonR; dx <= moonR; dx++) {
        const [u, v] = [dx / moonR, dy / moonR]
        const edge = clamp((1 - Math.hypot(u, v)) * moonR + 0.5)
        if (!edge) continue
        // Toward the sun, and where the shadow's edge is at this height.
        const along = u * cl + v * sl
        const across = -u * sl + v * cl
        const terminator = (1 - 2 * moon.lit) * Math.sqrt(Math.max(0, 1 - across * across))
        const lit = ramp(along, terminator - 0.05, terminator + 0.09)
        const px = clamp(Math.round(half + (u * ct + v * st) * half * 0.99), 0, photo.width - 1)
        const py = clamp(Math.round(half + (-u * st + v * ct) * half * 0.99), 0, photo.height - 1)
        print.dot(Math.round(x) + dx, Math.round(y) + dy, INK, edge * (0.07 + 0.93 * lit * (photo.data[py * photo.width + px] / 255)))
      }
  }

  function drawRain() {
    const slant = clamp(weather.wind / 60, 0.02, 0.4) * (Math.sin((weather.dir * Math.PI) / 180) < 0 ? -1 : 1)
    const many = Math.round(70 + 90 * clamp(rain / 0.25))
    const drops = Array.from({ length: many }, () => {
      const near = some()
      return { near, x: some(-40, WIDTH + 40), phase: some(), long: 16 + 44 * near, falls: near > 0.72 ? 6 : near > 0.35 ? 5 : 4 }
    })
    moving.push((t) => {
      for (const { near, x, phase, long, falls } of drops) {
        const y = ((phase + falls * t) % 1) * (HORIZON - 14 + long) - long
        const lean = -slant * y
        if (isQuiet(x + lean, y + long / 2, long / 2)) continue
        const blue = near > 0.72
        print.line(x + lean, y, x + lean - slant * long, y + long, blue ? BLUE : INK, blue ? 0.75 : 0.14 + 0.2 * near, blue ? 2 : 1.3)
      }
    })
  }

  /** Where rain lands on the number, and when. */
  function findLandings() {
    const found: { x: number; y: number; size: number; phase: number }[] = []
    for (let tries = 0; tries < 200 && found.length < 9; tries++) {
      const x = Math.round(some(MARGIN, numberRight))
      let y = 120
      while (y < 396 && print.at(x, y, INK) < 0.9) y++
      if (y >= 380 || found.some((other) => Math.abs(other.x - x) < 40)) continue
      found.push({ x, y, size: some(0.8, 1.3), phase: some() })
    }
    return found
  }

  /** A drop falls to each, and throws up a crown. */
  function splashes(landings: ReturnType<typeof findLandings>, t: number) {
    for (const { x, y, size, phase } of landings) {
      const u = (t * 4 + phase) % 1
      if (u < 0.5) {
        const tip = y - 3 - (0.5 - u) * 620
        if (tip > 92) print.line(x + 1, Math.max(90, tip - 38), x, tip, BLUE, 0.8, 2.2)
        continue
      }
      const v = (u - 0.5) * 2
      const up = Math.sin(Math.PI * Math.min(1, v * 1.15 + 0.12))
      for (const [dx, dy, radius] of [[-19, -7, 1.6], [-12, -18, 2.2], [0, -24, 1.7], [12, -17, 2.3], [20, -6, 1.5]])
        print.disc(x + dx * size * (0.45 + 0.75 * v), y - 2 + dy * size * up, radius * size, BLUE, 0.95 * (1 - v) ** 0.5)
    }
  }

  /** Clouds as an engraver draws them: an outline over, and level lines for the shade. The far one drifts behind the near. */
  function drawClouds() {
    moving.push((t) => {
      const sway = Math.sin(t * Math.PI * 2)
      cloud(1000 - 16 * sway, 196, 0.62, 0.45)
      cloud(862 + 9 * sway, 318, 1.12, 0.8)
    })
  }

  function cloud(cx: number, cy: number, s: number, alpha: number) {
    const puffs = [[-118, 4, 42], [-66, -34, 60], [18, -56, 84], [94, -18, 58], [142, 8, 38]].map(([x, y, r]) => [cx + x * s, cy + y * s, r * s])
    const base = cy + 46 * s
    for (const [x, y, r] of puffs)
      for (let row = Math.ceil(y - r); row <= base; row++) {
        const dy = row - y
        const half = dy > 0 && r >= 50 * s ? r : Math.sqrt(Math.max(0, r * r - dy * dy))
        print.blank(x - half, x + half, row)
      }
    const covered = (x: number, y: number, but: number) => puffs.some(([px, py, r], n) => n !== but && Math.hypot(x - px, y - py) < r)
    puffs.forEach(([px, py, r], n) => {
      const steps = Math.ceil(r)
      for (let i = 0; i < steps; i++) {
        const [a, b] = [i, i + 1].map((k) => (k / steps) * Math.PI * 2)
        const [x0, y0, x1, y1] = [px + Math.cos(a) * r, py + Math.sin(a) * r, px + Math.cos(b) * r, py + Math.sin(b) * r]
        // Flat underneath: only the outer two come round to the base.
        const outer = (n === 0 && x0 < px) || (n === 4 && x0 > px)
        if (Math.max(y0, y1) > base || (y0 > py && !outer) || covered((x0 + x1) / 2, (y0 + y1) / 2, n)) continue
        print.line(x0, y0, x1, y1, INK, alpha, 1.7)
      }
    })
    // Shade gathers below and away from the light, on each puff.
    for (let y = Math.ceil(cy - 130 * s); y < base - 3; y += 6)
      for (const [px, py, r] of puffs) {
        if (Math.abs(y - py) >= r) continue
        const half = Math.sqrt(r * r - (y - py) ** 2)
        const low = clamp((y - (py - r)) / (base - (py - r)))
        const [from, to] = [px + half * (0.86 - 1.75 * low ** 1.3), px + half - 5]
        if (low >= 0.22 && to - from > 5) print.line(from, y, to, y, INK, alpha * 0.62, 0.5, 1.5)
      }
    print.line(puffs[0][0] - 2 * s, base, puffs[4][0] + 2 * s, base, INK, alpha, 1.7)
  }

  function drawMist() {
    for (let i = 0; i < 46; i++) {
      const y = 130 + 290 * some() ** 0.7
      const x = some(numberRight - 40, WIDTH - 40)
      const long = some(60, 260)
      const alpha = 0.12 + 0.26 * ((y - 130) / 290)
      const [phase, sway] = [some(0, 6.28), some(8, 26)]
      moving.push((t) => {
        const middle = x + sway * Math.sin(t * Math.PI * 2 + phase)
        print.line(middle, y, middle - long / 2, y, INK, alpha, 2, 0.2)
        print.line(middle, y, middle + long / 2, y, INK, alpha, 2, 0.2)
      })
    }
  }

  /** Long strokes that rise and fall, some curling over at the head, and leaves among them. */
  function drawWind(strength: number) {
    const way = Math.sin((weather.dir * Math.PI) / 180) < 0 ? -1 : 1
    const many = Math.round(8 + 10 * clamp((strength - 8) / 20))
    const strokes = Array.from({ length: many }, (_, i) => {
      const y = 112 + (300 * (i + some(0.2, 0.8))) / many
      const long = some(230, 430)
      const start = some(numberRight - 60, WIDTH - 260)
      const [swell, turn, r0, phase, gusts] = [some(6, 15), some(0, 6), some(15, 24), some(), some() < 0.5 ? 1 : 2]
      const at = (t: number) => ({ x: way < 0 ? start + long * (1 - t) : start + long * t, y: y + Math.sin(turn + t * 4.4) * swell })
      const points = Array.from({ length: 41 }, (_, n) => at(n / 40))
      // Some curl over at the head, in a spiral that carries on from it.
      const head = points[40]
      if (i % 3 === 1)
        for (let n = 1; n <= 30; n++) {
          const angle = (n / 30) * 4.6
          const r = r0 * (1 - 0.62 * (n / 30))
          points.push({ x: head.x + way * Math.sin(angle) * r, y: head.y - r0 + Math.cos(angle) * r })
        }
      return { points, phase, gusts, blue: i % 4 === 1 }
    })
    // Each runs along its own path, and fades at both ends.
    moving.push((t) => {
      for (const { points, phase, gusts, blue } of strokes) {
        const head = ((t * gusts + phase) % 1) * 1.75
        for (let n = 1; n < points.length; n++) {
          const along = (head - n / points.length) / 0.75
          if (along <= 0 || along >= 1) continue
          const [a, b] = [points[n - 1], points[n]]
          if (sunSpot && Math.hypot(a.x - sunSpot.x, a.y - sunSpot.y) < 92) continue
          print.line(a.x, a.y, b.x, b.y, blue ? BLUE : INK, blue ? 0.85 : 0.5, 2.3 * Math.sin(Math.PI * along) ** 0.6)
        }
      }
    })
    const from = numberRight - 30
    const leaves = Array.from({ length: 9 }, (_, i) => ({ phase: (i + some(0, 0.7)) / 9, y: some(125, 400), long: some(15, 25), turn: some(0, 6.28), swell: some(14, 34), rolls: some() < 0.5 ? 1 : 2 }))
    moving.push((t) => {
      for (const { phase, y, long, turn, swell, rolls } of leaves) {
        const u = (t + phase) % 1
        const x = from + (WIDTH + 50 - from) * (way < 0 ? 1 - u : u)
        leaf(x, y + Math.sin(u * 9 + turn) * swell, turn + way * u * rolls * Math.PI * 2, long * ramp(u, 0, 0.08))
      }
    })
  }

  function leaf(x: number, y: number, turn: number, long: number) {
    if (long < 3 || isQuiet(x, y, long) || (sunSpot && Math.hypot(x - sunSpot.x, y - sunSpot.y) < 100)) return
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const wide = (t: number) => long * 0.62 * Math.sin(Math.PI * t) ** 0.8
    for (let n = 0; n < 12; n++) {
      const [a, b] = [n / 12, (n + 1) / 12]
      const [p, q] = [(a * 2 - 1) * long, (b * 2 - 1) * long]
      print.line(x + c * (p - 0.6), y + s * (p - 0.6), x + c * (q + 0.6), y + s * (q + 0.6), INK, 1, wide(a), wide(b))
    }
    print.line(x - c * long, y - s * long, x - c * long * 1.45, y - s * long * 1.45, INK, 0.95, 1.6)
  }
}

/** As a picture. */
export async function drawCard(weather: CardWeather, type: Record<string, Stamp>, units: Units) {
  const { print, colors, move } = compose(weather, type, units)
  move(0.1)
  return print.png(colors.paper, colors.inks)
}

/** As a video, four seconds that loop, for iMessage. */
export function filmCard(weather: CardWeather, type: Record<string, Stamp>, units: Units) {
  const { print, colors, move } = compose(weather, type, units)
  return film(print, colors, move, 4)
}

export const cardAlt = ({ temp, word }: Pick<CardWeather, 'temp' | 'word'>, units: Units) =>
  `${degrees(temp, units)} ${word} at my place in the Bay Area`

/** The card's address, one for each reading, so a new share shows the weather as it is then. */
export const cardPath = (kind: 'png' | 'mp4', at: number, units: Units) => `/og/weather.${kind}?at=${Math.round(at / 60_000)}&units=${units}`
