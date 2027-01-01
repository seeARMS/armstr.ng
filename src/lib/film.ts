// A small H.264 encoder and MP4 writer for the weather's share video
// (src/lib/card.ts), which iMessage plays in place of the picture. Workers have
// no video encoder, and this one only has to do one thing: a still picture with
// a few things moving over it. The picture is the first frame, stored exactly,
// and every other frame is only what differs from that picture. Nothing builds
// on any other frame, so there's no motion to search for and no drift.
//
// The code tables are from the standard (ITU-T H.264, tables 9-4, 9-5 and 9-7
// to 9-10): each code's length in bits, and its value.
import type { Color, Print } from './png.ts'
import { paletteOf } from './png.ts'

// prettier-ignore
const TOKEN_LENGTH = [[1,0,0,0,6,2,0,0,8,6,3,0,9,8,7,5,10,9,8,6,11,10,9,7,13,11,10,8,13,13,11,9,13,13,13,10,14,14,13,11,14,14,14,13,15,15,14,14,15,15,15,14,16,15,15,15,16,16,16,15,16,16,16,16,16,16,16,16],[2,0,0,0,6,2,0,0,6,5,3,0,7,6,6,4,8,6,6,4,8,7,7,5,9,8,8,6,11,9,9,6,11,11,11,7,12,11,11,9,12,12,12,11,12,12,12,11,13,13,13,12,13,13,13,13,13,14,13,13,14,14,14,13,14,14,14,14],[4,0,0,0,6,4,0,0,6,5,4,0,6,5,5,4,7,5,5,4,7,5,5,4,7,6,6,4,7,6,6,4,8,7,7,5,8,8,7,6,9,8,8,7,9,9,8,8,9,9,9,8,10,9,9,9,10,10,10,10,10,10,10,10,10,10,10,10],[6,0,0,0,6,6,0,0,6,6,6,0,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6]]
// prettier-ignore
const TOKEN_BITS = [[1,0,0,0,5,1,0,0,7,4,1,0,7,6,5,3,7,6,5,3,7,6,5,4,15,6,5,4,11,14,5,4,8,10,13,4,15,14,9,4,11,10,13,12,15,14,9,12,11,10,13,8,15,1,9,12,11,14,13,8,7,10,9,12,4,6,5,8],[3,0,0,0,11,2,0,0,7,7,3,0,7,10,9,5,7,6,5,4,4,6,5,6,7,6,5,8,15,6,5,4,11,14,13,4,15,10,9,4,11,14,13,12,8,10,9,8,15,14,13,12,11,10,9,12,7,11,6,8,9,8,10,1,7,6,5,4],[15,0,0,0,15,14,0,0,11,15,13,0,8,12,14,12,15,10,11,11,11,8,9,10,9,14,13,9,8,10,9,8,15,14,13,13,11,14,10,12,15,10,13,12,11,14,9,12,8,10,13,8,13,7,9,12,9,12,11,10,5,8,7,6,1,4,3,2],[3,0,0,0,0,1,0,0,4,5,6,0,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63]]
// prettier-ignore
const CHROMA_TOKEN_LENGTH = [2,0,0,0,6,1,0,0,6,6,3,0,6,7,7,6,6,8,8,7]
// prettier-ignore
const CHROMA_TOKEN_BITS = [1,0,0,0,7,1,0,0,4,6,1,0,3,3,2,5,2,3,2,0]
// prettier-ignore
const ZEROS_LENGTH = [[1,3,3,4,4,5,5,6,6,7,7,8,8,9,9,9],[3,3,3,3,3,4,4,4,4,5,5,6,6,6,6],[4,3,3,3,4,4,3,3,4,5,5,6,5,6],[5,3,4,4,3,3,3,4,3,4,5,5,5],[4,4,4,3,3,3,3,3,4,5,4,5],[6,5,3,3,3,3,3,3,4,3,6],[6,5,3,3,3,2,3,4,3,6],[6,4,5,3,2,2,3,3,6],[6,6,4,2,2,3,2,5],[5,5,3,2,2,2,4],[4,4,3,3,1,3],[4,4,2,1,3],[3,3,1,2],[2,2,1],[1,1]]
// prettier-ignore
const ZEROS_BITS = [[1,3,2,3,2,3,2,3,2,3,2,3,2,3,2,1],[7,6,5,4,3,5,4,3,2,3,2,3,2,1,0],[5,7,6,5,4,3,4,3,2,3,2,1,1,0],[3,7,5,4,6,5,4,3,3,2,2,1,0],[5,4,3,7,6,5,4,3,2,1,1,0],[1,1,7,6,5,4,3,2,1,1,0],[1,1,5,4,3,3,2,1,1,0],[1,1,1,3,3,2,2,1,0],[1,0,1,3,2,1,1,1],[1,0,1,3,2,1,1],[0,1,1,2,1,3],[0,1,1,1,1],[0,1,1,1],[0,1,1],[0,1]]
// prettier-ignore
const CHROMA_ZEROS_LENGTH = [[1,2,3,3],[1,2,2,0],[1,1,0,0]]
// prettier-ignore
const CHROMA_ZEROS_BITS = [[1,1,1,0],[1,1,0,0],[1,0,0,0]]
// prettier-ignore
const RUN_LENGTH = [[1,1],[1,2,2],[2,2,2,2],[2,2,2,3,3],[2,2,3,3,3,3],[2,3,3,3,3,3,3],[3,3,3,3,3,3,3,4,5,6,7,8,9,10,11]]
// prettier-ignore
const RUN_BITS = [[1,0],[1,1,0],[3,2,1,0],[3,2,1,1,0],[3,2,3,2,1,0],[3,0,1,3,2,5,4],[7,6,5,4,3,2,1,1,1,1,1,1,1,1,1]]
// prettier-ignore
const PATTERNS = [0,16,1,2,4,8,32,3,5,10,12,15,47,7,11,13,14,6,9,31,35,37,42,44,33,34,36,40,39,43,45,46,17,18,20,24,19,21,26,28,23,27,29,30,22,25,38,41]
const ZIGZAG = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15]

