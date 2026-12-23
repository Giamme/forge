// obj.js: the text of an .obj as bodies. A large one is read beside the page (aside.js), so what is read is plain numbers,
// which go from there to the page, and grouped makes of them what three.js has.
import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OBJLoader } from '../vendor/three.js'

const LARGE = 1_000_000 // bytes from which on reading the text would hold up the page

// textOf reads the text, as work.js wants it: [{ name, lines, groups, looks, numbers }]. looks are the materials by name, and
// numbers those of each corner: { position: [Float32Array, 3], … }.
export function textOf({ bytes }) {
  const made = new OBJLoader().parse(new TextDecoder().decode(bytes)).children.map(({ name, isMesh, geometry, material }) => ({
    name,
    lines: !isMesh,
    groups: geometry.groups,
    looks: [material].flat().map((one) => one.name),
    numbers: Object.fromEntries(Object.entries(geometry.attributes).map(([key, { array, itemSize }]) => [key, [array, itemSize]])),
  }))
  return { made, memory: [...new Set(made.flatMap(({ numbers }) => Object.values(numbers).map(([array]) => array.buffer)))] }
}

// readObj reads the bytes of an .obj as a group of three.js. aside is what works beside the page.
export const readObj = async (bytes, aside) => grouped(bytes.length > LARGE ? await aside.ask('obj', { bytes }) : textOf({ bytes }).made)

// grouped is what was read as a group of three.js, each body under its name. A look that several of them have is one.
function grouped(bodies) {
  const known = new Map()
  const look = (name, lines, coloured) => {
    const key = `${lines} ${coloured} ${name}`
    if (!known.has(key)) known.set(key, Object.assign(lines ? new LineBasicMaterial() : new MeshBasicMaterial(), { name, vertexColors: coloured }))
    return known.get(key)
  }
  const all = new Group()
  for (const { name, lines, groups, looks, numbers } of bodies) {
    const geometry = new BufferGeometry()
    for (const [key, [array, size]] of Object.entries(numbers)) geometry.setAttribute(key, new BufferAttribute(array, size))
    for (const { start, count, materialIndex } of groups) geometry.addGroup(start, count, materialIndex)
    const own = looks.map((one) => look(one, lines, 'color' in numbers))
    const material = own.length === 1 ? own[0] : own
    all.add(Object.assign(lines ? new LineSegments(geometry, material) : new Mesh(geometry, material), { name }))
  }
  return all
}
