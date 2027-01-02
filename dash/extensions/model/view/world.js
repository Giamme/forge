// world.js: a scene as three.js has it. show(scene) brings what is there in line with a scene and touches only what
// is another object than before; pose(pose) moves what a clip moves. A copy of an object is a node of its own that
// shares its mesh.
import { filled } from '../doc/fields.js'
import { MATERIAL, PLAIN, glowOf, isBright } from '../doc/looks.js'
import { lightsIn } from '../doc/pair.js'
import { CAMERA, LIGHT, find, kindOf } from '../doc/scene.js'
import { copiesOf, linesFor, localOf, placeOf, placed, tight, turnToward } from '../geo/build.js'
import { NOTHING, RAD, SAME, STILL, boxAfter, boxCentre, boxJoin, boxSize, distance, isNothing, matrixOf, moved, product, round, turnOf } from '../geo/vec.js'
import { picturesOn } from '../in/files.js'
import { looksOf } from '../out/glb.js'
import { isAspect } from '../paint/coats.js'
import { Bends, holdOf } from '../rig/bend.js'
import { solved } from '../rig/solve.js'
import { BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, FrontSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PointLight, Quaternion, Raycaster, Scene, SpotLight, Vector2, Vector3 } from '../vendor/three.js'
import { bend, bonesForm, boxBy, drop, flesh, held, linesBy, placesOn, weightsOn, wornBy } from './flesh.js'
import { meets } from './met.js'
import { checkerOf, edgesOf, freed, linesOf, seamsOf } from './shown.js'

export const MODES = {
  material: { label: 'Materials', about: 'as it will look' },
  clay: { label: 'Clay', about: 'only its form' },
  lines: { label: 'Lines', about: 'its form with its edges' },
  wire: { label: 'Wire', about: 'every triangle' },
  mesh: { label: 'Mesh', about: 'its faces as they were made, open edges in red' },
  relief: { label: 'Relief', about: 'a low light from the side: how a sculpted form goes up and down', shown: 'relief' },
  // The key that goes from one to the next leaves these out: they answer a question that somebody has.
  flat: { label: 'Flat', about: 'its colours and pictures without any light', shown: 'flat', apart: true },
  normals: { label: 'Normals', about: 'each way it looks in its own colour, the back of a face hatched in red', shown: 'normals', apart: true },
  uv: { label: 'UV', about: 'numbered squares that show how a picture lies on it, with its seams', shown: 'uv', apart: true },
  depth: { label: 'Depth', about: 'near is light, far is dark', shown: 'depth', apart: true },
  silhouette: { label: 'Silhouette', about: 'only its outline', shown: 'silhouette', apart: true },
}

// SINGLES are the maps of a texture that show alone on a body, whatever the mode is, and on the square (Coats.flat): the
// numbers of one from black to white. height, edges and hollows are in no file: they are made to be looked at
// (Coats.aspect).
export const SINGLES = {
  colour: { label: 'Colour', about: 'its colour, without any light' },
  roughness: { label: 'Roughness', about: 'dark is smooth and shines, light is rough' },
  metalness: { label: 'Metal', about: 'white is bare metal, black is not' },
  height: { label: 'Height', about: 'light stands out, dark lies deep' },
  normal: { label: 'Normal', about: 'where small bumps lean: red to the right, green up' },
  occlusion: { label: 'Shade', about: 'dark where little light comes to it' },
  glow: { label: 'Glow', about: 'the light that it gives by itself' },
  alpha: { label: 'Alpha', about: 'white is solid, black is a hole' },
  edges: { label: 'Edges', about: 'where the body has edges, which wear goes by' },
  hollows: { label: 'Hollows', about: 'where the body has hollows, which dirt goes by' },
}

const CLAY = { color: '#b9bcc0', roughness: 0.7 }
const BONE = { plain: '#e8b64c', picked: '#ff6a3d' }
const BESIDE = 0.1 // of the size of a sculpt: a light body that stands further from it stands beside it
const THROUGH = 0.015 // of it: how deep in it the edges of the light body are seen
const isBody = (one) => one.isMesh && !one.userData.over // and not what is drawn over one
const NEARLY = 0.999 // of the way to a place: what lies there itself is not in front of it

// mapsOf are the pictures of a material as three.js names them: those of a texture that was made for it, or its own.
function mapsOf({ repeat, offset, turn, ...l }, baked) {
  const own = baked
    ? { map: baked.colour, normalMap: baked.normal, roughnessMap: baked.rough, metalnessMap: baked.rough, aoMap: baked.shade, emissiveMap: baked.glow }
    : { map: l.map, normalMap: l.normalMap, roughnessMap: l.roughnessMap, metalnessMap: l.metalnessMap, aoMap: l.occlusionMap, emissiveMap: l.emissiveMap }
  return Object.entries(own).filter(([, map]) => map).map(([slot, map]) => ({ slot, map, how: { linear: slot !== 'map' && slot !== 'emissiveMap', repeat, offset, turn } }))
}

