// coat.js: a stroke of paint over the drawn mesh, as long as the texture that is made of it is not there yet (painting.js).
import { linear } from '../doc/looks.js'
import { clamp } from '../geo/vec.js'
import { Color, DataTexture, FloatType, Mesh, MeshPhysicalMaterial, NearestFilter, RGBAFormat, Vector3 } from '../vendor/three.js'

const LONG = 256 // places of a stroke that it can show

const NEARS = `
  if ( vPaint.x < low.x || vPaint.y < low.y || vPaint.z < low.z || vPaint.x > high.x || vPaint.y > high.y || vPaint.z > high.z ) discard;
  float much = 0.0;
  for ( int s = 0; s < 8; s ++ ) {
    if ( s >= sides ) break;
    vec3 sign_ = signs[ s ];
    vec3 at = vPaint * sign_;
    vec3 out_ = vOut * sign_;
    vec3 a = texelFetch( line, ivec2( 0, 0 ), 0 ).xyz;
    vec3 la = texelFetch( line, ivec2( 0, 1 ), 0 ).xyz;
    for ( int i = 0; i < ${LONG}; i ++ ) {
      if ( i >= count ) break;
      vec3 b = texelFetch( line, ivec2( i, 0 ), 0 ).xyz;
      vec3 lb = texelFetch( line, ivec2( i, 1 ), 0 ).xyz;
      vec3 way = b - a;
      float square = dot( way, way );
      float t = square > 0.0 ? clamp( dot( at - a, way ) / square, 0.0, 1.0 ) : 0.0;
      float d = distance( at, a + way * t );
      if ( d < reach_ ) much = max( much, ( 1.0 - smoothstep( inner, reach_, d ) ) * smoothstep( -0.25, 0.2, dot( mix( la, lb, t ), out_ ) ) );
      a = b;
      la = lb;
    }
  }
  if ( much < 0.004 ) discard;
  diffuseColor.a *= much;
`

// Coat is a stroke of paint over the drawn mesh of a body, before the texture has it.
export class Coat {
  constructor(painting, radius) {
    const { own, held, stage } = painting
    Object.assign(this, { radius, held, stage, worn: new Map(), count: 0 })
    this.data = new Float32Array(LONG * 2 * 4)
    this.line = Object.assign(new DataTexture(this.data, LONG, 2, RGBAFormat, FloatType), { minFilter: NearestFilter, magFilter: NearestFilter })
    const look = new MeshPhysicalMaterial({
      color: new Color().setRGB(...linear(own.color)),
      roughness: own.roughness ?? 0.6, metalness: own.metalness ?? 0, opacity: own.opacity,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }) // prettier-ignore
    look.userData = {}
    const signs = own.mirror.reduce((all, axis) => [...all, ...all.map((one) => one.map((n, k) => ('xyz'[k] === axis ? -n : n)))], [[1, 1, 1]])
    const place = (list) => new Vector3(...list)
    this.uniforms = {
      line: { value: this.line }, count: { value: 0 }, reach_: { value: radius }, inner: { value: radius * (1 - clamp(own.soft, 0.02, 1)) }, shift: { value: place(held.raw.shift ?? [0, 0, 0]) },
      low: { value: new Vector3() }, high: { value: new Vector3() }, sides: { value: signs.length }, signs: { value: Array.from({ length: 8 }, (_, i) => place(signs[i] ?? [1, 1, 1])) },
    } // prettier-ignore
    this.signs = signs
    stage.painter?.patch(look)
    const before = look.onBeforeCompile
    look.onBeforeCompile = (shader) => {
      before?.(shader)
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform vec3 shift;\nvarying vec3 vPaint;\nvarying vec3 vOut;\nvoid main() {\nvPaint = position - shift;\nvOut = normal;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform sampler2D line;\nuniform int count;\nuniform int sides;\nuniform vec3 signs[ 8 ];\nuniform vec3 low;\nuniform vec3 high;\nuniform float reach_;\nuniform float inner;\nvarying vec3 vPaint;\nvarying vec3 vOut;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${NEARS}`)
    }
    look.customProgramCacheKey = () => 'model paint'
    this.look = look
  }

  lay(at, looks) {
    // One that goes on for very long shows every other place from then on: what is written down has them all.
    if (this.count === LONG) {
      for (let i = 0; i < LONG / 2; i++) for (const row of [0, 1]) this.data.copyWithin((row * LONG + i) * 4, (row * LONG + i * 2) * 4, (row * LONG + i * 2) * 4 + 4)
      this.count = LONG / 2
    }
    const i = this.count++
    this.data.set([...at, 1], i * 4)
    this.data.set([...looks, 0], (LONG + i) * 4)
    this.line.needsUpdate = true
    this.uniforms.count.value = this.count
    this.places = [...(this.places ?? []), at]
    // Where any of it can be, on all sides that it is mirrored to.
    const [low, high] = [this.uniforms.low.value, this.uniforms.high.value]
    'xyz'.split('').forEach((axis, k) => {
      const all = this.signs.map((sign) => at[k] * sign[k])
      const first = this.places.length === 1
      low[axis] = Math.min(first ? Infinity : low[axis], ...all.map((n) => n - this.radius))
      high[axis] = Math.max(first ? -Infinity : high[axis], ...all.map((n) => n + this.radius))
    })
  }

  // wear lays it over the meshes of the body, as many copies as there are.
  wear(meshes) {
    for (const mesh of meshes) {
      const own = this.worn.get(mesh)
      if (own) {
        own.geometry = mesh.geometry
        continue
      }
      const coat = Object.assign(new Mesh(mesh.geometry, this.look), { raycast: () => {}, renderOrder: 2, receiveShadow: true })
      coat.userData = { over: {}, coat: true }
      mesh.add(coat)
      this.worn.set(mesh, coat)
    }
  }

  gone() {
    for (const coat of this.worn.values()) coat.removeFromParent()
    this.worn.clear()
    this.look.dispose()
    this.line.dispose()
  }
}
