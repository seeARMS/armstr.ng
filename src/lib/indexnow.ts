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

const ENDPOINT = 'https://api.indexnow.org/indexnow'
const STATE_KEY = 'state'

/** Each page's absolute URL, and a hash of its Markdown version. */
type Hashes = Record<string, string>

/** What the cron keeps in KV: the hashes it last sent, and how that went. */
interface State {
  hashes: Hashes
  last?: { at: string; status: number; urls: string[] }
}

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

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'armstr.ng', key: INDEXNOW_KEY, urlList: urls }),
  })
  // 200, or 202 while the key hasn't been checked yet, means it was taken.
  // After a 429 or a server error, the next run tries again. Any other refusal
  // would only repeat, so the pages count as sent rather than going out again
  // every five minutes; `last` keeps the status to look into.
  if (res.status !== 429 && res.status < 500) {
    const last = { at: new Date().toISOString(), status: res.status, urls }
    await store.put(STATE_KEY, JSON.stringify({ hashes, last } satisfies State))
  }
  if (!res.ok) throw new Error(`IndexNow answered ${res.status} (${await res.text()}) for ${urls.length} pages`)
  console.log(`Sent ${urls.length} pages to IndexNow: ${urls.join(' ')}`)
}
