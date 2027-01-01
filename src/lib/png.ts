// A small painter for the weather's share card (src/lib/card.ts). It prints in
// a few inks on one color of paper, like a letterpress, which keeps a picture
// to a byte a pixel: a few milliseconds' work in a Worker, with no image library
// to load, and easy to film (film.ts).

/** Strengths each ink comes in. */
const LEVELS = 84
export type Ink = 0 | 1 | 2
export type Color = [r: number, g: number, b: number]

/** A shape as coverage, 0 to 255 a pixel, and how far to move on after it. */
export interface Stamp {
  width: number
  height: number
  /** From the pen to its left edge, and from the baseline up to its top. */
  left: number
  top: number
  advance: number
  data: Uint8Array
}

export class Print {
  readonly pixels: Uint8Array
  readonly width: number
  readonly height: number
  /** Pixels under lettering. Once `locked`, nothing prints over them. */
  readonly lettered: Uint8Array
  locked = false
  /** While filming, the 16-pixel squares that have been printed on (film.ts). */
  touched?: Uint8Array
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.pixels = new Uint8Array(width * height)
    this.lettered = new Uint8Array(width * height)
  }

  /** How much of an ink is at a pixel, 0 to 1. */
  at(x: number, y: number, ink: Ink) {
    const value = this.pixels[Math.round(y) * this.width + Math.round(x)]
    return value && Math.floor((value - 1) / LEVELS) === ink ? (((value - 1) % LEVELS) + 1) / LEVELS : 0
  }

  /** Inks don't mix: where two meet, the newer shows, unless it's far fainter. */
  dot(x: number, y: number, ink: Ink, alpha: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) return
    const i = y * this.width + x
    if (this.locked && this.lettered[i]) return
    const value = this.pixels[i]
    let level = alpha * LEVELS
    if (value) {
      const before = ((value - 1) % LEVELS) + 1
      if (Math.floor((value - 1) / LEVELS) === ink) level = before + level * (1 - before / LEVELS)
      else if (level < before * 0.45) return
      else level = Math.max(level, before)
    }
    const rounded = Math.min(LEVELS, Math.round(level))
    if (!rounded) return
    this.pixels[i] = ink * LEVELS + rounded
    if (this.touched) this.touched[(y >> 4) * Math.ceil(this.width / 16) + (x >> 4)] = 1
  }

  /** Back to bare paper, along a row. */
  blank(from: number, to: number, y: number) {
    for (let x = Math.max(0, Math.round(from)); x < Math.min(this.width, Math.round(to)); x++) {
      const i = y * this.width + x
      if (y < 0 || y >= this.height || (this.locked && this.lettered[i])) continue
      this.pixels[i] = 0
      if (this.touched) this.touched[(y >> 4) * Math.ceil(this.width / 16) + (x >> 4)] = 1
    }
  }

  /** Back to bare paper, in a circle. */
  clear(cx: number, cy: number, r: number) {
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(this.height - 1, cy + r); y++) {
      const half = Math.sqrt(r * r - (y - cy) ** 2)
      this.blank(Math.ceil(cx - half), Math.floor(cx + half) + 1, y)
    }
  }

  /** A line, which can taper from one width to another. */
  line(x0: number, y0: number, x1: number, y1: number, ink: Ink, alpha: number, from = 1, to = from) {
    const [dx, dy] = [x1 - x0, y1 - y0]
    const long = Math.hypot(dx, dy)
    if (!long) return
    const steep = Math.abs(dy) > Math.abs(dx)
    const [a0, b0, da, db] = steep ? [y0, x0, dy, dx] : [x0, y0, dx, dy]
    const slope = db / da
    // How much wider a slanted line is when it's cut straight across.
    const cut = long / Math.abs(da)
    const [start, end] = [Math.min(a0, a0 + da), Math.max(a0, a0 + da)]
    for (let a = Math.floor(start); a <= Math.ceil(end); a++) {
      const inside = Math.min(1, a + 0.5 - start, end - a + 0.5)
      if (inside <= 0) continue
      const t = Math.max(0, Math.min(1, (a - a0) / da))
      const half = ((from + (to - from) * t) * cut) / 2
      const middle = b0 + (a - a0) * slope
      for (let b = Math.floor(middle - half); b <= Math.ceil(middle + half); b++) {
        const covered = Math.min(b + 0.5, middle + half) - Math.max(b - 0.5, middle - half)
        if (covered <= 0) continue
        if (steep) this.dot(b, a, ink, alpha * inside * covered)
        else this.dot(a, b, ink, alpha * inside * covered)
      }
    }
  }

  /** A disc, or with a width, a ring. */
  disc(cx: number, cy: number, r: number, ink: Ink, alpha: number, width?: number) {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const far = Math.hypot(x - cx, y - cy)
        const covered = width ? width / 2 + 0.5 - Math.abs(far - r) : r + 0.5 - far
        if (covered > 0) this.dot(x, y, ink, alpha * Math.min(1, covered))
      }
  }

  /** Light around a point, fading out. */
  glow(cx: number, cy: number, reach: number, ink: Ink, alpha: number) {
    for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(this.height - 1, cy + reach); y++) {
      const across = Math.sqrt(Math.max(0, reach * reach - (y - cy) ** 2))
      for (let x = Math.max(0, Math.floor(cx - across)); x <= Math.min(this.width - 1, cx + across); x++) {
        const t = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (reach * reach)
        if (t > 0) this.dot(x, y, ink, alpha * t * t * t)
      }
    }
  }

  stamp(shape: Stamp, x: number, baseline: number, ink: Ink, alpha = 1) {
    const [left, top] = [Math.round(x + shape.left), Math.round(baseline - shape.top)]
    for (let i = 0, row = 0; row < shape.height; row++)
      for (let column = 0; column < shape.width; column++, i++)
        if (shape.data[i]) {
          this.dot(left + column, top + row, ink, (alpha * shape.data[i]) / 255)
          this.lettered[(top + row) * this.width + left + column] = 1
        }
  }

  /** As a PNG, in these colors. */
  async png(paper: Color, inks: [Color, Color, Color]) {
    const palette = paletteOf(paper, inks)
    // Every row starts with a byte for its filter: none.
    const rows = new Uint8Array((this.width + 1) * this.height)
    for (let y = 0; y < this.height; y++) rows.set(this.pixels.subarray(y * this.width, (y + 1) * this.width), y * (this.width + 1) + 1)
    const packed = await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()

    const size = new Uint8Array(13)
    const view = new DataView(size.buffer)
    view.setUint32(0, this.width)
    view.setUint32(4, this.height)
    size.set([8, 3], 8)
    return new Blob([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', size),
      chunk('PLTE', palette),
      chunk('IDAT', new Uint8Array(packed)),
      chunk('IEND', new Uint8Array()),
    ])
  }
}

