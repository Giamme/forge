// The shadcn parts in the Forge look (D2): their variants, and what each says to a screen reader.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlertDialog, AlertDialogBody, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogTitle } from './alert-dialog'
import { Badge } from './badge'
import { Button, buttonVariants } from './button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyTitle } from './empty'
import { Field, FieldDescription, FieldError, FieldLabel } from './field'
import { fieldVariants, Input } from './input'
import { Item, ItemGroup, ItemTitle } from './item'
import { NativeSelect, NativeSelectOption } from './native-select'
import { Slider } from './slider'
import { Stepper, StepperItem } from './stepper'
import { Switch } from './switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table'
import { Toaster, toast } from './toast'
import { toggleVariants } from './toggle'
import { ToggleGroup, ToggleGroupItem } from './toggle-group'

// Keys, fields and banks of choices stand side by side in a bar. With a height of its own written into one of them, the
// bar stands in no line, or stops to as soon as a theme changes its key sizes.
describe('What stands in a bar', () => {
  it('has its height from the theme, whatever its size', () => {
    const classes = [
      ...(['default', 'sm', 'lg', 'icon', 'icon-sm'] as const).map((size) => buttonVariants({ size })),
      ...(['default', 'sm', 'lg'] as const).map((size) => fieldVariants({ size })),
      ...(['default', 'sm', 'icon'] as const).map((size) => toggleVariants({ size })),
    ]
    for (const one of classes) {
      expect(one).toMatch(/(^|\s)(h|size)-(key|\[calc\(var\(--spacing-key)/)
      expect(one).not.toMatch(/(^|\s)(h|min-h|size)-(\d|\[\d)/)
    }
  })
})

describe('Slider', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows its thumb as soon as it has room, also when the page that it began in had none', () => {
    let width = 0
    const heard = new Map<Element, () => void>()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(readonly tell: () => void) {}
        observe = (el: Element) => heard.set(el, this.tell)
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, 12))
    render(<Slider value={50} aria-label="Speed" />)
    const input = screen.getByLabelText('Speed')
    expect(input).not.toBeVisible()
    width = 200
    act(() => heard.get(input.closest('[data-base-ui-slider-control]')!)?.())
    expect(input).toBeVisible()
  })
})

