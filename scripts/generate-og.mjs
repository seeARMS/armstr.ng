// Social preview images (1200×630) for the home page, section pages, and
// every post. Matches the site's Paper & Ink identity: Newsreader on
// near-white paper (#fbfbfc), tight display tracking, italic standfirsts,
// hairline rules, and ultramarine (#2b3fd0) accents. The share video
// (generate-og-video.mjs) shares the same tokens and layout. Runs before each
// build (`npm run build`).
import satori from 'satori'
import { Resvg } from '@resvg/resvg-js'
import sharp from 'sharp'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cardType } from './card-type.mjs'
import { siteSlug } from '../src/lib/slug.js'

const API_BASE = 'https://public.api.paragraph.com/api/v1'
const PUB_ID = '3eJHzLXKQHclhCdsO4Yr'
const ROOT = join(import.meta.dirname, '..')
const OUT_DIR = join(ROOT, 'public', 'og')

export const W = 1200
export const H = 630

// Site Paper & Ink tokens (matching src/styles/global.css).
export const PAPER = '#fbfbfc'
export const SURFACE = '#ffffff'
export const INK = '#17181c'
export const INK_2 = '#5c5f69'
export const INK_3 = '#6b6f7a'
export const LINE = '#e3e4e9'
export const BLUE = '#2b3fd0'

// Night-mode paper tokens (used by generate-og-video.mjs for "the night sky").
export const NIGHT_PAPER = '#171716'
export const NIGHT_INK = '#e9e8e4'
export const NIGHT_INK_2 = '#a09f9a'
export const NIGHT_INK_3 = '#8a8984'
export const NIGHT_LINE = '#2d2d2b'
export const NIGHT_BLUE = '#9aa8ff'

// Newsreader static TTFs (OFL, see scripts/fonts/OFL.txt).
const font = (name) => readFileSync(join(import.meta.dirname, 'fonts', `${name}.ttf`))
export const FONTS = [
  { name: 'Newsreader', data: font('Newsreader-Light'), weight: 300, style: 'normal' },
  { name: 'Newsreader', data: font('Newsreader-Regular'), weight: 400, style: 'normal' },
  { name: 'Newsreader', data: font('Newsreader-Medium'), weight: 500, style: 'normal' },
  { name: 'Newsreader', data: font('Newsreader-Italic'), weight: 400, style: 'italic' },
]

async function fetchPosts() {
  const res = await fetch(`${API_BASE}/publications/${PUB_ID}/posts?limit=50`)
  const { items } = await res.json()
  return items.map((post) => ({
    title: post.title,
    subtitle: post.subtitle?.trim() || '',
    slug: siteSlug(post.slug),
    date: new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'America/Los_Angeles',
    }).format(new Date(Number(post.publishedAt))),
  }))
}

// --- Pictures ------------------------------------------------------------

