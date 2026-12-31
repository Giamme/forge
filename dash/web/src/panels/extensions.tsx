// Extensions (X7, #365; #/extensions/manage): the extensions the app found, by where each comes from, with
// what it is for, what it adds, its state and the key for that state: read what one asks for, turn one on or
// off, open one. A row goes to the extension's own page (extension-overview.tsx). Below them, the ways to get more:
// from the index (?get=index), from a repository or a folder (?get=from) and a new one (?get=new), each shown in the
// place of the list.
import { useState } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { ShowKey } from '@/components/show-key'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import type { CommandRequest } from '@/lib/commands'
import { manageAddress, useInstalledExtensions, type Extension } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { useTyped } from '@/lib/typed'
import { upper } from '@/lib/words'
import { useAddress, useWorkbench } from '@/workbench/context'
import { useApps, usePanels } from '@/workbench/registry'
import { FromRepository } from './extension-from'
import { IndexBrowser } from './extension-index'
import { UnusedModels } from './extension-models'
import { ExtensionPlate, StateWord } from './extension-parts'
import { TurnOff } from './extension-skill'
import { addsLine, opensOn, SOURCES, trustOf, waitsForOk } from './extension-words'
import { AddressLink } from './home-parts'
import { Copy, Foot } from './library-parts'
import { NewExtension } from './new-extension'
import { change, message } from './use-extension'
import { useSkillRun } from './use-extension-skill'

const LIST = '#/extensions/manage'

export default function ExtensionsPanel() {
  const store = useWorkbench()
  const list = useInstalledExtensions()
  const readOnly = !!useAppStatus()?.read_only
  const make = useTyped('forge dash ext new NAME')
  const { path, query } = useAddress()
  const get = path[0] === 'extensions' && path[1] === 'manage' ? query.get : undefined

  if (!list) return <Reading what="the extensions" />
  const { extensions } = list
  const close = () => store.go(LIST, { replace: true })
  // The page of the extension just added takes the form's place in the history, while the form is still shown.
  const show = (e: Extension) => {
    const { path, query } = store.address()
    store.go(manageAddress(e, extensions.some((x) => x.key === e.key) ? extensions : [...extensions, e]), { replace: path[1] === 'manage' && !!query.get })
  }
  return (
    <div data-slot="extensions" className="flex h-full min-h-0 flex-col">
      <div data-scroll-key={`extensions:${get ?? 'list'}`} className="flex min-h-0 flex-1 flex-col overflow-auto">
        {get === 'new' ? (
          <NewExtension readOnly={readOnly} onClose={close} onStarted={show} />
        ) : get === 'index' ? (
          <IndexBrowser extensions={extensions} readOnly={readOnly} onClose={close} onInstalled={show} />
        ) : get === 'from' ? (
          <FromRepository readOnly={readOnly} onClose={close} onInstalled={show} />
        ) : (
          <Installed extensions={extensions} readOnly={readOnly} />
        )}
      </div>
      <Foot>
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span className="min-w-0 truncate mono-code" title={list.dir}>
            {list.dir}
          </span>
          <ShowKey path={list.dir} what="the folder of the extensions" className="-my-1 flex-none" />
        </span>
        <code>{make}</code>
        <Copy command={make} title="Make one">
          Copy
        </Copy>
      </Foot>
    </div>
  )
}

function Installed({ extensions, readOnly }: { extensions: Extension[]; readOnly: boolean }) {
  const waiting = extensions.filter(waitsForOk).length
  return (
    <div className="@container mx-auto flex w-full max-w-[1120px] flex-1 flex-col gap-6 px-4 pt-3.5 pb-6">
      {extensions.length === 0 ? (
        <Empty className="flex-none">
          <EmptyIcon name="blocks" />
          <EmptyTitle>No extensions yet</EmptyTitle>
          <EmptyDescription>An extension is a folder of web files that adds panels, tabs and commands to the app, each in a sandbox of its own.</EmptyDescription>
        </Empty>
      ) : (
        <>
          <p className="m-0 max-w-[76ch] text-body text-pretty text-ink-2">
            {waiting > 0
              ? `${waiting === 1 ? 'One waits' : `${waiting} wait`} for your OK: nothing of ${waiting === 1 ? 'it' : 'them'} runs until you have read what ${waiting === 1 ? 'it asks' : 'each asks'} for.`
              : 'Each runs in a sandbox of its own, and does only what you allowed it.'}
          </p>
          <nav aria-label="Extensions" className="flex flex-col gap-6">
            {SOURCES.map(({ source, title }) => {
              const here = extensions.filter((e) => e.source === source)
              if (!here.length) return null
              return (
                <section key={source} aria-label={title}>
                  <h2 className="m-0 border-b border-rule pb-1.5 label-small text-muted-foreground">{title}</h2>
                  <ul className="m-0 list-none p-0">
                    {here.map((e) => (
                      <Row key={e.key} extension={e} href={manageAddress(e, extensions)} readOnly={readOnly} />
                    ))}
                  </ul>
                </section>
              )
            })}
          </nav>
        </>
      )}
      <UnusedModels readOnly={readOnly} />
      <section aria-label="Get more" className="flex flex-col gap-2.5">
        <h2 className="m-0 border-b border-rule pb-1.5 label-small text-muted-foreground">Get more</h2>
        <div className="grid gap-2.5 @min-[620px]:grid-cols-2 @min-[940px]:grid-cols-3">
          <Way href={`${LIST}?get=index`} icon="search" title="From the index" text="Extensions other people made. Read what each asks for before you install it." />
          <Way href={`${LIST}?get=from`} icon="branch" title="From a repository" text="One somebody sent you, or your own: name its repository, or its folder on this computer." />
          <Way href={`${LIST}?get=new`} icon="plus" title="New extension" text="Describe one, and your AI builds it in a terminal here while its panel reloads beside it." />
        </div>
      </section>
    </div>
  )
}