/** How coarsely changes are rounded, from 0 to 51. At 24 it can't be seen. */
const QP = 24
const SHIFT = 15 + Math.floor(QP / 6)
const SCALES = [[13107, 5243, 8066], [11916, 4660, 7490], [10082, 4194, 6554], [9362, 3647, 5825], [8192, 3355, 5243], [7282, 2893, 4559]][QP % 6]
const SCALE = Array.from({ length: 16 }, (_, i) => SCALES[i % 4 % 2 && (i >> 2) % 2 ? 1 : i % 4 % 2 || (i >> 2) % 2 ? 2 : 0])

/** Bits, with the byte H.264 asks for wherever they'd look like the start of something. */
class Bits {
  bytes = new Uint8Array(1 << 18)
  length = 0
  private held = 0
  private count = 0
  private zeros = 0

  private room(more: number) {
    if (this.length + more < this.bytes.length) return
    const bigger = new Uint8Array((this.bytes.length + more) * 2)
    bigger.set(this.bytes)
    this.bytes = bigger
  }
  byte(value: number) {
    this.room(2)
    if (this.zeros >= 2 && value <= 3) {
      this.bytes[this.length++] = 3
      this.zeros = 0
    }
    this.bytes[this.length++] = value
    this.zeros = value ? 0 : this.zeros + 1
  }
  put(value: number, size: number) {
    for (let i = size - 1; i >= 0; i--) {
      this.held = (this.held << 1) | ((value >>> i) & 1)
      if (++this.count === 8) {
        this.byte(this.held)
        this.held = this.count = 0
      }
    }
  }
  /** Small numbers in few bits. */
  ue(value: number) {
    const size = 32 - Math.clz32(value + 1)
    this.put(0, size - 1)
    this.put(value + 1, size)
  }
  se(value: number) {
    this.ue(value > 0 ? value * 2 - 1 : -value * 2)
  }
  align() {
    while (this.count) this.put(0, 1)
  }
  /** Samples as they are. None is ever 0, so they can't look like anything else. */
  raw(samples: Uint8Array) {
    this.align()
    this.room(samples.length)
    this.bytes.set(samples, this.length)
    this.length += samples.length
    this.zeros = 0
  }
  end() {
    this.put(1, 1)
    this.align()
    return this.bytes.slice(0, this.length)
  }
}