const isStill = (m) => m === SAME || m.every((n, i) => Math.abs(n - SAME[i]) < 1e-9)

// isWorn says whether a picture of some kind shows what the bodies are made of: one of their form alone does not.
export const isWorn = ({ mode = 'material', map = null, weights = null }) => Boolean(map || mode === 'material' || mode === 'flat') && !weights

// scatters has a material be drawn as what light goes into: how far, and in which colour it comes out again.
function scatters(material, { scattering, scatterColor }) {
  const { r, g, b } = new Color(scatterColor)
  const most = Math.max(r, g, b, 0.01)
  material.defines = { ...material.defines, SCATTERS: '' }
  material.userData.scatters = { x: r / most, y: g / most, z: b / most, w: scattering }
}

// isClear is a material that lets nearly all light through, such as the clear skin of an eye or a pane: it throws no shadow.
const isClear = (look) => (look.transmission ?? 0) >= 0.9 && !look.thickness && !look.attenuationColor

// lightThrough has the clear pieces of a mesh throw no shadow on what lies behind them, while the rest of it does.
function lightThrough(mesh, looks) {
  const set = (material, on) => Object.assign(material, { colorWrite: on, depthWrite: on })
  mesh.onBeforeShadow = (renderer, object, camera, light, form, material, group) => set(material, !(group && isClear(looks[group.materialIndex])))
  mesh.onAfterShadow = (renderer, object, camera, light, form, material) => set(material, true)
}

export class World {
  // patch(material) lets the painter change how a material is drawn; picture(map, how) gives a texture, or null until
  // it has one (Pictures.texture).
  constructor(builder, { patch = () => {}, picture = () => null } = {}) {
    this.builder = builder
    this.patch = patch
    this.picture = picture
    this.three = new Scene()
    this.root = new Group()
    this.three.add(this.root)
    this.nodes = new Map() // the nodes that move, by the name of their object
    this.mode = 'material'
    this.map = null
    this.scene = null
    this.forms = new Map()
    this.looks = new Map()
    this.maps = new WeakMap() // a material -> its pictures: [{ slot, map, how }], slot being what three.js calls it
    this.posed = null
    this.lamps = [] // the scene's own lights
    this.drawn = new Set() // the lines over the bodies, each of which is one body's alone
    this.over = new Map() // the light bodies of which only the edges show, over their sculpts (overIn)
    this.holds = null // the body that a hand is at work on: { name, made, isClay }, made being what it stays until that is done (held.js)
  }

  // shown is how a surface is drawn where that is not as light makes it (shown.js), or undefined.
  get shown() {
    return this.map ? `map ${this.map}` : MODES[this.mode].shown
  }

  get wears() {
    return isWorn(this)
  }

  // ---- in line with a scene ----------------------------------------------------------------------------------

  // weights shows who holds a skin: "all", or the name of one bone, of which it shows how much. map is one of SINGLES, which
  // shows then whatever the mode is.
  show(scene, { mode = this.mode, map = null, seen = null, weights = null } = {}) {
    let anew = mode !== this.mode || map !== this.map || seen !== this.seen || weights !== (this.weights ?? null) || (this.scene && this.scene.materials !== scene.materials)
    this.scene = scene
    this.mode = mode
    this.map = map
    this.seen = seen
    this.weights = weights
    this.used = { forms: new Set(), looks: new Set() }
    const over = overIn(scene, this.builder, seen)
    if (String([...over]) !== String([...this.over])) anew = true
    this.over = over
    this.nodes.clear()
    this.lamps = []
    this.sync(this.root, scene.objects, null, anew, false)
    this.tidy()
    this.paint()
    this.root.updateMatrixWorld(true)
    const pose = this.posed
    this.posed = null
    this.pose(pose)
  }

