// sets.js: files that come from outside together. Many programs write a model as several: a .gltf with its numbers and its
// pictures beside it, an .obj with its colours in an .mtl. Where such others came along, they and the model are one .glb
// from then on, which has them all in it.
import { baseOf, titleOf } from '../doc/library.js'
import { Aside } from './aside.js'
import { KINDS, documentOf } from './files.js'
import { kindOfFile, packed } from './pack.js'

const PARTS = { bin: '.gltf', mtl: '.obj' } // kinds that are nothing by themselves, with what names them
const lost = 'did not come along: take both, or the folder that they are in'

// joined takes files as they came, [{ path, read }], where path is the way in the folder that they came in, and read gives
// the bytes. It answers { files, left }: as many or fewer of the same, and what of them did not come along. An error says
// with folder that the folder they lie in would do. start gives a worker that runs worker.js.
export async function joined(files, start) {
  const aside = new Aside(start)
  const used = new Set()
  const made = new Map()
  const left = []
  try {
    const models = files.filter(({ path }) => KINDS.includes(kindOfFile(path)))
    // Where nothing else came along there is nothing to join, but a .gltf may say that it misses something.
    for (const one of models.length < files.length ? models : models.filter(({ path }) => kindOfFile(path) === 'gltf')) {
      const own = new Set()
      const beside = async (path) => {
        const same = files.filter((other) => baseOf(other.path).toLowerCase() === baseOf(path).toLowerCase())
        const it = same.find((other) => other.path === path) ?? (same.length === 1 ? same[0] : null)
        if (!it) throw Object.assign(new Error('it did not come along'), { lost })
        own.add(it)
        return it.read()
      }
      const not = []
      const doc = await documentOf(await one.read(), one.path, beside, aside, not)
      if (!own.size) continue
      for (const it of own) used.add(it)
      left.push(...not)
      const bytes = packed(doc)
      made.set(one, { path: `${titleOf(one.path)}.glb`, read: async () => bytes })
    }
  } finally {
    aside.end()
  }
  const alone = files.find((one) => kindOfFile(one.path) in PARTS && !used.has(one) && !one.path.includes('/'))
  if (alone) throw Object.assign(new Error(`${alone.path} is a part of a model: take it together with the ${PARTS[kindOfFile(alone.path)]} that names it, or the folder that they are in`), { folder: true })
  return { files: files.filter((one) => !used.has(one)).map((one) => made.get(one) ?? one), left }
}
