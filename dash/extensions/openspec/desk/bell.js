// bell.js: what the bell tells: that the work of a change came into the person's branch, so its requirements can go into the
// specs. The app tells it once for each run, and a press on it opens the change, where the key for it is.
import { saysOf } from '../read/change.js'
import { clip } from './words.js'

const NEW = 24 * 3600_000 // ms after which it is no news: a project may have many, and somebody turned the extension on today

export const isNews = ({ landed }, now = Date.now()) => !!landed?.at && !landed.remote && now - landed.at * 1000 < NEW

// newsIn are the notices for the changes of a project: [{key, title, meta, panel, context}].
export function newsIn(desk, now = Date.now()) {
  return [...desk.changes.values()].flatMap((change) => {
    const { key, run, into } = desk.stand(change)
    if (!['archive', 'switch'].includes(key) || !run || !isNews(run, now)) return []
    const specs = change.specs.filter(({ deltas }) => deltas.length)
    const writes = specs.length === 1 ? `Archiving it writes ${saysOf(specs[0].deltas)} into ${specs[0].spec}.` : specs.length ? `Archiving it writes what it says into ${specs.length} specs.` : ''
    return [{ key: `archive ${change.name} ${run.key}`, title: `${clip(change.title, 120)} can be archived`, meta: `Its work is in ${into}. ${writes}`.trim(), panel: 'openspec', context: { change: change.name } }]
  })
}
