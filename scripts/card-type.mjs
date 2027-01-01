// The lettering and the moon for the weather's share card (src/lib/card.ts),
// drawn at build time so the Worker only has to stamp them: Newsreader, a piece
// at a time, each as coverage. Written to public/og/weather-type.bin.
import { Resvg } from '@resvg/resvg-js'
import sharp from 'sharp'
import { join } from 'node:path'
import { LETTERING } from '../src/lib/card.ts'
import { packStamps } from '../src/lib/png.ts'

const ROOT = join(import.meta.dirname, '..')
const file = (name) => join(import.meta.dirname, 'fonts', `Newsreader-${name}.ttf`)
const STYLES = {
  number: { font: 'Light', weight: 300, size: 372 },
  word: { font: 'Italic', weight: 400, style: 'italic', size: 50 },
  words: { font: 'Light', weight: 300, size: 50 },
  mark: { font: 'Medium', weight: 500, size: 30 },
  ng: { font: 'Medium', weight: 500, size: 30 },
  small: { font: 'Regular', weight: 400, size: 27 },
}

function draw(text, { font, weight, style = 'normal', size }) {
  const pad = Math.ceil(size / 2)
  const width = Math.ceil(size * (text.length * 0.75 + 1)) + pad
  const height = Math.ceil(size * 1.6)
  const baseline = Math.ceil(size * 1.1)
  // `pixels` copies the picture each time it's read, so it's read once.
  const render = (words) =>
    new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text xml:space="preserve" x="${pad}" y="${baseline}" font-family="Newsreader" font-weight="${weight}" font-style="${style}" font-size="${size}" style="font-variant-numeric: lining-nums">${words}</text></svg>`,
      { font: { fontFiles: [file(font)], loadSystemFonts: false, defaultFontFamily: 'Newsreader' } },
    ).render().pixels
  const image = render(text)
  const ink = (x, y, pixels = image) => pixels[(y * width + x) * 4 + 3]
  let [left, right, top, bottom] = [width, -1, height, -1]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (ink(x, y)) [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)]
  if (right < 0) throw new Error(`Nothing was drawn for "${text}"`)
  // How far the pen moves: where a mark lands after the piece, less where it lands alone.
  const edge = (words) => {
    const pixels = render(words)
    for (let x = width - 1; x >= 0; x--) {
      let most = 0
      for (let y = 0; y < height; y++) most = Math.max(most, ink(x, y, pixels))
      if (most) return x + most / 255
    }
    return 0
  }
  const data = new Uint8Array((right - left + 1) * (bottom - top + 1))
  for (let y = top, i = 0; y <= bottom; y++) for (let x = left; x <= right; x++) data[i++] = ink(x, y)
  return {
    width: right - left + 1,
    height: bottom - top + 1,
    left: left - pad,
    top: baseline - top,
    advance: Number((edge(`${text}|`) - edge('|')).toFixed(2)),
    data,
  }
}

export async function cardType() {
  const stamps = {}
  for (const [style, pieces] of Object.entries(LETTERING)) for (const piece of pieces) stamps[`${style}/${piece}`] = draw(piece, STYLES[style])
  const size = 112
  const moon = await sharp(join(ROOT, 'src/assets/moon.webp')).resize(size, size).flatten({ background: '#000' }).grayscale().raw().toBuffer()
  stamps['moon/'] = { width: size, height: size, left: 0, top: 0, advance: 0, data: new Uint8Array(moon) }
  const packed = packStamps(stamps).stream().pipeThrough(new CompressionStream('deflate'))
  return Buffer.from(await new Response(packed).arrayBuffer())
}
