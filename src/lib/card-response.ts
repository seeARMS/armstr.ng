// The share card for /weather, drawn from the latest reading (src/lib/card.ts):
// /og/weather.png, and /og/weather.mp4 for iMessage, which plays it.
// Each reading's card has its own address, which always answers with the same
// one: players fetch a video in parts, which have to fit together. Each is drawn
// once at each of Cloudflare's locations.
import type { APIContext } from 'astro'
import { env } from 'cloudflare:workers'
import { cardPath, drawCard, filmCard, type CardWeather } from '@/lib/card'
import { unpackStamps } from '@/lib/png'
import { sliced } from '@/lib/ranges'
import { asOf, cardWeather, readWeather, type WeatherEnv } from '@/lib/weather'

type Bindings = WeatherEnv & { ASSETS: { fetch(url: URL): Promise<Response> } }

/** The lettering, made by the build (scripts/card-type.mjs) and kept between requests. */
let type: ReturnType<typeof unpackStamps> | undefined
async function lettering(url: URL, { ASSETS }: Bindings) {
  const file = new URL('/og/weather-type.bin', url)
  const res = import.meta.env.DEV ? await fetch(file) : await ASSETS.fetch(file)
  if (!res.ok || !res.body) throw new Error(`The card's lettering answered ${res.status}`)
  return unpackStamps(await new Response(res.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
}

export async function respondWithCard({ url, request }: APIContext, kind: 'png' | 'mp4') {
  const bindings = env as unknown as Bindings
  const units = url.searchParams.get('units') === 'c' ? 'c' : 'f'
  const minute = Number(url.searchParams.get('at'))
  const respond = async (card: Response) => (kind === 'mp4' ? sliced(request, await card.arrayBuffer(), card.headers) : card)
  const draw = async (weather: CardWeather) => {
    type ??= await lettering(url, bindings)
    return new Response(kind === 'mp4' ? filmCard(weather, type, units) : await drawCard(weather, type, units), {
      headers: { 'Content-Type': kind === 'mp4' ? 'video/mp4' : 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
    })
  }

  const cache = import.meta.env.DEV ? undefined : (caches as unknown as { default: Cache }).default
  const key = new URL(cardPath(kind, minute * 60_000, units), url).href
  const drawn = await cache?.match(key)
  if (drawn) return respond(drawn)

  let state = await readWeather(bindings)
  const sample = url.searchParams.get('sample')
  if (import.meta.env.DEV && (sample || !state)) {
    const made = (await import('@/lib/weather-sample')).sample(sample)
    const weather = cardWeather(made.state, made.now)
    if (weather) return respond(await draw(weather))
    state = null
  }

  const then = state && asOf(state, minute)
  const weather = then && cardWeather(then, then.at)
  if (weather) {
    const card = await draw(weather)
    await cache?.put(key, card.clone())
    return respond(card)
  }
  // No reading has this address, or it's more than a day old: send it to the latest.
  const latest = cardWeather(state, Date.now())
  if (!latest && kind === 'mp4') return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return new Response(null, { status: 302, headers: { Location: latest ? cardPath(kind, latest.at, units) : '/og/weather.jpg', 'Cache-Control': 'no-store' } })
}
