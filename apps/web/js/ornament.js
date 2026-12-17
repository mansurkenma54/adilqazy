// Draws a file's fingerprint as a felt-carpet ornament, so people can compare two
// fingerprints by eye. It is a picture of the hash; the real check is always exact.

const SIZE = 6; // cells in one quarter, mirrored into a 12 x 12 carpet
const COLORS = ['#1b1f6b', '#1b1f6b', '#1b1f6b', '#b81a35'];

// Shapes fill a 1 x 1 cell whose first corner is at 0,0.
const SHAPES = [
  '',
  'M0 0H1A1 1 0 0 1 0 1Z',
  'M0 0A1 1 0 0 1 1 1A1 1 0 0 1 0 0Z',
  'M0 0H1V1Z',
  'M0 0H1V1H0Z',
  'M1 0A1 1 0 0 1 0 1V.5A.5 .5 0 0 0 .5 0Z',
  'M0 0H1A1 1 0 0 0 0 1Z',
  'M.5 0A.5 .5 0 0 1 .5 1A.5 .5 0 0 1 .5 0Z',
];

export function ornament(hash) {
  const bits = [...hash].map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join('');
  let quarter = '';
  for (let i = 0; i < SIZE * SIZE; i++) {
    const value = parseInt(bits.slice(i * 7, i * 7 + 7), 2);
    const shape = SHAPES[value & 7];
    if (!shape) continue;
    const turn = ((value >> 3) & 3) * 90;
    const color = COLORS[(value >> 5) & 3];
    const x = i % SIZE;
    const y = Math.floor(i / SIZE);
    quarter += `<path fill="${color}" stroke="${color}" stroke-width=".015" transform="translate(${x} ${y}) rotate(${turn} .5 .5)" d="${shape}"/>`;
  }
  const sides = ['', 'translate(12 0) scale(-1 1)', 'translate(0 12) scale(1 -1)', 'translate(12 12) scale(-1 -1)']
    .map((move) => `<g transform="${move}">${quarter}</g>`).join('');
  const svg = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 14 14" class="ornament" role="img"><path fill="#1b1f6b" d="M-1-1H13V13H-1Z"/><path fill="#f4b223" d="M-.5-.5H12.5V12.5H-.5Z"/>${sides}</svg>`,
    'image/svg+xml').documentElement;
  svg.setAttribute('aria-label', hash.slice(0, 8));
  return document.importNode(svg, true);
}
