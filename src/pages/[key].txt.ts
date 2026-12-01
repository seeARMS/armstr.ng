// The IndexNow key file, at /<key>.txt. Search engines fetch it to check that a
// submission came from this site (see src/lib/indexnow.ts). The key is public
// by design.
import type { APIRoute, GetStaticPaths } from 'astro'
import { INDEXNOW_KEY } from '@/lib/indexnow'

export const prerender = true

export const getStaticPaths: GetStaticPaths = () => [{ params: { key: INDEXNOW_KEY } }]

export const GET: APIRoute = () =>
  new Response(INDEXNOW_KEY, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