  // sync makes the nodes in `holder` those of a list of objects.
  sync(holder, list, over, anew, cut) {
    const known = holder.userData.own ?? new Map()
    const next = new Map()
    for (const object of list) {
      if (object.hidden || (this.seen && !this.seen(object))) continue
      const old = known.get(object.name)
      known.delete(object.name)
      const copies = copiesOf(object)
      const record = old && old.copies.length === copies.length && old.kind === kindOf(object) ? old : this.begin(object, copies.length)
      if (record !== old && old) this.end(holder, old)
      next.set(object.name, record)
      const material = object.material ?? over
      const made = this.madeOf(object, material)
      const isClay = this.holds?.name === object.name && Boolean(this.holds.isClay)
      copies.forEach(({ pre, post }, i) => {
        const node = record.copies[i]
        if (node.pre.parent !== holder) holder.add(node.pre)
        if (record.object !== object || anew) {
          setMatrix(node.pre, pre)
          setMatrix(node.post, post)
          this.place(node.own, object)
          if (record.kind === 'light') this.light(node, object)
        }
        if (made && (record.made !== made || record.material !== material || record.isClay !== isClay || anew)) this.fill(node, object, made, material, isClay)
        if (made?.mesh.index.length) this.mark(node)
        if (object.children && !object.join) this.sync(node.post, object.children, material, anew, cut)
        if (record.kind === 'light') this.lamps.push(node.light)
        this.nodes.set(object.name, [...(this.nodes.get(object.name) ?? []), node])
      })
      Object.assign(record, { object, made, material, isClay })
    }
    for (const gone of known.values()) this.end(holder, gone)
    holder.userData.own = next
  }

  // madeOf is what an object is made of; as it will look, with its texture.
  madeOf(object, material) {
    if (this.holds?.name === object.name) return this.holds.made
    const made = this.builder.of(object, this.scene)
    const { coats } = this.builder
    if (!this.wears || !coats) return made
    return (isAspect(this.map) ? coats.aspect(object, made, material, this.scene, this.map) : coats.of(object, made, material, this.scene)) || made
  }

  begin(object, count) {
    const copies = Array.from({ length: count }, (_, copy) => {
      const [pre, own, post] = [new Group(), new Group(), new Group()]
      pre.matrixAutoUpdate = false
      post.matrixAutoUpdate = false
      pre.add(own)
      own.add(post)
      own.userData = { name: object.name, copy }
      return { pre, own, post, copy, mesh: null }
    })
    return { kind: kindOf(object), copies }
  }

  end(holder, record) {
    for (const node of record.copies) {
      holder.remove(node.pre)
      drop(node.mesh)
      node.light?.dispose?.()
      node.pre.traverse((one) => this.bare(one))
    }
  }

  // bare takes the lines from over a body.
  bare(mesh) {
    for (const one of mesh?.children.slice() ?? []) if (this.drawn.delete(one)) freed(one)
  }

  place(own, object) {
    own.position.fromArray(object.position ?? [0, 0, 0])
    own.quaternion.fromArray(turnOf(object.rotation ?? [0, 0, 0]))
    own.scale.fromArray(object.scale ?? [1, 1, 1])
  }

  mark(node) {
    this.used.forms.add(node.mesh?.geometry)
    for (const material of [node.mesh?.material].flat()) this.used.looks.add(material)
  }

  // fill gives a node the mesh of its object with its materials, or in clay.
  fill(node, object, made, over, isClay = false) {
    if (node.mesh) node.post.remove(node.mesh)
    this.bare(node.mesh)
    drop(node.mesh)
    node.mesh = null
    if (!made.mesh.index.length) return
    const real = this.wears && !isClay
    const looks = real ? looksOf(this.scene, object, made, over).map(({ look }) => look) : made.mesh.runs.map(() => CLAY)
    const coloured = this.weights ? Boolean(made.skin) : Boolean(made.mesh.colours) && real
    const materials = looks.map((look) => this.material(look, made.open, coloured && look.colours !== false))
    const mesh = flesh(this.form(made, node.copy), made, node.copy, materials.length === 1 ? materials[0] : materials)
    mesh.castShadow = !looks.every((look) => isBright(look) || isClear(look))
    if (mesh.castShadow && looks.some(isClear)) lightThrough(mesh, looks)
    mesh.receiveShadow = true
    mesh.userData = { name: object.name }
    if (this.mode === 'lines' && !this.map) mesh.add(this.lines(made))
    if (this.over.has(object.name)) {
      Object.assign(mesh, { material: this.unseen ??= new MeshBasicMaterial({ visible: false }), castShadow: false, raycast: () => {} })
      mesh.add(this.edges(made, this.over.get(object.name)))
    } else if (['mesh', 'uv'].includes(this.mode) && !this.map) mesh.add(this.edges(made))
    node.mesh = mesh
    node.post.add(mesh)
  }

  form(made, copy = 0) {
    const { mesh } = made
    const tint = this.weights && made.skin ? weightsOn(made, copy, this.weights) : null
    const key = tint ?? (copy && made.skin?.more ? holdOf(made, copy) : mesh)
    let form = this.forms.get(key)
    if (form) return form
    form = new BufferGeometry()
    form.setAttribute('position', new BufferAttribute(mesh.positions, 3))
    form.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
    form.setAttribute('uv', new BufferAttribute(mesh.uvs, 2))
    if (tint ?? mesh.colours) form.setAttribute('color', new BufferAttribute(tint ?? mesh.colours, 3))
    held(form, made, copy)
    form.setIndex(new BufferAttribute(mesh.index, 1))
    if (mesh.runs.length > 1) mesh.runs.forEach((run, i) => form.addGroup(run.start, run.count, i))
    form.userData.mesh = mesh
    this.forms.set(key, form)
    return form
  }

