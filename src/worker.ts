// The Worker in front of Astro. Every page has a Markdown version built beside
// it for agents (/writing → /writing.md, and /index.md for the home page). It's
// served at that address, and at the page's own address when a request's
// Accept header prefers text/markdown, as Claude Code's and other coding
// agents' do. Only the pages and their .md files come through here (see
// assets.run_worker_first in wrangler.jsonc); everything else is served
// straight from the static files.
//
// It also answers byte-range requests for the share video (see video), rebuilds
// the site when a post changes on Paragraph, and tells search engines which
// pages changed (see scheduled).
import { handle } from '@astrojs/cloudflare/handler'
import { getLiveContentVersion } from './lib/getAllArticles.js'
import { submitChangedPages, type Store } from './lib/indexnow'
import { prefersMarkdown } from './lib/negotiate'

type Handle = Parameters<typeof handle>
type Env = Handle[1] & {
  /** The Workers Builds deploy hook for main, set as a Worker secret. */
  DEPLOY_HOOK_URL?: string
  /** The page hashes the cron last sent IndexNow (KV, see wrangler.jsonc). */
  INDEXNOW?: Store
}

export default {
  /**
   * Every five minutes (triggers.crons in wrangler.jsonc): start a build when
   * a post changed on Paragraph, and send IndexNow the pages this deployment
   * changed. A failure in one doesn't stop the other.
   */
  async scheduled(_controller: unknown, env: Env) {
    const results = await Promise.allSettled([
      rebuildIfPostsChanged(env),
      env.INDEXNOW && submitChangedPages(env.ASSETS, env.INDEXNOW),
    ])
    const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
    if (errors.length) throw new AggregateError(errors, errors.map(String).join('; '))
  },

  async fetch(request: Request, env: Handle[1], ctx: Handle[2]) {
    const url = new URL(request.url)
    const reading = request.method === 'GET' || request.method === 'HEAD'
    if (reading && url.pathname.startsWith('/video/')) return video(request, env)
    const source = reading ? markdownFor(url.pathname, request.headers.get('accept')) : undefined
    if (source) {
      const file = await env.ASSETS.fetch(new URL(source.file, url))
      if (file.ok) {
        const headers = new Headers(file.headers)
        headers.set('content-type', 'text/markdown; charset=utf-8')
        headers.set('vary', 'Accept')
        headers.set('link', `<${new URL(source.page, url).href}>; rel="canonical"`)
        // At a page's own address, keep the Markdown out of every cache, so
        // none can hand it to a browser. The HTML there doesn't say Vary:
        // Accept, because Safari prefetches pages with fetch() (Accept: */*)
        // and wouldn't reuse the prefetched page for the click that follows.
        if (source.negotiated) headers.set('cache-control', 'no-store')
        else headers.set('x-robots-tag', 'noindex')
        return new Response(request.method === 'HEAD' ? null : file.body, { headers })
      }
    }
    return reading ? page(request, env, ctx) : handle(request, env, ctx)
  },
}

/**
 * When Paragraph's posts no longer match the ones the site was built from,
 * start a build. If a build is already queued, the deploy hook returns it
 * instead of queuing another.
 */
async function rebuildIfPostsChanged(env: Env) {
  if (!env.DEPLOY_HOOK_URL) return
  const [built, live] = await Promise.all([
    env.ASSETS.fetch('https://armstr.ng/content-version.txt').then((res) => (res.ok ? res.text() : null)),
    getLiveContentVersion(),
  ])
  if (built === live) return
  const res = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' })
  if (!res.ok) throw new Error(`The deploy hook answered ${res.status}`)
  console.log('Posts changed on Paragraph; started a build')
}

/**
 * The page's static file, fetched with the request as it came in (whose
 * redirect mode is "manual"), so public/_redirects and conditional requests
 * still work. Astro's handler refetches by URL, which would follow a redirect
 * and serve its target. Astro renders whatever isn't a file (the 404 page).
 */
async function page(request: Request, env: Handle[1], ctx: Handle[2]) {
  const file = await env.ASSETS.fetch(request)
  return file.status === 404 ? handle(request, env, ctx) : file
}

/**
 * A video, with byte ranges. Static assets answer a Range request with the
 * whole file and a 200, and iOS won't play a video from a server that does
 * that, which includes iMessage playing the share video (og:video). The
 * videos are small, so the Worker reads the file and slices it.
 */
async function video(request: Request, env: Handle[1]) {
  const file = await env.ASSETS.fetch(request.url)
  const headers = new Headers(file.headers)
  headers.set('accept-ranges', 'bytes')
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  if (!file.ok || !range)
    return new Response(request.method === 'HEAD' ? null : file.body, { status: file.status, headers })

  const body = await file.arrayBuffer()
  const size = body.byteLength
  // "bytes=a-b", "bytes=a-" (to the end) or "bytes=-n" (the last n).
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start > end || start >= size) {
    headers.set('content-range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('content-range', `bytes ${start}-${end}/${size}`)
  headers.set('content-length', String(end - start + 1))
  return new Response(request.method === 'HEAD' ? null : body.slice(start, end + 1), { status: 206, headers })
}

/** The Markdown file a request should get, if any, and the page it stands for. */
function markdownFor(path: string, accept: string | null) {
  if (path.endsWith('.md'))
    return { file: path, page: path === '/index.md' ? '/' : path.slice(0, -3), negotiated: false }
  if (!prefersMarkdown(accept)) return undefined
  if (path === '/') return { file: '/index.md', page: '/', negotiated: true }
  // Pages only. An address ending in a slash is redirected first (public/_redirects).
  if (path.endsWith('/') || path.includes('.')) return undefined
  return { file: `${path}.md`, page: path, negotiated: true }
}
