// The little drawing over the temperature in the footer, one for each kind of
// weather. Footer.astro moves them. Rain falls past the bottom
// edge, to land on the words.
export type FooterScene = 'rain' | 'wind' | 'sun' | 'cloud' | 'star' | 'mist' | 'air'

const times = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join('')
/** Spread without a pattern to see: steps of the golden ratio. */
const spread = (i: number) => (i * 0.618034 + 0.13) % 1

const star = (x: number, y: number, r: number, i: number) => {
  const w = r * 0.16
  return `<path class="glint" style="--i:${i}" d="M${x} ${y - r}L${x + w} ${y - w}L${x + r} ${y}L${x + w} ${y + w}L${x} ${y + r}L${x - w} ${y + w}L${x - r} ${y}L${x - w} ${y - w}Z"/>`
}
const cloud = 'M7 20.5h17a5.6 5.6 0 0 0 1-11.1 8.6 8.6 0 0 0-16.6-1.6A6.4 6.4 0 0 0 7 20.5z'

export const DRAWINGS: Record<FooterScene, string> = {
  rain: times(19, (i) => {
    const x = (i * 10.3 - 62).toFixed(1)
    const blue = i % 4 === 1 ? ' blue' : ''
    return `<g class="drop${blue}" style="--wait:${spread(i).toFixed(2)};--pace:${(0.9 + 0.5 * spread(i + 5)).toFixed(2)}" transform="translate(${x} 0)"><path class="fall" d="M0 -9v8"/><path class="splash" d="M-3.2 -2.600l-1.4 -1.600M0 -3.600v-2M3.2 -2.600l1.4 -1.6"/></g>`
  }),
  wind:
    times(3, (i) => {
      const y = [9, 18, 27][i]
      const [from, to] = [[34, 112], [4, 124], [46, 104]][i]
      const r = [4.5, 5.5, 3.6][i]
      return `<path class="gust${i === 1 ? ' blue' : ''}" pathLength="1" style="--i:${i}" d="M${from} ${y + 1}C${from + 24} ${y - 3} ${to - 30} ${y + 4} ${to} ${y}a${r} ${r} 0 1 0 -${r} -${r}"/>`
    }) + '<path class="leaf" d="M-5 0C-2 -3.4 3 -3.4 6 0C3 3.4 -2 3.4 -5 0ZM-5 0h-3"/>',
  sun: `<g transform="translate(112 17)"><circle class="disc" r="6.5"/><g class="rays">${times(16, (i) => `<path d="M0 -9.500v-${i % 2 ? 2 : 4.2}" transform="rotate(${i * 22.5})"/>`)}</g></g>`,
  cloud: `<g class="drift far" transform="translate(58 1)"><path d="${cloud}" transform="scale(.72)"/></g><g class="drift" transform="translate(92 6)"><path d="${cloud}"/></g>`,
  star: [[14, 20, 2.6], [38, 8, 4.2], [63, 24, 3], [84, 12, 5.6], [104, 26, 2.4], [123, 9, 3.8]].map(([x, y, r], i) => star(x, y, r, i)).join('') + times(9, (i) => `<circle class="speck" cx="${(132 * spread(i)).toFixed(0)}" cy="${(4 + 26 * spread(i * 3 + 2)).toFixed(0)}" r=".7"/>`),
  mist: times(5, (i) => `<path class="bank" style="--i:${i}" d="M${[22, 48, 4, 66, 30][i]} ${6 + i * 6}h${[64, 70, 92, 54, 88][i]}"/>`),
  air: times(2, (i) => `<path class="bank" style="--i:${i}" d="M${[14, 40][i]} ${[14, 24][i]}c15 -6 30 -6 45 0s30 6 45 0"/>`),
}