describe('Button', () => {
  it('has the primary key by default and says its variant and size', () => {
    render(<Button>New run</Button>)
    const button = screen.getByRole('button', { name: 'New run' })
    expect(button).toHaveAttribute('data-variant', 'default')
    expect(button).toHaveAttribute('data-size', 'default')
    expect(button).toHaveClass('bg-(--fd-primary-fill)', 'text-(--fd-primary-text)', 'label-key') // the theme's emphasis: Primary key
  })

  it('draws each variant from Forge tokens', () => {
    render(
      <>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Stop</Button>
        <Button variant="link">Marketplace</Button>
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Outline' })).toHaveClass('bg-key', 'border-rule-2')
    expect(screen.getByRole('button', { name: 'Ghost' })).toHaveClass('bg-transparent', 'text-ink-2')
    expect(screen.getByRole('button', { name: 'Stop' })).toHaveClass('border-lamp-red', 'text-alert-ink')
    expect(screen.getByRole('button', { name: 'Marketplace' })).toHaveClass('text-ink-2')
    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass('h-key-small')
    expect(screen.getByRole('button', { name: 'Large' })).toHaveClass('h-key-large')
  })

  it('stands in a tile with a ring while it is on, and is dim while it is off', () => {
    render(
      <>
        <Button variant="ghost" aria-pressed="true">
          Find
        </Button>
        <Button variant="outline" aria-pressed="true">
          Play
        </Button>
        <Button variant="ghost" disabled>
          Undo
        </Button>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Find', pressed: true })).toHaveClass('aria-pressed:tile-on-edge')
    expect(screen.getByRole('button', { name: 'Play', pressed: true })).toHaveClass('aria-pressed:border-ink-2', 'aria-pressed:shadow-none')
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveClass('disabled:opacity-45')
  })

  it('does nothing when disabled', async () => {
    const click = vi.fn()
    render(
      <Button disabled onClick={click}>
        Plan it
      </Button>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Plan it' }))
    expect(click).not.toHaveBeenCalled()
  })
})

describe('ToggleGroup', () => {
  it('presses one item at a time', async () => {
    const change = vi.fn()
    render(
      <ToggleGroup defaultValue={['active']} onValueChange={change} aria-label="Show">
        <ToggleGroupItem value="active">Active</ToggleGroupItem>
        <ToggleGroupItem value="all">All</ToggleGroupItem>
      </ToggleGroup>,
    )
    const active = screen.getByRole('button', { name: 'Active' })
    const all = screen.getByRole('button', { name: 'All' })
    expect(active).toHaveAttribute('aria-pressed', 'true')
    expect(all).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(all)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(active).toHaveAttribute('aria-pressed', 'false')
    expect(change).toHaveBeenLastCalledWith(['all'], expect.anything())
  })
})

describe('Switch', () => {
  it('is on or off, by a press or by Space, and says which', async () => {
    const change = vi.fn()
    render(<Switch aria-label="Tell me" onCheckedChange={change} />)
    const lever = screen.getByRole('switch', { name: 'Tell me' })
    expect(lever).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(lever)
    expect(lever).toHaveAttribute('aria-checked', 'true')
    await userEvent.keyboard(' ')
    expect(lever).toHaveAttribute('aria-checked', 'false')
    expect(change.mock.calls.map(([on]) => on)).toEqual([true, false])
  })

  it('stays as it is while disabled', async () => {
    const change = vi.fn()
    render(<Switch aria-label="Tell me" disabled onCheckedChange={change} />)
    await userEvent.click(screen.getByRole('switch', { name: 'Tell me' }))
    expect(change).not.toHaveBeenCalled()
  })
})

describe('Field', () => {
  it('labels its control and says what is wrong', () => {
    render(
      <Field>
        <FieldLabel htmlFor="goal">Goal</FieldLabel>
        <Input id="goal" aria-invalid="true" aria-describedby="goal-error" />
        <FieldDescription>What forge should do.</FieldDescription>
        <FieldError id="goal-error">Say what the run should do.</FieldError>
      </Field>,
    )
    const input = screen.getByLabelText('Goal')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Say what the run should do.')
    expect(screen.getByRole('alert')).toHaveClass('text-alert-ink')
  })

  it('shows no error when there is none', () => {
    render(<FieldError />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('has a native select in the Forge look', () => {
    render(
      <NativeSelect aria-label="Profile" defaultValue="default">
        <NativeSelectOption value="default">default</NativeSelectOption>
        <NativeSelectOption value="thorough">thorough</NativeSelectOption>
      </NativeSelect>,
    )
    expect(screen.getByRole('combobox', { name: 'Profile' })).toHaveValue('default')
  })
})

describe('Badge', () => {
  it('has a chip, a label, a warning and a toggle', () => {
    render(
      <>
        <Badge>0.164.0</Badge>
        <Badge variant="label">Update</Badge>
        <Badge variant="warn">Needs input</Badge>
        <Badge variant="toggle" render={<button type="button" aria-pressed="true" />}>
          opus
        </Badge>
      </>,
    )
    expect(screen.getByText('0.164.0')).toHaveClass('tabular-nums')
    expect(screen.getByText('Update')).toHaveClass('label-small')
    expect(screen.getByText('Needs input')).toHaveClass('text-warn-ink')
    expect(screen.getByRole('button', { name: 'opus' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('Item', () => {
  it('is a list row, marked when it is the current one', () => {
    render(
      <ItemGroup>
        <Item aria-current="true">
          <ItemTitle>add auth</ItemTitle>
        </Item>
        <Item>
          <ItemTitle>reconcile payouts</ItemTitle>
        </Item>
      </ItemGroup>,
    )
    expect(screen.getByRole('list')).toBeInTheDocument()
    const rows = document.querySelectorAll('[data-slot=item]')
    expect(rows[0]).toHaveAttribute('aria-current', 'true')
    expect(rows[1]).not.toHaveAttribute('aria-current')
  })
})

describe('Table', () => {
  it('has headers and a selected row', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Model</TableHead>
            <TableHead>Runs</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow aria-selected="true">
            <TableCell>opus</TableCell>
            <TableCell>12</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Model', 'Runs'])
    expect(screen.getAllByRole('row')[1]).toHaveAttribute('aria-selected', 'true')
  })
})

describe('Stepper', () => {
  it('marks done, current and later steps, in text too', () => {
    render(
      <Stepper value={2}>
        <StepperItem step={1}>Goal</StepperItem>
        <StepperItem step={2}>Plan</StepperItem>
        <StepperItem step={3}>Run</StepperItem>
      </Stepper>,
    )
    const steps = document.querySelectorAll('[data-slot=stepper-item]')
    expect([...steps].map((s) => s.getAttribute('data-state'))).toEqual(['completed', 'active', 'inactive'])
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('img', { name: 'done' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'current' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'to do' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot=stepper-separator]')).toHaveLength(2)
  })

  it('shows a step at work', () => {
    render(
      <Stepper value={1}>
        <StepperItem step={1} loading>
          Plan
        </StepperItem>
      </Stepper>,
    )
    expect(screen.getByRole('img', { name: 'working' })).toHaveClass('lamp-live')
  })
})

describe('DropdownMenu', () => {
  it('opens, runs an item and closes', async () => {
    const maximise = vi.fn()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost">More</Button>} />
        <DropdownMenuContent>
          <DropdownMenuItem onClick={maximise}>
            Maximise <DropdownMenuShortcut>Alt Shift M</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Maximise/ }))
    expect(maximise).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('has radio items that show the choice', async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost">Theme</Button>} />
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value="light">
            <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Theme' }))
    expect(await screen.findByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'false')
  })
})

describe('AlertDialog', () => {
  const question = (variant: 'default' | 'destructive') => (
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogBody>
          <AlertDialogTitle>Go on?</AlertDialogTitle>
        </AlertDialogBody>
        <AlertDialogFooter>
          <Button variant={variant}>Go on</Button>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  it('gives the keyboard to its main key, but to Cancel where that takes something away', async () => {
    const { unmount } = render(question('default'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Go on' })).toHaveFocus())
    unmount()
    render(question('destructive'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('takes no Enter that is held down since it opened', () => {
    render(question('default'))
    const main = screen.getByRole('button', { name: 'Go on' })
    expect(fireEvent.keyDown(main, { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(main, { key: 'Enter' })).toBe(true)
  })
})

describe('Toast', () => {
  it('shows a message with its lamp and closes', async () => {
    render(<Toaster>{null}</Toaster>)
    act(() => {
      toast.add({ title: 'Run started', description: 'payments-api', data: { lamp: 'amber' } })
    })
    expect(await screen.findByText('Run started')).toBeInTheDocument()
    expect(screen.getByText('payments-api')).toBeInTheDocument()
    // The words say it: a lamp read aloud before them would say "running Run started".
    expect(document.querySelector('[data-slot=toast] [data-slot=lamp]')).toHaveAttribute('data-state', 'amber')
    expect(within(document.querySelector<HTMLElement>('[data-slot=toast]')!).queryByRole('img')).toBeNull()
    // Base UI keeps the close key out of the reading order until the toast has the focus.
    const close = document.querySelector<HTMLButtonElement>('[data-slot=toast-close]')!
    expect(close).toHaveAttribute('aria-label', 'Dismiss')
    await userEvent.click(close)
    await waitFor(() => expect(screen.queryByText('Run started')).toBeNull())
  })

  it('goes once its own key is pressed', async () => {
    const undo = vi.fn()
    render(<Toaster>{null}</Toaster>)
    act(() => {
      toast.add({ title: 'Closed Files', actionProps: { children: 'Undo', onClick: undo } })
    })
    expect(await screen.findByText('Closed Files')).toBeInTheDocument()
    await userEvent.click(document.querySelector('[data-slot=toast-action]')!)
    expect(undo).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText('Closed Files')).toBeNull())
  })
})

describe('Empty', () => {
  it('names the state in one line with one key', () => {
    render(
      <Empty>
        <EmptyTitle>No runs yet</EmptyTitle>
        <EmptyDescription>Start one from the goal field.</EmptyDescription>
        <EmptyContent>
          <Button>New run</Button>
        </EmptyContent>
      </Empty>,
    )
    expect(screen.getByText('No runs yet')).toHaveClass('text-ink-strong')
    expect(screen.getByRole('button', { name: 'New run' })).toBeInTheDocument()
  })
})
