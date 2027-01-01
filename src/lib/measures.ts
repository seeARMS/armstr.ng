// What the station's readings amount to, worked out once for both the sentence
// (facts.ts) and everything else that shows them (weather.ts).
import { dateOf } from './clock.ts'
import type { Recent, State } from './weather.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The least rain the gauge can measure, in inches, which also stands for a drizzle's inches an hour. */
export const TRACE = 0.01

/**
 * The last day's readings, with the rain between the gauge's tips. The gauge is
 * a bucket that tips at every hundredth of an inch, so in a drizzle the station
 * says 0 between tips: rain within half an hour still counts, as a trace, while
 * the air is soaked.
 */
export function withDrizzle({ recent, now }: State) {
  let rained = Number.NaN
  return recent.map((r, i): Recent => {
    const [at, , , , , , rate, humidity] = r
    if (rate) rained = at
    if (i === recent.length - 1 && now.lastRain) rained = Math.max(rained || 0, Date.parse(now.lastRain))
    const drizzle = (humidity ?? 0) >= 90 && at >= rained && at - rained <= 30 * MINUTE
    return r.with(6, rate || (drizzle ? TRACE : 0)) as Recent
  })
}

/** Inches of rain since midnight, if the station measures it. Not its own total, which can be yesterday's for a few minutes (see merge). */
export const rainToday = ({ at, now, days }: State) => (typeof now.dailyrainin === 'number' ? days[dateOf(at)][2] : undefined)

/** How the pressure has changed in three hours, which is what forecasters go by. */
export function pressureChange({ at, now, recent }: State) {
  const target = at - 3 * HOUR
  const before = recent.findLast(([time, , pressure]) => pressure !== null && time <= target && time > target - HOUR)?.[2]
  return typeof before === 'number' && typeof now.baromrelin === 'number' ? now.baromrelin - before : undefined
}

/** Enough rain to write down: 0.01 inches, once rounded. */
export const wet = (rain: number | undefined) => typeof rain === 'number' && rain >= 0.005
