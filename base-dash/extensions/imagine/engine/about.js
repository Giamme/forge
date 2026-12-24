// about.js: the model that draws what words say, on this computer: Bonsai Image 4B by PrismML (Apache-2.0), made from
// FLUX.2 Klein, its 3.9 billion weights packed into three values each (huggingface.co/prism-ml/bonsai-image-ternary-4B-mlx-2bit).
// Here is what the manifest calls it, and the numbers it was made with.
export const MODEL = 'bonsai-image'
export const STEPS = 4 // how often it goes over a picture
export const BLOCK = 16 // both sides of a picture are multiples of so many pixels

// HALVES are the weights of its two halves, as the library calls them, and their bytes: one reads the words, one paints.
export const HALVES = {
  words: { text_encoder: 2_263_022_529 },
  paints: { transformer: 1_425_271_472, vae: 168_120_878 },
}

// isSmall says whether the computer has too little memory for both halves at once, from what forge.models.device() says.
export const isSmall = ({ memory }) => !!memory && memory <= 8

// memoryFor is how many GB of the graphics card's memory a picture of a size needs: the weights of its halves, or of the
// one that paints where they take turns, and two for a million pixels. So the library's buffers add up with the model's
// files, at every size from 256 to 1920, and so they did on a card.
export const memoryFor = ({ width, height }, device) => (isSmall(device) ? 1.7 : 3.5) + (2 * width * height) / 1e6

// takes says it for a picture of a million pixels at most.
export const takes = (device) => (isSmall(device) ? '2 to 4 GB' : '4 to 6 GB')

// whyNot says why this window cannot run it, from what forge.models.device() says; null when it can.
export function whyNot(device) {
  if (!device.gpu) return device.reason
  if (device.software) return 'This window draws without a graphics card, and the model needs one.'
  return null
}

// engineNames are the engines as they are called to people and to AIs.
export const engineNames = { bonsai: 'Imagine’s own model', comfyui: 'ComfyUI' }
