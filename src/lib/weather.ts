// The weather at Colin's place, from his Ambient Weather station. The Worker's
// cron (src/worker.ts) asks Ambient for the latest reading every five minutes
// and keeps it in KV, so visitors never call Ambient and the keys stay here.
// /weather and the footer (through /api/weather) are drawn from what's kept.
//
// What Ambient sends about a station includes its address, coordinates, MAC
// address and indoor readings. Only the outdoor readings in State are kept, and
// the site never says more than "the Bay Area".
//
// Ambient's API: https://github.com/ambient-weather/api-docs
import type { CardWeather } from './card.ts'
import { dateOf, dayText, midnightOf, minuteOf, timeText } from './clock.ts'
import { soFar } from './facts.ts'
import type { FooterScene } from './footer-weather.ts'
import { pressureChange, rainToday, TRACE, wet, withDrizzle } from './measures.ts'
import { glyphOf, lightOf, liveWord } from './sentence.ts'
import { moonText, sunAt, SUNSET, sunTimes } from './sky.ts'
import type { Store } from './store.ts'
import { degrees, depth, PACE, pace, type Units } from './units.ts'

const API = 'https://rt.ambientweather.net/v1/devices'
const KEY = 'weather'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** With nothing newer than this, the station counts as offline. */
const STALE = 30 * MINUTE

/** A reading as Ambient sends it. Any field can be missing. */
export interface Reading {
  dateutc: number
  tempf?: number
  windspeedmph?: number
  windgustmph?: number
  winddir?: number
  maxdailygust?: number
  hourlyrainin?: number
  dailyrainin?: number
  lastRain?: string
  baromrelin?: number
  humidity?: number
  solarradiation?: number
}

/** A day's low, high, inches of rain and strongest gust. */
export type Day = [lo: number, hi: number, rain: number, gust: number]

/** A reading from the last day, as a list to keep it small. Rain is in inches an hour, and sun in watts per square meter. */
export type Recent = [
  at: number,
  temp: number,
  pressure: number | null,
  wind: number | null,
  gust: number | null,
  dir: number | null,
  rain: number | null,
  humidity: number | null,
  sun: number | null,
]

/** What the cron keeps in KV. */
export interface State {
  /** When the station took its latest reading. */
  at: number
  now: Reading
  /** The last day of readings, oldest first. */
  recent: Recent[]
  /** Every day so far, by date (2027-01-31). */
  days: Record<string, Day>
  /** Spans of history still to fetch, each from its end back, a page each time the cron runs. The last is fetched first. */
  gaps?: { from: number; to: number }[]
}

