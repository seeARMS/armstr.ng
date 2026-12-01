// Writes /page-hashes.json once the site is built: each page in the sitemap,
// with a hash of its Markdown version (/writing → /writing.md, / → /index.md).
// The Worker's cron sends IndexNow the pages whose hash changed (see
// src/lib/indexnow.ts). The Markdown has a page's title, description and copy
// but none of its markup, so a new stylesheet or script isn't a change.
//
// It reads the sitemap that @astrojs/sitemap writes when the build is done, so
// it comes after sitemap() in astro.config.mjs.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

export default function pageHashes() {
  return {
    name: 'page-hashes',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir)
        const sitemaps = (await readdir(root)).filter((file) => /^sitemap-\d+\.xml$/.test(file))
        if (!sitemaps.length) throw new Error('No sitemap to hash pages from (is sitemap() before pageHashes()?)')
        const urls = []
        for (const file of sitemaps) {
          const xml = await readFile(join(root, file), 'utf8')
          urls.push(...[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]))
        }

        const hashes = {}
        for (const url of urls.sort()) {
          const { pathname } = new URL(url)
          const file = pathname === '/' ? 'index.md' : `${decodeURIComponent(pathname.slice(1))}.md`
          const markdown = await readFile(join(root, file)).catch(() => {
            throw new Error(`${url} is in the sitemap but has no Markdown version (${file})`)
          })
          hashes[url] = createHash('sha256').update(markdown).digest('hex').slice(0, 16)
        }
        await writeFile(join(root, 'page-hashes.json'), `${JSON.stringify(hashes, null, 2)}\n`)
        logger.info(`${urls.length} pages hashed for IndexNow`)
      },
    },
  }
}
