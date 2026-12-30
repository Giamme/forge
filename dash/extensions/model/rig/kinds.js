// kinds.js: the skeletons that are ready: their bones by name, and what each hangs on. The names are those of Unity's and
// Godot's humanoids in words ("Left upper arm" is their LeftUpperArm), so what maps names in a game engine finds them. What
// moves a skeleton asks for its parts by what they are, and finds those of other programs too.

const SIDED = ['Left', 'Right']
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little']

// Each is [name, the bone it hangs on].
const ARM = (s) => [[`${s} shoulder`, 'Chest'], [`${s} upper arm`, `${s} shoulder`], [`${s} lower arm`, `${s} upper arm`], [`${s} hand`, `${s} lower arm`]]
const LEG = (s) => [[`${s} upper leg`, 'Hips'], [`${s} lower leg`, `${s} upper leg`], [`${s} foot`, `${s} lower leg`], [`${s} toes`, `${s} foot`]]
const PAWED = (s, at, on) => [[`${s} ${at} upper leg`, on], [`${s} ${at} lower leg`, `${s} ${at} upper leg`], [`${s} ${at} foot`, `${s} ${at} lower leg`]]
const SPINE = [['Hips', null], ['Spine', 'Hips'], ['Chest', 'Spine'], ['Neck', 'Chest'], ['Head', 'Neck']]

export const KINDS = {
  humanoid: { label: 'A person', about: 'upright, on two legs, with two arms', bones: [...SPINE, ...SIDED.flatMap(ARM), ...SIDED.flatMap(LEG)] },
  quadruped: { label: 'An animal on four legs', about: 'a dog, a horse, a cat, with a tail where it has one', bones: [...SPINE, ...SIDED.flatMap((s) => PAWED(s, 'front', 'Chest')), ...SIDED.flatMap((s) => PAWED(s, 'back', 'Hips'))] },
  bird: { label: 'A bird', about: 'two legs and two wings, with a tail where it has one', bones: [...SPINE, ...SIDED.flatMap((s) => [[`${s} upper wing`, 'Chest'], [`${s} lower wing`, `${s} upper wing`], [`${s} wing tip`, `${s} lower wing`]]), ...SIDED.flatMap(LEG)] },
}

export const fingersOf = (side) => FINGERS.flatMap((finger) => [1, 2, 3].map((n) => [`${side} ${finger} ${n}`, n === 1 ? `${side} hand` : `${side} ${finger} ${n - 1}`]))

// ---- what a bone is, by its name

