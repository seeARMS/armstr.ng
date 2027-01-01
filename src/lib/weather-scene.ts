// What moves on /weather. The scene is the sky behind the whole page, looking
// south: the sun, moon and stars where they really are, and the rain and wind
// as the station measured them. Rain lands on what's printed on the page: the
// big temperature, the rules, and the footer. The field is the year's chart,
// whose lines lean in the wind like grass.
import moonPhoto from '@/assets/moon.webp'
import { moonAt, placeOf, project, sunAt, sunTimes, type Place } from './sky'
import { figures, stars } from './stars'

/** The weather at a moment, as the scene draws it. */
export interface Moment {
  at: number
  /** Inches an hour. */
  rain: number
  /** Miles an hour. */
  wind: number
  gust: number
  /** Degrees, where the wind comes from. */
  dir: number
  /** Watts per square meter, or null if the station doesn't measure it. */
  sun: number | null
  /** From 0 to 1. */
  mist: number
}

const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
/** 0 before a, 1 after b, and smooth in between. */
const ramp = (n: number, a: number, b: number) => {
  const t = clamp((n - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const between = (a: number, b: number) => a + Math.random() * (b - a)

/** The wind this instant: it rises from the average to its gusts and back. */
function breeze({ wind, gust }: Moment, seconds: number) {
  const swell = Math.sin(seconds * 0.7) + Math.sin(seconds * 0.31 + 2) + Math.sin(seconds * 1.3 + 4) * 0.5
  return wind * 0.8 + Math.max(0, gust - wind * 0.8) * ramp(swell, 0.2, 2.2)
}

/** Which way the wind blows across a view to the south: west is on the right. */
const heading = (dir: number) => {
  const across = Math.sin((dir * Math.PI) / 180)
  return Math.sign(across || -1) * Math.max(0.35, Math.abs(across))
}

/** A canvas drawn at the screen's own resolution, and the site's colors as it has them now. */
function surface(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  let colors = { ink: '', soft: '', blue: '', paper: '', dark: false }
  const recolor = () => {
    const style = getComputedStyle(canvas)
    const [r, g, b] = (style.color.match(/[\d.]+/g) ?? []).map(Number)
    colors = {
      ink: style.color,
      soft: style.outlineColor,
      blue: style.borderTopColor,
      paper: style.borderBottomColor,
      dark: r + g + b > 380,
    }
  }
  const resize = () => {
    const ratio = Math.min(devicePixelRatio, 2)
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    return { width, height }
  }
  recolor()
  return { ctx, resize, recolor, colors: () => colors }
}

/** Calls back when the theme changes, by the toggle or the system. */
function onTheme(run: () => void) {
  const later = () => requestAnimationFrame(run)
  new MutationObserver(later).observe(document.documentElement, { attributeFilter: ['class'] })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later)
}

interface Drop {
  x: number
  y: number
  /** 0 far away, 1 close. Only close drops land on the number, and the closest on the rules. */
  near: number
}

/** A rule on the page, and the film of water on it. */
interface Ledge {
  left: number
  right: number
  y: number
  /** How deep the water is, in pixels. */
  wet: number
  stirred: boolean
  /** The water's surface, cell by cell: how far it's above or below level, and how fast it's moving. */
  rise: Float32Array
  speed: Float32Array
}
/** Where something falling lands, from the top of the window, and what on. */
interface Landing {
  y: number
  number?: boolean
  ledge?: Ledge
}
const CELL = 4
const COLUMN = 3

export interface SceneParts {
  /** The big temperature, which rain lands on. */
  number: HTMLElement | null
  /** What else rain lands on: things with a rule along the top or bottom. */
  ledges: { element: Element; edge: 'top' | 'bottom' }[]
  /** Everything else that's printed: rain and leaves land on its letters. */
  printed: Element[]
  /** Its bottom is the horizon. */
  horizon: Element
  /** Running text, which stars keep out of. */
  text: Element[]
  still: boolean
}

export function createScene(canvas: HTMLCanvasElement, parts: SceneParts, first: Moment) {
  const { ctx, resize, recolor, colors } = surface(canvas)
  let { width, height } = resize()
  let target = first
  /** What's drawn: it follows the target, so a change eases in. */
  const now = { ...first }

  const moonFace = new Image()
  moonFace.src = moonPhoto.src
  moonFace.decode().then(next, () => {})
  const moonCanvas = new OffscreenCanvas(224, 224)

  // Where things are on the page ------------------------------------------

  let horizon = 0
  let scale = 0
  let ledges: Ledge[] = []
  /** The tops of the page's letters, in columns COLUMN wide. */
  let letters: number[][] = []
  let quiet: { left: number; right: number; top: number; bottom: number }[] = []
  /** The top of the number's ink, column by column, and its lowest points. */
  let skyline:
    | {
        left: number
        top: number
        right: number
        bottom: number
        tops: (number | undefined)[]
        drips: { x: number; y: number }[]
        inked: (x: number, y: number) => boolean
      }
    | undefined

  function measure() {
    const down = scrollY
    const box = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { left, right, top: top + down, bottom: bottom + down }
    }
    horizon = box(parts.horizon).bottom
    // The whole southern sky fits across a desktop, and about half on a phone.
    scale = Math.min(horizon / 2.05, Math.max(width / 3.6, 170))
    ledges = parts.ledges.map(({ element, edge }, i) => {
      const { left, right, [edge]: y } = box(element)
      const size = Math.max(2, Math.round((right - left) / CELL))
      const before = ledges[i]
      const kept = before?.rise.length === size
      return {
        left,
        right,
        y,
        wet: before?.wet ?? 0,
        stirred: before?.stirred ?? false,
        rise: kept ? before.rise : new Float32Array(size),
        speed: kept ? before.speed : new Float32Array(size),
      }
    })
    quiet = parts.text.map(box)
    skyline = parts.number ? trace(parts.number, down) : undefined
    rivulets.length = 0
    clearTimeout(reading)
    reading = window.setTimeout(readLetters, 120)
  }

  let reading = 0
  /** Finds the top of every letter on the page. */
  function readLetters() {
    const pen = new OffscreenCanvas(1, 1).getContext('2d')
    if (!pen) return
    const found: number[][] = []
    const range = document.createRange()
    const down = scrollY
    for (const element of parts.printed) {
      // A header that's floating over the page isn't where it will be.
      if (element.closest('[data-floating]')) continue
      const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        const style = getComputedStyle(node.parentElement as Element)
        pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        for (let i = 0; i < node.data.length; i++) {
          if (!node.data[i].trim()) continue
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const glyph = range.getBoundingClientRect()
          if (!glyph.width) continue
          const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: under, actualBoundingBoxAscent: ink } = pen.measureText(node.data[i])
          const top = glyph.top + (glyph.height - up - under) / 2 + up - ink + down
          for (let c = Math.floor(glyph.left / COLUMN); c <= Math.floor((glyph.right - 1) / COLUMN); c++) (found[c] ??= []).push(top)
        }
      }
    }
    letters = found
  }

  /** Draws the number out of sight and finds the top of its ink. */
  function trace(element: HTMLElement, down: number): typeof skyline {
    const text = element.firstChild
    if (!(text instanceof Text) || !text.data) return undefined
    const style = getComputedStyle(element)
    const range = document.createRange()
    const pad = 20
    const frame = element.getBoundingClientRect()
    const w = Math.ceil(frame.width) + pad * 2
    const h = Math.ceil(frame.height) + pad * 2
    const scratch = new OffscreenCanvas(w, h)
    const pen = scratch.getContext('2d', { willReadFrequently: true })
    if (!pen) return undefined
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    for (let i = 0; i < text.data.length; i++) {
      range.setStart(text, i)
      range.setEnd(text, i + 1)
      const glyph = range.getBoundingClientRect()
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: under } = pen.measureText(text.data[i])
      const baseline = glyph.top + (glyph.height - up - under) / 2 + up
      pen.fillText(text.data[i], glyph.left - frame.left + pad, baseline - frame.top + pad)
    }
    const { data } = pen.getImageData(0, 0, w, h)
    const inked = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 128
    const tops: (number | undefined)[] = []
    const bottoms: number[] = []
    for (let x = 0; x < w; x++) {
      let top: number | undefined
      let bottom = -1
      for (let y = 0; y < h; y++) {
        if (!inked(x, y)) continue
        top ??= y
        bottom = y
      }
      tops.push(top === undefined ? undefined : top + frame.top - pad + down)
      bottoms.push(bottom)
    }
    const drips = bottoms.flatMap((y, x) =>
      y > h / 2 && y >= Math.max(...bottoms.slice(Math.max(0, x - 8), x + 9)) ? [{ x: x + frame.left - pad, y: y + frame.top - pad + down }] : [],
    )
    return {
      left: frame.left - pad,
      top: frame.top - pad + down,
      right: frame.right,
      bottom: frame.bottom + down,
      tops,
      drips,
      inked: (x, y) => x >= 0 && y >= 0 && x < w && y < h && inked(x, y),
    }
  }

  // The sky ----------------------------------------------------------------

  const spot = (place: { height: number; around: number }) => {
    const at = project(place)
    return at && { x: width / 2 + at.x * scale, y: horizon - at.y * scale }
  }

  /** Keeps the sun and moon in the picture on a narrow screen, where they'd rise past its edge. */
  const inside = (x: number, r: number) => clamp(x, r * 1.3, width - r * 1.3)
  /** Fainter where the sentence crosses it, so the words stay easy to read. */
  const behindWords = (x: number, y: number, r: number) => {
    const gaps = quiet.map((q) => Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)))
    return 0.35 + 0.65 * ramp(Math.min(999, ...gaps), r * 0.4, r)
  }

  function sky(seconds: number, down: number) {
    const { soft, dark } = colors()
    const sun = sunAt(now.at)
    ctx.save()
    ctx.translate(0, -down)

    // Dawn and dusk: a warm band along the horizon, and blue above it.
    const dusk = ramp(sun.height, -13, -2) * (1 - ramp(sun.height, 1, 11))
    if (dusk > 0.01) {
      const wash = ctx.createLinearGradient(0, 0, 0, horizon + 130)
      const line = horizon / (horizon + 130)
      wash.addColorStop(0, `rgb(74 92 214 / ${0.12 * dusk})`)
      wash.addColorStop(line * 0.62, `rgb(150 110 200 / ${0.085 * dusk})`)
      wash.addColorStop(line, `rgb(240 128 84 / ${0.28 * dusk})`)
      wash.addColorStop(1, 'rgb(240 128 84 / 0)')
      ctx.fillStyle = wash
      ctx.fillRect(0, 0, width, horizon + 130)
    }

    const ground = ctx.createLinearGradient(0, 0, width, 0)
    ground.addColorStop(0, 'transparent')
    ground.addColorStop(0.5, soft)
    ground.addColorStop(1, 'transparent')
    ctx.globalAlpha = 0.28
    ctx.fillStyle = ground
    ctx.fillRect(0, horizon - 1, width, 1)
    ctx.globalAlpha = 1

    // By day, and on paper by night, a little blue overhead. It's gray in the rain.
    const wet = ramp(now.rain, 0, 0.03)
    const tint = [60 + 30 * wet, 104 + 6 * wet, 226 - 90 * wet].map(Math.round).join(' ')
    const overhead = dark ? 0 : 0.05 + 0.05 * ramp(sun.height, 0, 14)
    if (overhead) {
      const air = ctx.createLinearGradient(0, 0, 0, horizon)
      air.addColorStop(0, `rgb(${tint} / ${overhead * (1 + wet)})`)
      air.addColorStop(1, `rgb(${tint} / 0)`)
      ctx.fillStyle = air
      ctx.fillRect(0, 0, width, horizon)
    }

    ctx.beginPath()
    ctx.rect(0, 0, width, horizon)
    ctx.clip()

    // Stars come out as the sun goes, and rain hides them.
    const night = (1 - ramp(sun.height, -13, -5)) * (1 - ramp(now.rain, 0, 0.03))
    if (night > 0.01) starlight(night, seconds)

    // The sun's way across today, and how far along it is.
    const day = ramp(sun.height, -4, 3)
    if (day > 0.01) {
      ctx.strokeStyle = soft
      ctx.globalAlpha = 0.55 * day
      ctx.lineWidth = 1
      ctx.setLineDash([1, 6])
      ctx.beginPath()
      sunTrack(now.at).forEach((place) => {
        const at = spot(place)
        if (at) ctx.lineTo(at.x, at.y)
      })
      ctx.stroke()
      ctx.setLineDash([])
      ctx.globalAlpha = 1
    }

    moonlight(sun, day)
    sunlight(sun, seconds)
    ctx.restore()
  }

  /** Stars as a printed atlas has them: the brighter, the bigger, and the brightest with points. */
  function starlight(night: number, seconds: number) {
    const { ink, soft } = colors()
    const places = starPlaces(now.at)
    const spots = places.map((place) => (place.height > -4 ? spot(place) : undefined))
    const size = clamp(width / 900, 0.85, 1.1)

    // Constellations, in hairlines that stop short of each star and of words.
    ctx.save()
    const around = new Path2D()
    around.rect(0, 0, width, horizon)
    for (const q of quiet) around.rect(q.left - 8, q.top - 2, q.right - q.left + 16, q.bottom - q.top + 4)
    ctx.clip(around, 'evenodd')
    ctx.strokeStyle = soft
    ctx.globalAlpha = 0.34 * night
    ctx.lineWidth = 1
    ctx.beginPath()
    for (const line of figures.flatMap(({ lines }) => lines))
      for (let i = 1; i < line.length; i++) {
        const a = spots[line[i - 1]]
        const b = spots[line[i]]
        if (!a || !b) continue
        const far = Math.hypot(b.x - a.x, b.y - a.y)
        if (far < 18 || far > scale * 1.2) continue
        const [x, y] = [((b.x - a.x) / far) * 7, ((b.y - a.y) / far) * 7]
        ctx.moveTo(a.x + x, a.y + y)
        ctx.lineTo(b.x - x, b.y - y)
      }
    ctx.stroke()
    ctx.restore()

    const moon = moonAt(now.at)
    const moonSpot = moon.height > -3 ? spot(moon) : undefined
    ctx.fillStyle = ink
    stars.forEach(({ ra, dec, magnitude }, i) => {
      const at = spots[i]
      if (!at || places[i].height < 1 || at.x < 0 || at.x > width || at.y < 0) return
      if (quiet.some((q) => at.x > q.left - 8 && at.x < q.right + 8 && at.y > q.top - 4 && at.y < q.bottom + 4)) return
      if (moonSpot && Math.hypot(at.x - inside(moonSpot.x, moonSize()), at.y - moonSpot.y) < moonSize() + 3) return
      const bright = clamp((4.6 - magnitude) / 5.2)
      const twinkle = parts.still ? 1 : 1 - 0.35 * (0.5 + 0.5 * Math.sin(seconds * (1.1 + (ra % 7) * 0.22) + dec))
      ctx.globalAlpha = night * twinkle * ramp(places[i].height, 0, 12) * (0.34 + 0.66 * bright ** 0.7)
      ctx.beginPath()
      if (magnitude < 2.7) {
        const r = (3.4 + 7.5 * bright ** 1.5) * size * (0.88 + 0.12 * twinkle)
        const waist = r * 0.13
        ctx.moveTo(at.x, at.y - r)
        for (let n = 1; n <= 8; n++) {
          const turn = (n * Math.PI) / 4
          const reach = n % 2 ? waist * 1.414 : r
          ctx.lineTo(at.x + Math.sin(turn) * reach, at.y - Math.cos(turn) * reach)
        }
      }
      ctx.arc(at.x, at.y, (0.8 + bright * 1.6) * size, 0, 7)
      ctx.fill()
    })
    ctx.globalAlpha = 1
  }

  const moonSize = () => clamp(width * 0.028, 20, 27)

  /** Colin's own photograph of the moon, in its phase and the right way up. */
  function moonlight(sun: Place, day: number) {
    const moon = moonAt(now.at)
    const at = moon.height > -5 ? spot(moon) : undefined
    const top = spot(moon.north)
    if (!at || !top || !moonFace.complete || !moonFace.naturalWidth || moon.lit < 0.02) return
    const { soft, paper, dark } = colors()
    const r = moonSize()
    const x = inside(at.x, r)
    const { y } = at
    const shown = (1 - 0.45 * day) * (1 - 0.85 * ramp(now.rain, 0, 0.03)) * behindWords(x, y, r)

    // The photo, with its dark side taken away. The lit side faces the sun.
    const light = spot(sun)
    const toward = light ? Math.atan2(light.y - at.y, light.x - at.x) : moon.waxing ? 0 : Math.PI
    const face = moonCanvas.getContext('2d') as OffscreenCanvasRenderingContext2D
    const half = 112
    const shadow = 1 - moon.lit
    face.setTransform(1, 0, 0, 1, half, half)
    face.clearRect(-half, -half, half * 2, half * 2)
    face.save()
    face.rotate(Math.atan2(top.x - at.x, at.y - top.y))
    face.drawImage(moonFace, -half, -half, half * 2, half * 2)
    face.restore()
    face.rotate(toward + Math.PI)
    face.globalCompositeOperation = 'destination-out'
    face.beginPath()
    face.arc(0, 0, half + 2, -Math.PI / 2, Math.PI / 2)
    face.ellipse(0, 0, Math.abs(1 - 2 * shadow) * half, half + 2, 0, Math.PI / 2, -Math.PI / 2, shadow < 0.5)
    face.fill()
    face.globalCompositeOperation = 'source-over'

    if (dark) {
      const reach = r * 3.6
      const halo = ctx.createRadialGradient(x, y, r * 0.8, x, y, reach)
      halo.addColorStop(0, 'rgb(236 232 220 / 0.2)')
      halo.addColorStop(0.4, 'rgb(236 232 220 / 0.05)')
      halo.addColorStop(1, 'rgb(236 232 220 / 0)')
      ctx.globalAlpha = shown * (1 - day)
      ctx.fillStyle = halo
      ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2)
    }
    ctx.globalAlpha = shown
    ctx.fillStyle = paper
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 7)
    ctx.fill()
    ctx.drawImage(moonCanvas, x - r, y - r, r * 2, r * 2)
    // The whole of it, in outline, as an almanac prints it.
    ctx.globalAlpha = shown * 0.6
    ctx.strokeStyle = soft
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 7)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  function sunlight(sun: Place, seconds: number) {
    const at = spot(sun)
    if (!at || sun.height < -5) return
    const r = clamp(width * 0.024, 18, 24)
    const x = inside(at.x, r * 1.5)
    const { y } = at
    // As bright as the light the station measures, out of a clear sky's.
    const clear = 1000 * Math.max(0.03, Math.sin((sun.height * Math.PI) / 180))
    const shine = now.sun === null ? 0.7 : clamp(now.sun / clear, 0.12, 1)
    const shown = behindWords(x, y, r * 1.9)
    const reach = 130 + 210 * shine
    const glow = ctx.createRadialGradient(x, y, 0, x, y, reach)
    glow.addColorStop(0, `rgb(255 168 92 / ${0.46 * shine})`)
    glow.addColorStop(0.35, `rgb(255 168 92 / ${0.15 * shine})`)
    glow.addColorStop(1, 'rgb(255 168 92 / 0)')
    ctx.fillStyle = glow
    ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2)

    // Rays in fine lines, long and short by turns, longer in stronger light.
    ctx.strokeStyle = 'rgb(240 138 62)'
    ctx.globalAlpha = (0.15 + 0.7 * shine) * shown
    ctx.lineWidth = 1.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i < 24; i++) {
      const turn = (i / 24) * Math.PI * 2 + (parts.still ? 0 : seconds * 0.02)
      const long = 1.5 + (i % 2 ? 0.16 : 0.5) * shine
      ctx.moveTo(x + Math.cos(turn) * r * 1.34, y + Math.sin(turn) * r * 1.34)
      ctx.lineTo(x + Math.cos(turn) * r * long, y + Math.sin(turn) * r * long)
    }
    ctx.stroke()
    ctx.fillStyle = 'rgb(247 156 82)'
    ctx.globalAlpha = (0.25 + 0.75 * shine) * shown
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 7)
    ctx.fill()
    ctx.globalAlpha = 1
  }

  // The stars move a quarter of a degree a minute, so their places keep.
  let placed: { minute: number; places: { height: number; around: number }[] } | undefined
  const starPlaces = (at: number) => {
    const minute = Math.round(at / 60_000)
    if (placed?.minute !== minute) placed = { minute, places: stars.map(({ ra, dec }) => placeOf(ra, dec, minute * 60_000)) }
    return placed.places
  }
  let tracked: { day: number; places: { height: number; around: number }[] } | undefined
  const sunTrack = (at: number) => {
    // From one midnight to the next, near enough, in the Bay Area.
    const day = Math.floor(at / 86_400_000 - 1 / 3)
    if (tracked?.day !== day) {
      const { rise, set } = sunTimes((day + 1 / 3) * 86_400_000)
      tracked = { day, places: Array.from({ length: 61 }, (_, i) => sunAt(rise + ((set - rise) * i) / 60)) }
    }
    return tracked.places
  }

  // Rain -------------------------------------------------------------------

  const drops: Drop[] = []
  const splashes: { x: number; y: number; vx: number; vy: number; age: number }[] = []
  const beads: { x: number; y: number; age: number; speed: number }[] = []

  const newDrop = (anywhere: boolean): Drop => ({
    x: between(-0.15, 1.15) * width,
    y: anywhere ? between(-0.1, 1) * height : between(-90, -10),
    near: Math.random(),
  })

  /**
   * What something falling crosses between two heights, if anything: the
   * number and the rules, and with `all`, the page's letters too.
   */
  function landing(x: number, from: number, to: number, down: number, all = true): Landing | undefined {
    const top = skyline?.tops[Math.round(x - skyline.left)]
    if (top !== undefined && from <= top - down && to > top - down) return { y: top - down, number: true }
    const letter = !all ? undefined : letters[Math.floor(x / COLUMN)]?.find((y) => from <= y - down && to > y - down)
    if (letter !== undefined) return { y: letter - down }
    const ledge = ledges.find((l) => x > l.left && x < l.right && from <= l.y - l.wet - down && to > l.y - l.wet - down)
    return ledge && { y: ledge.y - ledge.wet - down, ledge }
  }

  /** The mouse keeps the rain off what's under it. */
  let shelter: { x: number; y: number } | undefined
  if (!parts.still) {
    addEventListener('pointermove', (e) => (shelter = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : undefined), { passive: true })
    document.documentElement.addEventListener('pointerleave', () => (shelter = undefined))
  }
  const COVER = 30
  const sheltered = (x: number, from: number, to: number) => {
    if (!shelter || Math.abs(x - shelter.x) >= COVER) return undefined
    const y = shelter.y - Math.sqrt(COVER ** 2 - (x - shelter.x) ** 2)
    return from <= y && to > y ? ({ y } as Landing) : undefined
  }

  /** Throws up droplets, more and higher the harder something lands. */
  function splash(x: number, y: number, force: number, slant = 0) {
    const count = Math.round(2 + force * 3 + Math.random() * 1.5)
    for (let i = 0; i < count; i++) {
      // A crown: outward at the edges, upward in the middle.
      const side = count === 1 ? 0 : (i / (count - 1)) * 2 - 1
      splashes.push({
        x,
        y: y - 1,
        vx: side * between(26, 62) * (0.7 + force * 0.5) + slant * 60,
        vy: -between(50, 105) * (0.6 + force * 0.55) * (1.15 - Math.abs(side) * 0.55),
        age: 0,
      })
    }
  }
  /** Something lands on the water on a rule. */
  function stir(ledge: Ledge, x: number, force: number) {
    const i = clamp(Math.round((x - ledge.left) / CELL), 1, ledge.rise.length - 2)
    // Pushed down in the middle and up around it, so it sends out a ring and
    // adds no water of its own.
    for (let n = -3; n <= 3; n++) if (i + n > 0 && i + n < ledge.rise.length) ledge.speed[i + n] += (Math.abs(n) < 2 ? -1.2 : 0.9) * (0.5 + force)
    ledge.stirred = true
  }

  let owed = 0
  /** Rules hold a film of water, with ripples where drops land. It spills off their ends. */
  function water(dt: number, strength: number, down: number) {
    // The waves move in steps of a sixtieth of a second, however often the screen draws.
    owed = Math.min(owed + dt * 60, 3)
    const waves = Math.floor(owed)
    owed -= waves
    const { blue } = colors()
    ctx.strokeStyle = ctx.fillStyle = blue
    for (const ledge of ledges) {
      ledge.wet += (Math.min(1, strength) * 3.6 - ledge.wet) * (1 - Math.exp(-dt * (strength ? 0.5 : 0.25)))
      if (ledge.wet < 0.04 && !ledge.stirred) continue
      const { rise, speed } = ledge
      let energy = 0
      for (let n = 0; n < waves; n++) {
        for (let i = 0; i < rise.length; i++) {
          const before = rise[i - 1] ?? rise[i]
          const after = rise[i + 1] ?? rise[i]
          speed[i] = (speed[i] + (before + after - 2 * rise[i]) * 0.2) * 0.965
        }
        for (let i = 0; i < rise.length; i++) rise[i] = clamp((rise[i] + speed[i]) * 0.995, -3, 6)
      }
      for (let i = 0; i < rise.length; i++) energy = Math.max(energy, Math.abs(rise[i]), Math.abs(speed[i]))
      ledge.stirred = energy > 0.03
      const y = ledge.y - down
      if (y < -10 || y > height + 10) continue
      ctx.beginPath()
      for (let i = 0; i < rise.length; i++) {
        // Water clings in a curve at each end.
        const end = Math.min(1, Math.min(i, rise.length - 1 - i) / 3)
        ctx.lineTo(ledge.left + (i / (rise.length - 1)) * (ledge.right - ledge.left), y - Math.max(0, ledge.wet + rise[i] * Math.min(1, 0.3 + ledge.wet)) * Math.sqrt(end))
      }
      ctx.globalAlpha = 0.55 * Math.min(1, ledge.wet + energy * 0.3)
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.lineTo(ledge.right, y)
      ctx.lineTo(ledge.left, y)
      ctx.globalAlpha *= 0.35
      ctx.fill()
      if (ledge.wet > 0.5 && ledge.right - ledge.left < width - 30 && Math.random() < dt * 0.35 * strength) {
        const x = Math.random() < 0.5 ? ledge.left - 1 : ledge.right + 1
        beads.push({ x, y: ledge.y, age: 0.5, speed: 0 })
      }
    }
    ctx.globalAlpha = 1
  }

  // Water running down the outside of the number, in the traced picture's pixels.
  const startRivulet = (x: number, y: number, pace: number) => {
    if (!skyline) return
    // It sets off toward the lower side.
    const [l, r] = [skyline.tops[x - 4] ?? Infinity, skyline.tops[x + 4] ?? Infinity]
    rivulets.push({ x, y, way: l === r ? (Math.random() < 0.5 ? -1 : 1) : l > r ? -1 : 1, turns: 0, pace, left: 0, trail: [] })
  }
  const rivulets: { x: number; y: number; way: number; turns: number; pace: number; left: number; trail: { x: number; y: number }[] }[] = []

  function run(dt: number, down: number, seconds: number) {
    if (!skyline) return
    const { inked, left, top, tops } = skyline
    // Fog beads on the number and trickles down it, slowly.
    if (now.mist > 0.3 && rivulets.length < 7 && Math.random() < dt * 0.9 * now.mist) {
      const x = Math.floor(Math.random() * tops.length)
      const y = tops[x]
      if (y !== undefined) startRivulet(x, Math.round(y - top) - 1, between(18, 42))
    }
    const { blue } = colors()
    for (let i = rivulets.length - 1; i >= 0; i--) {
      const r = rivulets[i]
      // It hurries and hangs back, as water does.
      r.left += r.pace * (0.35 + 0.65 * Math.sin(seconds * 3.1 + r.pace) ** 2) * dt
      let gone = false
      for (; r.left >= 1 && !gone; r.left--) {
        if (!inked(r.x, r.y + 1)) {
          // Down the side, drawn in toward the ink as it curves under.
          const near = [1, 2, 3].find((n) => inked(r.x - n, r.y + 1) || inked(r.x + n, r.y + 1))
          if (near) {
            if (near > 1) r.x += inked(r.x - near, r.y + 1) ? -1 : 1
            r.y++
          } else {
            // Nothing left to hold on to.
            beads.push({ x: r.x + left, y: r.y + top, age: 0.45, speed: 0 })
            gone = true
          }
        } else if (!inked(r.x + r.way, r.y)) r.x += r.way
        else if (!inked(r.x + r.way, r.y - 1) && r.turns === 0) {
          r.x += r.way
          r.y--
        } else if (r.turns++ < 2) r.way *= -1
        else gone = true
        r.trail.push({ x: r.x, y: r.y })
      }
      if (r.trail.length > 30) r.trail.splice(0, r.trail.length - 30)
      if (gone) {
        rivulets.splice(i, 1)
        continue
      }
      ctx.strokeStyle = ctx.fillStyle = blue
      ctx.lineCap = ctx.lineJoin = 'round'
      // A tail that thins out behind the drop.
      for (const [from, wide, alpha] of [[0, 0.9, 0.3], [0.5, 1.7, 0.5]]) {
        ctx.beginPath()
        for (const at of r.trail.slice(Math.floor(r.trail.length * from))) ctx.lineTo(at.x + left + 0.5, at.y + top - down + 0.5)
        ctx.lineWidth = wide
        ctx.globalAlpha = alpha
        ctx.stroke()
      }
      ctx.globalAlpha = 0.95
      ctx.beginPath()
      ctx.ellipse(r.x + left + 0.5, r.y + top - down + 0.5, 1.9, 2.5, 0, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  function rain(dt: number, slant: number, down: number) {
    const { ink, blue, dark } = colors()
    // Drizzle is a few strokes; half an inch an hour fills the page.
    const strength = now.rain > 0.002 ? clamp(0.16 + Math.sqrt(now.rain / 0.5), 0, 1.25) : 0
    const count = Math.round(strength * 400 * clamp((width * height) / 900_000, 0.35, 1.7))
    while (drops.length < count) drops.push(newDrop(true))
    if (drops.length > count) drops.length = count

    water(dt, strength, down)
    run(dt, down, last / 1000)

    ctx.lineCap = 'round'
    for (const near of [false, true]) {
      ctx.beginPath()
      for (const drop of drops) {
        if (drop.near > 0.62 !== near) continue
        const speed = 520 + 620 * drop.near
        const from = drop.y
        drop.y += speed * dt
        drop.x += speed * slant * dt
        const length = 9 + 15 * drop.near
        if (near) {
          const hit = sheltered(drop.x, from, drop.y) ?? landing(drop.x, from, drop.y, down, drop.near > 0.78)
          if (hit) {
            const force = (drop.near - 0.5) * 2
            splash(drop.x, hit.y, force, slant)
            if (hit.ledge) stir(hit.ledge, drop.x, force)
            if (hit.number && skyline && rivulets.length < 16 && Math.random() < 0.3) {
              startRivulet(Math.round(drop.x - skyline.left), Math.round(hit.y + down - skyline.top) - 1, between(55, 150))
            }
            Object.assign(drop, newDrop(false))
            continue
          }
        }
        if (drop.y - length > height) Object.assign(drop, newDrop(false))
        ctx.moveTo(drop.x, drop.y)
        ctx.lineTo(drop.x - slant * length, drop.y - length)
      }
      ctx.strokeStyle = near ? blue : ink
      ctx.globalAlpha = near ? (dark ? 0.5 : 0.42) : dark ? 0.15 : 0.13
      ctx.lineWidth = near ? 1.1 : 0.8
      ctx.stroke()
    }

    ctx.fillStyle = blue
    for (let i = splashes.length - 1; i >= 0; i--) {
      const s = splashes[i]
      s.age += dt
      s.vy += 420 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      if (s.age > 0.42) {
        splashes.splice(i, 1)
        continue
      }
      ctx.globalAlpha = 0.8 * (1 - s.age / 0.42)
      ctx.beginPath()
      ctx.arc(s.x, s.y, 1.25 - s.age * 1.3, 0, 7)
      ctx.fill()
    }

    // Water gathers under the number, swells and lets go.
    // In fog it's dew, and slower.
    const damp = Math.max(strength * 1.4, now.mist * 0.5)
    if (damp > 0.05 && skyline?.drips.length && beads.length < 9 && Math.random() < dt * damp) {
      const { x, y } = skyline.drips[Math.floor(Math.random() * skyline.drips.length)]
      beads.push({ x, y, age: 0, speed: 0 })
    }
    for (let i = beads.length - 1; i >= 0; i--) {
      const bead = beads[i]
      bead.age += dt
      if (bead.age > 1.3) {
        bead.speed += 900 * dt
        const from = bead.y - down
        bead.y += bead.speed * dt
        const hit = bead.speed > 60 ? landing(bead.x, from, bead.y - down, down) : undefined
        if (hit || bead.y - down > height) {
          if (hit) splash(bead.x, hit.y, 1.1)
          if (hit?.ledge) stir(hit.ledge, bead.x, 1.5)
          beads.splice(i, 1)
          continue
        }
      }
      const size = 2.1 * ramp(bead.age, 0, 1.2)
      ctx.globalAlpha = 0.75
      ctx.beginPath()
      ctx.ellipse(bead.x, bead.y - down + size, size * 0.85, size * (1 + bead.speed / 900), 0, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  // Wind -------------------------------------------------------------------

  const gusts: { x: number; y: number; length: number; pace: number; turn: number; age: number; life: number; curl: boolean }[] = []

  /** Long pen strokes that ride the wind, more and faster as it picks up. */
  function wind(dt: number, blowing: number, way: number, down: number) {
    const count = Math.round(ramp(now.wind, 3, 26) * 26 * clamp(width / 1000, 0.45, 1.4))
    if (gusts.length < count && Math.random() < dt * 9) {
      gusts.push({
        x: between(-0.1, 1.1) * width,
        y: between(0.02, 0.98) * height,
        length: between(90, 260),
        pace: between(0.7, 1.3),
        turn: between(0, 7),
        age: 0,
        life: between(2.2, 4.5),
        curl: Math.random() < 0.4,
      })
    }
    ctx.strokeStyle = colors().ink
    ctx.lineWidth = 1
    for (let i = gusts.length - 1; i >= 0; i--) {
      const g = gusts[i]
      g.age += dt
      g.x += way * blowing * 15 * g.pace * dt
      if (g.age > g.life) {
        gusts.splice(i, 1)
        continue
      }
      const shown = Math.sin((g.age / g.life) * Math.PI)
      const line = (along: number) => {
        const x = g.x - way * along * g.length
        const y = g.y + Math.sin(x * 0.011 + g.turn) * 9 + Math.sin(x * 0.027 + g.turn * 2) * 3
        return [x, around(x, y, down)] as const
      }
      // Three overlapping lengths, so the ends are fainter than the middle.
      for (const [from, to] of [[0, 1], [0.12, 0.8], [0.25, 0.6]]) {
        ctx.globalAlpha = 0.12 * shown
        ctx.beginPath()
        for (let n = 0; n <= 28; n++) ctx.lineTo(...line(to + ((from - to) * n) / 28))
        if (g.curl && from === 0) {
          // It curls over at its head, further as it goes.
          const [x, y] = line(0)
          const turned = 5 * ramp(g.age / g.life, 0.1, 0.65)
          for (let a = 0.3; a < turned; a += 0.3) {
            const size = 13 * (1 - a / 7)
            ctx.lineTo(x + way * Math.sin(a) * size, y - 13 + Math.cos(a) * size)
          }
        }
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
  }

  /** Bends a stroke of wind over or under the number, which is in its way. */
  function around(x: number, y: number, down: number) {
    if (!skyline) return y
    const half = (skyline.right - skyline.left) / 2
    const tall = (skyline.bottom - skyline.top) / 2
    const off = y - (skyline.top + tall - down)
    const room = tall * 1.05 - Math.abs(off)
    if (room <= 0) return y
    return y + (off < 0 ? -1 : 1) * room * Math.exp(-(((x - skyline.left - half) / (half * 1.15)) ** 4))
  }

  interface Leaf {
    x: number
    y: number
    vx: number
    vy: number
    size: number
    turn: number
    spin: number
    /** How far it has rolled over, which makes it look thinner and wider by turns. */
    roll: number
    /** Seconds it has been caught on something, or undefined in the air. */
    caught?: number
    /** Won't catch again until it has blown clear. */
    free: number
    dark: boolean
  }
  const flying: Leaf[] = []
  const newLeaf = (way: number, anywhere: boolean, down: number): Leaf => ({
    x: anywhere ? between(0, 1) * width : way > 0 ? -20 : width + 20,
    y: down + between(-0.15, 0.75) * height,
    vx: 0,
    vy: 0,
    size: between(6, 11),
    turn: between(0, 6.3),
    spin: between(-3, 3),
    roll: between(0, 6.3),
    free: between(0.2, 3),
    dark: Math.random() < 0.6,
  })

  /** Leaves on the wind. They catch on letters and rules in a lull, and the next gust takes them. */
  function leaves(dt: number, blowing: number, way: number, down: number, seconds: number) {
    const count = Math.round(ramp(now.wind, 3, 17) * 26 * clamp(width / 1100, 0.45, 1.3) * (1 - 0.6 * ramp(now.rain, 0, 0.2)))
    if (flying.length < count && Math.random() < dt * 6) flying.push(newLeaf(way, false, down))
    const { ink, soft } = colors()
    for (let i = flying.length - 1; i >= 0; i--) {
      const leaf = flying[i]
      const y = leaf.y - down
      if (leaf.caught === undefined) {
        const gust = blowing * (11 + leaf.size) * (0.8 + 0.3 * Math.sin(seconds * 1.7 + leaf.size * 9))
        leaf.vx += (way * gust - leaf.vx) * dt * 1.8
        // It sinks in a lull and lifts in a gust, fluttering all the while.
        const sink = 46 - blowing * 1.5 + Math.sin(seconds * 2.3 + leaf.size * 5) * 48
        leaf.vy += (sink - leaf.vy) * dt * 2.2
        leaf.x += leaf.vx * dt
        leaf.y += leaf.vy * dt
        leaf.turn += leaf.spin * dt * (0.5 + blowing / 14)
        leaf.roll += dt * (1.5 + blowing / 6)
        leaf.free -= dt
        const hit = leaf.free < 0 && leaf.vy > 0 ? landing(leaf.x, y - 1, y + leaf.vy * dt + 1, down) : undefined
        if (hit) {
          leaf.caught = 0
          leaf.y = hit.y + down
          if (hit.ledge) stir(hit.ledge, leaf.x, 0.4)
        }
      } else {
        leaf.caught += dt
        // Settles flat, and shivers as the wind tries it.
        leaf.turn += (Math.round(leaf.turn / Math.PI) * Math.PI - leaf.turn) * dt * 6
        leaf.roll += (Math.round(leaf.roll / Math.PI) * Math.PI - leaf.roll) * dt * 6
        if (leaf.caught > 1 && blowing > now.wind * (0.95 + leaf.size * 0.035)) {
          leaf.caught = undefined
          leaf.free = between(0.8, 2.5)
          leaf.vx = way * blowing * 5
          leaf.vy = -between(60, 130)
        }
      }
      if (leaf.x < -60 || leaf.x > width + 60 || y > height + 40 || y < -height * 0.4) {
        if (flying.length > count) flying.splice(i, 1)
        else Object.assign(leaf, { caught: undefined }, newLeaf(way, false, down))
        continue
      }
      const shiver = leaf.caught === undefined ? 0 : Math.sin(seconds * 13 + leaf.size * 7) * 0.012 * blowing
      const l = leaf.size
      const wide = l * 0.5 * (0.2 + 0.8 * Math.abs(Math.cos(leaf.roll)))
      ctx.save()
      ctx.translate(leaf.x, leaf.y - down - (leaf.caught === undefined ? 0 : wide * 0.55))
      ctx.rotate(leaf.turn + shiver)
      ctx.fillStyle = ctx.strokeStyle = leaf.dark ? ink : soft
      ctx.globalAlpha = 0.78
      // Slender and a little curved, like a bay laurel's, with a stalk.
      const bow = l * 0.16
      ctx.beginPath()
      ctx.moveTo(-l, 0)
      ctx.bezierCurveTo(-l * 0.5, -wide - bow, l * 0.35, -wide * 0.9 - bow, l * 1.1, bow * 0.6)
      ctx.bezierCurveTo(l * 0.35, wide * 0.8 - bow, -l * 0.5, wide * 0.9 - bow, -l, 0)
      ctx.fill()
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.moveTo(-l * 1.6, bow * 1.6)
      ctx.quadraticCurveTo(-l * 1.3, bow * 0.3, -l, 0)
      ctx.stroke()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  // Drawing ----------------------------------------------------------------

  let last = performance.now()
  let timer = 0
  let frame = 0

  function draw(time: number) {
    frame = 0
    const dt = Math.min((time - last) / 1000, 0.05)
    last = time
    const seconds = time / 1000
    const ease = parts.still ? 1 : 1 - Math.exp(-dt * 7)
    for (const key of ['at', 'rain', 'wind', 'gust', 'dir', 'mist'] as const) now[key] += (target[key] - now[key]) * ease
    now.sun = target.sun === null ? null : (now.sun ?? target.sun) + (target.sun - (now.sun ?? target.sun)) * ease
    const settling = Math.abs(target.at - now.at) > 20_000 || Math.abs(target.rain - now.rain) > 0.002

    const down = scrollY
    const blowing = breeze(now, seconds)
    const way = heading(now.dir)
    ctx.clearRect(0, 0, width, height)
    if (down < horizon + 130) sky(seconds, down)
    if (parts.still) {
      // One frame of rain, hung in the air.
      if (now.rain > 0.002) rain(0, (way * blowing) / 55, down)
      return
    }
    wind(dt, blowing, way, down)
    leaves(dt, blowing, way, down, seconds)
    rain(dt, (way * blowing) / 55, down)

    const busy = settling || drops.length || splashes.length || beads.length || gusts.length || flying.length || rivulets.length || ledges.some((l) => l.wet > 0.04 || l.stirred) || now.wind > 3
    if (busy) next()
    // Otherwise only the stars and the sun's rays stir, so there's no hurry.
    else if (down < horizon) timer = window.setTimeout(next, 60)
  }

  function next() {
    clearTimeout(timer)
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
  }

  const remeasure = () => {
    ;({ width, height } = resize())
    measure()
    next()
  }
  measure()
  next()
  addEventListener('resize', remeasure)
  addEventListener('scroll', next, { passive: true })
  document.addEventListener('visibilitychange', next)
  document.fonts.ready.then(remeasure)
  // The sentence is written again as the day is replayed.
  for (const element of parts.text)
    new MutationObserver(() => {
      clearTimeout(reading)
      reading = window.setTimeout(readLetters, 120)
    }).observe(element, { childList: true, subtree: true, characterData: true })
  onTheme(() => {
    recolor()
    next()
  })

  return {
    set(moment: Moment) {
      target = moment
      next()
    },
    /** The number changed, so rain has to land somewhere else. */
    remeasure: () => {
      measure()
      next()
    },
  }
}

/** A day of the year: its place in it, low, high, and whether it rained. */
export interface FieldDay {
  n: number
  lo: number
  hi: number
  wet: boolean
}

/**
 * The year as a field of grass: a blade for each day, from its low to its
 * high, leaning in the wind and away from the pointer. Days to come are seeds
 * along the ground.
 */
export function createField(
  canvas: HTMLCanvasElement,
  { days, length, floor, ceiling, still }: { days: FieldDay[]; length: number; floor: number; ceiling: number; still: boolean },
  first: Moment,
) {
  const { ctx, resize, recolor, colors } = surface(canvas)
  let { width, height } = resize()
  let moment = first
  let pointer: number | undefined
  let chosen: FieldDay | undefined
  /** How hard the pointer pushes: it eases in and out. */
  let push = 0
  let visible = false
  let frame = 0
  /** How far the canvas reaches past the year on each side (weather.astro). */
  const MARGIN = 16
  const y = (temp: number) => height - 14 - ((temp - floor) / (ceiling - floor)) * (height - 20)

  function draw(time: number) {
    frame = 0
    const seconds = time / 1000
    const { soft, blue } = colors()
    const step = (width - MARGIN * 2) / length
    const way = heading(moment.dir)
    const blowing = breeze(moment, seconds)
    push += ((pointer === undefined ? 0 : 1) - push) * 0.14
    ctx.clearRect(0, 0, width, height)

    ctx.fillStyle = soft
    ctx.globalAlpha = 0.4
    // A seed every other day, or every week where there's less room.
    const every = step < 1.7 ? 7 : 2
    for (let n = (days.at(-1)?.n ?? -1) + every; n < length; n += every) ctx.fillRect(MARGIN + (n + 0.5) * step - 0.5, height - 12, 1, 1)

    ctx.lineCap = 'round'
    for (const day of days) {
      const x = MARGIN + (day.n + 0.5) * step
      const tall = y(day.lo) - y(day.hi)
      const away = pointer === undefined ? 0 : x - pointer
      const swept = Math.sign(away || 1) * Math.exp(-((away / 34) ** 2)) * (1 - Math.exp(-((away / 7) ** 2))) * 13 * push
      const sway = still ? 0 : way * blowing * (0.34 + 0.2 * Math.sin(seconds * 1.9 - way * x * 0.021) + 0.06 * Math.sin(seconds * 5 + day.n))
      const lean = (sway + (still ? 0 : swept)) * clamp(tall / 40, 0.5, 1.3)
      ctx.beginPath()
      ctx.moveTo(x, y(day.lo))
      ctx.quadraticCurveTo(x, y(day.lo) - tall * 0.55, x + lean, y(day.hi) + Math.abs(lean) * 0.25)
      ctx.strokeStyle = day.wet || day === chosen ? blue : soft
      ctx.globalAlpha = day === chosen || day.wet ? 1 : 0.62
      ctx.lineWidth = day === chosen ? 2.5 : clamp(step * 0.5, 0.75, 1.1)
      ctx.stroke()
      if (day === days.at(-1)) {
        // Today, still growing.
        ctx.fillStyle = blue
        ctx.globalAlpha = 1
        ctx.beginPath()
        ctx.arc(x + lean, y(day.hi) + Math.abs(lean) * 0.25, 2.5, 0, 7)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
    if (!still && (moment.wind > 0.5 || moment.gust > 2 || push > 0.01)) next()
  }
  function next() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(draw)
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    next()
  }).observe(canvas)
  addEventListener('resize', () => {
    ;({ width, height } = resize())
    next()
  })
  document.addEventListener('visibilitychange', next)
  onTheme(() => {
    recolor()
    next()
  })

  return {
    set(to: Moment) {
      moment = to
      next()
    },
    point(x: number | undefined, day: FieldDay | undefined) {
      pointer = x === undefined ? undefined : x + MARGIN
      chosen = day
      next()
    },
  }
}
