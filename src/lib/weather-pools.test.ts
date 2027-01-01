import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findPools, flow, isWet, keepWater, meets, soak } from './weather-pools.ts'

/** A picture of some ink, one character a pixel. */
const picture = (rows: string[]) => {
  const width = rows[0].length
  const data = new Uint8ClampedArray(width * rows.length * 4)
  rows.forEach((row, y) => [...row].forEach((c, x) => (data[(y * width + x) * 4 + 3] = c === '#' ? 255 : 0)))
  return { data, width, height: rows.length }
}
const run = (pools: ReturnType<typeof findPools>, steps: number, supply: number) => {
  const spills: [number, number][] = []
  for (let n = 0; n < steps; n++) for (const pool of pools) flow(pool, supply, 0, (x, y) => spills.push([x, y]))
  return spills
}

// A cup, with a lid over its left half.
const CUP = picture([
  '..............................',
  '..###########.................',
  '..............................',
  '..............................',
  '..............................',
  '..............................',
  '..#........................#..',
  '..#........................#..',
  '..#........................#..',
  '..#........................#..',
  '..##########################..',
])

test('finds the ink with air above it, and where rain reaches', () => {
  const pools = findPools(CUP, 100, 50)
  const floor = pools.find(({ tops }) => tops[0] === 60)
  assert.ok(floor)
  assert.equal(floor.left, 103)
  assert.equal(floor.tops.length, 24)
  assert.deepEqual([floor.open[0], floor.open[20]], [false, true])
  assert.ok(floor.ends.every((end) => end.wall))
  // A drop falls past the lid, and lands on the floor beyond it.
  assert.equal(meets(floor, 105, 40, 70), undefined)
  assert.equal(meets(floor, 120, 40, 70), 60)
})

test('water levels out between walls, and none is lost', () => {
  const pools = findPools(CUP, 0, 0)
  const floor = pools.find(({ tops }) => tops[0] === 10)
  assert.ok(floor)
  assert.ok(!isWet(floor))
  for (let n = 0; n < 6; n++) soak(floor, 20, 1, 1)
  const poured = floor.water.reduce((sum, deep) => sum + deep, 0)
  run([floor], 2000, 0)
  const held = floor.water.reduce((sum, deep) => sum + deep, 0)
  assert.ok(Math.abs(held - poured) < 0.01)
  assert.ok(Math.max(...floor.water) - Math.min(...floor.water) < 0.3, String(floor.water))
  assert.ok(floor.rise.every((high) => Math.abs(high) < 0.05))
})

test('water spills off an edge, and onto what is under it', () => {
  const shelf = findPools(picture(['..........', '.########.', '..........']), 0, 0)
  const spills = run(shelf, 4000, 0.02)
  assert.ok(spills.length > 3)
  assert.ok(spills.every(([x, y]) => (x === 0 || x === 9) && y === 1))
  assert.ok(Math.max(...shelf[0].water) < 7)

  const stairs = findPools(picture(['######..........', '######..........', '######..........', '######..........', '######..........', '################']), 0, 0)
  const [upper, lower] = stairs
  for (let n = 0; n < 8; n++) soak(upper, 3, 0, 1)
  run([upper, lower], 600, 0)
  assert.ok(lower.water.some((deep) => deep > 0.3))
})

test('a new digit keeps the water that was in the same place', () => {
  const [before] = findPools(picture(['..........', '.########.']), 0, 0)
  soak(before, 5, 0, 2)
  const after = findPools(picture(['..........', '.########.']), 0, 0)
  keepWater(after, [before])
  assert.deepEqual(after[0].water, before.water)
})
