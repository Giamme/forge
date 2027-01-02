// concrete.js: a floor of concrete, as a studio has it: made once on the card as a picture that goes on without a seam, so that
// it costs no more than any picture on a material. It says how light the ground is, how rough, and which way it leans.
import { LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, WebGLRenderTarget } from '../vendor/three.js'

const SIDE = 1024

const MADE = `varying vec2 vUv;
float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float noise( vec2 p, float round ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  vec2 a = mod( i, round ), b = mod( i + 1.0, round );
  return mix( mix( hash( a ), hash( vec2( b.x, a.y ) ), f.x ), mix( hash( vec2( a.x, b.y ) ), hash( b ), f.x ), f.y );
}
float many( vec2 p, float round, int count ) {
  float sum = 0.0, part = 0.5;
  for ( int i = 0; i < 8; i ++ ) { if ( i >= count ) break; sum += part * noise( p, round ); p = p * 2.0 + 7.0; round *= 2.0; part *= 0.5; }
  return sum;
}
float crack( vec2 p, float round, float seed ) {
  vec2 q = p + 0.35 * vec2( many( p * 2.0 + seed, round * 2.0, 4 ), many( p * 2.0 + seed + 11.0, round * 2.0, 4 ) );
  float line = 1.0 - abs( 2.0 * noise( q + seed, round ) - 1.0 );
  return smoothstep( 0.985, 1.0, line ) * smoothstep( 0.52, 0.66, many( p + seed * 3.0, round, 3 ) );
}
float pit( vec2 p, float round ) { return smoothstep( 0.8, 0.95, noise( p, round ) ) ; }
float high( vec2 u ) {
  float h = many( u * 6.0, 6.0, 7 ) * 0.6 + many( u * 90.0, 90.0, 3 ) * 0.16;
  h -= pit( u * 150.0, 150.0 ) * smoothstep( 0.45, 0.6, many( u * 5.0 + 3.0, 5.0, 3 ) ) * 0.12;
  h -= crack( u * 3.0, 3.0, 0.0 ) * 0.22;
  return h;
}
void main() {
  vec2 u = vUv;
  float step = 1.0 / ${SIDE}.0;
  vec2 lean = vec2( high( u + vec2( step, 0.0 ) ) - high( u - vec2( step, 0.0 ) ), high( u + vec2( 0.0, step ) ) - high( u - vec2( 0.0, step ) ) ) * 9.0;
  float cloud = many( u * 3.0 + 0.6 * many( u * 5.0, 5.0, 4 ), 3.0, 6 );
  float stain = smoothstep( 0.5, 0.72, many( u * 4.0 + 5.0, 4.0, 5 ) );
  float tone = 0.5 + ( cloud - 0.5 ) * 0.9 + ( many( u * 60.0, 60.0, 4 ) - 0.47 ) * 0.42 - stain * 0.12;
  tone -= crack( u * 3.0, 3.0, 0.0 ) * 0.2 + pit( u * 150.0, 150.0 ) * 0.07;
  float rough = 0.55 + ( many( u * 4.0 + 1.7, 4.0, 5 ) - 0.5 ) * 0.9 + ( many( u * 70.0, 70.0, 2 ) - 0.4 ) * 0.2;
  gl_FragColor = vec4( clamp( tone, 0.0, 1.0 ), clamp( rough, 0.0, 1.0 ), clamp( lean * 0.5 + 0.5, 0.0, 1.0 ) );
}`

export function concreteOn(renderer) {
  const target = new WebGLRenderTarget(SIDE, SIDE, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 8 })
  const quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: MADE, depthTest: false, depthWrite: false, blending: NoBlending }))
  quad.frustumCulled = false
  const now = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(new Scene().add(quad), new OrthographicCamera(-1, 1, 1, -1, 0, 1))
  renderer.setRenderTarget(now)
  quad.geometry.dispose()
  quad.material.dispose()
  return target
}

// The parts that a floor's shader gets. unit is how many metres a picture of it is wide.
export const CONCRETE = {
  head: `varying vec3 vPlace;
uniform vec4 round;
uniform sampler2D concrete, mirror;
uniform vec4 about; // where the middle is, how wide the picture lies, and how much shines in it
uniform vec2 dots;
vec4 stone;
float lamplight = 1.0;`,
  tone: `{
  vec2 p = ( vPlace.xz - about.xy ) / about.z;
  vec4 a = texture2D( concrete, p + 0.37 ), b = texture2D( concrete, mat2( 0.83, 0.56, -0.56, 0.83 ) * p * 0.31 + 0.11 );
  stone = vec4( a.r * 0.6 + b.r * 0.4, a.g * 0.6 + b.g * 0.4, ( a.ba - 0.5 ) * 2.0 + ( b.ba - 0.5 ) * 0.7 );
  diffuseColor.rgb *= mix( 0.7, 1.35, smoothstep( 0.18, 0.86, stone.r ) );
  // The lamps hang near: the ground is light about the middle, and goes dark from there.
  float off = distance( vPlace.xz, round.xy ) / round.w;
  float near = 1.0 / ( 1.0 + 38.0 * off * off );
  lamplight = 0.13 + 0.87 * near * near;
  diffuseColor.rgb *= lamplight * 0.48;
}`,
  rough: 'roughnessFactor = clamp( mix( 0.34, 0.86, stone.g ), 0.2, 1.0 );',
  lean: 'normal = normalize( normal + ( viewMatrix * vec4( -stone.b, 0.0, -stone.a, 0.0 ) ).xyz * 0.11 );',
  // What is reflected in it was drawn before from beneath, and leans at random each time: in the mean it is as blurred as it is high.
  shine: `{
  vec2 at = gl_FragCoord.xy / dots;
  vec4 m = texture2D( mirror, vec2( 1.0 - at.x, at.y ) + stone.ba * 0.004 ) * about.w;
  reflectedLight.directSpecular *= lamplight;
  reflectedLight.indirectSpecular *= ( 1.0 - m.a ) * lamplight;
  reflectedLight.indirectSpecular += m.rgb * EnvironmentBRDF( normal, normalize( vViewPosition ), vec3( 0.045 ), 1.0, roughnessFactor );
}`,
}