  lines(made) {
    made.form ??= new BufferGeometry().setAttribute('position', new BufferAttribute(linesFor(made), 3))
    this.lineLook ??= new LineBasicMaterial({ color: '#1b1f1d', transparent: true, opacity: 0.85 })
    const lines = new LineSegments(made.form, this.lineLook)
    lines.raycast = () => {}
    return lines
  }

  // edges are the lines between a body's faces as they were made: a face of four corners has four. In the mode for
  // pictures they are only those where the picture on it is cut. near has all of them
  // seen through what lies up to so many metres before them.
  edges(made, near = 0) {
    const seams = this.mode === 'uv' && !near
    const lines = linesOf(seams ? (made.seams ??= seamsOf(made)) : near ? (made.over ??= edgesOf(made, null, { faced: true })) : (made.edged ??= edgesOf(made)), { fades: !seams, near })
    this.drawn.add(lines)
    return lines
  }

  get isWire() {
    return this.mode === 'wire' && !this.map
  }

  material(look, open, coloured) {
    const { shown } = this
    const key = look.three ? (shown ? `${shown} ${look.three.uuid}` : look.three) : JSON.stringify([look, open, coloured, this.isWire, shown])
    if (this.looks.has(key)) return this.looks.get(key)
    if (look.three) return this.brought(key, look, coloured)
    const l = filled(MATERIAL, look ?? PLAIN)
    const maps = mapsOf(l, look?.baked)
    const material = new MeshPhysicalMaterial({
      color: coloured || (l.map && !look.color) ? '#ffffff' : l.color,
      metalness: l.metalness,
      roughness: Math.max(l.roughness, 0.02),
      emissive: glowOf(look, l),
      emissiveIntensity: l.emissiveIntensity,
      transmission: l.transmission,
      ior: l.ior,
      thickness: l.thickness,
      attenuationColor: l.attenuationColor,
      attenuationDistance: l.attenuationDistance || Infinity,
      dispersion: l.dispersion,
      clearcoat: l.clearcoat,
      clearcoatRoughness: l.clearcoatRoughness,
      sheen: l.sheen,
      sheenRoughness: l.sheenRoughness,
      specularIntensity: l.specularIntensity,
      specularColor: l.specularColor,
      iridescence: l.iridescence,
      iridescenceIOR: 1.3,
      iridescenceThicknessMinimum: Math.min(100, l.iridescenceThickness),
      iridescenceThicknessMaximum: l.iridescenceThickness,
      anisotropy: l.anisotropy,
      anisotropyRotation: l.anisotropyRotation * RAD,
      normalScale: new Vector2(l.normalScale, l.normalScale),
      alphaTest: this.map ? 0 : l.cutout, // a hole is seen as what it says
      side: (l.doubleSided ?? open) || this.isWire || shown === 'normals' ? DoubleSide : FrontSide,
      vertexColors: coloured,
      wireframe: this.isWire,
    })
    if (l.scattering) scatters(material, l)
    if (l.glint) {
      material.defines = { ...material.defines, GLINT: '' }
      material.userData.glint = l.glint
    }
    if (l.sheen) material.sheenColor = l.sheenColor ? new Color(l.sheenColor) : new Color(l.color).multiplyScalar(0.6).addScalar(0.3)
    if (l.opacity < 1 || (look?.clear && !l.cutout)) Object.assign(material, { transparent: true, opacity: l.opacity, depthWrite: l.opacity > 0.5 })
    if (maps.length) this.maps.set(material, maps)
    if (shown === 'uv') Object.assign(material, { map: checkerOf() }).color.set('#ffffff')
    // Edges drawn on a surface need it to stand back a hair.
    if (!this.map && ['lines', 'mesh', 'uv'].includes(this.mode)) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
    material.userData.shown = shown
    this.patch(material)
    this.looks.set(key, material)
    return material
  }

  // paint has the materials show their pictures as they are now: one may come, change or go long after its material was made.
  paint() {
    for (const material of this.looks.values()) {
      for (const { slot, map, how } of this.maps.get(material) ?? []) {
        const texture = this.picture(map, how) ?? null
        if (material[slot] === texture) continue
        if (!material[slot] || !texture) material.needsUpdate = true // it is drawn in another way with one than without
        material[slot] = texture
      }
    }
  }

