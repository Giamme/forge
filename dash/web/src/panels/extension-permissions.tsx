// Permissions, the pane beside an extension's page: what it may see, run and reach, as you allowed it. While
// it waits for your OK the page itself shows its card in full, so the pane says what an OK means instead. One that comes with
// forge stays on when an update changed its words or its tools and it reaches nothing new: the pane has what changed.
import { cardDiff, cardLines } from '@/lib/extension-card'
import { AskGroups, ChangedLines } from './extension-asks'
import { NoExtension } from './extension-parts'
import { waitsForOk } from './extension-words'
import { useExtensionHere } from './use-extension'

export default function ExtensionPermissionsPanel() {
  const here = useExtensionHere()
  const e = here.extension
  if (!e) return <NoExtension here={here} what="permissions" beside />
  const updated = e.allowed ? cardDiff(e.allowed, e.asks, e.programs, e.unsure, e.manifest?.panels).filter((line) => line.change) : []
  return (
    <div data-slot="extension-permissions" data-scroll-key="extension-permissions" className="flex h-full flex-col gap-4 overflow-auto px-3 py-3">
      {e.state === 'on' || e.state === 'off' ? (
        <>
          <p className="m-0 text-body text-pretty text-ink-2">
            {e.state === 'on' ? 'What you allowed. ' : 'What you allowed. While it is off, nothing of it runs. '}
            {updated.length > 0
              ? 'An update of forge changed some of it since. It still reaches nothing that you did not allow.'
              : e.files_changed
                ? 'Its files changed since; what it asks for is the same.'
                : 'If it ever asks for more, it stops until you allow that too.'}
          </p>
          {updated.length > 0 && (
            <details>
              <summary className="text-body text-ink-2 hover:text-ink-strong">
                What the update changed <span className="mono-meta text-muted-foreground">{updated.length}</span>
              </summary>
              <div className="pt-3">
                <ChangedLines lines={updated} />
              </div>
            </details>
          )}
          <AskGroups lines={cardLines(e.asks, e.programs, e.unsure, e.manifest?.panels)} open={false} empty="Nothing: it shows its panels and nothing else." />
        </>
      ) : (
        <p className="m-0 text-body text-pretty text-ink-2">
          {waitsForOk(e)
            ? e.state === 'changed'
              ? 'Nothing, until you allow the change. Its page says what is different.'
              : 'Nothing is allowed yet. Its page lists all it asks for.'
            : 'It has problems, so the app allows it nothing.'}
        </p>
      )}
      <section aria-labelledby="extension-always" className="flex flex-col gap-1.5 border-t border-rule pt-3">
        <h4 id="extension-always" className="m-0 label-small text-muted-foreground">
          True of every extension
        </h4>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-body text-pretty text-ink-2">
          <li>Its pages run in a sandbox: they cannot read Forge, your files or the network by themselves.</li>
          <li>A command that changes something shows you its exact line and waits for you.</li>
          <li>It never replaces, hides or reorders a part of Forge.</li>
        </ul>
      </section>
    </div>
  )
}
