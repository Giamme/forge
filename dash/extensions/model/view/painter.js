// painter.js: draws a world (world.js). While something moves it draws one plain picture a frame. When all is still it
// takes many, each with the light from another part of the sky and the eye moved by less than a pixel, and shows
// their mean: soft shadows, dark corners and clean edges, as light really makes them. Another outline goes over the
// picture that is there. Pictures for files, for the wall and for an AI are taken the same way, at any size.
import { aroundOf } from '../doc/scene.js'
import { boxCentre, boxSize, isNothing } from '../geo/vec.js'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FloatType,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NearestFilter,
  NoBlending,
  NoToneMapping,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  ShadowMaterial,
  SrcAlphaFactor,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from '../vendor/three.js'
import { CONCRETE, concreteOn } from './concrete.js'
import { Eye } from './eye.js'
import { boxBy } from './flesh.js'
import { Pace } from './pace.js'
import { Programs } from './programs.js'
import { shownIn } from './shown.js'
import { HIGH, SKIES, WIDE, lampsOf, pictureOf } from './skies.js'

export const SAMPLES = 96 // pictures whose mean is shown when all is still
// Of a dozen lamps not one may reach a corner that a hundred would light a little. So the first pictures have a part of
// the sky's light even, as the plain one has all of it; in the mean of many that is no longer seen. A mean of few has less of it
// in each of them, for it would take the depth of its shadows.
const FIRST = { count: 16, even: 0.42 }
const evenIn = (n, count) => (count < SAMPLES ? 0.42 / Math.max(1, count / 7) : n < FIRST.count ? FIRST.even : 0)

// ---- changes to three.js's own shaders -----------------------------------------------------------------------

// Two things of a material are told apart that three.js draws as one: the even light of the sky, which has no
// shadows, and what shines in a surface. The lamps that stand for the sky give the first and must not add to the second.
// What is not as smooth as a mirror takes that from the lamps as well, whose shadows then darken its hollows; a mirror shows
// the whole sky at once. A lamp stands for some of what is round it: what shines of it is that much wider.
const MAPS = ShaderChunk.lights_fragment_maps
  .replace('irradiance += getIBLIrradiance( geometryNormal );', 'irradiance += skyShare * max( getIBLIrradiance( geometryNormal ) - keyLight * max( dot( geometryNormal, keyFrom ), 0.0 ), vec3( 0.0 ) );')
  .replace('radiance += iblRadiance;', 'radiance += ( 1.0 - byLamps( material.roughness ) ) * iblRadiance;')
  .replace('clearcoatRadiance += getIBLRadiance(', 'clearcoatRadiance += ( 1.0 - byLamps( material.clearcoatRoughness ) ) * getIBLRadiance(')
