// start.js: what stands where no picture is yet: some words to try, each with the picture that they make, and what the
// place is for.
import { html } from '../~kit/html.js'

// Each of these was drawn by Imagine's own model from exactly these words, in this size, from this seed.
export const SAMPLES = [
  { id: 'lighthouse', words: 'A lighthouse on a rocky cliff at dusk, its beam over a calm sea, wide view, photograph', width: 1280, height: 720, seed: 21 },
  { id: 'robot', words: 'A small blue robot watering a plant, matte clay render, soft studio light, plain cream background', width: 1024, height: 1024, seed: 9 },
  { id: 'harbor', words: 'A small fishing harbor at dawn, flat vector illustration, calm teal and sand colors, simple shapes', width: 1024, height: 640, seed: 11 },
  { id: 'square', words: 'Isometric illustration of a small town square with a cafe, trees and a tram, soft pastel colors, clean shapes', width: 1024, height: 1024, seed: 14 },
  { id: 'mountains', words: 'Layered mountains in morning fog, minimal gouache painting, muted blue and ochre', width: 1280, height: 720, seed: 5 },
  { id: 'waves', words: 'Abstract background of soft flowing paper waves in warm sand and coral, subtle shadows, minimal', width: 1536, height: 640, seed: 2 },
]
const at = ({ id }) => new URL(`../samples/${id}.webp`, import.meta.url).href

// firstDrawing shows them: a press puts the words, the size and the seed before the person.
export const firstDrawing = (take) =>
  html`<section class="first" aria-labelledby="first-title">
    <h2 id="first-title">Words to try</h2>
    <div class="samples">${SAMPLES.map((one) => html`<button type="button" class="sample" @click=${() => take(one)}><img src=${at(one)} alt="" width=${one.width} height=${one.height} loading="lazy"><span>${one.words}</span></button>`)}</div>
    <p class="fd-caption">Imagine’s own model drew each of them from its words.</p>
  </section>`

export const firstPictures = ({ project, heavy, files }) =>
  heavy
    ? html`<fd-empty heading="Nothing heavy" description="Every picture here loads quickly on a page."></fd-empty>`
    : html`<fd-empty heading=${files?.late ? 'No pictures found' : `${project?.name ?? 'The project'} has no pictures yet`} description=${files?.late ? files.missing : 'Draw one, and keep it: it becomes a file of the project.'}></fd-empty>`