/** Part of an image (in its own pixels), resized to width × height, as a data URI. */
export async function picture(file, region, width, height) {
  const jpeg = await sharp(join(ROOT, 'src', 'assets', file))
    .extract(region)
    .resize(width, height, { fit: 'fill' })
    .jpeg({ quality: 92 })
    .toBuffer()
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`
}

/** The portrait, crisp at 2× display size. */
export const portrait = () => picture('colin.jpg', { left: 0, top: 0, width: 1254, height: 1254 }, 384, 384)

// --- Markup --------------------------------------------------------------

export const h = (type, style, ...children) => {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false)
  return { type, props: { style, children: kids.length === 1 ? kids[0] : kids } }
}
export const img = (src, width, height, style = {}) => ({ type: 'img', props: { src, width, height, style } })

export const wordmark = (ink = INK, accent = BLUE) =>
  h(
    'div',
    { display: 'flex', fontSize: 28, fontWeight: 500, letterSpacing: -0.5, color: ink },
    'armstr',
    h('span', { color: accent }, '.ng'),
  )

// Satori can't measure text, so estimate wrapped line count for Newsreader Light.
function lineCount(text, size, maxWidth) {
  const perLine = Math.floor(maxWidth / (size * 0.48))
  let lines = 1
  let used = 0
  for (const word of text.split(/\s+/)) {
    if (used && used + 1 + word.length > perLine) {
      lines++
      used = word.length
    } else used += (used ? 1 : 0) + word.length
  }
  return lines
}

function fitTitleSize(text, hasSubtitle) {
  const sizes = [86, 76, 66, 58, 50, 44]
  const room = hasSubtitle ? 235 : 300
  return (
    sizes.find((size) => {
      const lines = lineCount(text, size, 1020)
      return lines <= 3 && lines * size * 1.08 <= room
    }) ?? sizes.at(-1)
  )
}

const homeMarkup = (face) =>
  h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width: '100%',
      height: '100%',
      padding: '60px 80px 64px',
      backgroundColor: PAPER,
      fontFamily: 'Newsreader',
      border: `1px solid ${LINE}`,
    },
    h(
      'div',
      { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
      wordmark(),
      h('div', { display: 'flex', fontSize: 22, color: INK_3, fontStyle: 'italic' }, 'San Francisco Bay Area'),
    ),
    h(
      'div',
      { display: 'flex', flexDirection: 'column', gap: 26 },
      h(
        'div',
        { display: 'flex', alignItems: 'center', gap: 34 },
        h(
          'div',
          {
            display: 'flex',
            flexShrink: 0,
            padding: 4,
            borderRadius: 999,
            border: `1px solid ${LINE}`,
            backgroundColor: SURFACE,
          },
          img(face, 124, 124, { borderRadius: 999 }),
        ),
        h(
          'div',
          {
            display: 'flex',
            fontSize: 92,
            fontWeight: 300,
            letterSpacing: -2.4,
            lineHeight: 1,
            color: INK,
          },
          'Colin Armstrong',
        ),
      ),
      h(
        'div',
        {
          display: 'flex',
          maxWidth: 820,
          fontSize: 33,
          fontWeight: 400,
          lineHeight: 1.38,
          color: INK_2,
        },
        'Founder & CEO of Paragraph — the media engine for early-stage startups.',
      ),
    ),
    h(
      'div',
      { display: 'flex', alignItems: 'center', gap: 18, paddingTop: 22, borderTop: `1px solid ${LINE}` },
      h('div', { display: 'flex', width: 32, height: 2, backgroundColor: BLUE }),
      h('div', { display: 'flex', fontSize: 23, color: INK_3 }, 'Previously Google & Coinbase'),
    ),
  )

const pageMarkup = (face, { title, subtitle, section, meta }) => {
  const size = fitTitleSize(title, Boolean(subtitle))
  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width: '100%',
      height: '100%',
      padding: '60px 80px 60px',
      backgroundColor: PAPER,
      fontFamily: 'Newsreader',
      border: `1px solid ${LINE}`,
    },
    h(
      'div',
      { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
      wordmark(),
      section && h('div', { display: 'flex', fontSize: 23, color: INK_3 }, section),
    ),
    h(
      'div',
      { display: 'flex', flexDirection: 'column', gap: 22 },
      h(
        'div',
        {
          display: 'flex',
          fontSize: size,
          fontWeight: 300,
          letterSpacing: -size * 0.028,
          lineHeight: 1.05,
          color: INK,
        },
        title,
      ),
      subtitle &&
        h(
          'div',
          {
            display: 'flex',
            maxWidth: 920,
            fontSize: 33,
            fontStyle: 'italic',
            lineHeight: 1.38,
            color: INK_2,
          },
          subtitle,
        ),
    ),
    h(
      'div',
      {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 22,
        borderTop: `1px solid ${LINE}`,
      },
      h(
        'div',
        { display: 'flex', alignItems: 'center', gap: 16 },
        img(face, 56, 56, { borderRadius: 999, border: `1px solid ${LINE}` }),
        h('div', { display: 'flex', fontSize: 25, fontWeight: 400, color: INK }, 'Colin Armstrong'),
      ),
      meta &&
        h(
          'div',
          { display: 'flex', alignItems: 'center', gap: 14 },
          h('div', { display: 'flex', width: 28, height: 2, backgroundColor: BLUE }),
          h('div', { display: 'flex', fontSize: 23, color: INK_3 }, meta),
        ),
    ),
  )
}

async function render(markup) {
  const svg = await satori(markup, { width: W, height: H, fonts: FONTS })
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng()
  return sharp(png).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer()
}

async function main() {
  console.log('Generating OG images...')

  const [face, posts] = await Promise.all([portrait(), fetchPosts()])

  // Start clean, so a renamed post doesn't leave its old card behind.
  rmSync(OUT_DIR, { recursive: true, force: true })
  mkdirSync(OUT_DIR, { recursive: true })

  const pages = [
    { slug: 'home', markup: homeMarkup(face) },
    {
      slug: 'writing',
      markup: pageMarkup(face, {
        title: 'Writing',
        subtitle: 'Essays on startups, product, and engineering.',
        meta: 'armstr.ng/writing',
      }),
    },
    {
      slug: 'projects',
      markup: pageMarkup(face, {
        title: 'Projects & Work',
        subtitle: 'Keystone, Appears, heade.rs, Draftside, and Council — plus Paragraph, Google, and Coinbase.',
        meta: 'armstr.ng/projects',
      }),
    },
    {
      slug: 'contact',
      markup: pageMarkup(face, {
        title: 'Contact',
        subtitle: "Say hello — especially if you're building something early.",
        meta: 'colin@armstr.ng',
      }),
    },
    {
      slug: 'weather',
      markup: pageMarkup(face, {
        title: 'Weather',
        subtitle: 'From a small station at my place in the Bay Area.',
        meta: 'armstr.ng/weather',
      }),
    },
    ...posts.map((post) => ({
      slug: post.slug,
      markup: pageMarkup(face, {
        title: post.title,
        subtitle: post.subtitle,
        section: 'Writing',
        meta: post.date,
      }),
    })),
  ]

  for (const { slug, markup } of pages) {
    writeFileSync(join(OUT_DIR, `${slug}.jpg`), await render(markup))
    console.log(`  ${slug}.jpg`)
  }

  // While the station reports, the weather page's card is drawn live from this
  // lettering (src/pages/og/weather.png.ts); weather.jpg is for when it doesn't.
  writeFileSync(join(OUT_DIR, 'weather-type.bin'), await cardType())

  console.log(`Generated ${pages.length} OG images`)
}

// The share video (scripts/generate-og-video.mjs) borrows the pieces above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
