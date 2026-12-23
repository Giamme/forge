// diffusers.js: the library that runs the model, @huggingface/diffusers, as a page of an extension can have it: with the
// network off, and with no storage of its own.
const KERNEL = /^https:\/\/huggingface\.co\/kernels\/webgpu-kernels\/([^/]+)\/resolve\/[0-9a-f]{40}\/build\/webgpu\/(.+)$/

const here = (path) => new URL(path, import.meta.url)

// answers is a fetch that has the kernels which the library asks huggingface.co for at hand: kept is vendor/kernels.json.
export function answers({ files, texts }, fetch) {
  return async (address, how) => {
    const [, kernel, file] = KERNEL.exec(String(address?.url ?? address)) ?? []
    if (!kernel) return fetch(address, how)
    const text = texts[files[`${kernel}/${file}`]]
    return text === undefined ? new Response(null, { status: 404 }) : new Response(text)
  }
}

async function start() {
  // A page with no origin of its own may not even look at these, and the library does.
  for (const name of ['caches', 'indexedDB']) Object.defineProperty(globalThis, name, { value: undefined, configurable: true })
  const kept = await (await fetch(here('../vendor/kernels.json'))).json()
  globalThis.fetch = answers(kept, globalThis.fetch.bind(globalThis))
  return import(here('../vendor/diffusers.min.js').href)
}

let library = null

// diffusers answers the library, which is read when it is first wanted.
export function diffusers() {
  library ??= start().catch((error) => {
    library = null
    throw error
  })
  return library
}
