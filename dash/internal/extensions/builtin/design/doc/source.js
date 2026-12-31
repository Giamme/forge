// source.js: which code a frame stands for: the address and the state that it was taken from, the files of the project that
// make it, and the commit that they were at. It stands in board.json, as source of the frame.
const FILES = 50
const FIELDS = { url: 2000, route: 400, state: 80, export: 120, commit: 64, hash: 128, at: 40 }

// sourceOf is what a board, or a draft of one, says of where a frame is from: {url, route, state, files, export, commit, hash,
// at}, files always a list; null for one that says nothing.
export function sourceOf(from, id) {
  const source = from.data.frames.find((frame) => frame.id === id)?.source
  return source && typeof source === 'object' ? { ...source, files: Array.isArray(source.files) ? source.files : [] } : null
}

// setSource has a frame say something else of it: fields are those that change, null for one to say no more. The files make the
// page, so its frames at other sizes say the same ones.
export function setSource(draft, id, fields) {
  const wrong = Object.keys(fields).find((field) => field !== 'files' && !FIELDS[field])
  if (wrong) throw new Error(`Nothing of where a frame is from is called ${wrong}: ${[...Object.keys(FIELDS), 'files'].join(', ')}`)
  const long = Object.entries(fields).find(([field, said]) => typeof said === 'string' && said.length > FIELDS[field])
  if (long) throw new Error(`What is said as ${long[0]} has at most ${FIELDS[long[0]]} letters`)
  const files = fields.files ? [...new Set(fields.files.map((path) => path.trim().replace(/^\.?\//, '')).filter(Boolean))] : fields.files
  if (files?.length > FILES) throw new Error(`A frame names at most ${FILES} files`)
  write(draft, id, files === undefined ? fields : { ...fields, files })
  if (files === undefined) return
  const { file } = draft.data.frames.find((frame) => frame.id === id)
  for (const other of draft.data.frames) if (other.id !== id && other.file === file) write(draft, other.id, { files })
}

function write(draft, id, fields) {
  const next = Object.entries({ ...sourceOf(draft, id), ...fields })
  const said = Object.fromEntries(next.filter(([, value]) => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)))
  draft.set(id, { source: Object.keys(said).length ? said : undefined })
}

// gitOf asks git, by the extension's own action, which files of the project are another now than at a commit.
export const gitOf = (bridge) => async (commit) => {
  const { stdout, code } = await bridge.act('changed', { commit })
  return code ? [] : stdout.split('\0').filter(Boolean)
}

// movedOn says which frames of a board have code that changed since they were taken: a Map(frame id -> the files that did).
// changed(commit) answers the files of the project that are another now than at a commit, and is asked once for each.
export async function movedOn(board, changed) {
  const frames = board.data.frames.map(({ id }) => ({ id, source: sourceOf(board, id) })).filter(({ source }) => source?.commit && source.files.length)
  const since = new Map(await Promise.all([...new Set(frames.map(({ source }) => source.commit))].map(async (commit) => [commit, new Set(await changed(commit))])))
  return new Map(frames.map(({ id, source }) => [id, source.files.filter((path) => since.get(source.commit).has(path))]).filter(([, files]) => files.length))
}
