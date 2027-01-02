// shown.js: other ways to draw a surface than as light makes it, for whoever has to judge it: only its colour, where it
// looks, how a picture lies on it. Each is a last word in three.js's own program for a material, so that bones, pictures
// and colours of points are in it as they are in the real one. And what is drawn over a surface: lines as wide as one
// wants them, and faces that are lit up.
import { bodyIn } from '../geo/build.js'
import { netOf } from '../geo/net.js'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, CustomBlending, DoubleSide, FrontSide, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, RepeatWrapping, SRGBColorSpace, ShaderMaterial, SrcAlphaFactor, Vector2 } from '../vendor/three.js'

// ink takes a colour as a screen has it to light, since what is drawn is turned the other way at the end.
const INK = 'vec3 ink( vec3 c ) { return pow( max( c, vec3( 0.0 ) ), vec3( 2.2 ) ); }\n'

// SHOWN has for each way what its program ends with, in GLSL: what it makes of `outgoingLight`.
export const SHOWN = {
  flat: 'outgoingLight = diffuseColor.rgb + totalEmissiveRadiance;',
  // The side that a face shows from behind is hatched in red: of a closed body nobody should ever see it.
  normals: `{
    vec3 way = inverseTransformDirection( normal, viewMatrix );
    vec3 hatch = mod( floor( ( gl_FragCoord.x + gl_FragCoord.y ) / 6.0 ), 2.0 ) > 0.5 ? vec3( 0.86, 0.06, 0.1 ) : vec3( 0.42, 0.0, 0.04 );
    outgoingLight = ink( gl_FrontFacing ? way * 0.42 + 0.5 : hatch );
  }`,
  // Light that comes in low from the left, a cool one against it, and what is hollow darker than what stands out.
  relief: `{
    vec3 at = - vViewPosition;
    vec3 n = normalize( normal );
    float key = pow( 0.5 + 0.5 * dot( n, normalize( vec3( - 0.84, 0.46, 0.28 ) ) ), 1.7 );
    float back = pow( max( dot( n, normalize( vec3( 0.86, - 0.34, 0.12 ) ) ), 0.0 ), 2.0 );
    vec3 dx = dFdx( at ), dy = dFdy( at );
    float bend = dot( dFdx( n ), dx ) / max( dot( dx, dx ), 1e-12 ) + dot( dFdy( n ), dy ) / max( dot( dy, dy ), 1e-12 );
    float round = clamp( bend * length( vViewPosition ) * 0.012, - 1.0, 1.0 );
    outgoingLight = ink( mix( vec3( 0.1, 0.12, 0.2 ), vec3( 1.0, 0.95, 0.87 ), key ) + vec3( 0.13, 0.22, 0.36 ) * back + round * ( round < 0.0 ? 0.14 : 0.08 ) );
  }`,
  uv: 'outgoingLight = diffuseColor.rgb * ( 0.6 + 0.4 * abs( normalize( normal ).z ) );',
  depth: 'outgoingLight = ink( vec3( mix( 0.97, 0.06, clamp( ( vViewPosition.z - reach.x ) / max( reach.y - reach.x, 1e-6 ), 0.0, 1.0 ) ) ) );',
  silhouette: 'outgoingLight = ink( vec3( 0.04 ) );',
  // One map of a texture alone: what is a number goes from black to white, as it stands in the picture of a file.
  'map colour': 'outgoingLight = diffuseColor.rgb;',
  'map roughness': 'outgoingLight = ink( vec3( roughnessFactor ) );',
  'map metalness': 'outgoingLight = ink( vec3( metalnessFactor ) );',
  'map normal': `
#ifdef USE_NORMALMAP
  outgoingLight = ink( texture2D( normalMap, vNormalMapUv ).xyz );
#else
  outgoingLight = ink( vec3( 0.5, 0.5, 1.0 ) );
#endif
`,
  'map occlusion': `
#ifdef USE_AOMAP
  outgoingLight = ink( vec3( texture2D( aoMap, vAoMapUv ).r ) );
#else
  outgoingLight = vec3( 1.0 );
#endif
`,
  'map glow': 'outgoingLight = totalEmissiveRadiance;',
  'map alpha': 'outgoingLight = ink( vec3( diffuseColor.a ) );',
  // These come as a colour (Coats.aspect).
  'map height': 'outgoingLight = diffuseColor.rgb;',
  'map edges': 'outgoingLight = diffuseColor.rgb;',
  'map hollows': 'outgoingLight = diffuseColor.rgb;',
}

