// The programs that draw the molten metal (molten.ts says what each pass is for). Places are in pixels of the window from
// the bottom left, so that up is up for the graphics card too.

// VERTEX is one triangle over the whole picture.
export const VERTEX = `#version 300 es
out vec2 at;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  at = p;
  gl_Position = vec4(p * 2. - 1., 0, 1);
}`

const HEAD = `#version 300 es
precision highp float;
in vec2 at;
out vec4 made;
uniform vec2 size;
uniform float time, dt;

// how far p is from the way from a to b
float along(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return distance(p, a + d * clamp(dot(p - a, d) / max(dot(d, d), 1e-4), 0., 1.));
}

vec2 turn(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1. + 2. * fract(sin(p) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(
    mix(dot(turn(i), f), dot(turn(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
    mix(dot(turn(i + vec2(0, 1)), f - vec2(0, 1)), dot(turn(i + vec2(1)), f - vec2(1)), u.x),
    u.y
  );
}

float swell(vec2 p) {
  return noise(p) + .34 * noise(p * 2.03 + 7.1);
}
`

// FLOW moves the metal: the pointer pushes it, a press drives it apart, and where it is cold it is held back.
export const FLOW = `${HEAD}
uniform sampler2D flow, heat;
uniform vec4 stroke, strike[4];
uniform vec2 push;

void main() {
  vec2 p = at * size, one = 1. / vec2(textureSize(flow, 0));
  vec2 v = texture(flow, at - texture(flow, at).xy * dt / size).xy;
  float warm = smoothstep(.12, .75, texture(heat, at).b);
  // thick metal moves as one piece
  vec2 around = (texture(flow, at + vec2(one.x, 0)).xy + texture(flow, at - vec2(one.x, 0)).xy
    + texture(flow, at + vec2(0, one.y)).xy + texture(flow, at - vec2(0, one.y)).xy) * .25;
  v = mix(v, around, mix(.55, .04, warm));
  float d = along(p, stroke.xy, stroke.zw);
  v += (push - v) * exp(-d * d / 2600.) * min(1., length(push) / 260.) * mix(.16, .55, warm);
  for (int i = 0; i < 4; i++) {
    vec2 q = p - strike[i].xy;
    float r = length(q) + 1.;
    v += q / r * exp(-r * r / 9000.) * strike[i].z * 520.;
  }
  // it never lies quite still
  vec2 c = p / 520.;
  float t = time * .05, e = .02;
  v += vec2(noise(c + vec2(t, e)) - noise(c + vec2(t, -e)), noise(c + vec2(t - e, 0)) - noise(c + vec2(t + e, 0)))
    / (2. * e) * mix(5., 26., warm) * dt * 2.;
  // and is held back by its thickness
  v *= exp(-dt * mix(5.5, .75, warm));
  made = vec4(v, 0, 1);
}`

// SPREAD, PRESS and EVEN keep the flow from piling up or thinning out anywhere.
export const SPREAD = `${HEAD}
uniform sampler2D flow;
void main() {
  vec2 one = 1. / vec2(textureSize(flow, 0));
  float across = texture(flow, at + vec2(one.x, 0)).x - texture(flow, at - vec2(one.x, 0)).x;
  float up = texture(flow, at + vec2(0, one.y)).y - texture(flow, at - vec2(0, one.y)).y;
  made = vec4((across + up) * .5, 0, 0, 1);
}`

export const PRESS = `${HEAD}
uniform sampler2D press, spread;
void main() {
  vec2 one = 1. / vec2(textureSize(press, 0));
  float around = texture(press, at + vec2(one.x, 0)).x + texture(press, at - vec2(one.x, 0)).x
    + texture(press, at + vec2(0, one.y)).x + texture(press, at - vec2(0, one.y)).x;
  made = vec4((around - texture(spread, at).x) * .25, 0, 0, 1);
}`

export const EVEN = `${HEAD}
uniform sampler2D flow, press;
void main() {
  vec2 one = 1. / vec2(textureSize(flow, 0));
  vec2 v = texture(flow, at).xy - .5 * vec2(
    texture(press, at + vec2(one.x, 0)).x - texture(press, at - vec2(one.x, 0)).x,
    texture(press, at + vec2(0, one.y)).x - texture(press, at - vec2(0, one.y)).x
  );
  vec2 edge = smoothstep(vec2(0), one * 3., at) * smoothstep(vec2(0), one * 3., 1. - at);
  made = vec4(v * edge.x * edge.y, 0, 1);
}`