export interface WeatherEnv {
  WEATHER?: Store
  /** Both from https://ambientweather.net/account, set as Worker secrets. */
  AMBIENT_API_KEY?: string
  AMBIENT_APPLICATION_KEY?: string
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// Keeping it ----------------------------------------------------------------

/** Adds readings, in any order, to what's kept. */
export function merge(state: State | null, readings: Reading[]): State | null {
  const good = readings.filter((r) => isNumber(r.dateutc) && isNumber(r.tempf))
  if (!good.length) return state
  const newest = good.reduce((a, b) => (b.dateutc > a.dateutc ? b : a))
  const latest = state && state.at >= newest.dateutc ? state.now : pick(newest)
  const at = latest.dateutc

  const days = { ...state?.days }
  const recent = new Map(state?.recent.map((r) => [r[0], r]))
  for (const r of good) {
    const temp = r.tempf as number
    recent.set(r.dateutc, [
      r.dateutc,
      temp,
      r.baromrelin ?? null,
      r.windspeedmph ?? null,
      r.windgustmph ?? null,
      r.winddir ?? null,
      r.hourlyrainin ?? null,
      r.humidity ?? null,
      r.solarradiation ?? null,
    ])
    // The station starts its daily totals over at midnight by its own clock,
    // so the first few minutes of a day can still carry yesterday's.
    const settled = minuteOf(r.dateutc) >= 10
    const date = dateOf(r.dateutc)
    const [lo, hi, rain, gust] = days[date] ?? [temp, temp, 0, 0]
    days[date] = [
      Math.min(lo, temp),
      Math.max(hi, temp),
      Math.max(rain, (settled && r.dailyrainin) || 0),
      Math.max(gust, r.windgustmph ?? 0, (settled && r.maxdailygust) || 0),
    ]
  }
  return {
    at,
    now: latest,
    recent: [...recent.values()].filter((r) => r[0] > at - DAY - HOUR).sort((a, b) => a[0] - b[0]),
    days,
    gaps: state?.gaps,
  }
}

/** Only these fields are kept; the rest say more than the site should. */
const KEPT = [
  'dateutc',
  'tempf',
  'windspeedmph',
  'windgustmph',
  'winddir',
  'hourlyrainin',
  'dailyrainin',
  'lastRain',
  'baromrelin',
  'humidity',
  'solarradiation',
] as const
const pick = (reading: Reading) => Object.fromEntries(KEPT.map((field) => [field, reading[field]])) as unknown as Reading

/**
 * Keeps the station's latest reading. The first time, and after an outage, it
 * also fills in what was missed from Ambient's history, back to the start of
 * the year at most: a page (a day, at five-minute steps) per run.
 */
export async function updateWeather(env: WeatherEnv) {
  const { WEATHER: store, AMBIENT_API_KEY: apiKey, AMBIENT_APPLICATION_KEY: applicationKey } = env
  if (!store || !apiKey || !applicationKey) return
  const ask = async (path: string, params: Record<string, string> = {}) => {
    const res = await fetch(`${API}${path}?${new URLSearchParams({ apiKey, applicationKey, ...params })}`)
    // The address has the keys in it, so it stays out of the message.
    if (!res.ok) throw new Error(`Ambient Weather answered ${res.status}`)
    return res.json()
  }

  const state = (await store.get(KEY, 'json')) as State | null
  const stations = (await ask('')) as { macAddress: string; lastData?: Reading }[]
  const station = stations.find((s) => isNumber(s.lastData?.tempf) && isNumber(s.lastData?.dateutc))
  const latest = station?.lastData
  if (!station || !latest) return

  const since = state?.at ?? Date.parse(`${dateOf(latest.dateutc).slice(0, 4)}-01-01T08:00:00Z`)
  const gaps = [...(state?.gaps ?? [])]
  if (latest.dateutc - since > 15 * MINUTE) gaps.push({ from: since, to: latest.dateutc })
  const gap = gaps.at(-1)
  if (!gap && latest.dateutc <= since) return

  let next = merge(state, [latest])
  let failure: unknown
  if (gap) {
    // Ambient takes one request a second from each key.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    try {
      const page = (await ask(`/${station.macAddress}`, { limit: '288', endDate: String(gap.to) })) as Reading[]
      next = merge(next, page)
      // A page looks back a day. With nothing in it the station was off then,
      // and there can still be more before that.
      const oldest = Math.min(...page.map((r) => r.dateutc))
      gaps.pop()
      const to = oldest < gap.to ? oldest : gap.to - DAY
      if (to > gap.from) gaps.push({ from: gap.from, to })
    } catch (error) {
      // Keep the latest reading, and ask for the same page next time.
      failure = error
    }
  }
  await store.put(KEY, JSON.stringify({ ...next, gaps }))
  if (failure) throw failure
}

export const readWeather = async ({ WEATHER }: WeatherEnv) => ((await WEATHER?.get(KEY, 'json')) ?? null) as State | null

/** For `npm run dev`, which has no cron: fetches the weather, if it's five minutes old and .dev.vars has the keys. */
export async function refreshWeather(env: WeatherEnv) {
  const state = await readWeather(env)
  if (state && Date.now() - state.at < 5 * MINUTE) return
  await updateWeather(env).catch((error: unknown) => console.error(error))
}

// Saying it -----------------------------------------------------------------

/** How many steps the last 24 hours are drawn in: one every 15 minutes. */
const STEPS = 96
const STEP = DAY / STEPS

/** The weather at one step of the last 24 hours, for replaying it. */
export interface Step {
  temp: number
  wind: number
  gust: number
  dir: number
  /** Inches an hour. */
  rain: number
  humidity: number | null
  sun: number | null
  /** "and raining". */
  word: string
}

