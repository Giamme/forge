// work.js: what is done beside the page when a file is read (aside.js). Each takes plain data, and answers { made, memory }:
// what came of it, and the memory in it to hand over.
export const WORK = {
  obj: async (what) => (await import('./obj.js')).textOf(what),
  draco: async (what) => (await import('./draco.js')).unpacked(what),
}