// HEAT keeps in b how warm the metal is, and in xy how far each part of it was carried.
export const HEAT = `${HEAD}
uniform sampler2D flow, heat;
uniform vec4 stroke, strike[4];
uniform float there;

void main() {
  vec2 p = at * size, one = 1. / vec2(textureSize(heat, 0)), v = texture(flow, at).xy, from = at - v * dt / size;
  vec4 c = texture(heat, from);
  vec2 far = (c.xy - v * dt) * exp(-dt * .1);
  far *= min(1., 420. / (length(far) + 1.));
  float around = (texture(heat, from + vec2(one.x, 0)).b + texture(heat, from - vec2(one.x, 0)).b
    + texture(heat, from + vec2(0, one.y)).b + texture(heat, from - vec2(0, one.y)).b) * .25;
  float t = mix(c.b, around, .1);
  // the pointer warms what is under it
  float d = along(p, stroke.xy, stroke.zw);
  t += (1. - t) * exp(-d * d / 5200.) * there * dt * 2.5;
  for (int i = 0; i < 4; i++) {
    float q = distance(p, strike[i].xy);
    t = max(t, exp(-q * q / 3000.) * strike[i].w);
  }
  // what is left of the heat wells up here and there
  float below = smoothstep(-.05, .6, noise(p / 430. + vec2(time * .021, -time * .013)) + .5 * noise(p / 170. - time * .017));
  t += (below * .4 - t) * dt * .5 * step(t, below * .4);
  // the hotter, the faster it gives it away
  t -= (.105 * t + .62 * t * t * t * t) * dt;
  made = vec4(far, clamp(t, 0., 1.), 1);
}`

// FORM is the metal's surface: r its height, g its heat, b the seams of its skin, a what moves in it while it is warm.
export const FORM = `${HEAD}
uniform sampler2D heat;

// The heat is a small picture: it is read round, or its corners would show in every fold.
vec4 soft(sampler2D s, vec2 uv) {
  vec2 n = vec2(textureSize(s, 0)), x = uv * n - .5, f = fract(x), i = x - f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6.;
  vec2 w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / n, v = (i + 1.5 + w3 / b) / n;
  return (texture(s, u) * a.x + texture(s, vec2(v.x, u.y)) * b.x) * a.y + (texture(s, vec2(u.x, v.y)) * a.x + texture(s, v) * b.x) * b.y;
}

void main() {
  vec4 h = soft(heat, at);
  float melt = smoothstep(.3, .8, h.b), t = time * .022;
  vec2 p = (at * size + h.xy) / 560.;
  // what the flow has pulled too thin to be drawn is left out
  vec2 cell = 1. / vec2(textureSize(heat, 0)), wide = cell * size * 2.;
  vec2 across = (soft(heat, at + vec2(cell.x, 0)).xy - soft(heat, at - vec2(cell.x, 0)).xy) / wide.x;
  vec2 up = (soft(heat, at + vec2(0, cell.y)).xy - soft(heat, at - vec2(0, cell.y)).xy) / wide.y;
  float fine = 1. - smoothstep(2.6, 7.5, length(vec4(vec2(1, 0) + across, vec2(0, 1) + up)));
  vec2 q = vec2(swell(p * .8 + vec2(t, -t * .6)), swell(p * .8 + vec2(5.2 - t * .7, 1.3 + t)));
  vec2 r = vec2(swell(p + 1.5 * q + vec2(1.7 + t * .8, 9.2)), swell(p + 1.5 * q + vec2(8.3, 2.8 - t * .9)));
  float folds = swell(p + 1.45 * r);
  // the skin: plates with seams between them, and the wrinkles that thick metal pushes up
  float seam = 1. - abs(noise(p * 2.6 + r * 1.5 + 3.1)) * 2.1, vein = 1. - abs(noise(p * 6.4 + r * 2.6 - q)) * 2.2;
  seam = mix(.62, max(seam, vein * .93), .25 + .75 * fine);
  float wrinkle = sin(folds * 34. + q.x * 7.) * .5 + .5, live = noise(p * 5. + r * 2. + vec2(time * .16, -time * .12));
  float high = folds * mix(1., .55, melt) * mix(.5, 1., fine);
  high += fine * (wrinkle * .005 - pow(max(seam, 0.), 10.) * .022) * (1. - melt) + fine * live * .05 * melt;
  made = vec4(high, h.b, seam, live);
}`