/** The weather every 15 minutes for the 24 hours up to the latest reading; null where the station was silent. */
function lastDay(state: State) {
  const { at } = state
  const recent = withDrizzle(state)
  let next = 0
  return Array.from({ length: STEPS + 1 }, (_, i): Step | null => {
    const time = at - (STEPS - i) * STEP
    while (next < recent.length && recent[next][0] < time) next++
    const b = recent[next]
    const a = b?.[0] === time ? b : recent[next - 1]
    // Stations can report as rarely as every 30 minutes.
    if (!a || !b || b[0] - a[0] > 45 * MINUTE) return null
    const temp = a === b ? b[1] : a[1] + ((b[1] - a[1]) * (time - a[0])) / (b[0] - a[0])
    const [, , , wind, gust, dir, rain, humidity, sun] = b
    return {
      temp: Number(temp.toFixed(1)),
      wind: wind ?? 0,
      gust: gust ?? wind ?? 0,
      dir: dir ?? 270,
      rain: rain ?? 0,
      humidity,
      sun,
      word: remark(b),
    }
  })
}

/** The weather in a word, whichever says the most. Only what the station measures: at night it can't tell whether the sky is clear. */
function remark([at, temp, , wind, gust, , rain, humidity, sun]: Recent) {
  const most = Math.max(wind ?? 0, (gust ?? 0) * 0.6)
  if (rain) return rain <= TRACE ? 'and drizzling' : 'and raining'
  if (most >= 15) return 'and windy'
  const sky = lightOf(at, sun)
  if (sky) return `and ${sky}`
  if (most >= 8) return 'and breezy'
  if ((humidity ?? 0) >= 93) return 'and damp'
  if (wind !== null && wind < 1 && (gust ?? 0) < 3) return 'and still'
  return `and ${temp < 45 ? 'cold' : temp < 55 ? 'chilly' : temp < 65 ? 'cool' : temp < 75 ? 'mild' : temp < 86 ? 'warm' : 'hot'}`
}

/**
 * A curve through temperatures, in a box. It breaks where the station was
 * silent. A day that barely changes stays flat rather than filling the height.
 */
export function curve(temps: (number | null)[], box: { left: number; right: number; top: number; bottom: number }) {
  const known = temps.filter(isNumber)
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  const room = Math.max(hi - lo, 6)
  const middle = (lo + hi) / 2
  const x = (i: number) => box.left + (i / (temps.length - 1)) * (box.right - box.left)
  const y = (temp: number) => (box.top + box.bottom) / 2 - ((temp - middle) / room) * (box.bottom - box.top)
  const d = temps
    .map((temp, i) => (temp === null ? '' : `${isNumber(temps[i - 1]) ? 'L' : 'M'}${x(i).toFixed(1)} ${y(temp).toFixed(1)}`))
    .join('')
  return { d, x, y }
}