/** One block's numbers, in zigzag order, the way CAVLC writes them: how many, their sizes, and the gaps between. */
function writeBlock(bits: Bits, block: Int32Array, from: number, size: number, near: number) {
  const at: number[] = []
  for (let i = 0; i < size; i++) if (block[from + i]) at.push(i)
  const total = at.length
  let ones = 0
  while (ones < 3 && ones < total && Math.abs(block[from + at[total - 1 - ones]]) === 1) ones++
  const token = total * 4 + ones
  if (size === 4) bits.put(CHROMA_TOKEN_BITS[token], CHROMA_TOKEN_LENGTH[token])
  else {
    const table = near < 2 ? 0 : near < 4 ? 1 : near < 8 ? 2 : 3
    bits.put(TOKEN_BITS[table][token], TOKEN_LENGTH[table][token])
  }
  if (!total) return 0

  let suffix = total > 10 && ones < 3 ? 1 : 0
  for (let i = 0; i < total; i++) {
    const level = block[from + at[total - 1 - i]]
    if (i < ones) {
      bits.put(level < 0 ? 1 : 0, 1)
      continue
    }
    let code = level > 0 ? level * 2 - 2 : -level * 2 - 1
    if (i === ones && ones < 3) code -= 2
    if (!suffix && code >= 14 && code < 30) {
      bits.put(1, 15)
      bits.put(code - 14, 4)
    } else {
      const limit = suffix ? 15 << suffix : 14
      if (code < limit) {
        bits.put(1, (code >> suffix) + 1)
        bits.put(code & ((1 << suffix) - 1), suffix)
      } else {
        bits.put(1, 16)
        bits.put(code - (suffix ? limit : 30), 12)
      }
    }
    if (!suffix) suffix = 1
    if (Math.abs(level) > 3 << (suffix - 1) && suffix < 6) suffix++
  }

  let zeros = at[total - 1] + 1 - total
  if (total < size) {
    if (size === 4) bits.put(CHROMA_ZEROS_BITS[total - 1][zeros], CHROMA_ZEROS_LENGTH[total - 1][zeros])
    else bits.put(ZEROS_BITS[total - 1][zeros], ZEROS_LENGTH[total - 1][zeros])
  }
  for (let i = total - 1; i > 0 && zeros; i--) {
    const run = at[i] - at[i - 1] - 1
    const table = Math.min(zeros, 7) - 1
    bits.put(RUN_BITS[table][run], RUN_LENGTH[table][run])
    zeros -= run
  }
  return total
}

/** The standard's 4 × 4 transform, in place. */
function transform(b: Int32Array) {
  for (const [step, next] of [[1, 4], [4, 1]])
    for (let i = 0; i < 4; i++) {
      const o = i * next
      const [p, q, r, s] = [b[o], b[o + step], b[o + 2 * step], b[o + 3 * step]]
      const [a, d, m, n] = [p + s, p - s, q + r, q - r]
      b[o] = a + m
      b[o + step] = 2 * d + n
      b[o + 2 * step] = a - m
      b[o + 3 * step] = d - 2 * n
    }
}
const round = (value: number, scale: number, shift: number) => {
  const size = Math.floor((Math.abs(value) * scale + 2 ** shift / 6) / 2 ** shift)
  return value < 0 ? -size : size
}

/**
 * A picture that moves, as an MP4 that loops. `move` draws what moves, at a
 * point from 0 to 1, over the picture.
 */
