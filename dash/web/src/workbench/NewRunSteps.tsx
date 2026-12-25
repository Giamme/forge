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
import { intoFront } from './go-into'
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
    <div data-slot="page-tabs-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1.5">
      <ol aria-label="Steps of a new run" className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0.5">
        {STEPS.map((s, i) => {
          const state = states[i]
          const now = state === 'now' && !aside
          const reachable = state === 'done' || (state === 'now' && aside) || (i > 0 && !!planKey && step > i)
          return (
            <Fragment key={s.id}>
              {i > 0 && <li aria-hidden="true" className="w-7 border-t border-rule-2" />}
              <li aria-current={now ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={now || !reachable}
                  onClick={() => go(i)}
                  className={cn(
                    'inline-flex h-key-small items-center gap-1.5 rounded-small border-0 bg-transparent px-2.5 label-plate text-[13px] transition-colors disabled:cursor-default',
                    now && 'tab-shown text-ink-strong',
                    !now && state !== 'next' && 'cursor-pointer text-ink-2 hover:bg-key-hover hover:text-ink-strong',
                    state === 'next' && 'text-muted-foreground',
                  )}
                >
                  {state === 'done' ? (
                    <Icon name="check" size={14} className="text-lamp-green" />
                  ) : (
                    <span className={cn('grid size-[17px] place-items-center rounded-full text-[11px] leading-none tabular-nums', now ? 'bg-route font-semibold text-route-ink' : 'bg-key-hover')}>{i + 1}</span>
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
          <DescribeKey store={store} on={!aside && tab === 'chat'} tab="chat" label="Talk it over" />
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
      onClick={(event) => {
        goTab(store, tab)
        if (event.detail) intoFront(store) // as from the sidebar
      }}
      className={cn(
        'h-key-small cursor-pointer rounded-small border-0 bg-transparent px-2.5 label-plate text-ink-2 transition-colors hover:text-ink-strong',
        on ? 'tab-shown text-ink-strong' : 'hover:bg-key-hover',
      )}
    >
      {label}
    </button>
  )
}
