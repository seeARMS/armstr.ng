import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { drawCard, filmCard, LETTERING } from './card.ts'
import { factsNow, soFar } from './facts.ts'
import { packStamps, unpackStamps, type Stamp } from './png.ts'
import { moonText, placeOf, sunTimes, turnOf } from './sky.ts'
import { sliced } from './ranges.ts'
import { glyphOf, plain, sentenceHtml } from './sentence.ts'
import { unitsFor } from './units.ts'
import { asOf, cardWeather, curve, footerWeather, merge, nights, pageWeather, updateWeather, type Day, type Reading, type State } from './weather.ts'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
// 4:40 pm on January 10, 2027 in the Bay Area.
const NOW = Date.parse('2027-01-11T00:40:00Z')

/** Readings every five minutes, back from a moment. */
const readings = (end: number, count: number, extra: Partial<Reading> = {}): Reading[] =>
  Array.from({ length: count }, (_, i) => ({ dateutc: end - i * 5 * MINUTE, tempf: 50 + (i % 9), dailyrainin: 0, ...extra }))

afterEach(() => mock.restoreAll())

test('keeps only outdoor readings', () => {
  const state = merge(null, [
    { dateutc: NOW, tempf: 51, tempinf: 70, macAddress: 'AA:BB', info: { coords: {} } } as Reading,
  ])
  assert.doesNotMatch(JSON.stringify(state), /70|AA:BB|coords|tempinf/)
})

test("yesterday's rain isn't counted again just after midnight", () => {
  const midnight = Date.parse('2027-01-10T08:00:00Z')
  const state = merge(null, [
    { dateutc: midnight - MINUTE, tempf: 50, dailyrainin: 0.5 },
    { dateutc: midnight + MINUTE, tempf: 50, dailyrainin: 0.5 },
    { dateutc: midnight + 20 * MINUTE, tempf: 49, dailyrainin: 0 },
  ])
  assert.equal(state?.days['2027-01-09'][2], 0.5)
  assert.deepEqual(state?.days['2027-01-10'].slice(0, 3), [49, 50, 0])
  // Nor said to have fallen today, while the station still says so.
  const early = merge(null, [
    { dateutc: midnight - MINUTE, tempf: 50, dailyrainin: 0.5 },
    { dateutc: midnight + MINUTE, tempf: 50, dailyrainin: 0.5 },
  ])
  const page = pageWeather(early, midnight + MINUTE)
  assert.doesNotMatch(page.summary, /rain/)
  assert.match(JSON.stringify(page.today?.rows), /"Rain today","value":"None"/)
})