// shownIn gives a program's text with such an end.
export const shownIn = (text, how) => text.replace('void main() {', `uniform vec2 reach;\n${INK}void main() {`).replace('#include <opaque_fragment>', `${SHOWN[how]}\n${how === 'flat' ? '' : 'diffuseColor.a = 1.0;\n'}#include <opaque_fragment>`)

// ---- a picture that shows how pictures lie

const CELLS = 8
let checker = null

// checkerOf is the picture that stands for one: squares with a letter for how far right and a number for how far up, no two
// of the same colour side by side.
export function checkerOf() {
  if (checker) return checker
  const size = 1024
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const paper = canvas.getContext('2d')
  const cell = size / CELLS
  for (let i = 0; i < CELLS; i++) {
    for (let j = 0; j < CELLS; j++) {
      const dark = (i + j) % 2
      paper.fillStyle = `hsl(${(i * 45 + 200) % 360} ${dark ? 62 : 45}% ${(dark ? 38 : 74) + (j - 3.5) * 2.4}%)`
      paper.fillRect(i * cell, size - (j + 1) * cell, cell, cell)
      Object.assign(paper, { fillStyle: dark ? '#ffffff' : '#101412', font: `700 ${cell * 0.46}px system-ui, sans-serif`, textAlign: 'center', textBaseline: 'middle' })
      paper.fillText(`${'ABCDEFGH'[i]}${j + 1}`, (i + 0.5) * cell, size - (j + 0.47) * cell)
    }
  }
  checker = new CanvasTexture(canvas)
  return Object.assign(checker, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 8 })
}

// ---- lines, and what is lit up

// What lies on what is there, without being held for transparent by three.js.
const OVER = { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor, depthWrite: false }

const LINE = `attribute vec3 other;
attribute vec2 end;
attribute vec4 tint;
attribute float wide;
uniform vec2 size;
uniform float fades;
uniform float caps;
uniform float near;
varying vec4 vTint;
varying vec2 vRound;
#ifdef LOOKS
attribute vec3 look;
varying float vFaces;
#endif
void main() {
  mat4 all = projectionMatrix * modelViewMatrix;
  vec4 a = all * vec4( position, 1.0 );
  vec4 b = all * vec4( other, 1.0 );
  // What reaches behind the eye ends before it.
  float low = 1e-4;
  if ( projectionMatrix[ 2 ][ 3 ] < 0.0 && a.w < low && b.w > low ) a = mix( a, b, ( low - a.w ) / ( b.w - a.w ) );
  vec2 pa = a.xy / a.w * size * 0.5, pb = b.xy / b.w * size * 0.5;
  vec2 way = ( pb - pa ) * end.y;
  float far = length( way );
  way = far > 1e-4 ? way / far : vec2( 1.0, 0.0 );
  float half_ = max( wide, 1.0 ) * 0.5;
  // A line is as much longer as it is wide: corners close, and one of no length is a dot.
  vec2 off = ( vec2( - way.y, way.x ) * end.x - way * end.y * ( far > 1e-4 ? caps : 1.0 ) ) * half_;
  a.xy += off / size * 2.0 * a.w;
  a.z -= 0.00004 * a.w;
  // One that is to be seen through what lies before it is as deep as a place nearer to the eye.
  if ( near > 0.0 ) {
    vec4 before = modelViewMatrix * vec4( position, 1.0 );
    before.xyz += projectionMatrix[ 2 ][ 3 ] < 0.0 ? - normalize( before.xyz ) * near : vec3( 0.0, 0.0, near );
    vec4 there = projectionMatrix * before;
    a.z = there.z / there.w * a.w;
  }
  vTint = vec4( tint.rgb, tint.a * min( wide, 1.0 ) * ( far > 1e-4 && fades > 0.0 ? smoothstep( 1.0, 7.0, far * fades ) : 1.0 ) );
#ifdef LOOKS
  vec3 eye = projectionMatrix[ 2 ][ 3 ] < 0.0 ? - normalize( ( modelViewMatrix * vec4( position, 1.0 ) ).xyz ) : vec3( 0.0, 0.0, 1.0 );
  vFaces = dot( normalMatrix * look, eye ) / max( length( normalMatrix * look ), 1e-9 );
#endif
  vRound = far > 1e-4 ? vec2( 0.0 ) : vec2( end.x, end.y );
  gl_Position = a;
}`
// What lies on a surface that looks away is hidden by it, also where its walls are thin: only beside the outline it still shows.
const LINED = `varying vec4 vTint;
varying vec2 vRound;
#ifdef LOOKS
varying float vFaces;
#endif
void main() {
#ifdef LOOKS
  if ( vFaces < - 0.12 ) discard;
#endif
  if ( dot( vRound, vRound ) > 1.0 ) discard;
  gl_FragColor = vTint;
}`

