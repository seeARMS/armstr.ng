// Water on letters, for the rain on /weather (weather-scene.ts). It runs
// downhill along whatever ink has open air above it, gathers where that's flat
// or hollow, like the foot of a 2, and spills off the end once there's more
// than can cling there.

/** A stretch of ink that water can stand on. Columns are a pixel wide. */
export interface Pool {
  /** Where its first column is. */
  left: number
  /** The top of the ink in each column, down from the top of the page. */
  tops: Float32Array
  /** Whether rain reaches the column, with no more of the letter above it. */
  open: boolean[]
  /** How deep the water is. */
  water: Float32Array
  /** Ripples: how far the surface is above or below level, and how fast it's moving. */
  rise: Float32Array
  speed: Float32Array
  ends: [End, End]
}

interface End {
  /** More ink stands here and holds the water in. */
  wall: boolean
  /** Otherwise, how deep the water can be before it spills. */
  most: number
  /** What it spills onto, if that's close by. */
  onto?: { pool: Pool; column: number }
  /** What has gone over since the last drop did. */
  over: number
}

/** A film this thin stays where it is, even on a slope. */
const CLING = 0.3
/** Ink that steps up or down by more than this from one column to the next is a side, not a top. */
const STEEP = 3
/** As much as falls in one drop. */
const DROP = 24

/**
 * Finds everywhere water can stand on some letters, from a picture of them
 * whose corner is at `left` and `top` on the page.
 */
export function findPools({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, left: number, top: number): Pool[] {
  const ink = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 4 + 3] / 255)
  const chains: { start: number; tops: number[]; open: boolean[] }[] = []
  let reaching: typeof chains = []
  for (let x = 0; x < width; x++) {
    const here: typeof chains = []
    let first = true
    for (let y = 0; y < height; y++) {
      if (ink(x, y) < 0.5 || ink(x, y - 1) >= 0.5) continue
      // To a fraction of a pixel, by how much of the one above is inked.
      const at = y - ink(x, y - 1) + (1 - ink(x, y))
      let chain = reaching.find(({ tops }) => Math.abs((tops.at(-1) as number) - at) < STEEP)
      if (chain) reaching = reaching.filter((other) => other !== chain)
      else chains.push((chain = { start: x, tops: [], open: [] }))
      chain.tops.push(at)
      chain.open.push(first)
      here.push(chain)
      first = false
    }
    reaching = here
  }

  const pools = chains
    .filter(({ tops }) => tops.length > 2)
    .map(({ start, tops, open }): Pool => {
      const end = (i: number, side: -1 | 1): End => {
        // The side of a curve holds hardly any, and level ink the most.
        const slope = Math.abs(tops[i] - tops[Math.max(0, Math.min(tops.length - 1, i - side * 4))]) / 4
        return { wall: ink(start + i + side, Math.round(tops[i]) - 1) >= 0.5, most: 0.4 + 3.6 / (1 + slope * slope * 4), over: 0 }
      }
      return {
        left: left + start,
        tops: Float32Array.from(tops, (at) => at + top),
        open,
        water: new Float32Array(tops.length),
        rise: new Float32Array(tops.length),
        speed: new Float32Array(tops.length),
        ends: [end(0, -1), end(tops.length - 1, 1)],
      }
    })
  for (const { left: from, tops, ends } of pools)
    ends.forEach((end, n) => {
      const x = n ? from + tops.length : from - 1
      const y = tops[n ? tops.length - 1 : 0]
      if (end.wall) return
      const below = pools
        .map((pool) => ({ pool, column: x - pool.left }))
        .filter(({ pool, column }) => pool.tops[column] > y && pool.tops[column] < y + 30)
        .sort((a, b) => a.pool.tops[a.column] - b.pool.tops[b.column])
      end.onto = below[0]
    })
  return pools
}

/** Carries water over to where the same places are now, when a digit changes. */
export function keepWater(pools: Pool[], before: Pool[]) {
  for (const { left, tops, water } of pools)
    for (let i = 0; i < tops.length; i++)
      for (const old of before) {
        const from = Math.round(i + left - old.left)
        if (Math.abs(old.tops[from] - tops[i]) < 12) water[i] = Math.max(water[i], old.water[from])
      }
}

