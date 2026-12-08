# armstr.ng

Colin Armstrong's personal site: [armstr.ng](https://armstr.ng).

Astro on Cloudflare Workers. The design is set in [Newsreader](https://fonts.google.com/specimen/Newsreader), with its optical sizes, in one narrow column on near-white paper (a dark gray at night), with ultramarine for links and anything that moves. Newsreader is self-hosted through Astro's font config; Geist Mono is only for code in posts. Pages are prerendered; `/api/subscribe` is the only thing that runs on request.

## Where things live

| What | Where |
| --- | --- |
| Bio facts, projects, work history, podcasts & press, social links | `src/data/profile.ts` |
| Photo captions, collections (wildlife, landscape, astro, abstract) and where each was taken | `src/data/photos.ts` |
| Photography map (`/photography/map`: Natural Earth coastlines drawn at build time, with a California inset) | `src/pages/photography/map.astro`, `src/lib/atlas.ts` |
| Photos (camera settings come from their EXIF at build time) | `src/assets/photos/` |
| Posts | Pulled from the Paragraph API when the site builds (`src/lib/getAllArticles.js`) |
| Images in posts (resized to WebP, real dimensions, blurred preview) | `src/lib/post-images.ts`, with sizes and previews from `scripts/post-images.mjs` |
| Counting each read in Paragraph's Analytics (a beacon from each post's page, on armstr.ng only, once Chrome's prerender is actually opened) | `src/lib/paragraph-views.ts` |
| Design tokens and shared styles | `src/styles/global.css` |
| Social preview images | `scripts/generate-og.mjs`, run before each build; set in Newsreader from `scripts/fonts/`. The Photography pages use photos instead, from `public/photos/` |
| Share video (og:video, which iMessage plays) | `scripts/generate-og-video.mjs`; needs ffmpeg, so run `npm run og:video` by hand after changing it (the roles it cycles through are at the top of the script) and commit `public/video/home.mp4` |
| Redirects from old addresses (www.armstr.ng, writing.cma.xyz, blog.colinarms.com, cma.xyz, colinarms.com) | `redirect/index.js`, a separate Worker; old paths on armstr.ng itself are in `public/_redirects` |
| Markdown versions of pages, and `/llms.txt`, for agents | `src/pages/*.md.ts` and `src/pages/llms.txt.ts`, served by `src/worker.ts` |
| When a post was last edited (its modified date) | `src/data/posts.ts` |

Publishing, editing, unpublishing or deleting a post on Paragraph rebuilds the site, usually within a few minutes (see Deploy).

## Develop

```sh
npm install
npm run dev       # http://localhost:4321
npm run build     # social preview images, then the site
```

## Deploy

Pushing to `main` deploys the site. Cloudflare's Workers Builds is connected to this repo: it builds each push and reports back as a "Workers Builds: armstrng" check on the commit.

Changes on Paragraph deploy it too. Each build writes `/content-version.txt`: every post's ID and when Paragraph last updated it. Every five minutes, the Worker's cron (`scheduled` in `src/worker.ts`) compares that file with Paragraph's API, and when they differ it POSTs a Workers Builds deploy hook for `main`. The hook's URL is the `DEPLOY_HOOK_URL` Worker secret (`npm run cf -- secret put DEPLOY_HOOK_URL`); without it, the cron does nothing. Paragraph also updates a post's `updatedAt` when its settings change, which starts a build that changes nothing. To run the cron locally, `npm run build`, then `npm run cf -- dev --test-scheduled --var DEPLOY_HOOK_URL:<url>` and open `/cdn-cgi/handler/scheduled?cron=*/5+*+*+*+*`. Paragraph's API caches post lists for ten minutes. Publishing or unpublishing a post clears that cache, so a new post is usually live within about seven minutes (up to five minutes for the cron, about a minute and a half for the build).

Everything deploys to the **Colin Personal** Cloudflare account. Its Wrangler login lives in a separate profile (`~/.config/wrangler-personal`), so the work login in the default profile is never used, and `account_id` in `wrangler.jsonc` pins the account as a second guard.

```sh
npm run cf -- login   # once: authorize the personal account
npm run deploy:www    # the Worker that redirects old addresses to armstr.ng
npm run cf -- tail    # any other wrangler command, same profile
npm test              # where each old address should land
```

Each old hostname is a Custom Domain of the redirect Worker. Cloudflare won't attach one while the hostname still has a DNS record of its own, so delete that record first. Keep zone redirect rules off these hostnames too: they run before Workers.

## Search

Every page's structured data is one connected graph built in `src/lib/schema.ts`: the home page is a `ProfilePage` about Colin (with his profiles and press as `sameAs` and `subjectOf`), Paragraph is an `Organization` with Colin as founder (using paragraph.com's own `@id`), posts are `BlogPosting`s with breadcrumbs, and photos are credited to Colin. Post descriptions come from each post's subtitle and opening sentences (`postDescription` in `src/lib/format.ts`).

A post's modified date, in its structured data and the sitemap's `lastmod`, is its publishing date unless `src/data/posts.ts` says its text changed later. Paragraph's own `updatedAt` also moves when a post's settings change, so it isn't used. Other pages have no `lastmod`.

Within five minutes of a deploy, the pages it added, changed or removed go to [IndexNow](https://www.indexnow.org), which Bing (and through it Copilot and ChatGPT search), Yandex, Seznam, Naver and Yep share. Each build writes `/page-hashes.json`: every page in the sitemap, with a hash of its Markdown version (`scripts/page-hashes.mjs`). So a page counts as changed when its title, description or copy does, not its markup, and every page in the sitemap needs a Markdown version or the build fails. The Worker's cron (`src/lib/indexnow.ts`) compares those hashes with the ones it last sent, kept in the `INDEXNOW` KV namespace, and sends the pages that differ. Bing's endpoints answer every request from a Worker with a 429, so it falls back to Yandex, Seznam and then Yep, which pass submissions on to Bing. If they all refuse, it tries again an hour later. The key file search engines check is `/<key>.txt` (`src/pages/[key].txt.ts`). To see what it last sent and how IndexNow answered: `npm run cf -- kv key get state --binding INDEXNOW --remote`. Cloudflare's Crawler Hints is also on for the zone, but showed no sign of sending these pages.

## Agents

Every page has a Markdown version built beside it (`/writing` → `/writing.md`, and `/index.md` for the home page), with the page's content and none of its markup. `src/worker.ts` serves it at that address, and at the page's own address when a request's `Accept` header prefers `text/markdown`, as Claude Code and other coding agents do. Browsers never ask for it. Only the pages and their `.md` files go through the Worker (`assets.run_worker_first` in `wrangler.jsonc`); add a new page there too. `/llms.txt` is a plain summary of who Colin is, with links to each page's Markdown. The home page's Markdown repeats its bio, and each page's repeats its copy, so change both together.

`~/src/personal/AGENTS.md` has the research behind this, and the conventions heade.rs, Draftside and Council share.

## Configuration

`PARAGRAPH_API_KEY` lets `/api/subscribe` add subscribers. Set it as a Worker secret (`npx wrangler secret put PARAGRAPH_API_KEY`) and, for local development, in `.dev.vars`. Subscribe requests are limited to five per visitor per minute by the `SUBSCRIBE_LIMIT` rate limiter in `wrangler.jsonc`.
