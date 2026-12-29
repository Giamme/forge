'use strict';
// Stands in for three.js, so that node can load the stage's modules for what in them needs no WebGL.
const { register } = require('node:module');

const LOADER = `
export async function resolve(spec, ctx, next) {
  if (spec === 'three' || spec.startsWith('three/')) {
    return { shortCircuit: true, url: 'three-stub:' + spec };
  }
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.startsWith('three-stub:')) {
    return {
      shortCircuit: true,
      format: 'module',
      source: 'export default {}; export class OrbitControls {} export class EffectComposer {} export class RenderPass {} export class OutputPass {} export class ShaderPass {} export class LineMaterial {} export class LineSegments2 {} export class LineSegmentsGeometry {} export function mergeVertices() {}',
    };
  }
  return next(url, ctx);
}
`;

let done = false;
exports.withoutThree = () => {
  if (!done) register('data:text/javascript,' + encodeURIComponent(LOADER));
  done = true;
};