export function film(print: Print, colors: { paper: Color; inks: [Color, Color, Color] }, move: (t: number) => void, seconds: number, rate = 24) {
  const { width, height } = print
  const [across, down] = [Math.ceil(width / 16), Math.ceil(height / 16)]

  // Each color as brightness and two differences (BT.709).
  const palette = paletteOf(colors.paper, colors.inks)
  const [Y, U, V] = [0, 1, 2].map(() => new Uint8Array(256))
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = [0, 1, 2].map((c) => palette[i * 3 + c] / 255)
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Y[i] = Math.round(16 + 219 * y)
    U[i] = Math.round(128 + (224 * (b - y)) / 1.8556)
    V[i] = Math.round(128 + (224 * (r - y)) / 1.5748)
  }

  // The first frame: the picture. Blocks that carry on from the one before, or
  // the one above, say only that; the rest are stored as they are.
  const base = print.pixels.slice()
  const row = (y: number) => Math.min(y, height - 1) * width
  const samples = new Uint8Array(384)
  const sample = (pixels: Uint8Array, mx: number, my: number) => {
    for (let y = 0, i = 0; y < 16; y++) for (let x = 0, o = row(my * 16 + y) + mx * 16; x < 16; x++) samples[i++] = Y[pixels[o + x]]
    for (let y = 0, i = 256; y < 16; y += 2)
      for (let x = 0, o = row(my * 16 + y) + mx * 16, p = row(my * 16 + y + 1) + mx * 16; x < 16; x += 2, i++) {
        const [a, b, c, d] = [pixels[o + x], pixels[o + x + 1], pixels[p + x], pixels[p + x + 1]]
        samples[i] = (U[a] + U[b] + U[c] + U[d] + 2) >> 2
        samples[i + 64] = (V[a] + V[b] + V[c] + V[d] + 2) >> 2
      }
  }
  const first = new Bits()
  first.byte(0x65)
  for (const value of [0, 7, 0]) first.ue(value)
  first.put(0, 8)
  first.ue(0)
  first.put(0, 8)
  first.put(0, 2)
  first.se(0)
  first.ue(1)
  const stored = new Uint8Array(across * down)
  for (let my = 0; my < down; my++)
    for (let mx = 0; mx < across; mx++) {
      let [level, upright] = [mx > 0, my > 0]
      for (let y = 0; y < 16 && (level || upright); y++) {
        const o = row(my * 16 + y) + mx * 16
        const above = my ? row(my * 16 - 1) + mx * 16 : 0
        for (let x = level ? -2 : 0; x < 16; x++) {
          const value = base[o + x]
          if (level && value !== base[o - 1]) level = false
          if (upright && x >= 0 && (value !== base[above + x] || value !== base[above - width + x])) upright = false
        }
      }
      if (level || upright) {
        first.ue(level ? 2 : 1)
        first.ue(level ? 1 : 2)
        first.se(0)
        // Its one number, zero, in a code that goes by how full its neighbors are.
        const beside = (mx && stored[my * across + mx - 1]) || (my && stored[(my - 1) * across + mx])
        first.put(beside ? 3 : 1, beside ? 6 : 1)
      } else {
        stored[my * across + mx] = 1
        first.ue(25)
        sample(base, mx, my)
        first.raw(samples)
      }
    }
  const frames = [first.end()]

  // The rest: what's different from the picture, block by block.
  const count = Math.round(seconds * rate)
  const touched = (print.touched = new Uint8Array(across * down))
  const fullY = new Uint8Array(across * 4 * down * 4)
  const fullC = [new Uint8Array(across * 2 * down * 2), new Uint8Array(across * 2 * down * 2)]
  const still = new Uint8Array(384)
  const luma = new Int32Array(256)
  const dc = [new Int32Array(4), new Int32Array(4)]
  const ac = [new Int32Array(60), new Int32Array(60)]
  const block = new Int32Array(16)
  const near = (full: Uint8Array, wide: number, x: number, y: number) => {
    const left = x ? full[y * wide + x - 1] : -1
    const above = y ? full[(y - 1) * wide + x] : -1
    return left >= 0 && above >= 0 ? (left + above + 1) >> 1 : Math.max(left, above, 0)
  }
  for (let n = 0; n < count; n++) {
    move(n / count)
    const bits = new Bits()
    bits.byte(0x01)
    for (const value of [0, 5, 0]) bits.ue(value)
    bits.put(1, 8)
    bits.put(((n + 1) * 2) & 255, 8)
    bits.put(0, 2)
    bits.se(0)
    bits.ue(1)
    fullY.fill(0)
    for (const full of fullC) full.fill(0)
    let skipped = 0
    for (let mb = 0; mb < touched.length; mb++) {
      if (!touched[mb]) {
        skipped++
        continue
      }
      const [mx, my] = [mb % across, Math.floor(mb / across)]
      sample(base, mx, my)
      still.set(samples)
      sample(print.pixels, mx, my)

      let pattern = 0
      for (let b = 0; b < 16; b++) {
        const x = (b & 1) * 4 + ((b >> 2) & 1) * 8
        const y = ((b >> 1) & 1) * 4 + (b >> 3) * 8
        let any = 0
        for (let i = 0; i < 16; i++) {
          const o = (y + (i >> 2)) * 16 + x + (i & 3)
          any |= block[i] = samples[o] - still[o]
        }
        if (any) transform(block)
        for (let i = 0; i < 16; i++) {
          const z = ZIGZAG[i]
          const value = any && round(block[z], SCALE[z], SHIFT)
          luma[b * 16 + i] = value
          if (value) pattern |= 1 << (b >> 2)
        }
      }
      let chroma = 0
      for (let c = 0; c < 2; c++) {
        const sums = [0, 0, 0, 0]
        for (let b = 0; b < 4; b++) {
          const o = 256 + c * 64 + (b >> 1) * 32 + (b & 1) * 4
          for (let i = 0; i < 16; i++) {
            const at = o + (i >> 2) * 8 + (i & 3)
            block[i] = samples[at] - still[at]
          }
          transform(block)
          sums[b] = block[0]
          for (let i = 1; i < 16; i++) {
            const z = ZIGZAG[i]
            const value = round(block[z], SCALE[z], SHIFT)
            ac[c][b * 15 + i - 1] = value
            if (value) chroma = 2
          }
        }
        const [p, q, r, s] = sums
        ;[p + q + r + s, p - q + r - s, p + q - r - s, p - q - r + s].forEach((value, i) => {
          dc[c][i] = round(value, SCALE[0], SHIFT + 1)
          if (dc[c][i] && !chroma) chroma = 1
        })
      }
      pattern |= chroma << 4
      if (!pattern) {
        skipped++
        continue
      }

      bits.ue(skipped)
      skipped = 0
      bits.ue(0)
      bits.se(0)
      bits.se(0)
      bits.ue(PATTERNS.indexOf(pattern))
      bits.se(0)
      for (let b = 0; b < 16; b++) {
        if (!(pattern & (1 << (b >> 2)))) continue
        const x = mx * 4 + (b & 1) + ((b >> 2) & 1) * 2
        const y = my * 4 + ((b >> 1) & 1) + (b >> 3) * 2
        fullY[y * across * 4 + x] = writeBlock(bits, luma, b * 16, 16, near(fullY, across * 4, x, y))
      }
      if (chroma) for (const numbers of dc) writeBlock(bits, numbers, 0, 4, 0)
      if (chroma === 2)
        for (let c = 0; c < 2; c++)
          for (let b = 0; b < 4; b++) {
            const [x, y] = [mx * 2 + (b & 1), my * 2 + (b >> 1)]
            fullC[c][y * across * 2 + x] = writeBlock(bits, ac[c], b * 15, 15, near(fullC[c], across * 2, x, y))
          }
    }
    if (skipped) bits.ue(skipped)
    frames.push(bits.end())

    // Back to the picture, for the next frame.
    for (let mb = 0; mb < touched.length; mb++) {
      if (!touched[mb]) continue
      const [x, top] = [(mb % across) * 16, Math.floor(mb / across) * 16]
      for (let y = top; y < Math.min(height, top + 16); y++) print.pixels.set(base.subarray(y * width + x, y * width + x + 16), y * width + x)
    }
    touched.fill(0)
  }
  print.touched = undefined
  return mp4(frames, width, height, across, down, rate)
}

