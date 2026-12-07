// Tells Paragraph that someone read a post here, so its Analytics, first-day
// recap and weekly report count readers on armstr.ng, not only on
// paragraph.com. Paragraph's instructions:
// https://docs.paragraph.com/publishing/website#count-article-views
const ENDPOINT = 'https://api.paragraph.com/metrics/post-track'

/** Counts one view of a post. Call it once per page load. */
export function countView(blogId: string, postId: string) {
  // Only the live site: Workers Builds previews and local builds would
  // inflate the counts. navigator.webdriver marks automated browsers.
  if (location.hostname !== 'armstr.ng' || navigator.webdriver) return

  const send = () => {
    // text/plain, so the request needs no CORS preflight.
    const body = new Blob([JSON.stringify({ blogId, postId, incrementPostView: true })], { type: 'text/plain' })
    if (navigator.sendBeacon?.(ENDPOINT, body)) return
    fetch(ENDPOINT, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {})
  }

  // Chrome prerenders a post when its link is hovered (prefetch in
  // astro.config.mjs). That's a view only once the reader opens it.
  if ((document as Document & { prerendering?: boolean }).prerendering) {
    document.addEventListener('prerenderingchange', send, { once: true })
  } else {
    send()
  }
}
