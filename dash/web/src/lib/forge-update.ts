// Forge's own updates. forge and this app come with the same release, and the app looks for a newer one where it looks for the
// harnesses' (internal/harness/self.go): the "harnesses" topic says what is here, what is out, and what brings it.
import { useAsk, type Ask } from './ask'
import { isVersion, skipKey, useHarnesses, type Manual, type Report, type Self } from './harnesses'
import { usePref } from './prefs'
import { askStartAgain } from './quit'
import { upper } from './words'

export const FORGE_ID = 'forge'

// News is what there is to say of a newer Forge:
//   next     one came while this app ran, and starts with it the next time
//   ready    one is out
//   apart    forge is another one than this app came with, which can come too
//   skipped  one is out, and the person does not want it
//   current  there was none as it was last read, and missed says why it was not read again since
//   unsaid   nobody was asked yet, or could say: why is what stood in the way
export type News =
  | { kind: 'next' | 'ready' | 'apart' | 'skipped'; version: string }
  | { kind: 'current'; read?: number; missed?: string }
  | { kind: 'unsaid'; why?: string }

export function newsOf(report: Report | undefined, skipped: string): News {
  const self = report?.self
  if (self?.next) return { kind: 'next', version: self.next }
  const newest = report?.newest[FORGE_ID]
  if (newest?.state === 'current') return { kind: 'current', read: newest.checked, missed: newest.detail }
  if (newest?.state !== 'ready' || !newest.version) return { kind: 'unsaid', why: newest?.detail }
  const { version } = newest
  if (version === skipped) return { kind: 'skipped', version }
  return { kind: version === self?.version ? 'apart' : 'ready', version }
}

// comesFrom says where an update gets what it brings.
function comesFrom({ self }: Report, version: string): string {
  const [released, built] = ['comes from its release, about 40 MB', 'is built from the checkout']
  const app = self?.comes === 'build' ? built : released
  if (version === self?.version) return `forge is ${version} already. The app that goes with it ${app}.`
  if (self?.channel.id !== 'git') return self?.comes ? `forge comes from npm, and the app from its release, about 40 MB.` : 'forge comes from npm.'
  const moves = 'The checkout moves on to the newest of its branch'
  return self.comes ? `${moves}, and the app ${app}.` : `${moves}.`
}

// updateForgeAsk is the question of the key Update. What came starts with the app, so it leads to the question of that.
export function updateForgeAsk(report: Report, version: string): Ask {
  const comes = !!report.self?.comes
  return {
    title: `Update Forge to ${version}?`,
    text: `${comesFrom(report, version)} Agents at work are waited for${comes ? ', and Forge starts again only when you say so' : ''}.`,
    action: 'Update',
    request: { kind: 'harness.update', harness: FORGE_ID },
    wait: true,
    // Where a checkout moves on to is known only once it has.
    ...(comes && { closeOnDone: true, goOn: () => void askStartAgain(report.self?.channel.id === 'git' ? '' : version) }),
  }
}

// newForge is the Forge that came while this app ran: another version, or a build of the same one. brought is what an update has
// just brought, which self does not say yet.
export function newForge(self: Self | undefined, brought = ''): string {
  const next = self?.next || brought
  return next && next !== 'dev' && next !== self?.app ? `Forge ${next}` : 'a newer build of Forge'
}

// notesOf is the page on GitHub that says what is new in a version. A build of somebody's own has none.
export function notesOf(version: string | undefined): string | undefined {
  return version && /^\d+(\.\d+)+$/.test(version) ? `https://github.com/Giamme/forge/releases/tag/v${version}` : undefined
}

export interface ForgeUpdate {
  report?: Report
  news: News
  manual?: Manual // the app cannot bring it: what to do instead
  update?: () => void // asks for the update, where there is one
  skip?: () => void
}

export function useForgeUpdate(): ForgeUpdate {
  const report = useHarnesses()
  const ask = useAsk()
  const [skipped, setSkipped] = usePref(skipKey(FORGE_ID), '', isVersion)
  const news = newsOf(report, skipped)
  if (!report || !(news.kind === 'ready' || news.kind === 'apart' || news.kind === 'skipped')) return { report, news }
  const manual = report.update[FORGE_ID]?.manual
  return {
    report,
    news,
    manual,
    update: manual ? undefined : () => ask(updateForgeAsk(report, news.version)),
    skip: news.kind === 'skipped' ? undefined : () => setSkipped(news.version),
  }
}

// newsWord is what the frame says of it in a word or two; nothing where there is nothing to do.
export function newsWord(news: News, self: Self | undefined): string {
  switch (news.kind) {
    case 'next':
      return `${upper(newForge(self))} is here`
    case 'ready':
      return `Forge ${news.version} is out`
    case 'apart':
      return `The app is still ${self?.app}`
  }
  return ''
}
