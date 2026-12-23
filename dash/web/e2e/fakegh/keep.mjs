// keep.mjs: a file that several commands read and write at the same time. Nobody reads half of it: it is written beside its
// place, and then renamed. Windows lets no file be replaced for as long as anybody has it open, though it be for the
// moment that another command reads it in: there it is tried again, for 5 seconds.
import { renameSync, writeFileSync } from 'node:fs'

export function keep(path, text) {
  const draft = `${path}.${process.pid}`
  writeFileSync(draft, text)
  for (const end = Date.now() + 5000; ; ) {
    try {
      return renameSync(draft, path)
    } catch (error) {
      if (!/^(EPERM|EACCES|EBUSY)$/.test(error.code) || Date.now() > end) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
    }
  }
}