/** Every ink at every strength, on this paper. */
export function paletteOf(paper: Color, inks: [Color, Color, Color]) {
  const palette = new Uint8Array(256 * 3)
  palette.set(paper)
  inks.forEach((ink, n) => {
    for (let level = 1; level <= LEVELS; level++)
      palette.set(
        paper.map((from, i) => Math.round(from + ((ink[i] - from) * level) / LEVELS)),
        (n * LEVELS + level) * 3,
      )
  })
  return palette
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function chunk(name: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i)
  out.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < data.length + 8; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8)
  view.setUint32(data.length + 8, ~crc >>> 0)
  return out
}

// The stamps, made when the site is built (scripts/card-type.mjs): a JSON list
// of them, its length first, and then their pixels one after another.

export function packStamps(stamps: Record<string, Stamp>) {
  const list = Object.entries(stamps).map(([name, { data: _, ...rest }]) => ({ name, ...rest }))
  const head = new TextEncoder().encode(JSON.stringify(list))
  return new Blob([new Uint32Array([head.length]), head, ...Object.values(stamps).map(({ data }) => new Uint8Array(data))])
}

export function unpackStamps(file: ArrayBuffer) {
  const length = new DataView(file).getUint32(0, true)
  const list = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as (Omit<Stamp, 'data'> & { name: string })[]
  let at = 4 + length
  return Object.fromEntries(
    list.map(({ name, ...rest }) => {
      const data = new Uint8Array(file, at, rest.width * rest.height)
      at += data.length
      return [name, { ...rest, data } satisfies Stamp]
    }),
  )
}
