/** A file, or the part of it a Range header asks for, which iOS needs before it will play a video. */
export function sliced(request: Request, body: ArrayBuffer, from: Headers) {
  const headers = new Headers(from)
  headers.set('accept-ranges', 'bytes')
  const size = body.byteLength
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  // "bytes=a-b", "bytes=a-" (to the end) or "bytes=-n" (the last n).
  const start = !range ? 0 : range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range?.[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (range && (start > end || start >= size)) {
    headers.set('content-range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  if (range) headers.set('content-range', `bytes ${start}-${end}/${size}`)
  headers.set('content-length', String(end - start + 1))
  return new Response(request.method === 'HEAD' ? null : body.slice(start, end + 1), { status: range ? 206 : 200, headers })
}
