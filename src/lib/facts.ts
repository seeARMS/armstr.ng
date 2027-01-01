// The second sentence on /weather: how today has gone, and the most remarkable
// thing that's true right now. "It got up to 72° today, the warmest in three
// weeks."
//
// Each fact below says when it holds and how remarkable it is, and the highest
// score is the one that's told. Nothing is random: the same readings always
// make the same sentence. The facts that are true most days all score EVERYDAY
// and take turns by date, so quiet days in a row say different things.
//
// To add one, add it to FACTS. Live parts go in *stars* (see sentence.ts).
import { dateOf, midnightOf, minuteOf } from './clock.ts'
import { moonAt, sunTimes, turnOf } from './sky.ts'
import { degrees, depth, PACE, pace, type Units } from './units.ts'
import type { Day, State } from './weather.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** For facts that take turns when nothing beats them. */
const EVERYDAY = 30

interface Fact {
  score: number
  /** Follows "and", or with `aside` only a comma, as more about the high or low. */
  text: string
  aside?: boolean
}

/**
 * Rain falling at a reading, in inches an hour. The gauge is a bucket that tips
 * at every hundredth of an inch, so in a drizzle the station says 0 between
 * tips: rain within half an hour still counts, as a trace, while the air is soaked.
 */
export const TRACE = 0.01
export const falling = (rate: number | null | undefined, humidity: number | null | undefined, sinceRain: number) =>
  rate || ((humidity ?? 0) >= 90 && sinceRain >= 0 && sinceRain <= 30 * MINUTE ? TRACE : 0)

/** Enough rain to write down: 0.01 inches, once rounded. */
export const wet = (rain: number | undefined) => typeof rain === 'number' && rain >= 0.005

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const ORDINALS = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const count = (n: number, unit: string) => `${NUMBERS[n] ?? n} ${unit}${n === 1 ? '' : 's'}`
/** "six days", "a week", "three weeks" or "four months", rounded down so it's never more than is true. */
const span = (days: number) => (days === 7 ? 'a week' : days < 14 ? count(days, 'day') : days < 61 ? count(Math.floor(days / 7), 'week') : count(Math.floor(days / 30.5), 'month'))
const monthDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })
/** A difference between temperatures, which unlike a temperature has no 32 to take off. */
const gap = (by: number, units: Units) => `${Math.round(Math.abs(by) / (units === 'c' ? 1.8 : 1))}°`
/** How many of the days come before the first that fails. */
const streak = (days: Day[], holds: (day: Day) => boolean) => {
  const end = days.findIndex((day) => !holds(day))
  return end < 0 ? days.length : end
}

/** What the facts are told from. */
function gather(state: State, units: Units) {
  const { at, now, recent, days } = state
  const date = dateOf(at)
  const dateBefore = (n: number) => new Date(Date.parse(date) - n * DAY).toISOString().slice(0, 10)
  // The days before today, newest first, as far back as there's one for every
  // date. The oldest may have been cut short, so it isn't compared with.
  const past: Day[] = []
  for (let n = 1; days[dateBefore(n)]; n++) past.push(days[dateBefore(n)])
  past.pop()
  /** The temperature or pressure some time ago, if the station was up then. */
  const ago = (time: number, field: 1 | 2, slack = 15 * MINUTE) => {
    const near = recent.filter((r) => r[field] !== null && Math.abs(r[0] - (at - time)) <= slack)
    return near.length ? near.reduce((a, b) => (Math.abs(b[0] - (at - time)) < Math.abs(a[0] - (at - time)) ? b : a))[field] : undefined
  }
  const midnight = midnightOf(at)
  const rain = now.dailyrainin ?? 0
  const dayOfYear = (Date.parse(date) - Date.parse(`${date.slice(0, 4)}-01-01`)) / DAY
  return {
    units, at, now, days, past, ago, midnight, rain,
    temp: now.tempf as number,
    today: days[date],
    dateBefore,
    minute: minuteOf(at),
    raining: falling(now.hourlyrainin, now.humidity, at - Date.parse(now.lastRain ?? '')) > 0,
    windy: (now.windspeedmph ?? 0) >= 15 || (now.windgustmph ?? 0) >= 25,
    sun: sunTimes(midnight),
    dayOfMonth: Number(date.slice(8)),
    /** Whether every day this year so far passes, once there's enough of the year for that to mean something. */
    allYear: (holds: (day: Day) => boolean) => {
      const earlier = Object.entries(days).filter(([d]) => d.slice(0, 4) === date.slice(0, 4) && d !== date)
      return dayOfYear >= 60 && past.length >= dayOfYear - 1 && earlier.every(([, day]) => holds(day))
    },
    dayOfYear,
  }
}
type Known = ReturnType<typeof gather>
type Tell = (k: Known) => Fact | false | undefined

