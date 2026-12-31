// The first launch: five steps before the workbench. Look: the theme, put on as it is picked. Harnesses: the agent CLIs
// on this machine, and installing one. Models: the profile runs go by. Extensions: those that come with Forge, to turn on.
// Start: what to do first. Each step can be left as it is, and so can the whole setup; whatever changes forge or the machine
// asks first, in the confirm dialog or on an extension's card. It is shown once, and again from Settings.
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Brand } from '@/components/forge/mark'
import { Button } from '@/components/ui/button'
import { useHarnesses } from '@/lib/harnesses'
import { keysStay } from '@/lib/keys-stay'
import { useSharedScan } from '@/lib/model-scan'
import { usePrefsStore } from '@/lib/prefs'
import { SETUP_DONE_KEY, useSetup, type Profile } from '@/lib/setup'
import { cn } from '@/lib/utils'
import { ThemeCards } from '@/panels/theme-cards'
import { ThemeMode } from '@/panels/theme-mode'
import { usePalettes } from '@/theme/palettes'
import { useShownMode, useTheme } from '@/theme/theme'
import { ExtensionStep } from './setup-extensions'
import { HarnessStep } from './setup-harnesses'
import { ModelStep } from './setup-models'
import { SetupMoved } from './setup-moved'
import { Part, StepHead } from './setup-parts'
import { StartStep } from './setup-start'
import { TOUR_DUE } from './tour'

const STEPS = ['Look', 'Harnesses', 'Models', 'Extensions', 'Start'] as const
const [HARNESSES, MODELS, EXTENSIONS, LAST] = [1, 2, 3, STEPS.length - 1]
const NO_PROFILE: Profile[] = []

export function SetupPage() {
  const [step, setStep] = useState(0)
  const [moved, setMoved] = useState(false)
  const [added, setAdded] = useState<string[]>([]) // the harnesses installed here, which nobody signed in to yet
  const page = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLElement>(null)
  const had = useRef<Element>(null) // the key that had the focus last
  // Read from the first step on, so that the next ones are there at once.
  const report = useHarnesses()
  const setup = useSetup()
  const scan = useSharedScan(setup.value?.models)
  const prefs = usePrefsStore()

  const go = (to: number) => {
    setMoved(true)
    setStep(to)
    if (body.current) body.current.scrollTop = 0
  }
  // leave ends the setup, on the way to what was picked; without one, on Home, where the shell's tour follows once.
  const leave = (then?: () => void) => {
    if (then) then()
    else void prefs.set(TOUR_DUE, true)
    void prefs.set(SETUP_DONE_KEY, true)
  }
  const next = () => (step < LAST ? go(step + 1) : leave())

  // Enter goes on while no key has the focus: on the step's heading, where one lands, and before one touched anything.
  // Not while the key that was pressed last is off, a scan at work: a second press was meant for it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const at = document.activeElement
      if (event.key !== 'Enter' || event.repeat || event.defaultPrevented || !(at === document.body || (at?.tagName === 'H1' && page.current?.contains(at)))) return
      event.preventDefault()
      if (at !== document.body || !had.current?.isConnected || !had.current.matches(':disabled')) next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // That key has the keyboard again once it is on again.
  useEffect(() => keysStay({ give: () => {}, page: () => 'setup', holds: () => true }), [step])

  return (
    <div ref={page} data-slot="setup" onFocus={({ target }) => (had.current = target)} className="flex h-full flex-col bg-desk">
      <header data-window-drag className="flex min-h-11 flex-none items-center gap-3.5 pr-[max(14px,var(--window-keys))] pl-[max(14px,var(--corner))]">
        <Brand />
        <span className="flex-1" />
        <ol aria-label="Setup steps" className="m-0 flex list-none items-center gap-0.5 p-0">
          {STEPS.map((name, index) => (
            <li key={name}>
              <button
                type="button"
                aria-current={index === step ? 'step' : undefined}
                onClick={() => go(index)}
                className={cn(
                  'flex h-key-small cursor-pointer items-center gap-1.5 rounded-key px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-route',
                  index === step ? 'tile-raised' : 'text-muted-foreground hover:bg-key hover:text-ink',
                )}
              >
                {index < step && <Icon name="check" size={12} />}
                {name}
              </button>
            </li>
          ))}
        </ol>
      </header>
      <main ref={body} aria-label="Setup" className="min-h-0 flex-1 overflow-auto px-6 [scrollbar-gutter:stable_both-edges]">
        <SetupMoved value={moved}>
          <div
            key={step}
            className="mx-auto flex w-full max-w-[760px] min-w-0 translate-y-0 flex-col gap-7 pt-[clamp(20px,9vh,88px)] pb-10 opacity-100 transition-[opacity,translate] duration-(--fd-motion-slow,240ms) ease-out starting:translate-y-2 starting:opacity-0"
          >
            {step === 0 && <LookStep />}
            {step === HARNESSES && <HarnessStep report={report} profiles={setup.value?.profiles.profiles ?? NO_PROFILE} scan={scan} onAdded={(id) => setAdded((ids) => [...ids, id])} />}
            {step === MODELS && <ModelStep setup={setup} onHarnesses={() => go(HARNESSES)} />}
            {step === EXTENSIONS && <ExtensionStep />}
            {step === LAST && <StartStep report={report} added={added} onHarnesses={() => go(HARNESSES)} onLeave={leave} />}
          </div>
        </SetupMoved>
      </main>
      <footer className="flex-none overflow-hidden px-6 pt-2 pb-4 [scrollbar-gutter:stable_both-edges]">
        <div className="mx-auto flex w-full max-w-[760px] items-center gap-2">
          {step > 0 && (
            <Button variant="outline" onClick={() => go(step - 1)}>
              Back
            </Button>
          )}
          <span className="flex-1" />
          {step < LAST && (
            <Button variant="ghost" onClick={() => leave()}>
              Skip setup
            </Button>
          )}
          <Button size="lg" onClick={next}>
            {step < LAST ? 'Continue' : 'Open Forge'}
            <Icon name="arrow" size={14} />
          </Button>
        </div>
      </footer>
    </div>
  )
}

function LookStep() {
  const { current, all, setId } = usePalettes()
  const [choice] = useTheme()
  const mode = useShownMode(choice)
  return (
    <>
      <StepHead title="Welcome to Forge">Say what should change and approve the plan. Your agents build it, and check each other's work.</StepHead>
      <Part title="How should it look?" action={<ThemeMode aria-label="Light or dark" />}>
        <ThemeCards large themes={all} value={current.id} mode={mode} onPick={(theme) => setId(theme.id)} />
        <p className="m-0 text-body text-muted-foreground">Settings changes it at any time, down to a theme of your own.</p>
      </Part>
    </>
  )
}
