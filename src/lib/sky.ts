// Where the sun, the moon and the stars are over the Bay Area, for the sky
// behind /weather. Worked out from the time alone, for a point in San
// Francisco, and good to about a degree (the moon) or better.

const RAD = Math.PI / 180
const DAY = 86_400_000
const LATITUDE = 37.77 * RAD
const LONGITUDE = -122.42
const TILT = 23.439 * RAD
/** The sun's middle when its top edge is on the horizon, as the air bends it. */
export const SUNSET = -0.833

/** Degrees up from the horizon, and around it from north through east. */
export interface Place {
  height: number
  around: number
}

/** Days since noon on January 1, 2000, which the formulas count from. */
const daysOf = (at: number) => (at - Date.UTC(2000, 0, 1, 12)) / DAY

/** A right ascension and declination, in degrees, as a place in the sky. */
export function placeOf(ra: number, dec: number, at: number): Place {
  const hour = (280.46062 + 360.98564737 * daysOf(at) + LONGITUDE - ra) * RAD
  const d = dec * RAD
  const height = Math.asin(Math.sin(LATITUDE) * Math.sin(d) + Math.cos(LATITUDE) * Math.cos(d) * Math.cos(hour))
  const around = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(LATITUDE) - Math.tan(d) * Math.cos(LATITUDE))
  return { height: height / RAD, around: (around / RAD + 180 + 360) % 360 }
}

/** A point on the ecliptic, in radians, as a place in the sky. */
function fromEcliptic(longitude: number, latitude: number, at: number) {
  const ra = Math.atan2(Math.sin(longitude) * Math.cos(TILT) - Math.tan(latitude) * Math.sin(TILT), Math.cos(longitude))
  const dec = Math.asin(Math.sin(latitude) * Math.cos(TILT) + Math.cos(latitude) * Math.sin(TILT) * Math.sin(longitude))
  return placeOf(ra / RAD, dec / RAD, at)
}

function sunLongitude(at: number) {
  const days = daysOf(at)
  const anomaly = (357.529 + 0.98560028 * days) * RAD
  return (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD
}

export const sunAt = (at: number) => fromEcliptic(sunLongitude(at), 0, at)

/** The moon, how much of it is lit (0 to 1), and whether that's growing. */
export function moonAt(at: number): Place & { lit: number; waxing: boolean; north: Place } {
  const days = daysOf(at)
  const longitude = (218.316 + 13.176396 * days + 6.289 * Math.sin((134.963 + 13.064993 * days) * RAD)) * RAD
  const latitude = 5.128 * Math.sin((93.272 + 13.22935 * days) * RAD) * RAD
  const ahead = longitude - sunLongitude(at)
  return {
    ...fromEcliptic(longitude, latitude, at),
    lit: (1 - Math.cos(ahead) * Math.cos(latitude)) / 2,
    waxing: Math.sin(ahead) > 0,
    // A point just off its north pole, to turn its face the right way.
    north: fromEcliptic(longitude, latitude + RAD, at),
  }
}

/** "Waxing crescent, 32% lit". */
export function moonText(at: number) {
  const { lit, waxing } = moonAt(at)
  const way = waxing ? 'Waxing' : 'Waning'
  const phase =
    lit < 0.02 ? 'New' : lit > 0.98 ? 'Full' : Math.abs(lit - 0.5) < 0.06 ? (waxing ? 'First quarter' : 'Last quarter') : `${way} ${lit < 0.5 ? 'crescent' : 'gibbous'}`
  return `${phase}, ${Math.round(lit * 100)}% lit`
}

/** When the sun rises and sets in the 24 hours from a midnight. */
export function sunTimes(midnight: number) {
  const step = 300_000
  let rise = midnight
  let set = midnight
  let before = sunAt(midnight).height - SUNSET
  for (let at = midnight + step; at <= midnight + DAY; at += step) {
    const now = sunAt(at).height - SUNSET
    if (before < 0 !== now < 0) {
      const crossed = at - step * (now / (now - before))
      if (now > 0) rise = crossed
      else set = crossed
    }
    before = now
  }
  return { rise, set }
}

/**
 * Where a place in the sky lands on a flat picture looking south, in units of
 * the picture's scale: x to the right (west), y up from the horizon. The
 * projection (stereographic) keeps the constellations' shapes and the horizon
 * straight. Undefined for what's behind you.
 */
export function project({ height, around }: Place) {
  const up = height * RAD
  const across = (around - 180) * RAD
  const facing = Math.cos(up) * Math.cos(across)
  if (facing < -0.6) return undefined
  const k = 2 / (1 + facing)
  return { x: k * Math.cos(up) * Math.sin(across), y: k * Math.sin(up) }
}

const TURNS = ['first day of spring', 'longest day of the year', 'first day of fall', 'shortest day of the year']
/** What the day from a midnight is, if it has an equinox or a solstice in it. */
export function turnOf(midnight: number) {
  const quarter = (at: number) => (((Math.floor(sunLongitude(at) / (90 * RAD)) % 4) + 4) % 4)
  const after = quarter(midnight + DAY)
  return quarter(midnight) === after ? undefined : TURNS[after]
}
