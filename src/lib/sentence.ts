// The sentence on /weather, whose live parts are blue, with a small moving
// drawing of the weather in it. It's written as plain text, with *stars* around
// each live part and ~ where the drawing goes. The server and the page's script
// both draw it from that.
import { sunAt } from './sky.ts'

export type Glyph = 'rain' | 'wind' | 'sun' | 'cloud' | 'star' | undefined

const wave = (y: number, i: number) => `<path style="--i:${i}" pathLength="1" d="M1 ${y}c4-4 7-4 11 0s7 4 11 0"/>`
const DRAWINGS: Record<Exclude<Glyph, undefined>, string> = {
  rain: [3, 8, 13, 18, 23].map((x, i) => `<path style="--i:${(i * 2) % 5}" d="M${x} 1l-1.2 7"/>`).join(''),
  wind: [6, 12, 18].map(wave).join(''),
  sun: `<circle cx="12" cy="12" r="4.6" fill="currentColor"/><g>${Array.from({ length: 12 }, (_, i) => `<path d="M12 1.2v${i % 2 ? 2 : 3.4}" transform="rotate(${i * 30} 12 12)"/>`).join('')}</g>`,
  cloud: '<path d="M6.5 18.5a4.3 4.3 0 0 1-.3-8.6 6 6 0 0 1 11.5-1.1 4.9 4.9 0 0 1 .3 9.7z"/>',
  star: '<path fill="currentColor" stroke="none" d="M12 1l1.7 9.3 9.3 1.7-9.3 1.7L12 23l-1.7-9.3L1 12l9.3-1.7z"/>',
}

/**
 * Sunny or cloudy, by day. The station can't see the sky, so only when the
 * light it measures is clearly one or the other for how high the sun is.
 */
export function lightOf(at: number, light: number | null | undefined) {
  const up = sunAt(at).height
  if (typeof light !== 'number' || up < 3) return undefined
  const share = light / (1000 * Math.sin((up * Math.PI) / 180))
  return share > 0.45 ? 'sunny' : share < 0.3 && up > 12 ? 'cloudy' : undefined
}

/** The drawing for a moment. */
export function glyphOf(word: string, at: number, light: number | null | undefined): Glyph {
  if (/(raining|drizzling)$/.test(word)) return 'rain'
  if (/(windy|breezy)$/.test(word)) return 'wind'
  if (sunAt(at).height < -5) return 'star'
  const sky = lightOf(at, light)
  return sky && (sky === 'sunny' ? 'sun' : 'cloud')
}

/** "and raining", with its last word live and the drawing after it. */
export const liveWord = (word: string) => (word ? ` ${word.replace(/\S+$/, '*$&*')}~` : '~')
export const plain = (text: string) => text.replace(/[*~]/g, '')
export const sentenceHtml = (text: string, glyph: Glyph) =>
  text
    .replace(/\*(.+?)\*/g, '<em class="live">$1</em>')
    .replace('~', glyph ? `&nbsp;<svg class="glyph ${glyph}" viewBox="0 0 24 24" aria-hidden="true">${DRAWINGS[glyph]}</svg>` : '')
