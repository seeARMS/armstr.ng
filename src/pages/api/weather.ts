// The reading in the footer, which every page asks for (src/components/Footer.astro).
// null while the station is offline.
import type { APIRoute } from 'astro'
import { env } from 'cloudflare:workers'
import { unitsFor } from '@/lib/units'
import { footerWeather, readWeather, refreshWeather, type WeatherEnv } from '@/lib/weather'

export const GET: APIRoute = async ({ request }) => {
  const bindings = env as unknown as WeatherEnv
  if (import.meta.env.DEV) await refreshWeather(bindings)
  let state = await readWeather(bindings)
  if (import.meta.env.DEV && !state) state = (await import('@/lib/weather-sample')).sample(null).state
  const weather = footerWeather(state, Date.now())
  return new Response(JSON.stringify(weather && { ...weather, units: unitsFor(request) }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, max-age=120',
      'X-Robots-Tag': 'noindex',
    },
  })
}
