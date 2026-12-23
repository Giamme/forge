// about.js: the model that draws what words say, on this computer: Bonsai Image 4B by PrismML (Apache-2.0), made from
// FLUX.2 Klein, its 3.9 billion weights packed into three values each (huggingface.co/prism-ml/bonsai-image-ternary-4B-mlx-2bit).
// Here is what the manifest calls it, and the numbers it was made with.
export const MODEL = 'bonsai-image'
export const STEPS = 4 // how often it goes over a picture
export const BLOCK = 16 // both sides of a picture are multiples of so many pixels
export const MEMORY = '3.9 GB' // what it takes of the graphics card's memory

// whyNot says why this window cannot run it, from what forge.models.device() says; null when it can.
export function whyNot(device) {
  if (!device.gpu) return device.reason
  if (device.software) return 'This window draws without a graphics card, and the model needs one.'
  return null
}

// engineNames are the engines as they are called to people and to AIs.
export const engineNames = { bonsai: 'Imagine’s own model', comfyui: 'ComfyUI' }