const four = (colour, alpha) => [...new Color(colour).toArray(), alpha]

// linesOf draws lines of so many dots wide: groups are [{ list, looks, colour, alpha, wide }], six numbers a line. One that ends
// where it begins is a dot. fades says that short ones are drawn weaker: a fine mesh seen from afar is no black spot then.
// near has them seen through what lies up to so many metres before them, and looks, where the surface looks at both ends of
// each, leaves out what of that is on the side that looks away. pieces is how many of them follow one another as one line.
export function linesOf(groups, { fades = false, near = 0, pieces = 1 } = {}) {
  const count = groups.reduce((sum, { list }) => sum + list.length / 6, 0)
  const [position, other, end, tint, wide] = [new Float32Array(count * 12), new Float32Array(count * 12), new Float32Array(count * 8), new Float32Array(count * 16), new Float32Array(count * 4)]
  const index = new Uint32Array(count * 6)
  const look = groups.some((one) => one.looks) ? new Float32Array(count * 12) : null
  let n = 0
  for (const { list, looks = null, colour, alpha = 1, wide: w = 1 } of groups) {
    const ink = four(colour, alpha)
    for (let i = 0; i < list.length; i += 6, n++) {
      for (let k = 0; k < 4; k++) {
        const [here, there] = k < 2 ? [i, i + 3] : [i + 3, i]
        for (let j = 0; j < 3; j++) {
          position[(n * 4 + k) * 3 + j] = list[here + j]
          other[(n * 4 + k) * 3 + j] = list[there + j]
          if (looks) look[(n * 4 + k) * 3 + j] = looks[here + j]
          else if (look) look[(n * 4 + k) * 3 + j] = 0
        }
        end.set([k % 2 ? 1 : -1, k < 2 ? 1 : -1], (n * 4 + k) * 2)
        tint.set(ink, (n * 4 + k) * 4)
        wide[n * 4 + k] = w
      }
      index.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 2, n * 4 + 1, n * 4 + 3], n * 6)
    }
  }
  const form = new BufferGeometry()
  for (const [name, list, size] of [['position', position, 3], ['other', other, 3], ['end', end, 2], ['tint', tint, 4], ['wide', wide, 1], ...(look ? [['look', look, 3]] : [])]) form.setAttribute(name, new BufferAttribute(list, size))
  form.setIndex(new BufferAttribute(index, 1))
  const drawn = new ShaderMaterial({ defines: look ? { LOOKS: '' } : {}, vertexShader: LINE, fragmentShader: LINED, uniforms: { size: { value: new Vector2(1, 1) }, fades: { value: fades ? pieces : 0 }, caps: { value: pieces > 1 ? 0.3 : 1 }, near: { value: near } }, side: DoubleSide, ...OVER })
  const lines = new Mesh(form, drawn)
  lines.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget()
    if (target) drawn.uniforms.size.value.set(target.width, target.height)
    else renderer.getDrawingBufferSize(drawn.uniforms.size.value)
  }
  return over(lines, { groups, fades, near })
}

// Colours of the lines of a mesh: of the usual ones, of open rims, and of the seams of a picture.
const INKS = { edge: '#10161c', rim: '#e0162b', seam: '#c4007a' }

// linesIn are edges of a body as lines; places has its points where they are now, where that is not where they were made.
const linesIn = (made, edges, places) => {
  const points = places ?? bodyIn(made).points
  const shift = (!places && made.shift) || [0, 0, 0]
  const out = new Float32Array(edges.length * 6)
  edges.forEach(({ a, b }, i) => {
    for (let k = 0; k < 3; k++) {
      out[i * 6 + k] = points[a * 3 + k] + shift[k]
      out[i * 6 + 3 + k] = points[b * 3 + k] + shift[k]
    }
  })
  return out
}

