// looks.js: how a picture is drawn, as words that go behind those of what is on it. Some come with Imagine, each with a
// picture beside it in this folder: the same lighthouse, drawn from the same seed. The person adds their own, and a project
// can have one that everything new in it is drawn in.
export const LOOKS = [
  { id: 'photo', title: 'Photo', words: 'Photograph, natural light, fine detail, shallow depth of field' },
  { id: 'night', title: 'Night film', words: 'Cinematic night scene, deep blues, one warm light, slight film grain' },
  { id: 'flat', title: 'Flat', words: 'Flat vector illustration, few clean shapes, limited palette, no outlines' },
  { id: 'isometric', title: 'Isometric', words: 'Isometric illustration, soft pastel colors, clean edges, plain background' },
  { id: 'clay', title: 'Clay', words: 'Matte clay 3D render, rounded shapes, soft studio light, plain background' },
  { id: 'papercut', title: 'Paper cut', words: 'Layered paper cut art, soft shadows between the layers' },
  { id: 'line', title: 'Ink line', words: 'Fine black ink line drawing on white paper, no shading' },
  { id: 'pencil', title: 'Pencil', words: 'Colored pencil drawing on white paper, visible strokes' },
  { id: 'watercolor', title: 'Watercolor', words: 'Loose watercolor painting on textured paper, soft edges' },
  { id: 'gouache', title: 'Gouache', words: 'Gouache painting, matte layered shapes, muted colors' },
  { id: 'linocut', title: 'Linocut', words: 'Linocut print, bold carved lines, two ink colors on cream paper' },
  { id: 'poster', title: 'Poster', words: 'Retro travel art, bold simplified shapes, few flat colors, warm paper grain' },
  { id: 'comic', title: 'Comic', words: 'Comic book panel, inked outlines, flat colors, halftone dots' },
  { id: 'pixel', title: 'Pixel art', words: 'Pixel art, 16-bit game style, limited palette, crisp pixels' },
  { id: 'blueprint', title: 'Blueprint', words: 'Technical blueprint drawing, thin white lines on deep blue paper' },
  { id: 'abstract', title: 'Abstract', words: 'Abstract composition of simple geometric shapes, calm colors, much empty space' },
]
const OWN = { key: 'looks', scope: 'global' }
const HERE = { key: 'look', scope: 'project' }
const LONG = 300 // characters of a look's words

const listIn = (value) => (Array.isArray(value) ? value.filter((one) => ['id', 'title', 'words'].every((field) => typeof one?.[field] === 'string')) : [])
const fresh = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

export const sampleOf = ({ id }) => new URL(`./${id}.webp`, import.meta.url).href

// told is what the engine gets to read: what is on the picture, then how it is drawn.
export const told = (words, look) => (look ? `${words.trim().replace(/[\s.,;:]+$/, '')}. ${look.words}` : words.trim())

export class Looks {
  constructor(bridge) {
    this.bridge = bridge
    this.own = [] // the person's: {id, title, words}
    this.here = null // the id of the one that this project's pictures are drawn in
  }

  async load({ project = true } = {}) {
    const [own, here] = await Promise.all([this.bridge.store.get(OWN), project ? this.bridge.store.get(HERE) : { value: null }])
    this.own = listIn(own.value)
    this.here = this.find(here.value)?.id ?? null
    return this
  }

  get all() {
    return [...this.own, ...LOOKS]
  }

  // find is a look by its id, or by its name as a person or an AI says it.
  find(said) {
    const name = String(said ?? '').trim().toLowerCase()
    return this.all.find((one) => one.id === name) ?? this.all.find((one) => one.title.toLowerCase() === name) ?? null
  }

  // save keeps a look: the one of that id with what it is called and says by now, or else the one of that name, or a new one.
  async save({ id = null, title, words }) {
    const [name, line] = [title.trim().slice(0, 40), words.replace(/\s+/g, ' ').trim().slice(0, LONG)]
    if (!name || !line) throw new Error('A look needs a name, and the words that say how a picture is drawn.')
    const look = { id: id ?? fresh(), title: name, words: line }
    await this.change((own) => {
      const named = own.find((one) => one.title.toLowerCase() === name.toLowerCase())
      if (id && named && named.id !== id) throw new Error(`${named.title} is another look of yours. Give this one a name of its own.`)
      const before = own.find((one) => one.id === (id ?? named?.id))
      if (!before) return [look, ...own]
      look.id = before.id
      return own.map((one) => (one === before ? look : one))
    })
    return look
  }

  async remove(id) {
    await this.change((own) => own.filter((one) => one.id !== id))
    if (this.here === id) this.here = null
  }

  // change has the person's looks as they are kept by now, for another window or an AI may have added one since.
  async change(work) {
    this.own = await this.bridge.store.update(OWN, (value) => work(listIn(value)))
  }

  async use(id) {
    this.here = id
    if (id) await this.bridge.store.set({ ...HERE, value: id })
    else await this.bridge.store.remove(HERE)
  }
}