// MP4 ------------------------------------------------------------------------

function mp4(frames: Uint8Array[], width: number, height: number, across: number, down: number, rate: number) {
  const settings = new Bits()
  for (const value of [0x67, 66, 0xc0, 31]) settings.byte(value)
  // Frame numbers and order in 8 bits each, one picture to refer to.
  for (const value of [0, 4, 0, 4, 1]) settings.ue(value)
  settings.put(0, 1)
  settings.ue(across - 1)
  settings.ue(down - 1)
  settings.put(0b111, 3)
  for (const value of [0, (across * 16 - width) / 2, 0, (down * 16 - height) / 2]) settings.ue(value)
  // BT.709 colors, and nothing out of order.
  settings.put(0b1001, 4)
  settings.put(5, 3)
  settings.put(0b01, 2)
  for (let i = 0; i < 3; i++) settings.put(1, 8)
  settings.put(0, 5)
  settings.put(0b11, 2)
  for (const value of [0, 0, 10, 10, 0, 1]) settings.ue(value)

  const picture = new Bits()
  picture.byte(0x68)
  for (const value of [0, 0]) picture.ue(value)
  picture.put(0, 2)
  for (const value of [0, 0, 0]) picture.ue(value)
  picture.put(0, 3)
  picture.se(QP - 26)
  picture.se(0)
  picture.se(0)
  picture.put(0b100, 3)

  const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0))
  const [u16, u32] = [(n: number) => [(n >> 8) & 255, n & 255], (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]]
  const box = (name: string, ...parts: ArrayLike<number>[]) => {
    const size = 8 + parts.reduce((sum, part) => sum + part.length, 0)
    const out = new Uint8Array(size)
    out.set([...u32(size), ...text(name)])
    let at = 8
    for (const part of parts) {
      out.set(part, at)
      at += part.length
    }
    return out
  }
  const zeros = (n: number) => new Uint8Array(n)
  const [sps, pps] = [settings.end(), picture.end()]
  // The bare picture has to come first, but only for an instant.
  const unit = rate * 100
  const length = 1 + (frames.length - 1) * 100
  const matrix = [...u32(65536), ...zeros(12), ...u32(65536), ...zeros(12), ...u32(0x40000000)]
  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'))
  const index = (start: number) =>
    box(
      'moov',
      box('mvhd', zeros(12), u32(unit), u32(length), u32(65536), u16(256), zeros(10), matrix, zeros(24), u32(2)),
      box(
        'trak',
        box('tkhd', u32(3), zeros(8), u32(1), zeros(4), u32(length), zeros(16), matrix, u32(width * 65536), u32(height * 65536)),
        box(
          'mdia',
          box('mdhd', zeros(12), u32(unit), u32(length), u16(0x55c4), zeros(2)),
          box('hdlr', zeros(8), text('vide'), zeros(12), text('video'), [0]),
          box(
            'minf',
            box('vmhd', u32(1), zeros(8)),
            box('dinf', box('dref', zeros(4), u32(1), box('url ', u32(1)))),
            box(
              'stbl',
              box(
                'stsd',
                zeros(4),
                u32(1),
                box(
                  'avc1',
                  zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(24), u16(0xffff),
                  box('avcC', [1, sps[1], sps[2], sps[3], 0xff, 0xe1], u16(sps.length), sps, [1], u16(pps.length), pps),
                  box('colr', text('nclx'), u16(1), u16(1), u16(1), [0]),
                ),
              ),
              box('stts', zeros(4), u32(2), u32(1), u32(1), u32(frames.length - 1), u32(100)),
              box('stss', zeros(4), u32(1), u32(1)),
              box('stsc', zeros(4), u32(1), u32(1), u32(frames.length), u32(1)),
              box('stsz', zeros(8), u32(frames.length), frames.flatMap((frame) => u32(frame.length + 4))),
              box('stco', zeros(4), u32(1), u32(start)),
            ),
          ),
        ),
      ),
    )
  const start = head.length + index(0).length + 8
  const body = frames.reduce((sum, frame) => sum + frame.length + 4, 0)
  const out = new Uint8Array(start + body)
  out.set(head)
  out.set(index(start), head.length)
  out.set([...u32(body + 8), ...text('mdat')], start - 8)
  let at = start
  for (const frame of frames) {
    out.set(u32(frame.length), at)
    out.set(frame, at + 4)
    at += frame.length + 4
  }
  return out
}