// What light goes into comes back to the eye a little beside where it went in: where the light fades it goes on in the colour of what is
// inside, and hollows that little light comes to are not grey but of that colour.
const DIRECT = `uniform float skyShare, inMean, spread;
#ifdef SCATTERS
  uniform vec4 scatters;
  vec3 scattered( const in float dotNL ) { return mix( vec3( dotNL ), pow( vec3( dotNL ), 1.0 - 0.52 * scatters.rgb ) * ( 1.0 - 0.14 * scatters.rgb ), scatters.a ); }
#else
  vec3 scattered( const in float dotNL ) { return vec3( dotNL ); }
#endif
uniform vec3 skyFrom, keyFrom, keyLight;
float byLamps( const in float rough ) { return inMean * ( 1.0 - skyShare ) * smoothstep( 0.1, 0.3, rough ); }
${ShaderChunk.lights_physical_pars_fragment
  .replace(/(void RE_Direct_Physical\([^)]*const in PhysicalMaterial )material([^)]*\) \{)/, `$1given$2
  PhysicalMaterial material = given;
  bool ofSky = distance( directLight.direction, skyFrom ) < 1e-3;
  bool ofKey = keyLight.r + keyLight.g + keyLight.b > 0.0 && distance( directLight.direction, keyFrom ) < 1e-3;
  float gloss = 1.0, coat = 1.0, cavity = 1.0;
  if ( ofSky || ofKey ) {
    float part = ofSky ? inMean : inMean * ( 1.0 - skyShare );
    gloss = part * smoothstep( 0.1, 0.3, material.roughness );
    material.roughness = min( sqrt( sqrt( pow4( material.roughness ) + spread * spread ) ), 1.0 );
    #ifdef USE_CLEARCOAT
      coat = part * smoothstep( 0.1, 0.3, material.clearcoatRoughness );
      material.clearcoatRoughness = min( sqrt( sqrt( pow4( material.clearcoatRoughness ) + spread * spread ) ), 1.0 );
    #endif
  }
  // What a texture says of small hollows is not in the form, so no lamp knows of it.
  #ifdef USE_AOMAP
    if ( ofSky ) cavity = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
  #endif`)
  .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * cavity;')
  .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert', 'reflectedLight.directDiffuse += scattered( dotNL ) * directLight.color * cavity * BRDF_Lambert')
  .replace('reflectedLight.directSpecular += irradiance * specularBRDF', 'reflectedLight.directSpecular += gloss * irradiance * specularBRDF')
  .replace('clearcoatSpecularDirect += ccIrradiance', 'clearcoatSpecularDirect += coat * ccIrradiance')}`

// From afar one dot of the screen has many bumps of a texture in it, and the mean of the ways that they look is the shorter the more these
// differ: what shines there is that much wider (Toksvig). Without it a worn metal glitters from afar.
const BUMPS = ShaderChunk.normal_fragment_maps.replace(/(vec3 mapN = texture2D\( normalMap[^;]*;)/, '$1\n  bumpy = clamp( length( mapN ), 0.5, 1.0 );')
const ROUGH = ShaderChunk.lights_physical_fragment.replace('material.roughness += geometryRoughness;', `material.roughness = sqrt( sqrt( min( 1.0, pow4( material.roughness ) + min( 0.2, 2.0 * ( 1.0 - bumpy * bumpy ) / ( 3.0 * bumpy - bumpy * bumpy * bumpy ) ) ) ) );
material.roughness += geometryRoughness;`)

// The dots that the edge of a shadow is made soft with lie turned another way in each picture of the mean, and there are more of
// them than in one that stands alone; in that one they lie another way at each dot of it, which would stay as grain where only few
// lamps reach. Of a closed body only what looks away from a lamp throws its shadow (three.js), so nothing shadows itself and a
// shadow begins where things touch; what is seen from both sides does, and stands back a little.
// A mean of few pictures has few places of a lamp in it, and as many copies of each shadow beside one another. There the edge in each
// of them is as soft as the next copy is far away: a lamp says so by a radius below 0, which is how far apart its places are, as a
// slope. How far a shadow falls is asked step by step, since such a map only says whether something is nearer to the lamp than that.
const [AROUND, DEEP] = [1.04, 53.5] // how far a lamp's map reaches about the middle, and how deep it is, in sizes of what it lights
const FALLS = [1.6, 6] // how far a shadow falls at most, in such sizes, and in how many steps, each half as far, that is looked for
const SHADOW = ShaderChunk.shadowmap_pars_fragment
  .replaceAll('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;', 'float phi = ( whirl.x + whirl.y * interleavedGradientNoise( gl_FragCoord.xy ) ) * PI2;')
  .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5[^;]*;/, `float lit = 0.0;
        // No dabs are the quick way, where the page draws without a graphics card while somebody works.
        if ( dabs == 0 ) {
          for ( int i = 0; i < 4; i ++ ) lit += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 4, phi ) * radius, shadowCoord.z ) );
          shadow = lit * 0.25;
        } else {
        // Far from any edge nothing of that has to be asked: six places near and far say all the same.
        float first = 0.0;
        if ( shadowRadius < 0.0 ) {
          radius = texelSize * 1.5;
          for ( int i = 0; i < 4; i ++ ) first += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 4, phi + 2.0 ) * ${(FALLS[0] / AROUND / 2).toFixed(3)} * - shadowRadius, shadowCoord.z ) );
          for ( int i = 0; i < 2; i ++ ) first += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 2, phi ) * radius, shadowCoord.z ) );
        }
        if ( shadowRadius < 0.0 && ( first < 0.001 || first > 5.999 ) ) shadow = first / 6.0;
        else {
        if ( shadowRadius < 0.0 ) {
          float fall = ${(FALLS[0] / DEEP).toFixed(6)};
          for ( int k = 0; k < ${FALLS[1]}; k ++ ) {
            float across = fall * ${(DEEP / AROUND / 2).toFixed(3)} * - shadowRadius;
            float free = 1.0;
            for ( int i = 0; i < 5; i ++ ) free = min( free, texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 5, phi + float( k ) ) * across, shadowCoord.z - fall ) ) );
            if ( free < 0.5 ) { radius = max( radius, vec2( across ) ); break; }
            fall *= 0.5;
          }
        }
        for ( int i = 0; i < dabs; i ++ ) lit += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, dabs, phi ) * radius, shadowCoord.z ) );
        shadow = lit / float( dabs );
        }
        }`)
  .replace('float getShadow( sampler2DShadow', 'uniform vec2 whirl;\nuniform int dabs;\n#ifdef DOUBLE_SIDED\n#define STANDS_BACK 0.00008\n#else\n#define STANDS_BACK 0.0\n#endif\nfloat getShadow( sampler2DShadow')
  .replaceAll('shadowCoord.z += shadowBias;', 'shadowCoord.z += shadowBias - STANDS_BACK;')

// The ground that only shadows are seen on: how much light the key and the sky's lamp would give there, and how much
// of it arrives.
const GROUND = ShaderChunk.shadowmask_pars_fragment
const MASK = `
uniform vec2 share;
uniform vec4 pool;
varying vec3 vPlace;
uniform vec4 round;
float shade() {
  float out1 = 0.0;
  #if NUM_DIR_LIGHT_SHADOWS > 1
    DirectionalLightShadow a = directionalLightShadows[ 0 ];
    DirectionalLightShadow b = directionalLightShadows[ 1 ];
    out1 += share.x * ( 1.0 - getShadow( directionalShadowMap[ 0 ], a.shadowMapSize, a.shadowIntensity, a.shadowBias, a.shadowRadius, vDirectionalShadowCoord[ 0 ] ) );
    if ( share.y > 0.0 ) out1 += share.y * ( 1.0 - getShadow( directionalShadowMap[ 1 ], b.shadowMapSize, b.shadowIntensity, b.shadowBias, b.shadowRadius, vDirectionalShadowCoord[ 1 ] ) );
  #endif
  return out1 * ( 1.0 - smoothstep( round.w * 0.6, round.w, distance( vPlace.xz, round.xy ) ) );
}
// A pool of light lies about the scene, and the shadow takes it away: so there is a shadow on a dark page too.
vec4 ground( const in float dark ) {
  float shadow = shade();
  float light = pool.a * exp( - 2.6 * dot( vPlace.xz - round.xy, vPlace.xz - round.xy ) / ( round.z * round.z ) ) * ( 1.0 - shadow );
  float a = 1.0 - ( 1.0 - light ) * ( 1.0 - dark * shadow );
  return vec4( pool.rgb * light * ( 1.0 - dark * shadow ) / max( a, 1e-4 ), a );
}`

// A high window beside whoever looks, to their left, which goes along with them: the light in an eye. It goes from a little below the eye to far
// above it, so that some of it is seen under heavy lids too.
const GLINT = `{
  vec3 back = reflect( - normalize( vViewPosition ), normal );
  vec2 off = vec2( atan( back.x, back.z ) + 0.25, asin( clamp( back.y, - 1.0, 1.0 ) ) - 0.13 );
  vec2 edge = smoothstep( vec2( 0.14, 0.28 ), vec2( 0.06, 0.16 ), abs( off ) );
  outgoingLight += vec3( 2.4 * glint * edge.x * edge.y * step( 0.0, back.z ) );
}`

const QUAD = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }'

const MEAN = `uniform sampler2D past, now; uniform float share; varying vec2 vUv;
void main() { gl_FragColor = mix( texture2D( past, vUv ), texture2D( now, vUv ), share ); }`

const BLUR = `uniform sampler2D image; uniform vec2 way; varying vec2 vUv;
void main() {
  vec4 sum = texture2D( image, vUv ) * 0.1329;
  for ( int i = 1; i < 8; i ++ ) { float k = float( i ); float w = 0.1329 * exp( - k * k / 18.0 ); sum += ( texture2D( image, vUv + way * k ) + texture2D( image, vUv - way * k ) ) * w; }
  gl_FragColor = sum;
}`

// The last step: light to the numbers of a screen (Khronos's neutral curve, which keeps the colours of a material),
// what is behind it, the glow about what is brighter than white, and the lines round what is picked.
const SCREEN = `uniform sampler2D image, mask, near, wide, sky;
uniform float exposure, glow, lines, plainly, film, rim;
uniform vec4 back, spot;
uniform int behind;
uniform mat4 unproject;
uniform vec3 eye, picked, pointed;
uniform vec2 texel;
uniform float turn;
varying vec2 vUv;
vec3 neutral( vec3 c ) {
  float x = min( c.r, min( c.g, c.b ) );
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max( c.r, max( c.g, c.b ) );
  if ( peak < 0.76 ) return c;
  float top = 1.0 - 0.0576 / ( peak - 0.52 );
  c *= top / peak;
  return mix( c, vec3( top ), 1.0 - 1.0 / ( 0.15 * ( peak - top ) + 1.0 ) );
}
// As film takes it: darks go down softly and keep their colour, the middle is steep, brights roll off, and what is very bright
// turns white. A hair of what shines on all alike is taken away first, as it makes colours pale.
vec3 filmed( vec3 c ) {
  float haze = min( c.r, min( c.g, c.b ) );
  c = 1.3 * ( c - ( haze < 0.006 ? haze - haze * haze / 0.012 : 0.003 ) );
  float peak = max( c.r, max( c.g, c.b ) );
  if ( peak <= 0.0 ) return vec3( 0.0 );
  float x = pow( peak, 1.3 );
  float y = x / ( x * 0.84 + 0.44 );
  float pale = smoothstep( 0.55, 1.2, y ) * 0.8;
  return min( mix( pow( c / peak, vec3( 1.15 ) ), vec3( 1.0 ), pale ) * y, vec3( 1.0 ) );
}
vec3 tone( vec3 c ) { return film > 0.0 ? filmed( c ) : neutral( c ); }
vec3 encode( vec3 c ) { return mix( 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055, c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) ); }
void main() {
  vec4 c = texture2D( image, vUv );
  vec2 off = vUv - 0.5;
  float edge = 1.0 - rim * smoothstep( 0.08, 0.62, dot( off, off ) * 1.3 );
  // Light with nothing solid behind it, as on glass, covers as much as it is bright.
  float a = clamp( max( c.a, max( c.r, max( c.g, c.b ) ) * exposure ), 0.0, 1.0 );
  vec3 halo = glow > 0.0 ? ( texture2D( near, vUv ).rgb * 0.55 + texture2D( wide, vUv ).rgb * 0.45 ) * glow : vec3( 0.0 );
  vec3 front = a > 0.0 ? encode( plainly > 0.0 ? c.rgb / a : tone( ( c.rgb / a * exposure + halo ) * edge ) ) : vec3( 0.0 );
  vec4 ground = back;
  if ( behind == 1 ) {
    vec4 p = unproject * vec4( vUv * 2.0 - 1.0, 1.0, 1.0 );
    vec3 d = normalize( p.xyz / p.w - eye );
    float s = sin( turn ), k = cos( turn );
    d = vec3( d.x * k - d.z * s, d.y, d.x * s + d.z * k );
    vec3 light = texture2D( sky, vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989 + 0.5 ) ).rgb;
    ground = vec4( encode( tone( light * exposure * edge ) ), 1.0 );
  }
  vec3 round = 1.0 - ( 1.0 - ground.rgb ) * ( 1.0 - encode( tone( halo ) ) );
  vec4 o = vec4( front * a + round * ground.a * ( 1.0 - a ), a + ground.a * ( 1.0 - a ) );
  if ( ground.a < 1.0 && o.a > 0.0 ) o.rgb /= o.a;
  if ( lines > 0.0 && vUv.x > spot.x && vUv.y > spot.y && vUv.x < spot.z && vUv.y < spot.w ) {
    vec2 here = texture2D( mask, vUv ).rg;
    vec2 most = vec2( 0.0 );
    for ( int i = 0; i < 16; i ++ ) { float t = float( i ) * 0.39269908; most = max( most, texture2D( mask, vUv + vec2( cos( t ), sin( t ) ) * lines * texel ).rg ); }
    vec2 rim = clamp( most - here, 0.0, 1.0 );
    o.rgb = mix( o.rgb, pointed, rim.g * 0.55 );
    o.rgb = mix( o.rgb, picked, rim.r );
    o.a = max( o.a, max( rim.r, rim.g * 0.55 ) );
  }
  gl_FragColor = o;
}`

const GRID = `uniform vec3 color; uniform float step1, blend, strength; uniform vec4 round; varying vec3 vPlace;
float lines( float size, float wide ) { vec2 p = vPlace.xz / size; vec2 w = fwidth( p ); vec2 d = abs( fract( p - 0.5 ) - 0.5 ) / max( w, vec2( 1e-6 ) ); return ( 1.0 - min( min( d.x, d.y ) / wide, 1.0 ) ) * ( 1.0 - smoothstep( 0.25, 0.6, max( w.x, w.y ) ) ); }
void main() {
  float a = max( lines( step1, 1.0 ) * 0.34 * ( 1.0 - blend ), max( lines( step1 * 10.0, 1.0 ) * mix( 0.8, 0.34, blend ), lines( step1 * 100.0, 1.2 ) * 0.9 ) );
  a *= strength * ( 1.0 - smoothstep( round.w * 0.35, round.w, distance( vPlace.xz, round.xy ) ) );
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( color, a );
}`
const PLACED = 'varying vec3 vPlace;\nvoid main() { vec4 p = modelMatrix * vec4( position, 1.0 ); vPlace = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }'

// What lies on what is there and lets it through, without being held for transparent by three.js.
const OVER = { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor, depthWrite: false }

// A photographer walks round a thing with the lamps: where a key would stand behind it, or right before it, the whole studio is
// turned until that is on the left of the eye again. aside is how many degrees round that takes.
const [NEAR, WIDE_OFF] = [-25, -80]
export function aside(turn, from) {
  const off = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180
  const now = off((Math.atan2(from[0], from[2]) * 180) / Math.PI - turn)
  if (now >= WIDE_OFF && now <= NEAR) return 0
  return [off(NEAR - now), off(WIDE_OFF - now)].reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
}

// ---- where pictures are taken --------------------------------------------------------------------------------

class Film {
  constructor(width, height, float) {
    Object.assign(this, { width, height })
    const make = (w, h, options) => new WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...options })
    this.get = (name) => {
      this[`_${name}`] ??= {
        live: () => make(width, height, { depthBuffer: true, samples: 4 }),
        one: () => make(width, height, { depthBuffer: true }),
        meanA: () => make(width, height, { type: float ? FloatType : HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter }),
        meanB: () => make(width, height, { type: float ? FloatType : HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter }),
        mask: () => make(width, height, { type: UnsignedByteType, depthBuffer: true, samples: 4 }),
        nearA: () => make(width / 3, height / 3, { depthBuffer: true }),
        nearB: () => make(width / 3, height / 3),
        wideA: () => make(width / 9, height / 9),
        wideB: () => make(width / 9, height / 9),
        out: () => make(width, height, { type: UnsignedByteType }),
        mirror: () => make(width / 2, height / 2, { depthBuffer: true }),
        half: () => new Film(Math.ceil(width / 2), Math.ceil(height / 2), float),
      }[name]()
      return this[`_${name}`]
    }
  }

  dispose() {
    for (const [key, one] of Object.entries(this)) if (key.startsWith('_')) one.dispose()
  }
}

// placeOf is where in a picture some meshes are at most, from 0 to 1: [left, low, right, high]. It is the whole of it for
// very many, and for what reaches behind the eye.
const WHOLE = [0, 0, 1, 1]
function placeOf(meshes, camera) {
  if (!meshes.length || meshes.length > 300) return WHOLE
  const out = [1, 1, 0, 0]
  const v = new Vector3()
  for (const mesh of meshes) {
    const { matrixWorld } = mesh
    const { min, max } = boxBy(mesh)
    for (let i = 0; i < 8; i++) {
      v.fromArray([0, 1, 2].map((k) => (i & (1 << k) ? max[k] : min[k]))).applyMatrix4(matrixWorld).applyMatrix4(camera.matrixWorldInverse)
      if (camera.isPerspectiveCamera && -v.z <= camera.near) return WHOLE
      v.applyMatrix4(camera.projectionMatrix)
      const [x, y] = [(v.x + 1) / 2, (v.y + 1) / 2]
      out[0] = Math.min(out[0], x)
      out[1] = Math.min(out[1], y)
      out[2] = Math.max(out[2], x)
      out[3] = Math.max(out[3], y)
    }
  }
  return out
}

const halton = (i, base) => {
  let [f, r] = [1, 0]
  for (let n = i + 1; n > 0; n = Math.floor(n / base)) {
    f /= base
    r += f * (n % base)
  }
  return r
}

// slowly tries a card: WebKit calls every one "Apple GPU", also on Linux, where there may be none. What takes a card a
// moment then takes many.
const [TRIED, SLOWLY] = [256, 8] // px of what is drawn, and ms that it may take
const TRY = 'varying vec2 vUv;\nvoid main() { vec2 v = vUv; for ( int i = 0; i < 256; i ++ ) v = fract( sin( v.yx * 1.7 + 0.3 ) * 43.7 ); gl_FragColor = vec4( v, 0.0, 1.0 ); }'
function slowly(renderer) {
  const target = new WebGLRenderTarget(TRIED, TRIED)
  const quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: QUAD, fragmentShader: TRY }))
  const [scene, eye] = [new Scene().add(quad), new OrthographicCamera(-1, 1, 1, -1, 0, 1)]
  const time = () => {
    const from = performance.now()
    renderer.setRenderTarget(target)
    renderer.render(scene, eye)
    renderer.readRenderTargetPixels(target, 0, 0, 1, 1, new Uint8Array(4)) // it waits for the picture
    return performance.now() - from
  }
  time() // the first has the program made
  const took = Math.min(time(), time(), time())
  renderer.setRenderTarget(null)
  for (const one of [target, quad.geometry, quad.material]) one.dispose()
  return took > SLOWLY
}

export class Painter {
  constructor(canvas = document.createElement('canvas')) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' })
    const gl = this.renderer.getContext()
    this.float = Boolean(gl.getExtension('EXT_color_buffer_float'))
    // How fast it is: a card without hardware behind it takes fewer pictures.
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '')
    this.soft = /swiftshader|llvmpipe|software|basic render/i.test(name) || (name === 'Apple GPU' && !/^(Mac|iP)/.test(navigator.platform) && slowly(this.renderer))
    Object.assign(this.renderer, { toneMapping: NoToneMapping, autoClear: false })
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    this.renderer.setClearColor(0x000000, 0)
    // three.js puts a grey behind glass when there is nothing there. Here what is behind comes last: glass keeps
    // clear, with only what shines in it.
    const clear = this.renderer.setClearColor.bind(this.renderer)
    this.renderer.setClearColor = (colour, alpha = 1) => (alpha === 0.5 ? clear(0x000000, 0) : clear(colour, alpha))
    Object.assign(this.renderer.shadowMap, { enabled: true, type: PCFShadowMap, autoUpdate: false })
    this.uniforms = { skyShare: { value: 1 }, inMean: { value: 0 }, spread: { value: 0.03 }, skyFrom: { value: new Vector3() }, keyFrom: { value: new Vector3() }, keyLight: { value: new Vector3() }, whirl: { value: new Vector2(0, 1) }, dabs: { value: 5 }, reach: { value: new Vector2(0, 1) } }
    this.skies = new Map()
    this.taken = 0
    this.pace = new Pace(gl)
    this.card = new Programs(this.renderer)

    this.rig = new Group()
    this.key = new DirectionalLight('#ffffff', 1)
    this.lamp = new DirectionalLight('#ffffff', 0)
    for (const [light, size] of [[this.key, 2048], [this.lamp, 1024]]) {
      light.castShadow = true
      light.shadow.mapSize.set(size, size)
      this.rig.add(light, light.target)
    }
    this.ground = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.groundLook())
    this.floor = new Mesh(this.ground.geometry, this.floorLook())
    this.grid = new Mesh(this.ground.geometry, new ShaderMaterial({ vertexShader: PLACED, fragmentShader: GRID, ...OVER, uniforms: { color: { value: new Color() }, step1: { value: 0.1 }, blend: { value: 0 }, strength: { value: 1 }, round: { value: { x: 0, y: 0, z: 0, w: 1 } } } }))
    this.ground.receiveShadow = true
    this.floor.receiveShadow = true
    // They come after all that is solid and are drawn with it, so that glass shows them too.
    this.ground.renderOrder = this.floor.renderOrder = 1
    this.grid.renderOrder = 2
    for (const one of [this.ground, this.floor, this.grid]) {
      one.raycast = () => {}
      one.frustumCulled = false
      this.rig.add(one)
    }

    this.quad = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)).setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2)))
    this.quad.frustumCulled = false
    this.flat = new Scene().add(this.quad)
    this.flatEye = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const shader = (fragmentShader, uniforms) => new ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])), depthTest: false, depthWrite: false, blending: NoBlending })
    this.mean = shader(MEAN, { past: null, now: null, share: 1 })
    this.blur = shader(BLUR, { image: null, way: new Vector2() })
    this.screen = shader(SCREEN, { image: null, mask: null, near: null, wide: null, sky: null, exposure: 1, glow: 0, lines: 0, plainly: 0, film: 0, rim: 0, spot: { x: 0, y: 0, z: 1, w: 1 }, back: { x: 0, y: 0, z: 0, w: 1 }, behind: 0, unproject: new Matrix4(), eye: new Vector3(), picked: new Vector3(), pointed: new Vector3(), texel: new Vector2(), turn: 0 })
    this.dark = new MeshBasicMaterial({ color: '#000000' })
    this.inMask = [new MeshBasicMaterial({ color: new Color(1, 0, 0) }), new MeshBasicMaterial({ color: new Color(0, 1, 0) })]
    this.colours = { back: '#0e1210', grid: '#4f5b54', lines: 1, picked: '#f4efdf', pointed: '#f4efdf', floor: '#8c9490', pool: '#c9d4ce', light: 0.09 }
  }

  // patch has a material of a world drawn as this painter needs it.
  patch = (material) => {
    const { shown } = material.userData
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, material.userData.scatters ? { scatters: { value: material.userData.scatters } } : {}, material.userData.glint ? { glint: { value: material.userData.glint } } : {})
      shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', SHADOW).replace('#include <lights_physical_pars_fragment>', DIRECT).replace('#include <lights_fragment_maps>', MAPS).replace('#include <normal_fragment_maps>', `float bumpy = 1.0;\n${BUMPS}`).replace('#include <lights_physical_fragment>', ROUGH)
      if (material.userData.glint) shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float glint;\nvoid main() {').replace('#include <opaque_fragment>', `${GLINT}\n#include <opaque_fragment>`)
      // What shines in glass is added to what is seen through it.
      if (material.transmission) shader.fragmentShader = shader.fragmentShader.replace('#include <premultiplied_alpha_fragment>', '')
      if (shown) shader.fragmentShader = shownIn(shader.fragmentShader, shown)
    }
    if (material.transmission) Object.assign(material, { transparent: true, premultipliedAlpha: true })
    material.customProgramCacheKey = () => `model${material.transmission ? ' glass' : ''}${material.userData.glint ? ' glint' : ''}${shown ? ` ${shown}` : ''}`
  }

  groundLook() {
    const look = new ShadowMaterial({ color: '#000000', ...OVER })
    look.transparent = false
    const own = { share: { value: new Vector2() }, pool: { value: { x: 1, y: 1, z: 1, w: 0 } }, round: { value: { x: 0, y: 0, z: 0, w: 1 } } }
    look.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, own, { whirl: this.uniforms.whirl, dabs: this.uniforms.dabs })
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vPlace;\nvoid main() {').replace('#include <fog_vertex>', '#include <fog_vertex>\nvPlace = ( modelMatrix * vec4( position, 1.0 ) ).xyz;')
      // Its shadows are looked up where it is, not a hair above: they begin where a thing stands.
      shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', ShaderChunk.shadowmap_vertex.replaceAll(/directionalLightShadows?\[? ?i? ?\]?\.shadowNormalBias/g, '0.0'))
      shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', SHADOW).replace('#include <shadowmask_pars_fragment>', `${GROUND}\n${MASK}`).replace('vec4( color, opacity * ( 1.0 - getShadowMask() ) )', 'ground( opacity )')
    }
    look.customProgramCacheKey = () => 'model ground'
    look.userData = own
    return look
  }

  floorLook() {
    const look = new MeshPhysicalMaterial({ roughness: 0.82, metalness: 0, ...OVER })
    this.patch(look)
    const own = { round: { value: { x: 0, y: 0, z: 0, w: 1 } } }
    const before = look.onBeforeCompile
    look.onBeforeCompile = (shader) => {
      before(shader)
      Object.assign(shader.uniforms, own)
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vPlace;\nvoid main() {').replace('#include <fog_vertex>', '#include <fog_vertex>\nvPlace = ( modelMatrix * vec4( position, 1.0 ) ).xyz;')
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vPlace;\nuniform vec4 round;\nvoid main() {').replace('#include <opaque_fragment>', 'diffuseColor.a *= 1.0 - smoothstep( round.w * 0.35, round.w, distance( vPlace.xz, round.xy ) );\n#include <opaque_fragment>')
    }
    look.customProgramCacheKey = () => 'model floor'
    look.userData = own
    return look
  }

  // stoneLook is the floor of concrete.
  stoneLook() {
    const look = new MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, ...OVER })
    this.patch(look)
    this.stone = concreteOn(this.renderer)
    this.nothing = Object.assign(new DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true })
    const own = { round: { value: { x: 0, y: 0, z: 0, w: 1 } }, about: { value: { x: 0, y: 0, z: 1, w: 0 } }, concrete: { value: this.stone.texture }, mirror: { value: this.nothing }, dots: { value: new Vector2(1, 1) } }
    const before = look.onBeforeCompile
    look.onBeforeCompile = (shader) => {
      before(shader)
      Object.assign(shader.uniforms, own)
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vPlace;\nvoid main() {').replace('#include <fog_vertex>', '#include <fog_vertex>\nvPlace = ( modelMatrix * vec4( position, 1.0 ) ).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${CONCRETE.head}\nvoid main() {`)
        .replace('#include <map_fragment>', CONCRETE.tone)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${CONCRETE.rough}`)
        .replace('#include <normal_fragment_maps>', CONCRETE.lean)
        .replace('#include <aomap_fragment>', CONCRETE.shine)
        .replace('#include <opaque_fragment>', 'diffuseColor.a *= 1.0 - smoothstep( round.w * 0.3, round.w, distance( vPlace.xz, round.xy ) );\n#include <opaque_fragment>')
    }
    look.customProgramCacheKey = () => 'model concrete'
    look.userData = own
    return look
  }

  // sky is what a kind of light needs, made once: the map things shine in, and its lamps.
  sky(kind) {
    if (!this.skies.has(kind)) {
      const sky = SKIES[kind]
      const picture = (at) => Object.assign(new DataTexture(pictureOf(at), WIDE, HIGH, RGBAFormat, FloatType), { mapping: EquirectangularReflectionMapping, minFilter: LinearFilter, magFilter: LinearFilter, needsUpdate: true })
      const map = picture(sky.at)
      this.pmrem ??= new PMREMGenerator(this.renderer)
      const own = new Map()
      const lamps = (count) => own.get(count) ?? own.set(count, lampsOf(sky, count)).get(count)
      // What a flat ground gets from it, beside the key.
      const all = lamps(SAMPLES)
      const level = all.reduce((sum, { from, colour }) => sum + Math.max(from[1], 0) * Math.max(...colour), 0) / (all.length || 1)
      this.skies.set(kind, { sky, map, behind: sky.behind ? picture(sky.behind) : map, env: kind === 'none' ? null : this.pmrem.fromEquirectangular(map).texture, lamps, level })
    }
    return this.skies.get(kind)
  }

  // ---- one picture -------------------------------------------------------------------------------------------

  // ready puts the light, the ground and the grid where a world needs them. It gives what the passes need. samples is how many
  // pictures there will be: the sky's light is spread over as many lamps. walks says that a studio goes round with the eye.
  ready(world, { grid = false, eye = null, ground, sky: kind, samples = SAMPLES, walks = false } = {}) {
    const said = world.scene?.world ?? {}
    const w = aroundOf(kind ? { ...said, light: kind } : said)
    if (ground) w.ground = ground
    // Where a colour says something there is no shadow, no glow and nothing behind it that could be taken for one.
    if (world.shown) Object.assign(w, { ground: 'none', background: 'plain' })
    const { env, sky, lamps, level } = this.sky(w.light)
    if (this.rig.parent !== world.three) {
      // The key and the lamp come first, before the lights of the scene: the ground's shader counts on it.
      world.three.add(this.rig)
      world.three.children.unshift(world.three.children.pop())
    }
    world.three.environment = env
    world.three.environmentIntensity = w.strength
    const all = world.boxOf()
    const box = isNothing(all) ? { min: [-0.5, 0, -0.5], max: [0.5, 0.5, 0.5] } : all
    const centre = boxCentre(box)
    const size = Math.max(Math.hypot(...boxSize(box)) / 2, 0.001)
    const turned = (v) => {
      const a = (w.turn * Math.PI) / 180
      return [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)]
    }
    if (walks && sky.walks && eye) w.turn += aside(eye.turn, sky.key.from) // what somebody turned it by is counted from there, all the way round
    const key = sky.key && { ...sky.key, from: unit(turned(sky.key.from)) }
    world.three.environmentRotation.set(0, (w.turn * Math.PI) / 180, 0)
    const far = size * 14
    if (eye) {
      const at = Eye.at(eye)
      const way = unit(eye.target.map((n, k) => n - at[k]))
      const far = Array.from({ length: 8 }, (_, i) => [0, 1, 2].reduce((sum, k) => sum + ((i & (1 << k) ? box.max : box.min)[k] - at[k]) * way[k], 0))
      this.uniforms.reach.value.set(Math.max(Math.min(...far), 0), Math.max(...far))
    }
    for (const light of [this.key, this.lamp]) {
      light.target.position.fromArray(centre)
      const { camera } = light.shadow
      Object.assign(camera, { left: -size * AROUND, right: size * AROUND, top: size * AROUND, bottom: -size * AROUND, near: size * 0.5, far: size * (DEEP + 0.5) })
      camera.updateProjectionMatrix()
      light.shadow.bias = -0.000004
      light.shadow.normalBias = size * 0.0012
    }
    if (key) this.key.color.setRGB(...key.colour, LinearSRGBColorSpace)
    this.key.intensity = key ? key.power * w.strength : 0
    const up = key ? key.power * key.from[1] : 0
    const wide = Math.max(size * 9, (eye?.far ?? 0) * 7)
    // A model stands on 0. A file that is only looked at has the floor where it says, or right under it.
    const { floor = 0 } = world.scene ?? {}
    const low = floor ?? Math.min(0, box.min[1])
    const round = { x: centre[0], y: centre[2], z: 0, w: wide }
    for (const one of [this.ground, this.floor, this.grid]) {
      one.position.set(centre[0], low - size * (one === this.grid ? 0.0006 : 0.0012), centre[2])
      one.scale.set(wide * 2.2, 1, wide * 2.2)
    }
    this.ground.visible = w.ground === 'shadow' && w.light !== 'none'
    const stone = w.ground === 'concrete'
    this.floor.visible = w.ground === 'floor' || stone
    this.plainFloor ??= this.floor.material
    this.floor.material = stone ? (this.stoned ??= this.stoneLook()) : this.plainFloor
    if (stone) {
      this.floor.material.color.set('#666663')
      Object.assign(this.floor.material.userData.round, { value: { ...round, w: size * 11 } })
      Object.assign(this.floor.material.userData.about.value, { x: centre[0], y: centre[2], z: size * 3.2, w: 0 })
    } else {
      this.floor.material.color.set(this.colours.floor).convertSRGBToLinear()
      Object.assign(this.floor.material.userData.round, { value: { ...round, w: size * 6.5 } })
    }
    Object.assign(this.ground.material.userData.round, { value: { ...round, z: size * 2.3 } })
    const [r, g, b] = rgb(this.colours.pool)
    Object.assign(this.ground.material.userData.pool, { value: { x: r, y: g, z: b, w: this.colours.light } })
    this.ground.material.opacity = 0.62
    this.grid.visible = Boolean(grid) && w.ground !== 'floor' && !stone
    if (this.grid.visible) {
      const u = this.grid.material.uniforms
      const fine = Math.log10(Math.max(eye?.far ?? size * 4, 1e-4) / 7)
      u.step1.value = 10 ** Math.floor(fine)
      u.blend.value = fine - Math.floor(fine)
      u.color.value.set(this.colours.grid).convertSRGBToLinear()
      // A sky is there to be looked at itself.
      u.strength.value = this.colours.lines * (w.background === 'sky' ? 0.45 : 1)
      u.round.value = { ...round, w: Math.max(size * 5, (eye?.far ?? 1) * 4) }
    }
    // The scene's own lights: the first few throw shadows.
    world.lamps.forEach((light, i) => {
      const shadow = light.userData.shadow && i < 4
      if (light.castShadow !== shadow) light.castShadow = shadow
      if (!shadow) return
      const reach = light.distance || size * 12
      const { camera } = light.shadow
      if (light.isDirectionalLight) Object.assign(camera, { left: -size * 1.5, right: size * 1.5, top: size * 1.5, bottom: -size * 1.5, near: -size * 20, far: size * 40 })
      // What a spot sees is measured finer the further off its depth begins; a lamp to all sides measures evenly.
      else Object.assign(camera, { near: Math.max(size * (light.isSpotLight ? 0.02 : 0.004), 0.0004), far: Math.max(reach, size * 3) })
      camera.updateProjectionMatrix()
      light.shadow.bias = light.isSpotLight ? -0.00006 : -0.0002
      light.shadow.normalBias = size * 0.002
      light.shadow.radius = 3
      light.shadow.mapSize.setScalar(light.isPointLight ? 512 : 1024)
    })
    const bright = !world.shown && [...world.looks.values()].some((look) => look.emissiveIntensity > 1 && look.emissive.getHex())
    return { world, w, sky, centre, size, far, key, lamps: lamps(samples), count: samples, up, level: level * w.strength, turned, bright, mirrors: stone && box.min[1] > low - size * 0.02 ? low : null }
  }

  // pass draws the world once in a target. n is which of the pictures it is that the mean is made of, or null for one
  // that stands alone.
  pass(of, camera, target, n = null, shadows = true, { again = false } = {}) {
    const { world, centre, far, key, lamps, count, up, level, turned, w } = of
    const { renderer, uniforms } = this
    const lamp = n === null || !lamps.length ? null : lamps[n % lamps.length]
    const even = lamp ? evenIn(n, count) : 1
    uniforms.skyShare.value = even
    uniforms.inMean.value = lamp ? 1 : 0
    uniforms.keyLight.value.set(0, 0, 0)
    uniforms.whirl.value.set(n === null ? 0 : (n * 0.381966) % 1, n === null ? 1 : 0)
    const few = n !== null && count < SAMPLES
    uniforms.dabs.value = n === null ? 5 : this.quick ? 0 : few ? 14 : 9
    this.lamp.intensity = 0
    const share = this.ground.material.userData.share.value
    const total = up * w.strength + level || 1
    share.set((up * w.strength) / total, 0)
    if (key) {
      let from = key.from
      if (n !== null) {
        // Another place on the face of the key each time: the rim of its shadow is soft.
        const [r, a] = [Math.sqrt(halton(n, 2)) * key.soft, halton(n, 3) * 2 * Math.PI]
        const x = unit(Math.abs(from[1]) > 0.98 ? [1, 0, 0] : [from[2], 0, -from[0]])
        const y = [from[1] * x[2] - from[2] * x[1], from[2] * x[0] - from[0] * x[2], from[0] * x[1] - from[1] * x[0]]
        from = unit(from.map((v, k) => v + (x[k] * Math.cos(a) + y[k] * Math.sin(a)) * r))
      }
      this.key.position.fromArray(from.map((v, k) => centre[k] + v * far))
      if (key.shines) {
        uniforms.keyLight.value.fromArray(key.colour).multiplyScalar(this.key.intensity)
        uniforms.keyFrom.value.fromArray(from).transformDirection(camera.matrixWorldInverse)
      }
      this.key.shadow.radius = n === null ? 1 + key.soft * 26 : few && !this.quick ? (-1.6 * key.soft) / Math.sqrt(count) : 1.5
    }
    if (lamp) {
      const from = turned(lamp.from)
      this.lamp.position.fromArray(from.map((v, k) => centre[k] + v * far))
      this.lamp.color.setRGB(...lamp.colour, LinearSRGBColorSpace)
      this.lamp.intensity = w.strength * (1 - even)
      this.lamp.shadow.radius = few && !this.quick ? -Math.min(0.3, 1.2 / Math.sqrt(count)) : n < FIRST.count ? 12 : 6
      uniforms.skyFrom.value.fromArray(from).transformDirection(camera.matrixWorldInverse)
      share.y = (Math.max(from[1], 0) * Math.max(...lamp.colour) * w.strength * (1 - even)) / total
    }
    this.key.shadow.autoUpdate = shadows || n !== null
    this.lamp.shadow.autoUpdate = Boolean(lamp)
    for (const light of world.lamps) if (light.castShadow) light.shadow.autoUpdate = shadows || n === 0
    renderer.shadowMap.needsUpdate = !again && (shadows || n !== null)
    if (this.floor.material === this.stoned) this.stoned.userData.dots.value.set(target?.width ?? 1, target?.height ?? 1)
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(world.three, camera)
  }

  draw(material, target, set) {
    for (const [name, value] of Object.entries(set)) material.uniforms[name].value = value
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.flat, this.flatEye)
  }

  // develop puts a picture on the canvas, or in a target. again says that what glows is in the film as it was.
  develop(of, camera, film, image, target, { back, clear = false, picked = [], pointed = [], lines = 1.6, again = false } = {}) {
    const { w, bright, world } = of
    const texel = new Vector2(1 / film.width, 1 / film.height)
    if (bright && !again) {
      const [na, nb, wa, wb] = ['nearA', 'nearB', 'wideA', 'wideB'].map(film.get)
      this.glowing(world, camera, na)
      this.draw(this.blur, nb, { image: na.texture, way: new Vector2(1 / na.width, 0) })
      this.draw(this.blur, na, { image: nb.texture, way: new Vector2(0, 1 / na.height) })
      this.draw(this.blur, wb, { image: na.texture, way: new Vector2(1 / wa.width, 0) })
      this.draw(this.blur, wa, { image: wb.texture, way: new Vector2(0, 1 / wa.height) })
      this.draw(this.blur, wb, { image: wa.texture, way: new Vector2(1 / wa.width, 0) })
      this.draw(this.blur, wa, { image: wb.texture, way: new Vector2(0, 1 / wa.height) })
    }
    world.ghostLook?.color.set(this.colours.picked).convertSRGBToLinear()
    const outline = picked.length || pointed.length
    const spot = outline ? this.outline(world, camera, film.get('mask'), picked, pointed) : WHOLE
    const sky = w.background === 'sky'
    const plain = back ?? (['plain', 'clear', 'sky'].includes(w.background) ? this.colours.back : w.background)
    const [r, g, b] = rgb(plain)
    this.draw(this.screen, target, {
      image,
      mask: outline ? film.get('mask').texture : null,
      near: bright ? film.get('nearA').texture : null,
      wide: bright ? film.get('wideA').texture : null,
      sky: sky ? this.sky(w.light).behind : null,
      behind: sky && !clear ? 1 : 0,
      unproject: new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse),
      eye: camera.position,
      turn: (w.turn * Math.PI) / 180,
      exposure: w.exposure,
      glow: bright ? 0.2 : 0,
      plainly: world.shown ? 1 : 0,
      film: of.sky.film ?? 0,
      rim: of.sky.film ? 0.36 : 0,
      lines: outline ? lines : 0,
      spot: { x: spot[0] - (lines + 1) * texel.x, y: spot[1] - (lines + 1) * texel.y, z: spot[2] + (lines + 1) * texel.x, w: spot[3] + (lines + 1) * texel.y },
      back: { x: r, y: g, z: b, w: clear ? 0 : 1 },
      picked: new Vector3(...rgb(this.colours.picked)),
      pointed: new Vector3(...rgb(this.colours.pointed)),
      texel,
    })
  }

  // outline draws only the meshes in question, each in the colour of its kind. It gives where in the picture they are.
  outline(world, camera, target, picked, pointed) {
    const chosen = new Map([...world.meshesOf(pointed).map((mesh) => [mesh, this.inMask[1]]), ...world.meshesOf(picked).map((mesh) => [mesh, this.inMask[0]])])
    this.painted(world, camera, target, (mesh) => chosen.get(mesh))
    return placeOf([...chosen.keys()], camera)
  }

  // glowing draws only what glows, with all else black before it. Where a picture says what of a material glows, only that
  // does: a small lit screen, and not the case around it.
  glowing(world, camera, target) {
    const look = (material) => {
      if (!(material.emissiveIntensity > 1) || !material.emissive?.getHex()) return this.dark
      const glow = (material.userData.glow ??= new MeshBasicMaterial())
      glow.color.copy(material.emissive).multiplyScalar(Math.min(material.emissiveIntensity, 12))
      if (glow.map !== material.emissiveMap) Object.assign(glow, { map: material.emissiveMap, needsUpdate: true })
      return glow
    }
    this.painted(world, camera, target, (mesh) => (this.rig.children.includes(mesh) || mesh.isLineSegments ? undefined : Array.isArray(mesh.material) ? mesh.material.map(look) : look(mesh.material)))
  }

  // painted draws a world with other materials: by(mesh) gives one, or nothing for what is left out.
  painted(world, camera, target, by) {
    const { renderer } = this
    renderer.setRenderTarget(target)
    renderer.clear()
    const seen = []
    const { environment } = world.three
    world.three.environment = null
    world.three.traverse((one) => {
      if (!one.isMesh && !one.isLineSegments) return
      seen.push([one, one.material, one.layers.mask])
      const material = by(one)
      if (material) one.material = material
      else one.layers.mask = 0
    })
    renderer.shadowMap.needsUpdate = false
    renderer.render(world.three, camera)
    for (const [one, material, mask] of seen) {
      one.material = material
      one.layers.mask = mask
    }
    world.three.environment = environment
  }

  // ---- in the page -------------------------------------------------------------------------------------------

  // programs is how many the card has made for this painter so far.
  get programs() {
    return this.card.made
  }

  // size has the picture of the page be so large, with so many dots for each px.
  size(width, height, ratio) {
    this.ratio = ratio
    const [w, h] = [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))]
    if (this.film?.width === w && this.film.height === h) return
    this.renderer.setSize(w, h, false)
    this.film?.dispose()
    this.film = new Film(w, h, this.float && w * h < 3_000_000)
    this.taken = 0
    this.shown = null // the last picture in the page: { of, camera, film, image }
  }

  // show draws one picture at once. shadows says that something but the eye moved since the last; small draws it at half
  // the size, for a machine that is slow at it.
  show(world, eye, { small = false, ...options } = {}, shadows = true) {
    const film = small ? this.film.get('half') : this.film
    const of = this.ready(world, { grid: options.grid, eye: eye.state })
    const camera = eye.frame(this.film.width / this.film.height, world.boxOf())
    this.pass(of, camera, film.get('live'), null, shadows || this.taken > 0 || this.last !== world)
    this.last = world
    this.taken = 0
    this.shown = { of, camera, film, image: film.get('live').texture }
    this.finish(options)
    this.card.keep()
  }

  // finish puts the picture of the page on its canvas.
  finish(options, again = false) {
    const { of, camera, film, image } = this.shown
    this.develop(of, camera, film, image, null, { ...options, again, lines: (1.6 * this.ratio * film.width) / this.film.width })
  }

  // mark draws other outlines over the picture that is there. It is false when that was made of something else.
  mark(world, options) {
    if (!this.shown || this.last !== world) return false
    this.finish(options, true)
    this.card.keep()
    return true
  }

  // settle adds pictures to the mean, as many as the card has time for in a frame, and shows it once there are enough. It
  // gives how many there are: at SAMPLES it is done. budget is for how many milliseconds it may keep the page from all else.
  settle(world, eye, options = {}, budget = 12, most = SAMPLES) {
    const { film, pace, soft, taken } = this
    if (!taken) pace.begin()
    else if (!pace.ready()) return taken
    const of = this.ready(world, { grid: options.grid, eye: eye.state, samples: most })
    const camera = eye.frame(film.width / film.height, world.boxOf())
    const end = performance.now() + budget
    const last = Math.min(most, taken + (soft ? 1 : pace.many))
    this.quick = soft
    do {
      this.add(of, camera, film, this.taken++, eye.state)
    } while (this.taken < last && performance.now() < end)
    this.quick = false
    if (this.taken >= Math.min(most, 12)) {
      const again = this.shown?.film === film
      this.shown = { of, camera, film, image: this.meanOf(film, this.taken - 1).texture }
      this.finish(options, again)
    }
    if (this.taken < most) pace.ask(this.taken - taken)
    this.card.keep()
    return this.taken
  }

  meanOf = (film, n) => film.get(n % 2 ? 'meanB' : 'meanA')

  add(of, camera, film, n, { blur = 0, focus = 0, far = 1, fov = 30 } = {}) {
    // An edge that one bright panel lights is made smooth by the few lamps that stand for it: these move the eye each another way.
    const { at = n } = of.lamps[n % (of.lamps.length || 1)] ?? {}
    camera.setViewOffset(film.width, film.height, halton(at, 3) - 0.5, halton(at, 5) - 0.5, film.width, film.height)
    const clear = focus || far
    const back = blur > 0 && this.leaned(camera, { far: clear, open: blur * 0.06 * clear * Math.tan((fov * Math.PI) / 360) }, n)
    const mirrored = of.mirrors !== null
    if (mirrored) this.mirrored(of, camera, film.get('mirror'), n)
    this.pass(of, camera, film.get('one'), n, true, { again: mirrored })
    if (back) back()
    camera.clearViewOffset()
    this.draw(this.mean, this.meanOf(film, n), { past: this.meanOf(film, n + 1).texture, now: film.get('one').texture, share: 1 / (n + 1) })
  }

  // leaned moves the eye to another place of its lens: { far, open } are how far away all is clear, and how wide the lens is.
  // It gives what puts it back.
  leaned(camera, { far, open }, n) {
    if (!camera.isPerspectiveCamera) return null
    const [r, a] = [Math.sqrt(halton(n, 5)) * open, halton(n, 7) * 2 * Math.PI]
    const [x, y] = [Math.cos(a) * r, Math.sin(a) * r]
    const [{ elements: p }, at] = [camera.projectionMatrix, camera.position.clone()]
    p[8] -= (p[0] * x) / far
    p[9] -= (p[5] * y) / far
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    const { elements: m } = camera.matrixWorld
    camera.position.set(at.x + m[0] * x + m[4] * y, at.y + m[1] * x + m[5] * y, at.z + m[2] * x + m[6] * y)
    camera.updateMatrixWorld()
    return () => {
      camera.position.copy(at)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    }
  }

  // mirrored draws what the floor reflects: all as it is upside down under it. A rough floor leans another way at each of
  // its dots: here all of it leans at random another way each time, which moves a thing in it the further, the higher it is.
  mirrored(of, camera, target, n) {
    const low = of.mirrors
    const [u, a] = [halton(n, 7) * 0.96, halton(n, 5) * 2 * Math.PI]
    const lean = 2 * 0.2 * Math.sqrt(u / (1 - u))
    const [x, z] = [Math.cos(a) * lean, Math.sin(a) * lean]
    const down = new Matrix4().set(1, x, 0, -x * low, 0, -1, 0, 2 * low, 0, z, 1, -z * low, 0, 0, 0, 1)
    const eye = (this.beneath ??= Object.assign(new PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false }))
    Object.assign(eye, { near: camera.near, far: camera.far, isPerspectiveCamera: camera.isPerspectiveCamera, isOrthographicCamera: camera.isOrthographicCamera })
    eye.layers.mask = camera.layers.mask
    // Left and right change places as well, so that the front of a face stays its front.
    eye.projectionMatrix.makeScale(-1, 1, 1).multiply(camera.projectionMatrix)
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
    eye.matrixWorldInverse.multiplyMatrices(camera.matrixWorldInverse, down)
    eye.matrixWorld.copy(eye.matrixWorldInverse).invert()
    const seen = [this.ground, this.floor, this.grid].filter((one) => one.visible)
    for (const one of seen) one.visible = false
    this.pass(of, eye, target, n)
    for (const one of seen) one.visible = true
    Object.assign(this.stoned.userData.mirror, { value: target.texture })
    this.stoned.userData.about.value.w = 1
  }

  // prepared has the programs of a world's looks made before its first picture. A browser that can makes them beside the
  // page, which answers meanwhile.
  async prepared(world, eye, options) {
    this.ready(world, options)
    // three.js makes them for what does not show, too.
    const unseen = [this.ground, this.floor, this.grid].filter((one) => !one.visible)
    for (const one of unseen) this.rig.remove(one)
    this.renderer.compile(world.three, eye.frame(1.5, world.boxOf()))
    for (const one of unseen) this.rig.add(one)
    await this.card.ready()
  }

  // warming is all that a card has to make before its first picture, in steps, so that the page can answer between them.
  warming = (world, eye) => [
    () => this.ready(world),
    () => this.prepared(world, eye, { grid: true, eye: eye.state }),
    () => this.picture(world, eye, { width: 48, height: 32, samples: 1 }),
  ]

  // ---- pictures ----------------------------------------------------------------------------------------------

  // picture takes a picture of a world as a canvas.
  picture(world, eye, options) {
    const image = this.shoot(world, eye, options)
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d').putImageData(image, 0, 0)
    return canvas
  }

  // shoot takes one as an ImageData. clear leaves what is behind the scene see-through. within is for how many milliseconds
  // it may draw: a slow machine then makes the mean of fewer, and many says of how many it was.
  shoot(world, eye, { width = 960, height = 720, samples = this.soft ? 14 : 48, within = Infinity, ...options } = {}) {
    const [w, h] = [Math.round(width), Math.round(height)]
    if (this.shots?.width !== w || this.shots.height !== h) {
      this.shots?.dispose()
      this.shots = new Film(w, h, this.float && w * h < 3_000_000)
    }
    const film = this.shots
    const of = this.ready(world, { grid: options.grid, eye: eye.state, ground: options.ground, sky: options.sky, samples, walks: options.walks })
    const camera = eye.frame(w / h, world.boxOf())
    let image
    let n = 0
    if (samples > 1) {
      const end = performance.now() + within
      do this.add(of, camera, film, n++, eye.state)
      while (n < samples && (within === Infinity || this.wait(film) < end))
      image = this.meanOf(film, n - 1).texture
    } else {
      n = 1
      this.pass(of, camera, film.get('live'))
      image = film.get('live').texture
    }
    this.develop(of, camera, film, image, film.get('out'), { ...options, lines: options.lines ?? 2 })
    this.many = n
    this.taken = 0
    this.last = null // the next picture in the page has to make its shadows anew
    this.card.keep()
    return this.read(film.get('out'))
  }

  // wait is for the card to have drawn all it was told to: it answers what time that is.
  wait(film) {
    const target = film.get('out')
    this.renderer.initRenderTarget(target)
    this.renderer.readRenderTargetPixels(target, 0, 0, 1, 1, new Uint8Array(4))
    return performance.now()
  }

  read(target) {
    const { width, height } = target
    const pixels = new Uint8Array(width * height * 4)
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    const image = new ImageData(width, height)
    // A picture of a card has its lowest row first.
    for (let row = 0; row < height; row++) image.data.set(pixels.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4)
    return image
  }

  dispose() {
    this.film?.dispose()
    this.shots?.dispose()
    for (const { map, behind, env } of this.skies.values()) {
      behind.dispose()
      map.dispose()
      env?.dispose()
    }
    this.pmrem?.dispose()
    this.stone?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

function unit(v) {
  const size = Math.hypot(...v) || 1
  return v.map((n) => n / size)
}

export function rgb(colour) {
  const n = parseInt(String(colour).slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
