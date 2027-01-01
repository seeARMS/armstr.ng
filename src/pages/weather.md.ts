// Weather as Markdown, for agents (see src/worker.ts). Its copy repeats
// weather.astro's; change both. The readings themselves stay out of it, since
// they change every five minutes.
import type { APIRoute } from 'astro'
import { person } from '@/data/profile'
import { abs, frontMatter, markdown } from '@/lib/markdown'

export const prerender = true

export const GET: APIRoute = () =>
  markdown(
    frontMatter({
      title: `Weather – ${person.name}`,
      description:
        "Live weather from Colin Armstrong's home station in the San Francisco Bay Area: temperature, wind, rain and pressure, and each day of the year so far.",
      url: abs('/weather'),
    }),
    '# Weather',
    "The weather at my place in the Bay Area, from a small station that reports every five minutes: the temperature over the last 24 hours, wind, rain, humidity and pressure, and each day's low and high through the year.",
    `The sun, moon and stars up top are where they really are, looking south from the Bay Area. Rain and wind are as strong as the station measures them, and mist gathers when the air can hardly hold more water. The moon is [a photo I took](${abs('/photography/astro')}), in tonight's phase.`,
    `The readings change too often for this version of the page. They're at ${abs('/weather')}, for a request that asks for \`text/html\`.`,
  )