// THROW spreads the light of the hot part, near in r and far in g: four passes, one for each way of each.
export const THROW = `${HEAD}
uniform sampler2D from;
uniform vec2 way;
uniform int leg;

float lit(vec4 c) {
  return leg == 0 ? pow(smoothstep(.2, .92, c.b), 1.5) : leg == 3 ? c.g : c.r;
}

void main() {
  float sum = 0., all = 0.;
  for (int i = -8; i <= 8; i++) {
    float k = exp(-float(i * i) / 18.);
    sum += lit(texture(from, at + way * float(i) / size)) * k;
    all += k;
  }
  sum /= all;
  made = leg < 2 ? vec4(sum, 0, 0, 1) : vec4(texture(from, at).r, sum, 0, 1);
}`

const LIGHT = `
uniform sampler2D thrown;
uniform float breath;

float falls(vec2 uv) {
  vec2 l = texture(thrown, uv).rg;
  float f = (l.r * .55 + l.g * 9.) * breath;
  return f / (1. + f * .32);
}

vec3 warmth(float l) {
  return mix(vec3(1., .25, .055), vec3(1., .52, .19), smoothstep(.05, .95, l));
}
`

// SHINE is the light that falls on what stands on the page, as a picture with holes: what it adds on a dark page, and how
// it tints a light one.
export const SHINE = `${HEAD}${LIGHT}
uniform float dark;

void main() {
  float l = falls(vec2(at.x, 1. - at.y));
  l = l / (1. + l * .5);
  vec3 c = dark > .5 ? warmth(l) * l * .3 : vec3(1., .79, .58) * min(1., l * .8) * .3;
  float a = max(c.r, max(c.g, c.b));
  made = vec4(c / max(a, 1e-3), a);
}`

