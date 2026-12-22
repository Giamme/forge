// New run's steps (Z13, the NewRun board): Describe, Plan, Approve, in the page header in place of
// tabs. A step is done once the plan is past it, and a done step can be gone back to. Describe is
// the form or the planning chat, a switch beside the steps; Plan and Approve show the picked plan.
// Panels the user added to the page have their tabs after the steps (added); while one of them is in
// front, no step is marked and a click on the step under it brings that back.
import { Fragment, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { stepOf, usePlan } from '@/lib/plans'
import { cn } from '@/lib/utils'
import { usePickedPlan } from './context'
import { STEPS, stepStates } from './new-run-steps'
import type { WorkbenchStore } from './store'

export function NewRunSteps({ store, added }: { store: WorkbenchStore; added?: ReactNode }) {
  const [planKey] = usePickedPlan()
  const live = usePlan(planKey)
  const r = store.resolved
  const tab = r?.tab?.id
  const step = planKey ? stepOf(live.value ?? { state: 'planning' }) : 1
  const states = stepStates(tab, step)
  const aside = store.addedTabs().some((panel) => store.shows(panel.id))
  // The step shown already shows again: a panel the user added may be before it.
  const go = (i: number) => {
    if (states[i] === 'now') store.go(store.address())
    else if (i === 0) goTab(store, 'describe')
    else if (planKey) store.openPlan(planKey)
  }
  return (
    <div data-slot="page-tabs-row" className="flex flex-wrap items-center gap-x-3 border-t border-rule px-2.5">
      <ol aria-label="Steps of a new run" className="m-0 flex min-h-9 list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0">
        {STEPS.map((s, i) => {
          const state = states[i]
          const now = state === 'now' && !aside
          const reachable = state === 'done' || (state === 'now' && aside) || (i > 0 && !!planKey && step > i)
          return (
            <Fragment key={s.id}>
              {i > 0 && <li aria-hidden="true" className="h-px w-7 bg-rule-2" />}
              <li aria-current={now ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={now || !reachable}
                  onClick={() => go(i)}
                  className={cn(
                    'inline-flex h-[26px] items-center gap-1.5 rounded-small border-0 bg-transparent px-2 text-[13px] disabled:cursor-default',
                    now && 'bg-module-2 text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
                    !now && state !== 'next' && 'cursor-pointer text-ink-2 hover:bg-key-hover hover:text-ink-strong',
                    state === 'next' && 'text-muted-foreground',
                  )}
                >
                  {state === 'done' ? (
                    <Icon name="check" size={14} className="text-lamp-green" />
                  ) : (
                    <span data-glass={now ? '' : undefined} className="rounded-small px-1.5 font-mono text-[12px]">
                      {i + 1}
                    </span>
                  )}
                  {s.title}
                  {state === 'done' && <span className="sr-only">, done</span>}
                </button>
              </li>
            </Fragment>
          )
        })}
      </ol>
      {added}
      {states[0] === 'now' && (
        <div role="group" aria-label="How to describe it" className="ml-auto flex items-center gap-0.5">
          <DescribeKey store={store} on={!aside && tab !== 'chat'} tab="describe" label="Write the goal" />
          <DescribeKey store={store} on={!aside && tab === 'chat'} tab="chat" label="Talk it through" />
        </div>
      )}
    </div>
  )
}

// goTab goes to a tab of New run, about the same plan and chat.
function goTab(store: WorkbenchStore, tab: string) {
  const to = store.tabAddress(tab)
  if (to) store.go(to)
}

function DescribeKey({ store, on, tab, label }: { store: WorkbenchStore; on: boolean; tab: string; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => goTab(store, tab)}
      className={cn(
        'h-[26px] cursor-pointer rounded-small border-0 bg-transparent px-2 text-[12px] text-ink-2 hover:bg-key-hover hover:text-ink-strong',
        on && 'bg-module-2 text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
      )}
    >
      {label}
    </button>
  )
}
