// ReUI's Stepper (MIT, Keenthemes; copied in the shadcn way), as Forge's: where a flow stands, done steps
// green, the current one route, the rest unlit. ReUI's stepper is a tab list for flows you move
// through; the boards' stepper reports and is not navigation, so this one keeps ReUI's parts and
// states (value, StepperItem step / completed / loading, data-state) and renders an ordered list with
// aria-current on the current step.
import * as React from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { cn } from '@/lib/utils'

type StepState = 'active' | 'completed' | 'inactive' | 'loading'

const StepperContext = React.createContext<{ value: number }>({ value: 1 })
const StepItemContext = React.createContext<{ step: number; state: StepState }>({ step: 1, state: 'inactive' })

function useStepItem() {
  return React.useContext(StepItemContext)
}

interface StepperProps extends React.ComponentProps<'ol'> {
  value: number // the current step, counted from 1
}

// Stepper lists the steps; a separator is drawn between each two.
function Stepper({ value, className, children, ...props }: StepperProps) {
  const items = React.Children.toArray(children).filter(React.isValidElement)
  return (
    <StepperContext.Provider value={{ value }}>
      <ol data-slot="stepper" className={cn('m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1.5 p-0', className)} {...props}>
        {items.map((child, index) => (
          <React.Fragment key={child.key ?? index}>
            {index > 0 && <StepperSeparator />}
            {child}
          </React.Fragment>
        ))}
      </ol>
    </StepperContext.Provider>
  )
}

interface StepperItemProps extends React.ComponentProps<'li'> {
  step: number
  completed?: boolean
  loading?: boolean
}

function StepperItem({ step, completed = false, loading = false, className, children, ...props }: StepperItemProps) {
  const { value } = React.useContext(StepperContext)
  const state: StepState =
    completed || step < value ? 'completed' : step === value ? (loading ? 'loading' : 'active') : 'inactive'
  const current = state === 'active' || state === 'loading'
  return (
    <StepItemContext.Provider value={{ step, state }}>
      <li
        data-slot="stepper-item"
        data-state={state}
        aria-current={current ? 'step' : undefined}
        className={cn(
          'flex items-center gap-1.5 label-plate text-muted-foreground data-[state=active]:text-route data-[state=loading]:text-route',
          className,
        )}
        {...props}
      >
        <StepperIndicator />
        {children}
      </li>
    </StepItemContext.Provider>
  )
}

const INDICATOR: Record<StepState, LampState> = { completed: 'green', active: 'route', loading: 'amber', inactive: 'off' }
const INDICATOR_TEXT: Record<StepState, string> = { completed: 'done', active: 'current', loading: 'working', inactive: 'to do' }

function StepperIndicator() {
  const { state } = useStepItem()
  return <Lamp state={INDICATOR[state]} label={INDICATOR_TEXT[state]} pulse={state === 'loading'} />
}

function StepperSeparator() {
  return <li aria-hidden="true" data-slot="stepper-separator" className="w-[18px] border-t border-rule-2" />
}

export { Stepper, StepperItem, useStepItem, type StepperItemProps, type StepperProps }