/** The nights in the 24 hours up to a moment, as fractions of them. */
export function nights(end: number) {
  const spans: [from: number, to: number][] = []
  const parts = 288
  for (let i = 0; i < parts; i++) {
    if (sunAt(end - DAY + ((i + 0.5) / parts) * DAY).height > SUNSET) continue
    const last = spans.at(-1)
    if (last && last[1] === i / parts) last[1] = (i + 1) / parts
    else spans.push([i / parts, (i + 1) / parts])
  }
  return spans
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

function windText(now: Reading, units: Units) {
  if (!isNumber(now.windspeedmph)) return undefined
  const wind = pace(now.windspeedmph, units)
  const gust = pace(now.windgustmph ?? 0, units)
  const gusts = (now.windgustmph ?? 0) >= now.windspeedmph + 5 ? `gusting to ${gust}${wind ? '' : ` ${PACE[units]}`}` : ''
  if (!wind) return gusts ? `Calm, ${gusts}` : 'Calm'
  const from = isNumber(now.winddir) ? ` from the ${COMPASS[Math.round(now.winddir / 45) % 8]}` : ''
  return `${wind} ${PACE[units]}${from}${gusts && `, ${gusts}`}`
}

function pressureText(state: State, units: Units) {
  const pressure = state.now.baromrelin
  if (!isNumber(pressure)) return undefined
  const change = pressureChange(state)
  const trend = change === undefined ? '' : Math.abs(change) < 0.04 ? 'steady' : change > 0 ? 'rising' : 'falling'
  // Until a station is set to sea level it gives the pressure where it stands,
  // which is wrong as weather and says how high up it is. Sea level in the Bay
  // Area doesn't get this low, so then there's only the trend to tell.
  if (pressure < 29.2) return trend ? trend[0].toUpperCase() + trend.slice(1) : undefined
  const amount = units === 'f' ? `${pressure.toFixed(2)} in` : `${Math.round(pressure * 33.8639)} hPa`
  return `${amount}${trend && `, ${trend}`}`
}

/** "It's 51° and still at my place in the Bay Area. It got up to 58° today, and it hasn't rained in six days." Live parts are marked (sentence.ts). */
function summaryText(state: State, word: string, units: Units, now: number) {
  return `It's *${degrees(state.now.tempf as number, units)}*${liveWord(word)} at my place in the Bay Area. ${soFar(state, units, now)}`
}

const isOnline = (state: State, now: number) => now - state.at < STALE

/** What the footer shows, or null to show nothing. */
export function footerWeather(state: State | null, now: number) {
  if (!state || !isOnline(state, now)) return null
  const word = remark(withDrizzle(state).at(-1) as Recent)
  const scene: FooterScene = word === 'and damp' ? 'mist' : (glyphOf(word, state.at, state.now.solarradiation) ?? 'air')
  return { temp: state.now.tempf as number, word, scene }
}

/** What was kept as it stood at a reading, by its minute, or null if that's no longer kept. */
export function asOf(state: State, minute: number): State | null {
  const isThen = (at: number) => Math.round(at / MINUTE) === minute
  if (isThen(state.at)) return state
  const end = state.recent.findLastIndex(([at]) => isThen(at))
  if (end < 0) return null
  const [at, tempf, baromrelin, windspeedmph, windgustmph, winddir, hourlyrainin, humidity, solarradiation] = state.recent[end].map((value) => value ?? undefined)
  const { lastRain } = state.now
  return {
    ...state,
    at: at as number,
    now: {
      dateutc: at as number,
      tempf, baromrelin, windspeedmph, windgustmph, winddir, hourlyrainin, humidity, solarradiation,
      lastRain: lastRain && Date.parse(lastRain) <= (at as number) ? lastRain : undefined,
    },
    recent: state.recent.slice(0, end + 1),
  }
}

/** What the share card is drawn from (card.ts), or null while the station is offline. */
export function cardWeather(state: State | null, now: number): CardWeather | null {
  if (!state || !isOnline(state, now)) return null
  const { tempf, windspeedmph, windgustmph, winddir, solarradiation } = state.now
  const steps = lastDay(state)
  const { word, rain } = steps.at(-1) as Step
  return {
    at: state.at,
    temp: tempf as number,
    word,
    rain,
    wind: windspeedmph ?? 0,
    gust: windgustmph ?? 0,
    dir: winddir ?? 270,
    sun: solarradiation ?? null,
    temps: steps.map((step) => step && step.temp),
  }
}

/** What /weather shows. */
export function pageWeather(state: State | null, now: number, units: Units = 'f') {
  const year = dateOf(now).slice(0, 4)
  const first = Date.parse(`${year}-01-01`)
  const days = Object.entries(state?.days ?? {})
    .filter(([date]) => date.startsWith(year))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, [lo, hi, rain]]) => ({ n: (Date.parse(date) - first) / DAY, lo: Number(lo.toFixed(1)), hi: Number(hi.toFixed(1)), wet: wet(rain) }))
  const length = (Date.parse(`${Number(year) + 1}-01-01`) - first) / DAY
  const shared = { year, days, length }

  if (!state || !isOnline(state, now)) {
    const last = state ? ` It last checked in on ${dayText(state.at)}, at ${timeText(state.at)}.` : ''
    return { ...shared, summary: `The weather station at my place in the Bay Area isn't reporting right now.${last}`, glyph: undefined, today: null }
  }
  const rain = rainToday(state)
  const steps = lastDay(state)
  const { word } = steps.at(-1) as Step
  const { rise, set } = sunTimes(midnightOf(state.at))
  return {
    ...shared,
    summary: summaryText(state, word, units, now),
    glyph: glyphOf(word, state.at, state.now.solarradiation),
    today: {
      start: state.at - DAY,
      steps,
      nights: nights(state.at),
      rows: [
        { name: 'Wind', value: windText(state.now, units) },
        { name: 'Rain today', value: isNumber(rain) ? (wet(rain) ? depth(rain, units, 'in') : 'None') : undefined },
        { name: 'Humidity', value: isNumber(state.now.humidity) ? `${Math.round(state.now.humidity)}%` : undefined },
        { name: 'Pressure', value: pressureText(state, units) },
        { name: 'Sun', value: `${timeText(rise)} to ${timeText(set)}` },
        { name: 'Moon', value: moonText(state.at) },
      ].filter((row): row is { name: string; value: string } => row.value !== undefined),
    },
  }
}