  // brought is a material as the file has it that it came with.
  brought(key, look, coloured) {
    const material = new MeshPhysicalMaterial()
    if (look.three.isMeshPhysicalMaterial) material.copy(look.three)
    else Object.getPrototypeOf(MeshPhysicalMaterial.prototype).copy.call(material, look.three)
    material.defines = { STANDARD: '', PHYSICAL: '' }
    if (coloured) material.color.set('#ffffff')
    material.vertexColors = coloured
    material.userData.shown = this.shown
    if (look.scattering) scatters(material, look)
    this.patch(material)
    this.looks.set(key, material)
    return material
  }

  light(node, object) {
    const l = filled(LIGHT, object)
    if (node.light) {
      node.post.remove(node.light, node.light.target ?? node.light)
      node.light.dispose?.()
    }
    const kind = { point: PointLight, spot: SpotLight, sun: DirectionalLight }[object.light]
    const light = new kind(l.color, l.intensity)
    if (object.light !== 'sun') {
      light.distance = l.distance
      light.decay = 2
    }
    if (object.light === 'spot') {
      light.angle = Math.min((l.angle * Math.PI) / 360, 1.5)
      light.penumbra = l.soft
    }
    if (light.target) {
      light.target.position.set(0, -1, 0)
      node.post.add(light.target)
      light.position.set(0, 0, 0)
    }
    light.userData = { name: object.name, shadow: l.shadow }
    node.light = light
    node.post.add(light)
  }

  // tidy lets go of what no node uses any more.
  tidy() {
    for (const [mesh, form] of this.forms) {
      if (this.used.forms.has(form) || this.ghosted?.has(form)) continue
      form.dispose()
      this.forms.delete(mesh)
    }
    for (const [key, material] of this.looks) {
      if (this.used.looks.has(material)) continue
      material.dispose()
      this.looks.delete(key)
    }
  }

  // ---- movement ----------------------------------------------------------------------------------------------

  // pose moves the objects a pose names, and puts those of the last one back. At rest bones may do something as well.
  pose(given) {
    const pose = given ?? (this.scene && solved(this.scene, null))
    const byName = new Map()
    if (this.posed || pose) for (const name of new Set([...Object.keys(this.posed ?? {}), ...Object.keys(pose ?? {})])) byName.set(name, pose?.[name] ?? null)
    for (const [name, now] of byName) {
      for (const { own } of this.nodes.get(name) ?? []) {
        const object = this.objectOf(name)
        if (!object) continue
        own.position.fromArray(now?.position ?? object.position ?? [0, 0, 0])
        own.quaternion.fromArray(turnOf(now?.rotation ?? object.rotation ?? [0, 0, 0]))
        own.scale.fromArray(now?.scale ?? object.scale ?? [1, 1, 1])
      }
    }
    this.posed = pose
    this.root.updateMatrixWorld()
    this.aim()
    this.bend()
  }