/** Where something falling from one height to another meets the water or the ink, if it does. */
export function meets({ left, tops, water, open }: Pool, x: number, from: number, to: number) {
  const i = Math.floor(x - left)
  const y = tops[i] - water[i]
  return open[i] && from <= y && to > y ? y : undefined
}

/** A drop lands: some more water, and a ring of ripples. */
export function soak({ left, water, speed }: Pool, x: number, force: number, amount: number) {
  const i = Math.floor(x - left)
  for (let n = Math.max(0, i - 4); n <= Math.min(water.length - 1, i + 4); n++) {
    water[n] += amount
    speed[n] += (Math.abs(n - i) < 2 ? -0.7 : 0.35) * (0.5 + force)
  }
}

/**
 * Moves the water on by a sixtieth of a second. `supply` is how much falls on
 * each open column in that time, and `dry` the share of the water that goes.
 */
export function flow({ left, tops, open, water, rise, speed, ends }: Pool, supply: number, dry: number, spill: (x: number, y: number) => void) {
  const last = tops.length - 1
  for (let i = 0; i <= last; i++) water[i] = (water[i] + (open[i] ? supply : 0)) * (1 - dry)
  // There and back, so neither side is favored.
  for (let n = 0; n < last * 2; n++) {
    const i = n < last ? n : last * 2 - 1 - n
    const lower = tops[i + 1] - water[i + 1] - (tops[i] - water[i])
    const [from, to] = lower > 0 ? [i, i + 1] : [i + 1, i]
    const moved = Math.min(Math.abs(lower) * 0.24, Math.max(0, water[from] - CLING) * 0.45)
    water[from] -= moved
    water[to] += moved
  }
  ends.forEach((end, n) => {
    const i = n ? last : 0
    if (end.wall || water[i] <= end.most) return
    const gone = (water[i] - end.most) * 0.5
    water[i] -= gone
    if (end.onto) {
      end.onto.pool.water[end.onto.column] += gone
      return
    }
    end.over += gone
    if (end.over < DROP) return
    end.over = 0
    spill(left + (n ? last + 1 : -1), tops[i])
  })
  for (let i = 0; i <= last; i++) speed[i] = (speed[i] + ((rise[i - 1] ?? rise[i]) + (rise[i + 1] ?? rise[i]) - 2 * rise[i]) * 0.2) * 0.95
  for (let i = 0; i <= last; i++) rise[i] = Math.max(-2, Math.min(3, (rise[i] + speed[i]) * 0.99))
}

/** Whether there's any water to draw. */
export const isWet = ({ water }: Pool) => water.some((deep) => deep > CLING)

/** Draws the water, in the color the context has. */
export function drawPool(ctx: CanvasRenderingContext2D, { left, tops, water, rise, ends }: Pool) {
  const count = tops.length
  for (let start = 0; start < count; start++) {
    if (water[start] <= CLING) continue
    let end = start
    while (end < count && water[end] > CLING) end++
    // It rounds off where it ends, unless a wall holds it.
    const reach = Math.min(8, (end - start) / 2)
    const held = [start === 0 && ends[0].wall, end === count && ends[1].wall]
    ctx.beginPath()
    for (let i = start; i < end; i++) {
      const round = Math.min(1, held[0] ? 1 : (i - start + 0.5) / reach, held[1] ? 1 : (end - i - 0.5) / reach)
      const deep = Math.max(0, water[i] - CLING) * Math.sqrt(round)
      ctx.lineTo(left + i + 0.5, tops[i] - deep - rise[i] * Math.min(1, deep / 3))
    }
    ctx.globalAlpha = 0.7
    ctx.lineWidth = 0.9
    ctx.stroke()
    for (let i = end - 1; i >= start; i--) ctx.lineTo(left + i + 0.5, tops[i] + 0.8)
    ctx.globalAlpha = 0.36
    ctx.fill()
    start = end
  }
  ctx.globalAlpha = 1
}