// SHOW is the metal as it is seen: its own light where it is warm, and the light that falls on it where it is not.
export const SHOW = `${HEAD}${LIGHT}
uniform sampler2D form, heat;
uniform vec3 desk, ink;
uniform float dark;
uniform vec4 quiet[8];
uniform vec2 quietest[8];

// Words have the place to themselves: how much of the metal is seen at a point.
float clearing(vec2 p) {
  float least = 1.;
  vec2 s = vec2(p.x, size.y - p.y);
  for (int i = 0; i < 8; i++) {
    vec2 d = max(max(quiet[i].xy - s, s - quiet[i].zw), 0.);
    least = min(least, mix(quietest[i].y, 1., smoothstep(0., quietest[i].x, length(d))));
  }
  return least;
}

// the colour of iron by its heat: black, cherry, orange, straw, white
vec3 glow(float t) {
  vec3 c = mix(vec3(0), vec3(.17, .018, .008), smoothstep(.04, .2, t));
  c = mix(c, vec3(.56, .085, .02), smoothstep(.18, .4, t));
  c = mix(c, vec3(.96, .29, .045), smoothstep(.38, .62, t));
  c = mix(c, vec3(1., .57, .15), smoothstep(.6, .82, t));
  return mix(c, vec3(1., .88, .56), smoothstep(.8, 1.08, t));
}

float strip(float x, float mid, float wide) {
  x = (x - mid) / wide;
  return exp(-x * x);
}

void main() {
  vec2 one = 1.5 / vec2(textureSize(form, 0)), p = at * size;
  vec4 f = texture(form, at);
  vec2 g = vec2(
    texture(form, at + vec2(one.x, 0)).r - texture(form, at - vec2(one.x, 0)).r,
    texture(form, at + vec2(0, one.y)).r - texture(form, at - vec2(0, one.y)).r
  );
  g /= 1. + length(g) * 9.;
  vec3 N = normalize(vec3(-g * 23., 1.)), R = vec3(2. * N.z * N.xy, 2. * N.z * N.z - 1.);
  float a = R.x * .55 - R.y * .85, sky = .5 + .5 * R.y;
  float lamps = strip(a, -.52, .075) + .5 * strip(a, .34, .18) + .3 * strip(R.x * .8 + R.y * .5, .7, .1);
  // Warm, the seams open first and glow with the heat from below; then the plates between them float, thin out and are gone.
  float t = f.g, melt = smoothstep(.34, .92, t), edge = mix(1.03, .22, smoothstep(.06, .92, t));
  float open = smoothstep(edge - .05 - melt * .22, edge + .04 + melt * .2, f.b + f.a * .12), skin = 1. - open;
  float own = mix(t * .66 - .05, t * .74 + .2 * smoothstep(.06, .3, t) + (f.b - .7) * .16, open);
  own += (f.a * .2 + (f.r * .22 - .02)) * smoothstep(.2, .7, t);
  // The light that the hot part throws on the rest: on the sides of the folds that face it, and as a shine along their backs.
  vec2 reach = 30. / size;
  float L = falls(at);
  vec2 to = vec2(falls(at + vec2(reach.x, 0)) - falls(at - vec2(reach.x, 0)), falls(at + vec2(0, reach.y)) - falls(at - vec2(0, reach.y)));
  vec3 D = normalize(vec3(to / (length(to) + .01) * 1.15, .4));
  float face = max(dot(N, D), 0.), gloss = pow(max(dot(R, D), 0.), 7.);
  vec3 lit = warmth(L) * L * (face * face * .95 + gloss * 1.25 + lamps * .4 + .09) * (1. - melt);
  float least = clearing(p);
  // Cold metal mirrors the melt beside it, and keeps the colours that heat gives to steel.
  float near = max(texture(heat, at + R.xy * vec2(120.) / size).b, texture(heat, at + R.xy * vec2(56.) / size).b);
  near *= smoothstep(.02, .3, length(R.xy));
  vec3 mirror = glow(near * .92) * (.1 + .75 * lamps + .2 * sky) * skin * (1. - melt);
  vec3 temper = mix(vec3(.95, .76, .4), vec3(.62, .33, .3), smoothstep(.1, .19, t));
  temper = mix(temper, vec3(.36, .3, .58), smoothstep(.19, .28, t));
  float tempered = smoothstep(.07, .18, t) * (1. - smoothstep(.3, .42, t)) * skin;
  vec3 c;
  if (dark > .5) {
    vec3 steel = ink * mix(vec3(1), temper * 1.35, tempered * .7) * (lamps * mix(.07, .03, melt) + sky * sky * .02);
    c = desk * .66 + steel * mix(1., .55, melt) * least + mirror * .8 * mix(.3, 1., least);
    c += (glow(own) * (.8 + .3 * N.z) + vec3(1., .8, .55) * lamps * .22 * melt * t + lit) * mix(.36, 1., least);
  } else {
    float shade = (1. - sky) * .075 + .06 * smoothstep(.1, .75, length(R.xy)) * (1. - lamps);
    vec3 ground = desk * mix(.93, .89, least);
    c = ground - (vec3(1) - ink * .2) * shade * least + (vec3(1.) - ground) * lamps * .42 * least;
    c = mix(c, c * (.45 + .72 * temper), tempered * .5 * least);
    c = mix(c, vec3(1., .6, .3), clamp(mirror.r * .55, 0., .5) * least);
    vec3 body = mix(vec3(.5, .11, .05), vec3(.93, .33, .09), smoothstep(.2, .46, own));
    body = mix(body, vec3(1., .62, .2), smoothstep(.46, .74, own));
    body = mix(body, vec3(1., .9, .6), smoothstep(.74, 1.04, own));
    c = mix(c, body + lamps * .22 * melt, smoothstep(.12, .3, own) * mix(smoothstep(.1, .5, t) * .55, 1., open) * mix(.3, 1., least));
    float falling = clamp(L * (face * face * 1.5 + gloss * 1.1 + .3), 0., .92) * (1. - smoothstep(.12, .3, own) * open);
    c = mix(c, vec3(1., .91, .77), falling * mix(.4, 1., least));
  }
  // a grain finer than a shade, so that no bands show
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  made = vec4(c, 1);
}`

// A spark is one thin triangle, hot at its head.
export const SPARK = `#version 300 es
in vec3 spark;
out float warm;
uniform vec2 size;
void main() {
  warm = spark.z;
  gl_Position = vec4(spark.xy / size * vec2(2, -2) + vec2(-1, 1), 0, 1);
}`

export const SPARKS = `#version 300 es
precision highp float;
in float warm;
out vec4 made;
uniform vec3 hot;
uniform float dark;
void main() {
  vec3 c = mix(hot, vec3(1., .93, .78), smoothstep(.45, 1., warm) * dark);
  made = vec4(c, min(1., warm * 1.5));
}`
