// The typefaces that the page brings (theme/tokens.css). What measures words, or draws them into a picture, waits for them
// first, and never longer than it is given: a page in the system's faces is better than one that does not come.

const bare = (name: string) => name.trim().replace(/^(["'])(.*)\1$/, '$2')

// faces waits until those of the page's faces that a list of families (as CSS writes it) names are here, or `most`
// milliseconds.
export async function faces(families: string, most: number): Promise<void> {
  const names = families.split(',').map(bare)
  const wanted = [...(document.fonts ?? [])].filter((face) => names.includes(bare(face.family)) && face.status !== 'loaded')
  if (!wanted.length) return
  await Promise.race([Promise.allSettled(wanted.map((face) => face.load())), new Promise((over) => setTimeout(over, most))])
}
