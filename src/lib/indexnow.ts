// IndexNow (https://www.indexnow.org) tells Bing, Yandex, Seznam, Naver and Yep
// (Ahrefs' search engine) when a page is added, changed or removed, so they
// recrawl it soon instead of whenever they next come by. They share what
// they're sent, and Bing's index also feeds Copilot and ChatGPT search. Google
// doesn't take part.
//
// Each build writes /page-hashes.json: every page in the sitemap, with a hash of
// its Markdown version (scripts/page-hashes.mjs). The Markdown has the page's
// title, description and copy but none of its markup, so a new stylesheet or
// script isn't a change. The Worker's cron (src/worker.ts) compares those
// hashes with the ones it last sent, kept in the INDEXNOW KV namespace, and
// sends the pages that differ. The first run sends every page.
//
// Cloudflare's Crawler Hints is on for the zone, but showed no sign of telling
// anyone about this site's pages, which come from Workers static assets
// (checked 2026-12-01).

/** Search engines fetch https://armstr.ng/<key>.txt to check that a submission came from this site (src/pages/[key].txt.ts). */
export const INDEXNOW_KEY = 'b89ba864d5b9211198b5f9c724c55a94'

// Each engine shares what it's sent with the others, so one that takes the
// pages is enough. Bing's endpoints (api.indexnow.org is Bing's too) answer
// every request from a Cloudflare Worker with a 429, seemingly because
// Workers' outbound IPs are shared by many sites (seen 2026-12-01). So after a
// 429, a server error or no answer, the next endpoint gets the same pages.
const ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://yandex.com/indexnow',
  'https://search.seznam.cz/indexnow',
  'https://indexnow.yep.com/indexnow',
]
/** How long to wait after every endpoint answered with a 429 or a server error, or not at all. */
const BACKOFF_MS = 60 * 60 * 1000
const STATE_KEY = 'state'

/** Each page's absolute URL, and a hash of its Markdown version. */
type Hashes = Record<string, string>

/** What the cron keeps in KV: the hashes it last sent, and its last attempt. */
interface State {
  hashes: Hashes
  /** The endpoint that answered last, and its status (0 for no answer). */
  last?: { at: string; endpoint: string; status: number; urls: string[] }
}

/** Worth trying again later: a 429, a server error, or no answer (0). */
const retryable = (status: number) => status === 0 || status === 429 || status >= 500

/** The INDEXNOW KV namespace, or anything with the same get and put. */
export interface Store {
  get(key: string, type: 'json'): Promise<unknown>
  put(key: string, value: string): Promise<void>
}

/** The ASSETS binding: the built site's static files. */
interface Assets {
  fetch(url: string): Promise<Response>
}

/** Sends IndexNow every page that's new, changed or gone since it last sent any. */
export async function submitChangedPages(assets: Assets, store: Store) {
  const built = await assets.fetch('https://armstr.ng/page-hashes.json')
  if (!built.ok) throw new Error(`/page-hashes.json answered ${built.status}`)
  const hashes = (await built.json()) as Hashes
  const state = ((await store.get(STATE_KEY, 'json')) as State | null) ?? { hashes: {} }
  const urls = [
    ...Object.keys(hashes).filter((url) => hashes[url] !== state.hashes[url]),
    ...Object.keys(state.hashes).filter((url) => !(url in hashes)),
  ]
  if (!urls.length) return
  const { last } = state
  if (last && retryable(last.status) && Date.now() - Date.parse(last.at) < BACKOFF_MS) return

  const body = JSON.stringify({ host: 'armstr.ng', key: INDEXNOW_KEY, urlList: urls })
  const answers: string[] = []
  let endpoint = ''
  let status = 0
  for (endpoint of ENDPOINTS) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
    }).catch(() => undefined)
    status = res?.status ?? 0
    answers.push(`${new URL(endpoint).host} ${status || 'no answer'}`)
    if (!retryable(status)) break
  }

  // 200, or 202 while the key hasn't been checked yet, means the pages were
  // taken. Any other refusal would only repeat, so they count as sent, and
  // `last` keeps the status to look into. When every endpoint answered with a
  // 429 or a server error, the hashes stay as they were, so the same pages go
  // out again after BACKOFF_MS.
  const attempt = { at: new Date().toISOString(), endpoint, status, urls }
  const next: State = { hashes: retryable(status) ? state.hashes : hashes, last: attempt }
  await store.put(STATE_KEY, JSON.stringify(next))
  if (status < 200 || status > 299) {
    throw new Error(`IndexNow didn't take ${urls.length} pages (${answers.join(', ')})`)
  }
  console.log(`Sent ${urls.length} pages to IndexNow (${answers.join(', ')}): ${urls.join(' ')}`)
}
