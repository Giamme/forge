// about.js: the small model that draws a picture as an SVG on this computer: Unlimited-SVG by Baidu (MIT), in the build for
// browsers by linoyts (huggingface.co/linoyts/Unlimited-SVG-ONNX). Here is what it is called in the manifest, which of its
// files is what, and the numbers it was made with.
export const MODEL = 'unlimited-svg'

// Its three parts: one sees the picture, one knows the tokens, one writes. The weights of each are in a file beside it.
export const FILES = {
  see: 'onnx/vision_encoder_fp16.onnx',
  know: 'onnx/embed_tokens_q4f16.onnx',
  write: 'onnx/decoder_model_merged_q4f16.onnx',
  spell: 'tokenizer.json',
  engine: 'ort-wasm-simd-threaded.asyncify.wasm', // what runs them: ONNX Runtime
}
export const WEIGHTS = '_data'

export const SIDE = 2048 // it sees a picture on a square of so many pixels
export const AROUND = 127 // the grey of what the picture leaves free there
export const PIECE = 128815 // the token that stands for a piece of the picture
export const PIECES = 1057 // how many pieces a picture has
// What it is asked: the picture, then the words " SVG:".
export const ASKED = [0, ...Array(PIECES).fill(PIECE), 125430, 28]
export const END = 1 // the token that says that the drawing is done
export const ROOM = 32_768 // how many tokens it can have in mind

// whyNot says why this window cannot run it, from what forge.models.device() says; null when it can.
export function whyNot(device) {
  if (!device.gpu) return device.reason
  if (device.software) return 'This window draws without a graphics card, and the model needs one.'
  if (!device.half) return `The model counts in half numbers, which ${device.name} does not do in this browser.`
  if (typeof Float16Array === 'undefined') return 'This browser is too old for the model: update it.'
  return null
}
