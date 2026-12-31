// An extension's page under Manage (X7, Z17): what it is and its state, with the key to turn it on or off;
// while it waits for you, its consent card, with the skill it brings for your agents; where each of its pieces shows; that
// skill, its models, local programs, settings, secrets and triggers. Nothing it asks for runs before you accept its card here: the card names every
// permission, each program by its full path and each action by its command line. Read-only mode changes nothing.
import { useId, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { ShowKey } from '@/components/show-key'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from '@/components/ui/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import type { CommandRequest } from '@/lib/commands'
import { asksElse, cardDiff, cardLines } from '@/lib/extension-card'
import { useExtensionProblems } from '@/lib/extension-problems'
import { wishOf } from '@/lib/extension-skill'
import { listedAddress, refreshExtensions, type Extension, type ExtensionUpdate } from '@/lib/extensions'
import { extensionsOff } from '@/lib/extensions-off'
import { UPDATES_ADDRESS } from '@/lib/settings'
import { showTerminal, type TerminalInfo } from '@/lib/terminals'
import { begun, whyOf } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { useApps, usePanels } from '@/workbench/registry'
import { AskGroups, ChangedLines } from './extension-asks'
import { ExtensionLocal } from './extension-local'
import { ExtensionModels } from './extension-models'
import { ExtensionSecrets, ExtensionSettings, ExtensionTriggers } from './extension-options'
import { ExtensionOwnFiles } from './extension-own-files'
import { ExtensionPlate, NoExtension, Section } from './extension-parts'
import { WhereItShows } from './extension-places'
import { ProblemKeys, ProblemList } from './extension-problem-list'
import { ExtensionSkill, SkillGoesToo, SkillOffer, TurnOff } from './extension-skill'
import { opensOn, STATES, trustOf, waitsForOk } from './extension-words'
import { AddressLink } from './home-parts'
import { change, message, useExtensionHere, type ExtensionHere } from './use-extension'
import { useSkillDesk, type SkillDesk } from './use-extension-skill'

// How many problems its page lists before "All of them".
const PROBLEMS_SHOWN = 3

export default function ExtensionPanel() {
  const here = useExtensionHere()
  if (!here.extension) return <NoExtension here={here} what="page" />
  return <Overview key={here.extension.key} here={here} extension={here.extension} />
}

// useChanges is what its page does to an extension: allow it, turn it on or off, remove it, each with its skill where the person
// said so. A skill that does not get there leaves the extension as it was turned, and its part of the page says why.
function useChanges(here: ExtensionHere, e: Extension) {
  const store = useCommands()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const { scope } = here
  const desk = useSkillDesk(e, scope)
  const run = async (path: string, body: unknown): Promise<boolean> => {
    const way = fromHere(store)
    setBusy(true)
    setFailure('')
    try {
      await change(path, body)
      return true
    } catch (error) {
      setFailure(message(error))
      way.failed(`${e.name} did not change`, message(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  const turn = async (path: string, skill?: CommandRequest, more = {}) => {
    if ((await run(path, { key: e.key, project: scope, ...more })) && skill) await desk.run(skill)
  }
  const allow = (skill?: CommandRequest) => turn('/app/extensions/allow', skill, { digest: e.digest })
  // Removed, it has no page: the list of the others takes its place, unless the person is on another page by then. Its skill
  // goes first, while the app still knows the extension; one that did not go is told, and keeps nothing here.
  const remove = async (skill?: CommandRequest) => {
    const way = fromHere(store)
    const left = skill && (await desk.run(skill))
    if (left) toast.add({ title: `The skill of ${e.name} may still be with your agents`, description: `${whyOf(left)} forge skills remove --extension ${e.id} takes it out.`, data: { lamp: 'red' } })
    if ((await run('/app/extensions/remove', { key: e.key })) && here.slug && way.here()) store.go('#/extensions/manage', { replace: true })
  }
  return { failure, busy, desk, allow, turn, remove }
}

function Overview({ here, extension: e }: { here: ExtensionHere; extension: Extension }) {
  const { off, scope, building } = here
  const { failure, busy, desk, allow, turn, remove } = useChanges(here, e)
  const problems = useExtensionProblems(e)
  const allowed = e.state === 'on' || e.state === 'off'
  const has = (values: object | undefined) => Object.keys(values ?? {}).length > 0
  return (
    <div data-slot="extension-page" data-scroll-key={`extension:${e.key}`} className="@container h-full overflow-auto">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-7 px-4 pt-4 pb-6">
        <Head extension={e} building={building} busy={busy} off={off} scope={scope} run={(path, skill) => void turn(path, skill)} failure={failure} />
        {waitsForOk(e) && <Card extension={e} scope={scope} desk={desk} busy={busy} off={off} onAllow={(skill) => void allow(skill)} />}
        {problems.count > 0 && (
          <Section title="Problems" count={problems.count} keys={<ProblemKeys extension={e} problems={problems} building={building} readOnly={here.readOnly} />}>
            <ProblemList problems={problems} limit={PROBLEMS_SHOWN} />
            {problems.count > PROBLEMS_SHOWN && (
              <p className="m-0 text-body">
                <AddressLink href={`${here.address}/problems`} className="text-ink underline">
                  All {problems.count}
                </AddressLink>
              </p>
            )}
          </Section>
        )}
        {/* First: what an update changed in it waits here, and so does the offer to one that came on before it brought a skill. */}
        {allowed && <ExtensionSkill extension={e} scope={scope} desk={desk} off={off} />}
        <WhereItShows extension={e} />
        {allowed && <ExtensionModels extension={e} off={off} />}
        {allowed && <ExtensionLocal extension={e} off={off} />}
        {allowed && <ExtensionOwnFiles extension={e} off={off} />}
        {/* Keyed by the values in effect: saved here or elsewhere, the form shows them. */}
        {allowed && has(e.manifest?.settings) && <ExtensionSettings key={JSON.stringify(e.settings ?? {})} extension={e} scope={scope} off={off} />}
        {allowed && has(e.manifest?.secrets) && <ExtensionSecrets extension={e} scope={scope} off={off} />}
        {allowed && (e.triggers ?? []).length > 0 && <ExtensionTriggers extension={e} project={here.project} off={off} />}
        {(e.source === 'user' || e.draft) && <Remove extension={e} scope={scope} busy={busy} off={off} onRemove={(skill) => void remove(skill)} />}
      </div>
    </div>
  )
}

function Head({ extension: e, building, busy, off, scope, run, failure }: { extension: Extension; building?: TerminalInfo; busy: boolean; off?: string; scope: string; run: (path: string, skill?: CommandRequest) => void; failure: string }) {
  const commands = useCommands()
  const app = useApps().find((a) => a.key === e.key)
  usePanels() // what Open shows comes and goes with them
  const first = opensOn(e)
  const instead = e.replaced_by ? listedAddress(e.replaced_by) : null
  const way = instead ? { href: instead, words: 'Go to it' } : waitsForForge(e) ? { href: UPDATES_ADDRESS, words: 'Update Forge' } : undefined
  return (
    <header className="flex flex-wrap items-start gap-x-3.5 gap-y-3">
      <ExtensionPlate extension={e} large />
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 text-panel text-ink-strong">{e.name}</h2>
          {e.version && <Badge>{e.version}</Badge>}
          <Badge variant="label">{begun(trustOf(e))}</Badge>
        </div>
        {e.about && <p className="m-0 max-w-[76ch] text-body text-pretty text-ink-2">{e.about}</p>}
        <p className="m-0 flex items-center gap-2 text-body text-ink">
          <Lamp state={STATES[e.state].lamp} decorative />
          {stateLine(e, !!app)}
          {way && (
            <AddressLink href={way.href} className="text-ink underline">
              {way.words}
            </AddressLink>
          )}
        </p>
        {building && (
          <p className="m-0 flex flex-wrap items-center gap-2 text-body text-ink-2">
            <Lamp state="amber" decorative />
            <span>
              Being built in <span className="mono-meta text-ink">{building.title}</span>. Its panels reload on each save.
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                commands.openPanelBeside('terminals')
                showTerminal(building.id)
              }}
            >
              Show the terminal
            </Button>
          </p>
        )}
        {e.origin && <Origin extension={e} off={off} />}
        {e.dir && (
          <p className="m-0 flex items-center gap-1 text-muted-foreground">
            <span className="min-w-0 mono-code wrap-anywhere"><PathWords text={e.dir} /></span>
            <ShowKey path={e.dir} what="its folder" className="-my-1.5 flex-none" />
          </p>
        )}
        <Problem text={failure} />
      </div>
      {(e.state === 'on' || e.state === 'off') && (
        <div className="flex flex-none items-center gap-2">
          {app && (
            <Button onClick={() => commands.goApp(app.extension)}>
              <Icon name={app.icon} size={14} />
              Open {app.title}
            </Button>
          )}
          {first?.opens && <Button onClick={() => commands.openPanel(first.opens!)}>Open {first.title}</Button>}
          {e.state === 'on' ? (
            <TurnOff extension={e} scope={scope} variant="outline" disabled={busy || !!off} title={off} onOff={(skill) => run('/app/extensions/disable', skill)}>
              Turn off
            </TurnOff>
          ) : (
            <Button variant="outline" disabled={busy || !!off} title={off} onClick={() => run('/app/extensions/enable')}>
              Turn on
            </Button>
          )}
        </div>
      )}
    </header>
  )
}

const waitsForForge = (e: Extension) => e.state === 'problems' && e.problems.some((p) => p.newer)

function stateLine(e: Extension, app: boolean): string {
  switch (e.state) {
    case 'on':
      if (extensionsOff()) return 'It is on, but not in this window, which was started without extensions.'
      return app ? 'It is on, as an app of its own.' : 'It is on: its panels are in the palette and the Extensions sidebar.'
    case 'off':
      return 'It is off: nothing of it runs.'
    case 'consent':
      return 'It waits for your OK: nothing of it runs yet.'
    case 'changed':
      return 'It changed what it asks for, and stays off until you allow that.'
    case 'problems':
      if (waitsForForge(e)) return 'It is made for a newer Forge than this one, and can run once that one is here.'
      return 'It has problems, so it cannot run. Fix them in its folder; the app reads it again on its own.'
    case 'replaced':
      return 'It stands back while a copy of it is being written: that one runs in its place.'
  }
}

// Card is what it asks for and the key that allows it. The key stays in sight while a long card scrolls.
function Card({ extension: e, scope, desk, busy, off, onAllow }: { extension: Extension; scope: string; desk: SkillDesk; busy: boolean; off?: string; onAllow: (skill?: CommandRequest) => void }) {
  const id = useId()
  const [wanted, setWanted] = useState(true)
  const changed = e.state === 'changed'
  const panels = e.manifest?.panels
  const diff = changed ? cardDiff(e.allowed, e.asks, e.programs, e.unsure, panels) : []
  const moved = diff.filter((line) => line.change)
  const same = diff.filter((line) => !line.change)
  // One that asks for no more and no less, but has changed the words of a tool, say, is told as that.
  const more = moved.some(asksElse)
  return (
    <section aria-labelledby={id} data-slot="consent-card" className="rounded-panel border border-rule-2 bg-module-2">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-panel border-b border-rule bg-module-2 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
          <h3 id={id} className="m-0 text-item text-ink-strong">
            {!changed ? `${e.name} asks to` : more ? `${e.name} now asks for something else` : `${e.name} changed some of what you allowed`}
          </h3>
          {!changed && <p className="m-0 text-body text-muted-foreground">You can turn it off or remove it at any time.</p>}
        </div>
        <Button disabled={busy || !!off} title={off} onClick={() => onAllow(wanted ? wishOf(e, scope, desk.plan.value) : undefined)}>
          {changed ? 'Allow the change' : 'Allow and turn on'}
        </Button>
      </div>
      <div className="flex flex-col gap-4 px-3.5 py-3">
        <SkillOffer extension={e} scope={scope} desk={desk} wanted={wanted} onWant={setWanted} off={off} />
        {changed ? (
          <>
            {moved.length ? (
              <ChangedLines lines={moved} />
            ) : (
              <p className="m-0 text-body text-ink">It asks for the same as before. Only the order in which its file says so changed.</p>
            )}
            {same.length > 0 && (
              <details>
                <summary className="text-body text-ink-2 hover:text-ink-strong">
                  What stays as you allowed it <span className="mono-meta text-muted-foreground">{same.length}</span>
                </summary>
                <div className="pt-3">
                  <AskGroups lines={same} open empty="" />
                </div>
              </details>
            )}
          </>
        ) : (
          <AskGroups lines={cardLines(e.asks, e.programs, e.unsure, panels)} open empty="It asks for nothing: it shows its panels and nothing else." />
        )}
      </div>
    </section>
  )
}

const short = (commit: string) => commit.slice(0, 7)
const pinned = (ref: string | undefined) => !!ref && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(ref)

// Origin names the repository and commit an extension came from, and looks for a newer commit of its
// ref. Putting one in is the user's click; one that asks for something else is off until its card is accepted.
function Origin({ extension: e, off }: { extension: Extension; off?: string }) {
  const origin = e.origin!
  const [found, setFound] = useState<ExtensionUpdate | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const post = async (check: boolean) => {
    setBusy(true)
    setSaid('')
    try {
      const result = await api.post<ExtensionUpdate>('/app/extensions/update', { key: e.key, check })
      if (check) {
        setFound(result)
        const followed = origin.index ? 'the index' : pinned(origin.ref) ? 'its pinned commit' : (origin.ref ?? 'its default branch')
        setSaid(result.to === result.from ? `Up to date: ${followed} is still at ${short(result.to)}.` : '')
      } else {
        setFound(null)
        setSaid(`Updated to ${short(result.to)}.`)
        refreshExtensions()
      }
    } catch (error) {
      setSaid(whyOf(error))
    } finally {
      setBusy(false)
    }
  }
  const newer = found && found.to !== found.from ? found : null
  return (
    <div data-slot="extension-origin" className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <p className="m-0 text-body text-ink-2">
        From{' '}
        <span className="mono-code wrap-anywhere text-ink">
          <PathWords text={origin.path ? `${origin.repo}/${origin.path}` : origin.repo} />
        </span>
        {origin.ref && !pinned(origin.ref) ? (
          <>
            {' '}
            at <span className="mono-code text-ink">{origin.ref}</span>
          </>
        ) : null}
        {origin.index ? ', as the index pins it' : ''}, commit{' '}
        <span className="mono-code text-ink" title={origin.commit}>
          {short(origin.commit)}
        </span>
        .
      </p>
      {newer ? (
        <Button size="sm" variant="outline" disabled={busy || !!off} title={off} onClick={() => void post(false)}>
          Update to {short(newer.to)}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled={busy || !!off} title={off} onClick={() => void post(true)}>
          Look for an update
        </Button>
      )}
      {newer && <span className="text-body text-ink-2">A newer commit is there. If it asks for anything else than now, it stays off until you allow the change.</span>}
      {said && (
        <span role="status" className="text-body text-ink-2">
          {said}
        </span>
      )}
    </div>
  )
}

function Remove({ extension: e, scope, busy, off, onRemove }: { extension: Extension; scope: string; busy: boolean; off?: string; onRemove: (skill?: CommandRequest) => void }) {
  const [asking, setAsking] = useState(false)
  const [skill, setSkill] = useState<CommandRequest | null>() // undefined until it is known whether it goes too
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-3">
      <p className="m-0 min-w-0 flex-[1_1_280px] text-body text-pretty text-muted-foreground">
        {e.draft ? 'Removing it deletes its folder, with everything the AI wrote there.' : 'Removing it deletes its folder, your OK and the secrets you typed for it.'}
      </p>
      <Button variant="destructive" size="sm" disabled={busy || !!off} title={off} onClick={() => (setSkill(undefined), setAsking(true))}>
        Remove…
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="w-[min(460px,calc(100%-32px))]">
          <AlertDialogBody>
            <AlertDialogTitle>Remove {e.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {e.draft
                ? 'Its folder is deleted, with everything the AI wrote there, and so is your OK.'
                : 'Its folder is deleted, and so are your OK and the secrets you typed for it: added again, it asks again. What it stored for itself stays on this computer: Settings, Storage lists its files.'}
            </AlertDialogDescription>
            {e.dir && <code className="wrap-anywhere mono-code text-ink-2"><PathWords text={e.dir} /></code>}
            {asking && <SkillGoesToo extension={e} scope={scope} onKnown={setSkill} />}
          </AlertDialogBody>
          <AlertDialogFooter>
            <Button
              variant="destructive"
              disabled={skill === undefined}
              title={skill === undefined ? 'Looking whether your agents have its skill' : undefined}
              onClick={() => {
                setAsking(false)
                onRemove(skill ?? undefined)
              }}
            >
              Remove
            </Button>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
