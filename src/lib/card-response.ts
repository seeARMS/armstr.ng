// The share card for /weather, drawn from the latest reading (src/lib/card.ts):
// /og/weather.png, and /og/weather.mp4 for iMessage, which plays it.
// The page gives each reading's card its own address, so a new share shows the
// weather as it is then. An address always answers with the latest, and each
// reading is drawn once at each of Cloudflare's locations.
import type { APIContext } from 'astro'
import { env } from 'cloudflare:workers'
import { drawCard, filmCard } from '@/lib/card'
import { unpackStamps } from '@/lib/png'
import { sliced } from '@/lib/ranges'
import { cardWeather, readWeather, type WeatherEnv } from '@/lib/weather'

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
  let state = await readWeather(bindings)
  let now = Date.now()
  const sample = url.searchParams.get('sample')
  if (import.meta.env.DEV && (sample || !state)) ({ state, now } = (await import('@/lib/weather-sample')).sample(sample))
  const weather = cardWeather(state, now)
  if (!weather) {
    if (kind === 'mp4') return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    return new Response(null, { status: 302, headers: { Location: '/og/weather.jpg', 'Cache-Control': 'no-store' } })
  }

  const units = url.searchParams.get('units') === 'c' ? 'c' : 'f'
  const cache = import.meta.env.DEV ? undefined : (caches as unknown as { default: Cache }).default
  const key = new URL(`/og/weather.${kind}?at=${weather.at}&units=${units}`, url).href
  let card = await cache?.match(key)
  if (!card) {
    type ??= await lettering(url, bindings)
    card = new Response(kind === 'mp4' ? filmCard(weather, type, units) : await drawCard(weather, type, units), {
      headers: { 'Content-Type': kind === 'mp4' ? 'video/mp4' : 'image/png', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' },
    })
    await cache?.put(key, card.clone())
  }
  return kind === 'mp4' ? sliced(request, await card.arrayBuffer(), card.headers) : card
}