function Way({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }) {
  return (
    <AddressLink href={href} className="flex items-start gap-3 rounded-panel border border-rule-2 bg-key px-3.5 py-3 text-ink hover:bg-key-hover hover:no-underline">
      <Icon name={icon} size={16} className="mt-0.5 flex-none text-ink-2" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold text-ink-strong">{title}</span>{' '}
        <span className="text-body text-pretty text-ink-2">{text}</span>
      </span>
    </AddressLink>
  )
}

// Row is one extension. The whole row goes to its page; its keys, on top of it, act here.
function Row({ extension: e, href, readOnly }: { extension: Extension; href: string; readOnly: boolean }) {
  const adds = upper(addsLine(e))
  return (
    <li className="relative flex items-start gap-3.5 border-b border-rule px-1.5 py-3 last:border-b-0 hover:bg-module-2">
      <ExtensionPlate extension={e} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <AddressLink href={href} className="text-item text-ink-strong after:absolute after:inset-0 hover:no-underline">
            {e.name}
          </AddressLink>
          <span className="mono-meta text-muted-foreground">{[e.version, trustOf(e)].filter(Boolean).join(' · ')}</span>
        </span>
        {e.about && <p className="m-0 line-clamp-2 max-w-[84ch] text-body text-pretty text-ink-2">{e.about}</p>}
        {adds && <span className="text-[12px] text-pretty text-muted-foreground">{adds}</span>}
      </div>
      <Keys extension={e} href={href} readOnly={readOnly} />
    </li>
  )
}

function Keys({ extension: e, href, readOnly }: { extension: Extension; href: string; readOnly: boolean }) {
  const store = useWorkbench()
  const app = useApps().find((a) => a.key === e.key)
  usePanels() // what Open shows comes and goes with them
  const first = opensOn(e)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const skill = useSkillRun()
  const scope = e.source === 'project' ? (e.project ?? '') : ''
  const turn = async (to: 'enable' | 'disable', then?: CommandRequest) => {
    setBusy(true)
    setFailure('')
    try {
      await change(`/app/extensions/${to}`, { key: e.key, project: scope })
      if (then) await skill.run(then)
    } catch (error) {
      setFailure(message(error))
    } finally {
      setBusy(false)
    }
  }
  const off = readOnly ? 'The app is read-only: turn read-only off in Settings to change extensions.' : undefined
  const keys = 'relative z-10'
  return (
    <div className="flex flex-none flex-col items-end gap-1.5">
      <StateWord extension={e} />
      <span className="flex items-center gap-1.5">
        {e.state === 'on' && (app || first) && (
          <Button size="sm" variant="outline" className={keys} aria-label={`Open ${app?.title ?? first?.title}`} onClick={() => (app ? store.goApp(app.extension) : store.openPanel(first!.opens!))}>
            Open
          </Button>
        )}
        {e.state === 'on' && (
          <TurnOff extension={e} scope={scope} size="sm" variant="ghost" className={keys} disabled={busy || readOnly} title={off} aria-label={`Turn off ${e.name}`} onOff={(removal) => void turn('disable', removal)}>
            Turn off
          </TurnOff>
        )}
        {e.state === 'off' && (
          <Button size="sm" variant="outline" className={keys} disabled={busy || readOnly} title={off} aria-label={`Turn on ${e.name}`} onClick={() => void turn('enable')}>
            Turn on
          </Button>
        )}
        {waitsForOk(e) && (
          <Button size="sm" variant="outline" className={keys} aria-label={`Read what it asks: ${e.name}`} onClick={() => store.go(href)}>
            Read what it asks
          </Button>
        )}
        {e.state === 'problems' && (
          <Button size="sm" variant="outline" className={keys} aria-label={`See what is wrong: ${e.name}`} onClick={() => store.go(href)}>
            See what is wrong
          </Button>
        )}
      </span>
      <Problem text={failure || skill.failure} />
    </div>
  )
}