// looksIn is where the faces beside each edge look, for both its ends.
function looksIn(net, edges) {
  const out = new Float32Array(edges.length * 6)
  edges.forEach(({ faces }, i) => {
    for (const f of faces) for (let k = 0; k < 6; k++) out[i * 6 + k] += net.looks[f][k % 3]
  })
  return out
}

// edgesOf are the edges of a body as its faces were made, as linesOf takes them. faced has those show alone that look at the eye. Open ones
// stand out, but not on a light version: that leaves out faces that nobody sees.
export function edgesOf(made, places = null, { faced = false } = {}) {
  const net = netOf(bodyIn(made))
  const rims = net.edges.filter(({ faces }) => faces.length === 1)
  const inner = net.edges.filter(({ faces }) => faces.length > 1)
  const looks = (edges) => (faced ? { looks: looksIn(net, edges) } : {})
  return [
    { list: linesIn(made, inner, places), ...looks(inner), colour: INKS.edge, alpha: 0.82, wide: 1.25 },
    { list: linesIn(made, rims, places), ...looks(rims), ...(bodyIn(made).told?.some(({ kind }) => kind === 'lighter') ? { colour: INKS.edge, alpha: 0.82, wide: 1.25 } : { colour: INKS.rim, wide: 3.5 }) },
  ] // prettier-ignore
}

// seamsOf are the edges on both sides of which a picture goes on elsewhere.
export function seamsOf(made, places = null) {
  const body = bodyIn(made)
  const { edges } = netOf(body)
  const at = (f, i) => {
    const k = body.faces[f].indexOf(i)
    return [body.uvs[f][k * 2], body.uvs[f][k * 2 + 1]]
  }
  const same = (f, g, i) => at(f, i).every((n, k) => Math.abs(n - at(g, i)[k]) < 1e-5)
  const cuts = body.uvs ? edges.filter(({ a, b, faces: [f, g, more] }) => g === undefined || more !== undefined || !same(f, g, a) || !same(f, g, b)) : []
  return [{ list: linesIn(made, cuts, places), colour: INKS.seam, wide: 2.4 }]
}

// over marks something as drawn over the bodies: it is none of them, and nothing meets it.
function over(mesh, more) {
  Object.assign(mesh, { raycast: () => {}, frustumCulled: false, renderOrder: 3 })
  mesh.userData.over = more
  return mesh
}

// litOf lights faces up: places are nine numbers a triangle, strong how much each of its corners. near has them seen through
// what lies up to so many metres before them, as linesOf has it, and those that look away are left out then.
export function litOf(places, strong, colour, near = 0) {
  const form = new BufferGeometry()
  form.setAttribute('position', new BufferAttribute(Float32Array.from(places), 3))
  const ink = four(colour, 1)
  form.setAttribute('color', new BufferAttribute(Float32Array.from(strong.flatMap((n) => [ink[0], ink[1], ink[2], n * 0.78])), 4))
  form.setIndex(new BufferAttribute(Uint32Array.from({ length: strong.length }, (_, i) => i), 1))
  const look = new MeshBasicMaterial({ vertexColors: true, side: near ? FrontSide : DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, ...OVER })
  if (near) look.onBeforeCompile = (program) => {
    program.uniforms.near = { value: near }
    program.vertexShader = program.vertexShader.replace('void main() {', 'uniform float near;\nvoid main() {').replace('#include <project_vertex>', `#include <project_vertex>
  vec4 before = mvPosition;
  before.xyz += projectionMatrix[ 2 ][ 3 ] < 0.0 ? - normalize( before.xyz ) * near : vec3( 0.0, 0.0, near );
  vec4 there = projectionMatrix * before;
  gl_Position.z = there.z / there.w * gl_Position.w;`)
  }
  return over(new Mesh(form, look), {})
}

// veilOf darkens a body where its corners have something of a mask: `mask` is a number from 0 to 1 for each.
export function veilOf(form) {
  const look = new ShaderMaterial({
    vertexShader: 'attribute float mask; varying float vMask; void main() { vMask = mask; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: 'varying float vMask; void main() { if ( vMask < 0.004 ) discard; gl_FragColor = vec4( 0.012, 0.016, 0.03, vMask * 0.62 ); }',
    side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...OVER,
  }) // prettier-ignore
  return over(new Mesh(form, look), {})
}

export function freed(mesh) {
  mesh.removeFromParent()
  mesh.geometry.dispose()
  mesh.material.dispose()
}