  // bend has the bodies with bones or forms be as they are in the pose.
  bend() {
    if (!this.scene) return
    this.bends = new Bends(this.scene, this.posed)
    for (const [name, nodes] of this.nodes) {
      for (const { mesh, copy } of nodes) {
        if (!mesh?.flesh) continue
        const { made, warp } = mesh.flesh
        const now = this.bends.of(this.objectOf(name), made, copy)
        bend(mesh, now)
        if (!warp && !now) continue
        this.follow(mesh, this.objectOf(name))
        const lines = mesh.children.find((one) => one.isLineSegments)
        if (!lines) continue
        // Edges are no body: they are put where they are, one by one.
        if (lines.geometry === made.form) lines.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(linesBy(mesh), 3))
        else {
          lines.geometry.attributes.position.array.set(linesBy(mesh))
          lines.geometry.attributes.position.needsUpdate = true
        }
      }
    }
    this.skeleton()
  }

  // follow has the lines between the faces of a body lie where those are now.
  follow(mesh, object) {
    for (const lines of mesh.children.filter((one) => one.userData.over?.groups && this.drawn.has(one))) {
      const made = this.builder.of(object, this.scene)
      const isOver = this.over.has(object.name)
      const next = linesOf((this.mode === 'uv' && !isOver ? seamsOf : edgesOf)(made, placesOn(mesh, made), { faced: isOver }), lines.userData.over)
      lines.geometry.dispose()
      Object.assign(lines, { geometry: next.geometry })
      lines.userData.over = next.userData.over
      next.material.dispose()
    }
  }

  // skeleton shows bones, thin, over all else: all of them for true, or those of some names with all that hang on them, and
  // the picked ones in another colour. null shows none; nothing at all leaves what is shown and puts it where it stands
  // now. It says whether that is another picture for it.
  skeleton(names = this.boned?.names ?? null, picked = this.boned?.picked ?? []) {
    const had = Boolean(this.boned?.mesh.parent)
    if (!names && !had) return false
    const before = JSON.stringify([this.boned?.names, this.boned?.picked])
    this.boned ??= { mesh: Object.assign(new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false })), { renderOrder: 6, frustumCulled: false, raycast: () => {} }) }
    Object.assign(this.boned, { names, picked })
    const list = []
    const { stand } = this.bends
    const go = (object, inside) => {
      const shown = inside || names === true || Boolean(names?.includes(object.name))
      if (object.hidden) return
      if (shown && kindOf(object) === 'bone') {
        const at = stand.of(object.name)
        list.push({ from: at.slice(12, 15), to: moved(at, object.bone), colour: picked.includes(object.name) ? BONE.picked : BONE.plain })
      }
      if (!object.join) for (const child of object.children ?? []) go(child, shown)
    }
    if (names) for (const object of this.scene.objects) go(object, false)
    const { mesh } = this.boned
    mesh.geometry.dispose()
    mesh.geometry = bonesForm(list)
    if (list.length && !mesh.parent) this.three.add(mesh)
    else if (!list.length) mesh.removeFromParent()
    return (had || list.length > 0) && JSON.stringify([names, picked]) !== before
  }

  objectOf(name) {
    if (this.byName?.scene !== this.scene) {
      const all = new Map()
      const go = (list) => {
        for (const object of list) {
          all.set(object.name, object)
          if (object.children) go(object.children)
        }
      }
      go(this.scene.objects)
      this.byName = { scene: this.scene, all }
    }
    return this.byName.all.get(name)
  }

  // ghost shows parts of joins by their names, thin, over all else: they are no bodies of their own in the picture.
  // What is no part of a join is left out. It says whether there are any, or were.
  ghost(names) {
    this.ghosts ??= new Group()
    const had = this.ghosts.children.length > 0
    this.ghosts.clear()
    this.ghosted = new Set()
    this.ghostLook ??= new MeshBasicMaterial({ transparent: true, opacity: 0.16, depthTest: false, depthWrite: false })
    for (const name of names) {
      if (this.nodes.has(name)) continue
      for (const { made, matrix } of this.partsOf(name)) {
        const mesh = new Mesh(this.form(made), this.ghostLook)
        this.ghosted.add(mesh.geometry)
        mesh.matrixAutoUpdate = false
        mesh.matrix.fromArray(matrix)
        Object.assign(mesh, { userData: { name }, renderOrder: 5, raycast: () => {} })
        this.ghosts.add(mesh)
      }
    }
    if (this.ghosts.children.length && !this.ghosts.parent) this.three.add(this.ghosts)
    else if (!this.ghosts.children.length) this.ghosts.removeFromParent()
    this.ghosts.updateMatrixWorld(true)
    return had || this.ghosts.children.length > 0
  }

  // partsOf are the bodies that a join, or a part of one, is made of, where they stand now: [{ name, made, matrix }].
  partsOf(name) {
    const out = []
    const go = (object, matrix) => {
      if (object.hidden) return
      if (object.children) for (const child of object.children) go(child, product(matrix, localOf(child)))
      const made = object.shape && this.builder.of(object, this.scene)
      if (made?.mesh.index.length) out.push({ name: object.name, made, matrix })
    }
    const matrix = this.matrixOf(name)
    const found = matrix && find(this.scene, name)
    if (found) go(found.object, matrix)
    return out
  }

  // aim turns what looks at a point or at another object.
  aim() {
    for (const [name, nodes] of this.nodes) {
      const object = this.objectOf(name)
      if (!object?.look || object.bone) continue // a bone that looks has turned already
      const to = Array.isArray(object.look) ? object.look : this.middleOf(object.look)
      if (!to) continue
      for (const { own } of nodes) {
        const from = new Vector3().setFromMatrixPosition(own.matrixWorld)
        const turn = new Quaternion().fromArray(turnToward(object, from.toArray(), to))
        const over = new Quaternion()
        own.parent.matrixWorld.decompose(new Vector3(), over, new Vector3())
        own.quaternion.copy(over.invert().multiply(turn))
        own.updateMatrixWorld(true)
      }
    }
  }

  // ---- asking ------------------------------------------------------------------------------------------------

  // boxOf is the box around objects with all in them, as they stand now. Of all there is, which every picture asks for, it may be
  // a little wider than that where something is turned.
  boxOf(names) {
    let box = NOTHING
    const around = ({ matrixWorld: { elements } }, own) => boxAfter(elements, own)
    const close = (one, own) => tight(one.matrixWorld.elements, { box: own, mesh: one.flesh?.warp ? wornBy(one).mesh : { positions: one.geometry.attributes.position.array } })
    const add = (three, of) =>
      three.traverseVisible((one) => {
        if (one.isMesh && one.geometry.userData.mesh) box = boxJoin(box, of(one, boxBy(one)))
      })
    if (!names) add(this.root, around)
    else for (const name of names) for (const { own } of this.nodes.get(name) ?? []) add(own, close)
    return box
  }

  // pointsOf are places on the surface of objects as they stand now, a few thousand at most, one after the other.
  pointsOf(names) {
    const meshes = names ? this.meshesOf(names) : []
    if (!names) this.root.traverseVisible((one) => void (isBody(one) && meshes.push(one)))
    const count = meshes.reduce((sum, one) => sum + one.geometry.attributes.position.count, 0)
    const step = Math.max(1, Math.floor(count / 6000))
    const out = []
    const at = new Vector3()
    for (const one of meshes) {
      const position = one.flesh?.warp ? new BufferAttribute(wornBy(one).mesh.positions, 3) : one.geometry.attributes.position
      for (let i = 0; i < position.count; i += position.count > 24 ? step : 1) out.push(...at.fromBufferAttribute(position, i).applyMatrix4(one.matrixWorld).toArray())
    }
    return out
  }

  middleOf(name) {
    const box = this.boxOf([name])
    if (!isNothing(box)) return [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2)
    const node = this.nodes.get(name)?.[0]
    return node ? new Vector3().setFromMatrixPosition(node.own.matrixWorld).toArray() : null
  }

  // matrixOf is where an object stands now, its first copy; also a part of a join, which has no node of its own.
  matrixOf(name) {
    const node = this.nodes.get(name)?.[0]
    if (node) return node.own.matrixWorld.elements.slice()
    const found = this.scene && find(this.scene, name)
    const at = found ? found.path.findIndex((one) => one.join) : -1
    const join = at < 0 ? null : this.nodes.get(found.path[at].name)?.[0]
    if (!join) return null
    const { shift = [0, 0, 0] } = this.builder.of(found.path[at], this.scene) ?? {}
    const base = product(join.own.matrixWorld.elements.slice(), matrixOf(shift, STILL, [1, 1, 1]))
    return [...found.path.slice(at + 1), found.object].reduce((matrix, one) => product(matrix, localOf(one)), base)
  }

  // lensOf is how a camera sees, with focus as how far away all is clear: where it does not say so that is what it looks at, and
  // without that the middle of all there is.
  lensOf(name) {
    const object = this.objectOf(name)
    const lens = filled(CAMERA, object)
    const matrix = this.matrixOf(name)
    if (!lens.blur || lens.focus || !matrix) return lens
    const all = this.boxOf()
    const to = (Array.isArray(object.look) ? object.look : object.look && this.middleOf(object.look)) || (isNothing(all) ? [0, 0, 0] : boxCentre(all))
    return { ...lens, focus: Math.max(distance(matrix.slice(12, 15), to), 1e-4) }
  }

  // groupOf is the place of the group an object lies in.
  groupOf(name) {
    const parent = find(this.scene, name)?.path.at(-1)
    return (parent && this.matrixOf(parent.name)) ?? SAME
  }

  // hit is the first object a ray meets, at a place from -1 to 1 in the picture of a camera: { name, point, normal,
  // far }, or null. Locked ones are looked through.
  hit(camera, x, y, { locked = false, without = null } = {}) {
    this.ray ??= new Raycaster()
    this.ray.setFromCamera(new Vector2(x, y), camera)
    for (const one of this.ray.intersectObject(this.root, true)) {
      const { name } = one.object.userData
      if (!name || without?.has(name) || (!locked && this.isLocked(name))) continue
      const normal = one.face ? one.face.normal.clone().transformDirection(one.object.matrixWorld).toArray() : [0, 1, 0]
      return { name, point: one.point.toArray(), normal, far: one.distance }
    }
    return null
  }

  // covers says of places of the scene which other object than `name` lies in front of each as a camera sees it, or null where none does.
  // What light goes through hides nothing.
  covers(camera, name, places) {
    const others = []
    this.root.traverseVisible((one) => void (isBody(one) && ![undefined, name].includes(one.userData.name) && ![one.material].flat().every(({ transparent }) => transparent) && others.push(one)))
    const ray = (this.front ??= new Raycaster())
    return places.map((place) => {
      if (!others.length) return null
      ray.setFromCamera(new Vector3(...place).project(camera), camera)
      ray.far = ray.ray.origin.distanceTo(new Vector3(...place)) * NEARLY
      return ray.intersectObjects(others, false)[0]?.object.userData.name ?? null
    })
  }

  // under is how high the first object is that lies straight below a place, of all or of some, or null.
  under([x, y, z], names = null) {
    this.down ??= new Raycaster()
    this.down.set(new Vector3(x, y, z), new Vector3(0, -1, 0))
    return this.down.intersectObject(this.root, true).find((one) => !names || names.has(one.object.userData.name))?.point.y ?? null
  }

  // hitPart is the part of a join that a ray meets first, also one that was cut away: { name, far }, or null.
  hitPart(camera, x, y, join) {
    this.ray ??= new Raycaster()
    this.ray.setFromCamera(new Vector2(x, y), camera)
    const parts = this.partsOf(join).map(({ name, made, matrix }) => {
      const mesh = new Mesh(this.form(made), new MeshBasicMaterial())
      mesh.raycast = meets
      mesh.matrixWorld.fromArray(matrix)
      mesh.userData = { name }
      return mesh
    })
    const [first] = parts.flatMap((mesh) => this.ray.intersectObject(mesh, false)).sort((a, b) => a.distance - b.distance)
    return first ? { name: first.object.userData.name, far: first.distance } : null
  }

  isLocked(name) {
    return this.around(name).some((one) => one.locked)
  }

  // isHidden says whether the picture leaves an object out: for itself, or with a group that it is in.
  isHidden(name) {
    return this.around(name).some((one) => one.hidden || (this.seen && !this.seen(one)))
  }

  // around is an object and the groups that it is in.
  around(name) {
    const found = find(this.scene, name)
    return found ? [found.object, ...found.path] : []
  }

  count() {
    let triangles = 0
    this.root.traverseVisible((one) => {
      if (isBody(one)) triangles += one.geometry.index.count / 3
    })
    return { objects: this.nodes.size, triangles }
  }

  // wired says which meshes are drawn for these names, for the outline around them.
  meshesOf(names) {
    const out = this.ghosts?.children.filter((one) => names.includes(one.userData.name)) ?? []
    for (const name of names) {
      for (const { own } of this.nodes.get(name) ?? []) {
        own.traverseVisible((one) => {
          if (isBody(one)) out.push(one)
        })
      }
    }
    return out
  }

  // dispose has the card let go of all of it: of the pictures on materials too, where nothing else shows them.
  dispose({ pictures = false } = {}) {
    for (const form of this.forms.values()) form.dispose()
    for (const nodes of this.nodes.values()) for (const { mesh } of nodes) drop(mesh)
    this.boned?.mesh.geometry.dispose()
    this.boned?.mesh.material.dispose()
    for (const material of this.looks.values()) {
      if (pictures) for (const one of picturesOn(material)) one.dispose()
      material.dispose()
    }
    for (const lamp of this.lamps) lamp.dispose?.()
    for (const lines of this.drawn) freed(lines)
    this.drawn.clear()
    this.lineLook?.dispose()
    this.ghostLook?.dispose()
    this.unseen?.dispose()
    this.forms.clear()
    this.looks.clear()
  }
}