/** How remarkable it is to beat this many days. */
const rare = (days: number) => Math.min(30, 9 * Math.log2(days / 5))

export const FACTS: Record<string, Tell> = {
  // Temperature
  warmest: ({ today, past, minute, allYear }) => {
    if (minute < 720) return
    const holds = ([, hi]: Day) => hi < today[1] - 0.5
    const n = streak(past, holds)
    if (allYear(holds)) return { score: 88, text: 'the warmest *this year*', aside: true }
    return n >= 5 && { score: 46 + rare(n), text: `the warmest in *${span(n)}*`, aside: true }
  },
  coldest: ({ today, past, minute, allYear }) => {
    if (minute >= 720) return
    const holds = ([lo]: Day) => lo > today[0] + 0.5
    const n = streak(past, holds)
    if (allYear(holds)) return { score: 88, text: 'the coldest *this year*', aside: true }
    return n >= 5 && { score: 46 + rare(n), text: `the coldest in *${span(n)}*`, aside: true }
  },
  freezing: ({ today, minute }) => minute < 720 && today[0] <= 31 && { score: 78, text: '*below freezing*', aside: true },
  hotStreak: ({ today, past, units }) => {
    const n = today[1] >= 90 ? 1 + streak(past, ([, hi]) => hi >= 90) : 0
    return n > 1 && { score: 72, text: `it's the *${ORDINALS[n] ?? `${n}th`}* day in a row of *${degrees(90, units)}* or more` }
  },
  swing: ({ today, minute, units }) =>
    minute >= 720 && today[1] - today[0] >= 28 && { score: 44, text: `*${gap(today[1] - today[0], units)}* above the low`, aside: true },
  yesterday: ({ temp, ago, units }) => {
    const then = ago(DAY, 1)
    if (typeof then !== 'number') return
    const by = temp - then
    if (Math.abs(by) >= 8) return { score: 42 + Math.min(20, (Math.abs(by) - 8) * 2), text: `it's *${gap(by, units)}* ${by > 0 ? 'warmer' : 'colder'} than this time yesterday` }
    return Math.abs(by) < 0.5 && { score: EVERYDAY, text: 'it was *just the same* this time yesterday' }
  },
  lastHour: ({ temp, ago, units }) => {
    const then = ago(HOUR, 1)
    if (typeof then !== 'number' || Math.abs(temp - then) < 5) return
    return { score: 64, text: `it's ${temp > then ? 'warmed up' : 'dropped'} *${gap(temp - then, units)}* in the last hour` }
  },
  sinceSunset: ({ temp, at, sun, ago, units }) => {
    const then = at > sun.set + HOUR ? ago(at - sun.set, 1) : undefined
    return typeof then === 'number' && then - temp >= 8 && { score: 43, text: `it's dropped *${gap(then - temp, units)}* since sunset` }
  },
  sinceSunrise: ({ temp, at, sun, ago, minute, units }) => {
    const then = at > sun.rise + HOUR && minute < 720 ? ago(at - sun.rise, 1) : undefined
    return typeof then === 'number' && temp - then >= 10 && { score: 41, text: `it's warmed up *${gap(temp - then, units)}* since sunrise` }
  },
  lastYear: ({ days, at, minute, units }) => {
    const date = dateOf(at)
    const then = days[`${Number(date.slice(0, 4)) - 1}${date.slice(4)}`]
    return then && minute >= 720 && { score: EVERYDAY, text: `the high was *${degrees(then[1], units)}* a year ago today` }
  },
  average: ({ today, past, minute, units }) => {
    const month = past.slice(0, 30)
    if (minute < 720 || month.length < 14) return
    const by = today[1] - month.reduce((sum, [, hi]) => sum + hi, 0) / month.length
    return Math.abs(by) >= 4 && { score: EVERYDAY, text: `*${gap(by, units)}* ${by > 0 ? 'above' : 'below'} the recent average`, aside: true }
  },
  week: ({ today, past, units }) => {
    const week = [today, ...past.slice(0, 6)]
    if (week.length < 7) return
    const [lo, hi] = [Math.min(...week.map((day) => day[0])), Math.max(...week.map((day) => day[1]))]
    return { score: EVERYDAY, text: `it's been between *${degrees(lo, units)}* and *${degrees(hi, units)}* all week` }
  },
  record: ({ days, today, past, at, units }) => {
    const year = dateOf(at).slice(0, 4)
    const [date, day] = Object.entries(days).filter(([d]) => d.startsWith(year)).reduce((a, b) => (b[1][1] > a[1][1] ? b : a))
    return past.length >= 60 && day !== today && { score: EVERYDAY, text: `the warmest day this year was *${degrees(day[1], units)}*, on *${monthDay.format(Date.parse(date))}*` }
  },

  // Rain
  rain: ({ rain, past, raining, units }) => {
    if (!wet(rain)) return
    const fell = `*${depth(rain, units)}* of rain ${raining ? (units === 'f' ? 'have fallen so far' : 'has fallen so far') : 'fell'}`
    const dry = streak(past, (day) => !wet(day[2]))
    if (dry >= 5) return { score: 84, text: `${fell}, the first in *${span(dry)}*` }
    const less = streak(past, (day) => day[2] < rain)
    if (rain >= 0.25 && less >= 14) return { score: 80, text: `${fell}, the most in *${span(less)}*` }
    const days = 1 + streak(past, (day) => wet(day[2]))
    if (days >= 3 && rain < 0.5) return { score: 66, text: `it's the *${ORDINALS[days] ?? `${days}th`}* day of rain in a row` }
    return { score: 60, text: fell }
  },
  downpour: ({ now, units }) =>
    (now.hourlyrainin ?? 0) >= 0.3 && { score: 82, text: `it's coming down at *${depth(now.hourlyrainin as number, units)}* an hour` },
  rainThisMonth: ({ past, rain, dayOfMonth, units }) => {
    if (dayOfMonth < 8 || past.length < dayOfMonth - 1) return
    const total = past.slice(0, dayOfMonth - 1).reduce((sum, day) => sum + day[2], rain)
    return total >= 1 && { score: EVERYDAY, text: `*${depth(total, units)}* of rain ${units === 'f' ? 'have' : 'has'} fallen this month` }
  },
  dry: ({ now, at }) => {
    const days = now.lastRain ? Math.round((Date.parse(dateOf(at)) - Date.parse(dateOf(Date.parse(now.lastRain)))) / DAY) : Number.NaN
    if (days === 1) return { score: EVERYDAY, text: 'it last rained *yesterday*' }
    // Two dry days are hardly news, and every week of them is.
    return days > 1 && { score: days < 4 ? 1 : days >= 14 && days % 7 === 0 ? 41 : EVERYDAY, text: `it hasn't rained in *${span(days)}*` }
  },

  // Wind
  gust: ({ today, past, windy, units }) => {
    const gust = today[3]
    const strongest = `the strongest gust was *${pace(gust, units)} ${PACE[units]}*`
    const less = streak(past, (day) => day[3] < gust)
    if (gust >= 20 && less >= 7) return { score: 74, text: `the wind gusted to *${pace(gust, units)} ${PACE[units]}*, the strongest in *${span(less)}*` }
    return (windy || gust >= 25) && { score: windy ? 58 : 45, text: strongest }
  },
  calm: ({ today, minute, now, units }) =>
    typeof now.windgustmph === 'number' && minute >= 900 && today[3] <= 7 && { score: EVERYDAY, text: `no gust has topped *${pace(Math.ceil(today[3]), units)} ${PACE[units]}* all day` },

  // Air
  pressure: ({ now, ago }) => {
    const then = ago(3 * HOUR, 2)
    if (typeof then !== 'number' || typeof now.baromrelin !== 'number') return
    const by = now.baromrelin - then
    return Math.abs(by) >= 0.09 && { score: by < 0 ? 59 : 40, text: `the pressure is *${by < 0 ? 'falling' : 'rising'} fast*` }
  },
  dryAir: ({ now }) => typeof now.humidity === 'number' && now.humidity <= 20 && { score: 48, text: `the air is *very dry*, at ${Math.round(now.humidity)}% humidity` },
  dampAir: ({ now, raining }) => !raining && (now.humidity ?? 0) >= 97 && { score: 40, text: 'the air is holding *all the water it can*' },

  // Sky
  turn: ({ midnight }) => {
    const turn = turnOf(midnight)
    return turn ? { score: 90, text: `it's the *${turn}*` } : undefined
  },
  moon: ({ midnight, minute }) => {
    const [before, tonight, after] = [-1, 0, 1].map((n) => moonAt(midnight + n * DAY + 21 * HOUR).lit)
    if (minute >= 900 && tonight > 0.97 && tonight >= before && tonight > after) return { score: 62, text: 'the moon is *full* tonight' }
    return minute >= 900 && tonight < 0.03 && tonight <= before && tonight < after && { score: 41, text: "there's *no moon* tonight" }
  },
  meteors: ({ at, minute }) => {
    const shower = { '01-03': 'Quadrantid', '04-22': 'Lyrid', '08-12': 'Perseid', '12-13': 'Geminid' }[dateOf(at).slice(5)]
    return shower && minute >= 720 ? { score: 63, text: `the *${shower} meteors* peak around tonight` } : undefined
  },
  nextFull: ({ midnight }) => {
    const lit = (n: number) => moonAt(midnight + n * DAY + 21 * HOUR).lit
    for (let n = 2; n <= 10; n++) {
      if (lit(n) > 0.97 && lit(n) >= lit(n - 1) && lit(n) > lit(n + 1)) return { score: EVERYDAY, text: `the next *full moon* is in *${span(n)}*` }
    }
    return
  },
  nextTurn: ({ midnight }) => {
    for (let n = 2; n <= 30; n++) {
      const turn = turnOf(midnight + n * DAY)
      if (turn) return { score: EVERYDAY, text: `the *${turn}* is *${count(n, 'day')}* away` }
    }
    return
  },
  laterSunset: ({ at, sun, midnight, dayOfYear }) => {
    const hour = Math.floor(minuteOf(sun.set) / 60)
    if (at > sun.set || dayOfYear > 170 || hour < 18 || minuteOf(sunTimes(midnightOf(midnight - 12 * HOUR)).set) >= hour * 60) return
    return { score: 61, text: `the sun sets after *${hour - 12} pm* for the first time this year` }
  },
  daylight: ({ midnight, sun }) => {
    const week = sunTimes(midnight - 7 * DAY)
    const by = Math.round((sun.set - sun.rise - (week.set - week.rise)) / MINUTE)
    return Math.abs(by) >= 3 && { score: EVERYDAY, text: `the day is *${Math.abs(by)} minutes* ${by > 0 ? 'longer' : 'shorter'} than a week ago` }
  },
  hours: ({ at, sun }) => {
    const minutes = Math.round((sun.set - sun.rise) / MINUTE)
    return { score: EVERYDAY, text: `the sun ${at > sun.set ? 'was' : 'is'} up for *${Math.floor(minutes / 60)} hours and ${minutes % 60} minutes*` }
  },
  sunSoon: ({ at, sun }) => {
    const [name, next] = at < sun.rise ? ['sunrise', sun.rise] : ['sunset', sun.set]
    const minutes = Math.round((next - at) / (5 * MINUTE)) * 5
    return minutes >= 10 && minutes <= 45 && { score: 42, text: `${name} is in *${minutes} minutes*` }
  },
}

