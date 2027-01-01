// Fahrenheit or Celsius: what someone chose on /weather, or else what their
// country uses. Inches and miles go with Fahrenheit, and millimeters and
// kilometers with Celsius. Everything is measured in Fahrenheit and converted
// where it's shown.
export type Units = 'f' | 'c'

// The United States and its territories, and the few others that use Fahrenheit.
const FAHRENHEIT = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'BS', 'BZ', 'KY', 'PW', 'FM', 'MH', 'LR']

export const chosenUnits = (cookies: string | null) => /(?:^|;\s*)units=([fc])\b/.exec(cookies ?? '')?.[1] as Units | undefined

/** A cookie rather than local storage, so the page comes from the server already in the right units. */
export function chooseUnits(units: Units) {
  document.cookie = `units=${units}; path=/; max-age=31536000; samesite=lax`
}

export function unitsFor(request: Request): Units {
  const country = request.headers.get('cf-ipcountry') ?? (request as { cf?: { country?: string } }).cf?.country
  return chosenUnits(request.headers.get('cookie')) ?? (!country || country === 'XX' || FAHRENHEIT.includes(country) ? 'f' : 'c')
}

/** A temperature in Fahrenheit, as "58°" in either. */
export const degrees = (temp: number, units: Units) => `${Math.round(units === 'c' ? (temp - 32) / 1.8 : temp)}°`

/** Rain, which is measured in inches: "0.24 inches" or "6 mm". */
export const depth = (rain: number, units: Units, inches = 'inches') =>
  units === 'f' ? `${rain.toFixed(2)} ${inches}` : `${rain * 25.4 < 1 ? (rain * 25.4).toFixed(1) : Math.round(rain * 25.4)}\u00a0mm`
/** Wind, which is measured in miles an hour. */
export const pace = (mph: number, units: Units) => Math.round(units === 'f' ? mph : mph * 1.609)
export const PACE = { f: 'mph', c: 'km/h' }