// overIn are the light bodies of a scene that stand where a sculpt of theirs does, when both show, as one would hide the other:
// by their names, how far through the sculpt their edges are seen, in metres.
function overIn(scene, builder, seen) {
  const pairs = lightsIn(scene)
  const out = new Map()
  if (!pairs.length) return out
  const shows = ({ object, path }) => [...path, object].every((one) => !one.hidden && (!seen || seen(one)))
  // As nearly as the boxes of the meshes say it: this is asked at each move of a hand.
  const boxOf = ({ object, path }) => placed({ ...scene, objects: [object] }, builder, null, (one) => !one.hidden, scene).filter(({ made }) => made && !isNothing(made.box)).reduce((box, { matrix, made }) => boxJoin(box, boxAfter(product(placeOf(path), matrix), made.box)), NOTHING)
  for (const { object, of } of pairs) {
    const own = find(scene, object.name)
    if (!shows(own)) continue
    const highs = of.map((name) => find(scene, name)).filter(shows)
    if (!highs.length) continue
    const box = boxOf(own)
    const all = highs.map(boxOf).reduce(boxJoin, NOTHING)
    if (isNothing(box) || isNothing(all)) continue
    const long = Math.max(...boxSize(all))
    // One of which only a part is there, as a band about an eye, has its middle elsewhere: it lies within the sculpt.
    const spots = [own, ...highs].map(({ object: one, path }) => product(placeOf(path), localOf(one)).slice(12, 15))
    const isPart = spots.slice(1).some((spot) => distance(spot, spots[0]) < long * BESIDE) && [0, 1, 2].every((k) => box.min[k] > all.min[k] - long * BESIDE && box.max[k] < all.max[k] + long * BESIDE)
    if (isPart || distance(boxCentre(box), boxCentre(all)) < long * BESIDE) out.set(object.name, round(long * THROUGH, 6))
  }
  return out
}

function setMatrix(three, matrix) {
  if (isStill(matrix)) three.matrix.identity()
  else three.matrix.fromArray(matrix)
  three.matrixWorldNeedsUpdate = true
}
