// Fetches the WebGPU kernels that Imagine's own model runs on (dash/extensions/imagine) into its vendor/kernels.json, so
// that a picture is drawn with the network off:
//   node scripts/imagine-kernels.mjs
//
// The library that runs the model, @huggingface/diffusers, brings none of its kernels: it asks huggingface.co for each at
// the revision written in it. Which of them a picture asks for depends on the graphics card, so all that its pipeline for
// FLUX.2 Klein names are taken, with every file but their tests and measurements. Each file is checked against the SHA-256
// in its kernel's metadata.json. Run it again with a new version of the library.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const VENDOR = new URL('../../extensions/imagine/vendor/', import.meta.url)
const LIBRARY = new URL('diffusers.min.js', VENDOR)

// What the pipeline's three models and its scheduler name, each in a table of the library's index.js.
const OPS = [
  ...['Add', 'Cast', 'Concat', 'Gemm', 'Identity', 'Mul', 'Resize', 'Swish', 'Transpose'].map((op) => `ai.onnx.${op}`),
  ...['GatedMlpActivation', 'RMSNorm', 'RopeApply'].map((op) => `co.huggingface.${op}`),
  'com.microsoft.GroupNorm',
  ...['AffineDequantize', 'AffineEmbedding', 'AffineMatMul', 'Attention', 'Axpy', 'Conv2d', 'DenseMatMul', 'FloatWiden', 'GgufLinear', 'LayerNormModulate'].map((op) => `com.xenova.${op}`),
  ...['PackAffineScaleBias', 'PackImagePixels', 'PackTransposedWeight', 'PackUpsampleConvWeights', 'PackWinogradConvWeights'].map((op) => `com.xenova.${op}`),
  ...['RMSNormRopeColumns', 'RowSoftmaxInPlace', 'SiLUMul', 'StridedCopy', 'UnpatchifyLatents', 'UpsampleConv2dPhase'].map((op) => `com.xenova.${op}`),
]

const NOT = ['bench.json', 'test.json']

const library = await readFile(LIBRARY, 'utf8')

async function kernel(op) {
  const [, revision] = new RegExp(`"${op.replaceAll('.', '\\.')}":"([0-9a-f]{40})"`).exec(library) ?? []
  if (!revision) throw new Error(`The library knows no kernel ${op}`)
  const get = async (file) => {
    const answer = await fetch(`https://huggingface.co/kernels/webgpu-kernels/${op}/resolve/${revision}/build/webgpu/${file}`)
    if (!answer.ok) throw new Error(`${op}/${file}: ${answer.status}`)
    return Buffer.from(await answer.arrayBuffer())
  }
  const about = await get('metadata.json')
  const { license, digest } = JSON.parse(about)
  if (license !== 'Apache-2.0' || digest.algorithm !== 'sha256') throw new Error(`${op}: ${license}, ${digest.algorithm}`)
  const files = [[`${op}/metadata.json`, about.toString()]]
  for (const [file, sum] of Object.entries(digest.files)) {
    if (NOT.includes(file)) continue
    const bytes = await get(file)
    if (createHash('sha256').update(bytes).digest('base64') !== sum) throw new Error(`${op}/${file} is not what its kernel says`)
    files.push([`${op}/${file}`, bytes.toString()])
  }
  return files
}

const all = []
for (const op of OPS) all.push(...(await kernel(op)))
all.sort(([a], [b]) => (a < b ? -1 : 1))
// Some kernels bring the same tables, so each text is there once: files says which one a file has.
const texts = [...new Set(all.map(([, text]) => text))]
const kept = `${JSON.stringify({ files: Object.fromEntries(all.map(([name, text]) => [name, texts.indexOf(text)])), texts }, null, 1)}\n`
await writeFile(new URL('kernels.json', VENDOR), kept)
console.log(`${OPS.length} kernels, ${all.length} files, ${Math.round(kept.length / 1024)} KB`)
