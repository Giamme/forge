// carried.js: files as a person hands them over: chosen, or let go of over the page. Those of a folder come with their way
// in it, so that a file finds the others that it names.

const FEW = 3000 // files of a folder that are looked through

// listed are files that were chosen, as [{ path, file }].
export const listed = (files) => [...files].map((file) => ({ path: file.webkitRelativePath || file.name, file })).filter(({ path }) => !path.includes('/.'))

// carried is what a drag brings, in the same form. It has to be asked at once when the hand lets go: the page may not look
// any later.
export function carried({ items, files }) {
  const entries = [...items].map((one) => one.webkitGetAsEntry?.()).filter(Boolean)
  return entries.some((one) => one.isDirectory) ? within(entries) : listed(files)
}

async function within(entries) {
  const out = []
  // Chrome keeps a folder to itself where a page lies in a frame without a place of its own, as ours does. Its chooser
  // hands one over all the same, which is what folder says of an error (see takeIn in main.js).
  const told = (work) =>
    new Promise(work).catch((error) => {
      throw Object.assign(new Error('A folder cannot be let go of here', { cause: error }), { folder: true })
    })
  const look = async (entry) => {
    if (entry.name.startsWith('.')) return
    if (entry.isFile) out.push({ path: entry.fullPath.replace(/^\//, ''), file: await told((...how) => entry.file(...how)) })
    if (out.length > FEW) throw new Error(`There are more than ${FEW.toLocaleString('en')} files in it`)
    if (!entry.isDirectory) return
    const reader = entry.createReader()
    // It tells some at a time.
    for (let some; (some = await told((...how) => reader.readEntries(...how))).length; ) for (const one of some) await look(one)
  }
  for (const entry of entries) await look(entry)
  return out
}