test('goes offline after 30 minutes', () => {
  const state = merge(null, readings(NOW, 288))
  assert.equal(footerWeather(state, NOW + 29 * MINUTE)?.temp, 50)
  assert.equal(footerWeather(state, NOW + 31 * MINUTE), null)
  assert.equal(footerWeather(null, NOW), null)
  const page = pageWeather(state, NOW + DAY)
  assert.equal(page.today, null)
  assert.match(page.summary, /isn't reporting right now\. It last checked in on Sunday, January 10, at 4:40 pm\.$/)
  assert.equal(page.days.length, 2)
})

test('the line breaks where the station was silent', () => {
  const state = merge(null, [...readings(NOW, 100), ...readings(NOW - 14 * 60 * MINUTE, 100)])
  const temps = pageWeather(state, NOW).today?.steps.map((step) => step && step.temp) ?? []
  const line = curve(temps, { left: 0, right: 100, top: 0, bottom: 40 }).d
  assert.equal(line.match(/M/g)?.length, 2)
  assert.doesNotMatch(line, /NaN|Infinity/)
})

test('a single reading is enough', () => {
  const state = merge(null, readings(NOW, 1))
  assert.doesNotMatch(JSON.stringify(footerWeather(state, NOW)), /NaN|Infinity/)
  assert.ok(pageWeather(state, NOW).today)
})

test('says only what the station measured', () => {
  const say = (now: Partial<Reading>, at = NOW) =>
    plain(pageWeather(merge(null, [...readings(at - 5 * MINUTE, 200), { dateutc: at, tempf: 51, ...now }]), at).summary)
  assert.equal(
    say({ windspeedmph: 0, windgustmph: 0, dailyrainin: 0, lastRain: '2027-01-04T20:00:00Z' }),
    "It's 51° and still at my place in the Bay Area. It got up to 58° today, and sunset is in 30 minutes.",
  )
  assert.match(say({ lastRain: '2027-01-04T20:00:00Z' }, NOW + 120 * MINUTE), /^It's 51° and chilly at my place in the Bay Area\. It got up to 58° today, and [^*]+\.$/)
  assert.match(say({ hourlyrainin: 0.1, dailyrainin: 0.62 }), /and raining .* today, and 0\.62 inches of rain have fallen so far\.$/)
  assert.match(say({ windspeedmph: 17, windgustmph: 34 }), /and windy .* the strongest gust was 34 mph\.$/)
  assert.match(say({}, NOW - 8 * 60 * MINUTE), /^It's 51° and chilly at my place in the Bay Area\. It got down to 50° overnight, and the /)
})

/** A station with a run of ordinary days behind it, newest first. */
const history = (at: number, now: Partial<Reading>, today: Day, past: Day[], recent: [hours: number, temp: number][] = []): State => {
  const date = (n: number) => new Date(at - 8 * 60 * MINUTE - n * DAY).toISOString().slice(0, 10)
  return {
    at,
    now: { dateutc: at, tempf: 51, ...now },
    recent: recent.map(([hours, temp]) => [at - hours * 60 * MINUTE, temp, null, null, null, null, null, null, null]),
    days: Object.fromEntries([today, ...past].map((day, n) => [date(n), day])),
  }
}
const days = (count: number, day: Day = [45, 60, 0, 12]) => Array.from({ length: count }, () => day)

test('tells the most remarkable fact', () => {
  const tell = (...args: Parameters<typeof history>) => plain(soFar(history(...args), 'f'))
  const MORNING = NOW - 8 * 60 * MINUTE
  assert.equal(tell(NOW, {}, [45, 72, 0, 12], days(23)), 'It got up to 72° today, the warmest in three weeks.')
  assert.equal(tell(NOW, { tempf: 72 }, [45, 72, 0, 12], days(23)), "That's the high so far today, and the warmest in three weeks.")
  assert.equal(tell(MORNING, {}, [36, 52, 0, 12], days(10)), 'It got down to 36° overnight, the coldest in nine days.')
  assert.equal(tell(NOW, { dailyrainin: 0.3 }, [45, 60, 0.3, 12], days(40)), 'It got up to 60° today, and 0.30 inches of rain fell, the first in five weeks.')
  assert.equal(tell(NOW, { dailyrainin: 0.3 }, [45, 60, 0.3, 12], days(4, [45, 60, 0.4, 12])), "It got up to 60° today, and it's the fourth day of rain in a row.")
  assert.equal(tell(NOW, {}, [45, 60, 0, 31], days(16)), 'It got up to 60° today, and the wind gusted to 31 mph, the strongest in two weeks.')
  assert.equal(tell(NOW, {}, [45, 60, 0, 12], days(9), [[24, 63]]), "It got up to 60° today, and it's 12° colder than this time yesterday.")
  assert.equal(soFar(history(NOW, {}, [45, 60, 0, 12], days(9), [[24, 63]]), 'c'), "It got up to *16°* today, and it's *7°* colder than this time yesterday.")
})

test('compares only with days it has a whole record of', () => {
  const names = (past: Day[]) => factsNow(history(NOW, {}, [45, 72, 0, 12], past), 'f').map(({ name }) => name)
  assert.ok(names(days(6)).includes('warmest'))
  // The oldest day may have been cut short, so five days back is only four to go by.
  assert.ok(!names(days(5)).includes('warmest'))
  const state = history(NOW, {}, [45, 72, 0, 12], days(20))
  delete state.days['2027-01-07']
  assert.ok(!factsNow(state, 'f').some(({ name }) => name === 'warmest'))
})

test('names the warmest day of the year only with every day on record', () => {
  const JUNE = Date.parse('2027-06-25T22:00:00Z')
  const told = (count: number) => factsNow(history(JUNE, {}, [45, 60, 0, 12], days(count, [45, 71, 0, 12])), 'f').some(({ name }) => name === 'record')
  assert.ok(told(176))
  assert.ok(!told(150))
})

test('counts down to sunset from now, not from the reading', () => {
  const state = merge(null, [...readings(NOW - 5 * MINUTE, 200), { dateutc: NOW, tempf: 51, windspeedmph: 3 }])
  assert.match(plain(pageWeather(state, NOW).summary), /sunset is in 30 minutes/)
  assert.match(plain(pageWeather(state, NOW + 15 * MINUTE).summary), /sunset is in 15 minutes/)
  assert.doesNotMatch(plain(pageWeather(state, NOW + 29 * MINUTE).summary), /sunset/)
})

test('a reading keeps its share card once there are newer ones', () => {
  const before = merge(null, readings(NOW, 300, { windspeedmph: 6, humidity: 97, hourlyrainin: 0.02 })) as State
  const after = merge(before, [{ dateutc: NOW + 5 * MINUTE, tempf: 70 }]) as State
  const then = asOf(after, NOW / MINUTE) as State
  assert.deepEqual(cardWeather(then, NOW), cardWeather(before, NOW))
  assert.equal(asOf(after, NOW / MINUTE + 1), null)
  assert.equal(asOf(after, NOW / MINUTE + 5), after)
})

test('the sentence and the table agree on the pressure', () => {
  const at = (minutes: number, baromrelin: number): Reading => ({ dateutc: NOW - minutes * MINUTE, tempf: 50, baromrelin })
  const state = merge(null, [at(190, 30), at(175, 30.2), at(0, 30)]) as State
  assert.ok(!factsNow(state, 'f').some(({ name }) => name === 'pressure'))
  assert.match(JSON.stringify(pageWeather(state, NOW).today?.rows), /30\.00 in, steady/)
})

test('quiet days take turns, and a day keeps to its fact', () => {
  const EVENING = NOW + 180 * MINUTE
  const told = (at: number) => factsNow(history(at, { lastRain: new Date(at - 9 * DAY).toISOString() }, [45, 60, 0, 6], days(30, [45, 60, 0, 12])), 'f')[0].name
  const month = Array.from({ length: 28 }, (_, n) => told(EVENING + n * DAY))
  assert.ok(new Set(month).size >= 6, month.join(' '))
  const repeats = month.filter((name, n) => name === month[n - 1]).length
  assert.ok(repeats <= 3, month.join(' '))
  assert.equal(told(EVENING), told(EVENING + 20 * MINUTE))
})

test('knows the solstices and equinoxes', () => {
  const on = (date: string, hour: number) => turnOf(Date.parse(`${date}T0${hour}:00:00Z`))
  assert.equal(on('2027-03-20', 7), 'first day of spring')
  assert.equal(on('2027-06-21', 7), 'longest day of the year')
  assert.equal(on('2027-09-22', 7), 'first day of fall')
  assert.equal(on('2027-12-21', 8), 'shortest day of the year')
  assert.equal(on('2027-12-20', 8), undefined)
})

test('always has a word for the weather', () => {
  const word = (now: Partial<Reading>, at: number) => /° and (\w+)/.exec(plain(pageWeather(merge(null, [{ dateutc: at, tempf: 46, ...now }]), at).summary))?.[1]
  const noon = Date.parse('2027-01-10T20:10:00Z')
  const night = Date.parse('2027-01-10T07:00:00Z')
  assert.equal(word({ solarradiation: 480, windspeedmph: 0 }, noon), 'sunny')
  assert.equal(word({ solarradiation: 60, humidity: 97, windspeedmph: 5 }, noon), 'cloudy')
  assert.equal(word({ solarradiation: 190, humidity: 97, windspeedmph: 5, windgustmph: 8 }, noon), 'damp')
  assert.equal(word({ solarradiation: 0, humidity: 97, windspeedmph: 5 }, night), 'damp')
  assert.equal(word({ solarradiation: 0, humidity: 60, windspeedmph: 9 }, night), 'breezy')
  assert.equal(word({ solarradiation: 0, humidity: 60, windspeedmph: 3 }, night), 'chilly')
  assert.equal(word({ tempf: 91, humidity: 30 }, night), 'hot')
})

test('the footer has a drawing for the weather', () => {
  const scene = (now: Partial<Reading>, at = NOW + 240 * MINUTE) => footerWeather(merge(null, [{ dateutc: at, tempf: 46, ...now }]), at)?.scene
  assert.deepEqual(
    [scene({ hourlyrainin: 0.1 }), scene({ windspeedmph: 9 }), scene({ humidity: 97 }), scene({}), scene({ solarradiation: 190 }, Date.parse('2027-01-10T20:10:00Z'))],
    ['rain', 'wind', 'mist', 'star', 'air'],
  )
})

test('draws the share card, as a PNG, with lettering for every word', async () => {
  const stamp: Stamp = { width: 2, height: 2, left: 0, top: 2, advance: 3, data: new Uint8Array([255, 128, 0, 255]) }
  const names = Object.entries(LETTERING).flatMap(([style, pieces]) => pieces.map((piece) => `${style}/${piece}`))
  const type = unpackStamps(await packStamps(Object.fromEntries([...names, 'moon/'].map((name) => [name, stamp]))).arrayBuffer())
  assert.deepEqual([...type['number/°'].data], [255, 128, 0, 255])
  for (const word of ['raining', 'windy', 'sunny', 'cloudy', 'breezy', 'damp', 'still', 'cold', 'chilly', 'cool', 'mild', 'warm', 'hot'])
    assert.ok(type[`word/${word[0].toUpperCase()}${word.slice(1)}`], word)
  for (const now of [{ hourlyrainin: 0.1, windgustmph: 40 }, { windspeedmph: 20 }, { humidity: 97 }, {}]) {
    const card = cardWeather(merge(null, [{ dateutc: NOW, tempf: -4, ...now }]), NOW)
    assert.ok(card)
    const bytes = new DataView(await (await drawCard(card, type, 'f')).arrayBuffer())
    assert.deepEqual([bytes.getUint32(0), bytes.getUint32(16), bytes.getUint32(20)], [0x89504e47, 1200, 630])
  }
  assert.equal(cardWeather(merge(null, readings(NOW, 1)), NOW + DAY), null)
})

test("it's drizzling between the gauge's tips, while the air is soaked", () => {
  const MORNING = Date.parse('2027-01-10T18:02:00Z')
  const word = (now: Partial<Reading>) => footerWeather(merge(null, [{ dateutc: MORNING, tempf: 46, windspeedmph: 3, hourlyrainin: 0, solarradiation: 57, humidity: 97, ...now }]), MORNING)?.word
  const ago = (minutes: number) => new Date(MORNING - minutes * MINUTE).toISOString()
  assert.equal(word({ lastRain: ago(7) }), 'and drizzling')
  assert.equal(word({ lastRain: ago(45) }), 'and cloudy')
  assert.equal(word({ lastRain: ago(7), humidity: 70 }), 'and cloudy')
  assert.equal(word({ hourlyrainin: 0.05, lastRain: ago(0) }), 'and raining')
  // And back through the day, from the readings alone.
  const day = merge(null, readings(MORNING, 60, { humidity: 97, windspeedmph: 3 }).map((r, i) => ({ ...r, hourlyrainin: i === 30 ? 0.05 : 0 })))
  const words = pageWeather(day, MORNING).today?.steps.flatMap((step) => (step ? [step.word] : [])) ?? []
  assert.equal(words.filter((w) => w === 'and drizzling').length, 2)
})

test('films the share card', () => {
  const stamp: Stamp = { width: 2, height: 2, left: 0, top: 2, advance: 3, data: new Uint8Array([255, 128, 0, 255]) }
  const type = Object.fromEntries(Object.entries(LETTERING).flatMap(([style, pieces]) => pieces.map((piece) => [`${style}/${piece}`, stamp])))
  const card = cardWeather(merge(null, [{ dateutc: NOW, tempf: 46, hourlyrainin: 0.1 }]), NOW)
  assert.ok(card)
  const film = filmCard(card, type, 'f')
  const text = new TextDecoder('latin1').decode(film)
  assert.match(text, /^....ftypisom.*moov.*avcC.*mdat/s)
  // The boxes add up to the file.
  const view = new DataView(film.buffer)
  let at = 0
  while (at < film.length) at += view.getUint32(at)
  assert.equal(at, film.length)
})

test('answers for part of a video', async () => {
  const body = new Uint8Array([1, 2, 3, 4, 5]).buffer
  const ask = async (range?: string) => {
    const res = sliced(new Request('https://armstr.ng/og/weather.mp4', range ? { headers: { range } } : {}), body, new Headers())
    return [res.status, res.headers.get('content-range'), [...new Uint8Array(await res.arrayBuffer())].join('')]
  }
  assert.deepEqual(await ask(), [200, null, '12345'])
  assert.deepEqual(await ask('bytes=0-1'), [206, 'bytes 0-1/5', '12'])
  assert.deepEqual(await ask('bytes=3-'), [206, 'bytes 3-4/5', '45'])
  assert.deepEqual(await ask('bytes=-2'), [206, 'bytes 3-4/5', '45'])
  assert.deepEqual(await ask('bytes=9-'), [416, 'bytes */5', ''])
})

test("a station that isn't set to sea level doesn't say how high it is", () => {
  const rows = (baromrelin: number) => JSON.stringify(pageWeather(merge(null, readings(NOW, 60, { baromrelin })), NOW).today?.rows)
  assert.match(rows(30.14), /30\.14 in, steady/)
  assert.match(rows(28.93), /"Pressure","value":"Steady"/)
  assert.doesNotMatch(rows(28.93), /28\.9/)
})

test('speaks metric too, and goes by country until someone chooses', () => {
  const state = merge(null, [...readings(NOW - 5 * MINUTE, 60), { dateutc: NOW, tempf: 50, windspeedmph: 10, winddir: 270, dailyrainin: 0.5, hourlyrainin: 0.1, baromrelin: 30 }])
  const { summary, today } = pageWeather(state, NOW, 'c')
  assert.equal(plain(summary), "It's 10° and raining at my place in the Bay Area. It got up to 14° today, and 13\u00a0mm of rain has fallen so far.")
  assert.match(JSON.stringify(today?.rows), /16 km\/h from the west.*13\u00a0mm.*1016 hPa/)
  const from = (country?: string, cookie?: string) =>
    unitsFor(new Request('https://armstr.ng', { headers: { ...(country && { 'cf-ipcountry': country }), ...(cookie && { cookie }) } }))
  assert.deepEqual([from(), from('US'), from('CA'), from('CA', 'a=1; units=f'), from('US', 'units=c')], ['f', 'f', 'c', 'f', 'c'])
})

test('draws the live parts, and only weather it can tell', () => {
  const html = sentenceHtml("It's *46°* and *raining*~ at my place.", 'rain')
  assert.match(html, /^It's <em class="live">46°<\/em> and <em class="live">raining<\/em>&nbsp;<svg class="glyph rain".*<\/svg> at my place\.$/)
  assert.equal(sentenceHtml('*46°*~ here', undefined), '<em class="live">46°</em> here')
  const noon = Date.parse('2027-01-10T20:10:00Z')
  const night = Date.parse('2027-01-10T07:00:00Z')
  const glyphs = [glyphOf('and raining', noon, 500), glyphOf('and still', noon, 480), glyphOf('', noon, 60), glyphOf('', noon, null), glyphOf('and still', night, 0)]
  assert.deepEqual(glyphs, ['rain', 'sun', 'cloud', undefined, 'star'])
})

test('night is from about 5:10 pm to 7:24 am in January', () => {
  const [[from, to]] = nights(NOW)
  const minutes = (part: number) => Math.round((part * 1440 + 1000) % 1440)
  assert.ok(Math.abs(minutes(from) - (17 * 60 + 10)) < 12, String(minutes(from)))
  assert.ok(Math.abs(minutes(to) - (7 * 60 + 24)) < 12, String(minutes(to)))
})

test('the sky is where almanacs put it', () => {
  // San Francisco, January 10, 2027: sunrise 7:24 am, sunset 5:10 pm; new moon on January 7.
  const { rise, set } = sunTimes(Date.parse('2027-01-10T08:00:00Z'))
  assert.ok(Math.abs(rise - Date.parse('2027-01-10T15:24:00Z')) < 4 * MINUTE)
  assert.ok(Math.abs(set - Date.parse('2027-01-11T01:10:00Z')) < 4 * MINUTE)
  assert.match(moonText(NOW), /^Waxing crescent, \d+% lit$/)
  // The north star is always due north, as high as the latitude.
  const north = placeOf(37.95, 89.26, NOW)
  assert.ok(Math.abs(north.height - 37.8) < 1 && Math.min(north.around, 360 - north.around) < 1.5)
})

test('fills in the year from history, a page per run, without leaking keys', async () => {
  let kept: string | undefined
  const store = {
    get: async () => (kept ? JSON.parse(kept) : null),
    put: async (_: string, value: string) => void (kept = value),
  }
  const env = { WEATHER: store, AMBIENT_API_KEY: 'secret-a', AMBIENT_APPLICATION_KEY: 'secret-b' }
  let latest = NOW
  let historyStatus = 200
  const pages: number[] = []
  // The station was set up on January 8.
  const setUp = NOW - 2.5 * DAY
  mock.method(globalThis, 'setTimeout', (run: () => void) => queueMicrotask(run))
  mock.method(globalThis, 'fetch', async (address: string) => {
    const url = new URL(address)
    if (url.pathname === '/v1/devices') {
      return Response.json([{ macAddress: 'AA:BB', lastData: readings(latest, 1)[0], info: { name: 'Home' } }])
    }
    const end = Number(url.searchParams.get('endDate'))
    pages.push(end)
    if (historyStatus !== 200) return new Response('no', { status: historyStatus })
    return Response.json(readings(end, 288).filter((r) => r.dateutc >= setUp))
  })

  // A failed page keeps the reading, and is asked for again.
  historyStatus = 429
  await assert.rejects(updateWeather(env), (error: Error) => /429/.test(error.message) && !/secret/.test(error.message))
  assert.equal((JSON.parse(kept ?? '') as State).at, NOW)
  historyStatus = 200

  // It asks back to January 1, as a day without readings can have some before it.
  for (let run = 1; run <= 14; run++) {
    latest = NOW + run * 5 * MINUTE
    await updateWeather(env)
  }
  const state = JSON.parse(kept ?? '') as State
  assert.deepEqual(state.gaps, [])
  assert.ok(pages.length >= 11 && pages.length <= 12, String(pages.length))
  assert.deepEqual(Object.keys(state.days).sort(), ['2027-01-08', '2027-01-09', '2027-01-10'])
  assert.ok(state.recent.length >= 288 && state.recent.length < 310)
  assert.doesNotMatch(kept ?? '', /AA:BB|Home|secret/)
})

test('fills in history across an outage, and while new gaps come up', async () => {
  let kept: string | undefined
  const store = { get: async () => (kept ? JSON.parse(kept) : null), put: async (_: string, value: string) => void (kept = value) }
  const env = { WEATHER: store, AMBIENT_API_KEY: 'a', AMBIENT_APPLICATION_KEY: 'b' }
  let latest = NOW
  mock.method(globalThis, 'setTimeout', (run: () => void) => queueMicrotask(run))
  // A station that reports every 30 minutes, and was off from January 5 to 7.
  const off = (at: number) => at > NOW - 5 * DAY && at < NOW - 2.5 * DAY
  mock.method(globalThis, 'fetch', async (address: string) => {
    const url = new URL(address)
    if (url.pathname === '/v1/devices') return Response.json([{ macAddress: 'AA:BB', lastData: { dateutc: latest, tempf: 50 } }])
    const end = Number(url.searchParams.get('endDate'))
    const page = []
    for (let at = latest; at > end - DAY; at -= 30 * MINUTE) if (at <= end && !off(at)) page.push({ dateutc: at, tempf: 50 })
    return Response.json(page)
  })
  for (let run = 0; run < 24; run++) {
    latest = NOW + Math.floor(run / 6) * 30 * MINUTE
    await updateWeather(env)
  }
  const state = JSON.parse(kept ?? '') as State
  assert.deepEqual(state.gaps, [])
  assert.deepEqual(Object.keys(state.days).filter((date) => date > '2027').sort().slice(0, 5), ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'])
})
