// Dates and times at the station.
const ZONE = 'America/Los_Angeles'
const dateIn = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE })
const clockIn = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' })
const clock = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', month: 'long', day: 'numeric' })

/** A moment's date: 2027-01-31. */
export const dateOf = (at: number) => dateIn.format(at)
/** Minutes since midnight. */
export const minuteOf = (at: number) => {
  const [hours, minutes] = clockIn.format(at).split(':').map(Number)
  return hours * 60 + minutes
}
/** The midnight before a moment. */
export const midnightOf = (at: number) => Math.floor(at / 60_000) * 60_000 - minuteOf(at) * 60_000
/** "4:40 pm". */
export const timeText = (at: number) => clock.format(at).replace(/\s?([AP])M$/, (_, x: string) => ` ${x.toLowerCase()}m`)
/** "Sunday, January 10". */
export const dayText = (at: number) => weekday.format(at)