const words = (name) => String(name).replace(/^.*[:|]/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
const has = (list, ...some) => some.some((one) => list.includes(one))

// roleOf is what a bone is in a body: 'hips', 'left upper leg', 'right hand' and so on, or null. It knows the names of
// ours, of Mixamo, Unity, Godot, VRM, Unreal and Blender's Rigify. What lies between the hips and the neck is a trunk each:
// rolesIn says which is which.
export function roleOf(name) {
  const said = words(name)
  const all = said.join(' ')
  const side = has(said, 'left', 'l') || /^left/.test(all) ? 'left' : has(said, 'right', 'r') || /^right/.test(all) ? 'right' : null
  const end = has(said, 'back', 'rear', 'hind') ? 'back' : has(said, 'front', 'fore') ? 'front' : null
  const own = (what) => (side ? `${side} ${end ? `${end} ` : ''}${what}` : null)
  if (/twist|roll|pole|target|\bik\b|\bctrl\b|\bend\b|nub/.test(all)) return null
  const finger = FINGERS.find((one) => all.includes(one)) ?? (all.includes('pinky') ? 'little' : null)
  if (finger && side && !/toe/.test(all)) return `${side} ${finger} ${/metacarpal|proximal|\b0?1\b/.test(all) ? 1 : /intermediate|\b0?2\b/.test(all) ? 2 : 3}`
  if (/wing/.test(all)) return side && `${side} ${/upper|\b0?1\b|arm\b/.test(all) && !/fore|lower/.test(all) ? 'upper wing' : /tip|hand|\b0?3\b/.test(all) ? 'wing tip' : /lower|fore|\b0?2\b/.test(all) ? 'lower wing' : 'upper wing'}`
  if (/toe|ball/.test(all)) return own('toes')
  if (/foot|ankle|paw|hoof/.test(all)) return own('foot')
  if (/hand|wrist/.test(all)) return own('hand')
  if (/shoulder|clavicle|collar/.test(all)) return own('shoulder')
  if (/thigh|up ?leg|upper ?leg|femur/.test(all)) return own('upper leg')
  if (/calf|shin|lower ?leg|knee|tibia/.test(all) || (has(said, 'leg') && side)) return own('lower leg')
  if (/fore ?arm|lower ?arm|elbow/.test(all)) return own('lower arm')
  if (/upper ?arm|\barm\b/.test(all)) return own('upper arm')
  if (/hips?\b|pelvis/.test(all)) return side ? null : 'hips'
  if (/chest|thorax|ribs?\b|spine|torso|waist|abdomen/.test(all)) return side ? null : 'trunk'
  if (/neck/.test(all)) return 'neck'
  if (/head\b|skull/.test(all)) return 'head'
  if (/jaw/.test(all)) return 'jaw'
  if (/eye\b/.test(all)) return own('eye')
  const number = Number(/(\d+)$/.exec(all)?.[1] ?? 1)
  if (/tail/.test(all)) return `tail ${number}`
  return null
}

// rolesIn is what every bone of a skeleton is: a map from the bones' names, from the innermost on, to their roles, and one
// the other way.
export function rolesIn(names) {
  const roles = new Map(names.map((name) => [name, roleOf(name)]))
  const trunk = names.filter((name) => roles.get(name) === 'trunk')
  trunk.forEach((name, i) => roles.set(name, i === 0 ? 'spine' : i === trunk.length - 1 && i > 1 ? 'upper chest' : 'chest'))
  const bones = new Map()
  for (const [name, role] of roles) if (role && !bones.has(role)) bones.set(role, name)
  return { roles, bones }
}

// otherSide is the name of the bone on the other side: Left for Right, _L for _R.
const SWAPS = [['Left', 'Right'], ['left', 'right'], ['LEFT', 'RIGHT']]
export function otherSide(name) {
  for (const [a, b] of SWAPS) {
    if (name.includes(a)) return name.replace(a, b)
    if (name.includes(b)) return name.replace(b, a)
  }
  const swap = { L: 'R', R: 'L', l: 'r', r: 'l' }
  return name.replace(/(^|[^A-Za-z])([LRlr])(?=[^A-Za-z]|$)/, (_, before, side) => before + swap[side])
}

// REGIONS are parts of a body by a word, each a list of what the bones in it are.
const armOf = (s) => [`${s} shoulder`, `${s} upper arm`, `${s} lower arm`, `${s} hand`, `${s} upper wing`, `${s} lower wing`, `${s} wing tip`, ...FINGERS.flatMap((one) => [1, 2, 3].map((n) => `${s} ${one} ${n}`))]
const legOf = (s) => ['', 'front ', 'back '].flatMap((end) => ['upper leg', 'lower leg', 'foot', 'toes'].map((one) => `${s} ${end}${one}`))
const HEAD = ['neck', 'head', 'jaw', 'left eye', 'right eye']
const TRUNK = ['spine', 'chest', 'upper chest']
export const REGIONS = {
  'upper body': [...TRUNK, ...HEAD, ...armOf('left'), ...armOf('right')],
  'lower body': ['hips', ...legOf('left'), ...legOf('right')],
  head: HEAD,
  trunk: TRUNK,
  arms: [...armOf('left'), ...armOf('right')],
  legs: [...legOf('left'), ...legOf('right')],
  'left arm': armOf('left'),
  'right arm': armOf('right'),
  'left leg': legOf('left'),
  'right leg': legOf('right'),
  tail: Array.from({ length: 40 }, (_, i) => `tail ${i + 1}`),
}
