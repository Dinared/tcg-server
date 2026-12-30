/** Original 24-unit silhouettes shared by the card preview and the canvas card face. */
interface Energy { name: string; color: string; sectors?: string[]; path: string }
const types: Record<string, Energy> = {
  G: { name: 'Grass', color: '#88df66', path: 'M5 17Q2 6 19 5Q20 21 7 19L16 8Z' },
  R: { name: 'Fire', color: '#ff7960', path: 'M10 21C1 18 6 10 8 9Q8 13 10 13Q14 9 10 3Q17 5 16 13L19 10Q22 18 14 21Q16 18 12 14Q9 18 10 21' },
  W: { name: 'Water', color: '#5ccaff', path: 'M12 3Q19 11 19 14A7 7 0 0 1 5 14Q5 11 12 3M8 13Q7 18 13 18Q10 16 10 13Z' },
  L: { name: 'Lightning', color: '#ffdf49', path: 'M12 3H18L13 10H20L7 22L10 14H5Z' },
  P: { name: 'Psychic', color: '#da9bff', path: 'M2 12Q12 -1 22 12Q12 25 2 12M7.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0' },
  F: { name: 'Fighting', color: '#ffa158', path: 'M5 10V7H8V10ZM9 10V5H12V10ZM13 10V5H16V10ZM17 10V7H20V10ZM4 11H13L11 14H8L12 16L15 11H20V14L16 18V20H8V18L4 14Z' },
  D: { name: 'Darkness', color: '#5795ac', path: 'M15 4A8.5 8.5 0 1 0 20 15A7 7 0 0 1 15 4M17 6L18 9L21 10L18 11L17 14L16 11L13 10L16 9Z' },
  M: { name: 'Metal', color: '#b9c9d4', path: 'M3 12L7.5 4H16.5L21 12L16.5 20H7.5ZM8 12L10 16H14L16 12L14 8H10Z' },
  Y: { name: 'Fairy', color: '#ff9dcc', path: 'M12 3Q14 10 21 12Q14 14 12 21Q10 14 3 12Q10 10 12 3M5 5L10 7L7 10ZM19 5L14 7L17 10Z' },
  N: { name: 'Dragon', color: '#ebbe52', path: 'M4 18L6 12L11 8L7 4L15 6L19 4L17 9L21 13L17 12L19 18L14 14L9 15L7 19ZM10 11L15 9L14 12Z' },
  C: { name: 'Colorless', color: '#f0f1f6', path: 'M12 2L15 9L22 9L16.5 14L18 21L12 17L6 21L7.5 14L2 9L9 9Z' },
}

function unit(letters: string): Energy {
  const trio = [...letters].map(letter => types[letter])
  return { name: 'Unit Energy – ' + trio.map(t => t.name).join(', '), color: '#131a25',
    sectors: trio.map(t => t.color), path: 'M11 1H13V11.4L22 16.6L21 18.4L12 13.2L3 18.4L2 16.6L11 11.4Z' }
}

const symbols: Record<string, Energy> = {
  '[-]': { name: 'No energy cost', color: '#eff4fa', path: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M6 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0' },
  '[+]': { name: 'Extra energy bonus', color: '#75e8e3', path: 'M10 4H14V10H20V14H14V20H10V14H4V10H10Z' },
  '{*}': { name: 'Prism Star', color: '#a6efff', path: 'M12 1L22 12L12 23L2 12ZM12 6Q13 11 18 12Q13 13 12 18Q11 13 6 12Q11 11 12 6' },
  '{star}': { name: 'Gold Star', color: '#ffcf47', path: 'M12 2L15 9L22 9L16.5 14L18 21L12 17L6 21L7.5 14L2 9L9 9ZM12 8L13.4 11H16.5L14 13L14.7 16L12 14.4L9.3 16L10 13L7.5 11H10.6Z' },
  '[LPM]': unit('LPM'), '[GRW]': unit('GRW'), '[FDY]': unit('FDY'),
}

export function energyParts(text: string, enabled = false): (string | Energy)[] {
  if (!enabled) return [text]
  const parts: (string | Energy)[] = []
  let end = 0
  for (const m of text.matchAll(/(?<!\bUnown[ \t]+)\[[A-Z+-]+\]|\{(?:[A-Z]|\*|star)\}/g)) {
    const icon = symbols[m[0]] ?? (m[0].length === 3 && types[m[0][1]])
    if (!icon) continue
    if (m.index > end) parts.push(text.slice(end, m.index))
    parts.push(icon)
    end = m.index + m[0].length
  }
  if (end < text.length) parts.push(text.slice(end))
  return parts
}

/** Resolve names such as Unown [D] before wrapping the canvas text into words. */
export function* energyWords(text: string, enabled = false) {
  let word: (string | Energy)[] = []
  for (const part of energyParts(text, enabled)) {
    if (typeof part !== 'string') { word.push(part); continue }
    for (const piece of part.split(/([ \n])/)) {
      if (piece === ' ' || piece === '\n') {
        if (word.length) yield word
        word = []
        if (piece === '\n') yield '\n'
      } else if (piece) word.push(piece)
    }
  }
  if (word.length) yield word
}

export function drawEnergy(g: CanvasRenderingContext2D, icon: Energy, x: number, y: number, size: number) {
  g.save()
  g.translate(x, y); g.scale(size / 24, size / 24)
  g.fillStyle = icon.color
  g.beginPath(); g.arc(12, 12, 11.5, 0, 2 * Math.PI); g.fill()
  if (icon.sectors) {
    const third = 2 * Math.PI / 3
    icon.sectors.forEach((color, i) => {
      g.fillStyle = color
      g.beginPath(); g.moveTo(12, 12); g.arc(12, 12, 10.5, i * third - Math.PI / 2, (i + 1) * third - Math.PI / 2); g.fill()
    })
  }
  g.fillStyle = '#131a25'; g.fill(new Path2D(icon.path), 'evenodd')
  g.restore()
}

export function energyText(text: string, enabled = false) {
  return energyParts(text, enabled).map(part => {
    if (typeof part === 'string') return part
    const icon = document.createElement('canvas')
    icon.width = icon.height = 64
    icon.className = 'energy'; icon.role = 'img'; icon.ariaLabel = icon.title = part.name
    drawEnergy(icon.getContext('2d')!, part, 0, 0, icon.width)
    return icon
  })
}