/** Every fact that's true now, the one to tell first. */
export function factsNow(state: State, units: Units) {
  const known = gather(state, units)
  const facts = Object.entries(FACTS).flatMap(([name, tell]) => {
    const fact = tell(known)
    return fact ? [{ name, ...fact }] : []
  })
  const everyday = facts.filter(({ score }) => score === EVERYDAY)
  const turn = everyday[(Date.parse(dateOf(state.at)) / DAY) % everyday.length]
  return facts.sort((a, b) => b.score - a.score || Number(b === turn) - Number(a === turn))
}

/** "It got up to *58°* today, and it hasn't rained in *six days*." */
export function soFar(state: State, units: Units) {
  const [lo, hi] = state.days[dateOf(state.at)]
  // Before noon the day's high is still to come.
  const morning = minuteOf(state.at) < 720
  const extreme = degrees(morning ? lo : hi, units)
  const there = extreme === degrees(state.now.tempf as number, units)
  const start = there
    ? `That's the ${morning ? 'low' : 'high'} so far today`
    : morning
      ? `It got down to *${extreme}* overnight`
      : `It got up to *${extreme}* today`
  const fact = factsNow(state, units)[0] as Fact | undefined
  if (!fact) return `${start}.`
  return `${start},${fact.aside && !there ? '' : ' and'} ${fact.text}.`
}
