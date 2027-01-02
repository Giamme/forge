// signs.js: icons that the kit does not have: for shapes, lights and the three handles. They join the kit's own, so that
// <fd-icon> and the tree draw them. Those marked with a star are Lucide's (ISC License, see THIRD_PARTY_NOTICES.md).
import { ICONS } from '../~kit/icons.js'

Object.assign(ICONS, {
  'move-3d': '<path d="M5 3v16h16"/><path d="m5 19 6-6"/><path d="m2 6 3-3 3 3"/><path d="m18 16 3 3-3 3"/>', // *
  'scale-3d': '<path d="M5 7v11a1 1 0 0 0 1 1h11"/><path d="M5.293 18.707 11 13"/><circle cx="19" cy="19" r="2"/><circle cx="5" cy="5" r="2"/>', // *
  'shape-cylinder': '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5"/>',
  'shape-cone': '<path d="M12 3 4 18.5a8 2.8 0 0 0 16 0Z"/><path d="M4 18.5a8 2.8 0 0 1 16 0"/>',
  'shape-sphere': '<circle cx="12" cy="12" r="9"/><path d="M3 12a9 3.4 0 0 0 18 0"/>',
  'shape-icosphere': '<path d="m12 3 7.8 4.5v9L12 21l-7.8-4.5v-9Z"/><path d="m12 7.5 4.6 7.7H7.4Z"/><path d="M12 3v4.5M4.2 16.5l3.2-1.3M19.8 16.5l-3.2-1.3"/>',
  'shape-capsule': '<rect x="6.5" y="2.5" width="11" height="19" rx="5.5"/><path d="M6.5 8.5a5.5 2 0 0 0 11 0"/>',
  'shape-torus': '<ellipse cx="12" cy="12.5" rx="10" ry="7.5"/><path d="M8 11.5c1 1.6 2.300 2.200 4 2.200s3-.6 4-2.200"/><path d="M9.200 12.600c.7-.8 1.600-1.200 2.800-1.200s2.100.4 2.800 1.200"/>',
  'shape-plane': '<path d="M7.500 7H21l-4.500 10H3Z"/>',
  'shape-lathe': '<path d="M8.500 3h7"/><path d="M9.500 3c0 4.500-4 6-4 11 0 4 2.500 7 6.500 7s6.500-3 6.500-7c0-5-4-6.500-4-11"/><path d="M6 11.500h12"/>',
  'shape-extrude': '<path d="M4 8.500 8 5h5v6h7v5l-4 3.500H4Z"/><path d="M4 8.500h5v6h7v5M9 8.500 13 5M16 14.500l4-3.500"/>',
  'shape-tube': '<path d="M4 19c0-9 8-4 8-10.500S20 4 20 5.500"/><circle cx="4" cy="19" r="1.500"/><circle cx="20" cy="5" r="1.500"/>',
  'shape-mesh': '<path d="M12 3 3 15l9 6 9-6Z"/><path d="M12 3v18M3 15h18"/>',
  part: '<path d="m12 2.500 8.200 4.750v9.500L12 21.500l-8.200-4.750v-9.500Z"/><circle cx="12" cy="12" r="3.600"/>',
  'shape-loft': '<ellipse cx="12" cy="5" rx="4" ry="1.800"/><ellipse cx="12" cy="12" rx="8" ry="3"/><ellipse cx="12" cy="19" rx="5" ry="2.200"/><path d="M8 5c0 3-4 4-4 7s3 4 3 7M16 5c0 3 4 4 4 7s-3 4-3 7"/>',
  'shape-sweep': '<path d="M4 15h4v5H4Z"/><path d="M4 15c0-8 5-11 12-11h4v4h-3c-6 0-9 3-9 7"/><path d="M8 20c0-5 4-8 9-8h3V8"/>',
  'shape-person': '<path d="M12 2.500c-3.500 0-5.500 2.400-5.500 6 0 2 .5 3.300 1.200 4.600.8 1.600 2.300 3.400 4.300 3.400s3.500-1.800 4.300-3.400c.7-1.300 1.200-2.600 1.200-4.600 0-3.600-2-6-5.500-6Z"/><path d="M9.500 15.800V19c-2 .6-4 1.200-5 2.500M14.500 15.800V19c2 .6 4 1.200 5 2.500"/>',
  'shape-eyes': '<path d="M2 12c2.500-4.300 6-6.500 10-6.500s7.500 2.200 10 6.500c-2.500 4.300-6 6.500-10 6.500S4.500 16.300 2 12Z"/><circle cx="12" cy="12" r="3.800"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  'shape-teeth': '<path d="M3 8c3-2 6-3 9-3s6 1 9 3c-1 6-4.500 10-9 10S4 14 3 8Z"/><path d="M4 11.500h16M8 6v5.500M12 5v13M16 6v5.500"/>',
  'shape-hand': '<path d="M8 13V5.500a1.500 1.500 0 0 1 3 0V11M11 10.500V4a1.500 1.500 0 0 1 3 0v6.500M14 11V5.500a1.500 1.500 0 0 1 3 0V14c0 4.500-2 7.500-5.500 7.500-3 0-4.300-1.600-5.500-4l-2-4.200c-.6-1.300 1.200-2.400 2.100-1.300L8 14.500"/>',
  'shape-text': '<path d="M5 7V4h14v3"/><path d="M12 4v16"/><path d="M8.500 20h7"/>',
  'light-spot': '<path d="M9 3h6l2 7H7Z"/><path d="M7 14 4.500 20M17 14l2.500 6M12 14v6"/>',
  turntable: '<ellipse cx="12" cy="15" rx="9" ry="4"/><path d="M8 11V6h8v5"/><path d="m18 21 3-1.500-1.500-3"/>',
  'to-ground': '<path d="M12 3v11"/><path d="m7.500 9.500 4.500 4.500 4.500-4.500"/><path d="M4 20h16"/>',
  pivot: '<circle cx="12" cy="12" r="2.500"/><path d="M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4"/>',
  record: '<circle cx="12" cy="12" r="6" fill="currentColor"/>',
  'axis-3d': '<path d="M13.5 10.5 15 9"/><path d="M4 4v15a1 1 0 0 0 1 1h15"/><path d="M4.293 19.707 6 18"/><path d="m9 15 1.5-1.5"/>', // *
  'skip-back': '<path d="M18 5.500v13L8.500 12Z"/><path d="M5 5v14"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>', // *
  swing: '<path d="m18 8 4 4-4 4"/><path d="M2 12h20"/><path d="m6 8-4 4 4 4"/>', // *
  once: '<path d="M4 12h15"/><path d="m14 7 5 5-5 5"/>',
})

const SHAPES = { box: 'box', cylinder: 'shape-cylinder', sphere: 'shape-sphere', icosphere: 'shape-icosphere', capsule: 'shape-capsule', torus: 'shape-torus', plane: 'shape-plane', lathe: 'shape-lathe', extrude: 'shape-extrude', tube: 'shape-tube', sweep: 'shape-sweep', loft: 'shape-loft', text: 'shape-text', part: 'part', person: 'shape-person', eyes: 'shape-eyes', teeth: 'shape-teeth', mesh: 'shape-mesh' }
const JOINS = { union: 'squares-unite', subtract: 'squares-subtract', intersect: 'squares-intersect', hull: 'package' }
const LIGHTS = { point: 'lightbulb', spot: 'light-spot', sun: 'sun' }

// signOf is the icon of an object, by what it is.
export function signOf(object) {
  if (object.shape === 'file') return 'package-open'
  if (object.shape) return object.shape === 'cylinder' && object.top === 0 ? 'shape-cone' : SHAPES[object.shape]
  if (object.light) return LIGHTS[object.light]
  if (object.camera) return 'camera'
  if (object.bone) return 'bone'
  return object.join ? JOINS[object.join] : 'folder'
}
