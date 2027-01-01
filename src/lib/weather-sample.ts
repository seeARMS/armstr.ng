// Made-up weather, for `npm run dev` only, where there's no station to read.
import { sunAt } from './sky'
import type { State } from './weather'

const KINDS = {
  still: { lo: 41, hi: 58, wind: 0, gust: 0, rain: 0, pressure: 0, humidity: 62, sun: 1 },
  wind: { lo: 47, hi: 61, wind: 17, gust: 29, rain: 0, pressure: -0.02, humidity: 48, sun: 0.9 },
  rain: { lo: 46, hi: 52, wind: 7, gust: 11, rain: 0.62, pressure: -0.03, humidity: 93, sun: 0.15 },
  fog: { lo: 44, hi: 53, wind: 1, gust: 2, rain: 0, pressure: 0, humidity: 99, sun: 0.3 },
}
/** Each kind is for this minute, unless a time is part of its name: /weather?sample=rain-22 is rain at 10 pm. */
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** A kind of weather, and the moment it's for. */
export function sample(kind: string | null): { state: State; now: number } {
  const real = Date.now()
  const [name, hour] = (kind ?? '').split('-')
  const year = new Date(real).getUTCFullYear()
  const midnight = name === 'december' ? Date.UTC(year, 11, 19, 8) : Math.floor((real - 8 * HOUR) / DAY) * DAY + 8 * HOUR
  const now = hour ? midnight + Number(hour) * HOUR : name === 'december' ? midnight + 16.67 * HOUR : real
  const at = kind === 'offline' ? now - 9 * HOUR : now - 2 * 60_000
  const k = KINDS[name in KINDS ? (name as keyof typeof KINDS) : 'still']

  const recent: State['recent'] = []
  for (let t = at - DAY; t <= at; t += 300_000) {
    // Coldest around 6:40 am and warmest around 2:40 pm, Pacific Standard Time.
    const clock = (t / HOUR + 16) % 24
    const since = (clock - 6.67 + 24) % 24
    const warmth = since < 8 ? (1 - Math.cos((Math.PI * since) / 8)) / 2 : (1 - (since - 8) / 16) ** 1.7
    const noise = Math.sin(t / 9e5) * 0.2 + Math.sin(t / 2.3e6) * 0.3
    // Wind rises and falls, and rain comes in two bands.
    const swell = 0.75 + 0.35 * Math.sin(t / 4.1e6)
    const ago = (at - t) / HOUR
    const shower = ago < 5 || (ago > 9 && ago < 12) ? 0.5 + 0.5 * Math.sin(t / 2.2e6) ** 2 : 0
    recent.push([
      t,
      Number((k.lo + (k.hi - k.lo) * warmth + noise).toFixed(1)),
      30.14 + (k.pressure * (t - at)) / HOUR,
      k.wind * swell,
      k.gust * swell,
      265 + 20 * Math.sin(t / 5e6),
      k.rain * 0.35 * shower,
      k.humidity,
      Math.max(0, 1000 * Math.sin((sunAt(t).height * Math.PI) / 180)) * k.sun,
    ])
  }

  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const days: State['days'] = {}
  const first = Date.UTC(new Date(now).getUTCFullYear(), 0, 1)
  let rainy = false
  let drift = 0
  for (let day = 0; first + day * DAY + 8 * HOUR <= at; day++) {
    const summer = (1 - Math.cos((2 * Math.PI * (day - 18)) / 365)) / 2
    rainy = random() < (rainy ? 0.55 : 0.16) * (1 - Math.min(1, summer * 1.5))
    drift = drift * 0.75 + (random() - 0.5) * 7
    const lo = 41 + 16 * summer + drift * 0.45 + (rainy ? 3 : 0)
    days[new Date(first + day * DAY).toISOString().slice(0, 10)] = [lo, 58 + 23 * summer + drift - (rainy ? 4 : 0), rainy ? 0.4 : 0, 18]
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(at)
  days[today] = [k.lo, k.hi, k.rain, k.gust + 5]

  return {
    now,
    state: {
      at,
      recent,
      days,
      now: {
        dateutc: at,
        tempf: recent.at(-1)?.[1],
        windspeedmph: k.wind,
        windgustmph: k.gust,
        winddir: 265,
        hourlyrainin: k.rain / 4,
        dailyrainin: k.rain,
        humidity: k.humidity,
        solarradiation: recent.at(-1)?.[8] ?? 0,
        lastRain: new Date(at - 6 * DAY).toISOString(),
        baromrelin: 30.14,
      },
    },
  }
}
