// The gallery of parts (development builds only, at #/gallery): every state of every part, in the dark
// and the light theme side by side, to check them against the component library.
import { useState, type ReactNode } from 'react'
import { Banner } from '@/components/banner'
import { CommandLine } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { LAMP_STATES, LAMP_WORDS } from '@/components/forge/states'
import { ModelPlate, Plate } from '@/components/forge/plate'
import { Glass, Readout, ReadoutValue } from '@/components/forge/readout'
import { Severity } from '@/components/forge/severity'
import { Strip } from '@/components/forge/strip'
import { ICON_NAMES } from '@/components/icon-paths'
import { Icon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemActions, ItemGroup, ItemMedia, ItemTitle, ItemDescription } from '@/components/ui/item'
import { Kbd } from '@/components/ui/kbd'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Stepper, StepperItem } from '@/components/ui/stepper'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { GalleryGrid } from './GalleryGrid'
import { ShellPreview } from './ShellPreview'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-rule pb-5">
      <h2 className="m-0 label-small text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-3">{children}</div>
}

function Parts({ theme }: { theme: 'dark' | 'light' }) {
  const [view, setView] = useState('execution')
  const [policy, setPolicy] = useState('wait')
  const id = (name: string) => `${theme}-${name}`
  return (
    <div data-theme={theme} className="flex min-w-0 flex-1 flex-col gap-5 bg-desk p-6 text-ink-2">
      <div className="flex items-center gap-3">
        <Plate size="brand">Forge</Plate>
        <span className="text-panel text-ink-strong">Parts, {theme}</span>
      </div>

      <Section title="Lamp">
        <Row>
          {LAMP_STATES.map((state) => (
            <span key={state} className="inline-flex items-center gap-2">
              <Lamp state={state} decorative />
              {LAMP_WORDS[state]}
            </span>
          ))}
        </Row>
      </Section>

      <Section title="Strip">
        <Row>
          <Strip tasks={['green', 'green', 'green', 'green', 'green', 'amber', 'amber', 'off']} />
          <Strip tasks={['green', 'green', 'amber', 'hollow-red']} />
          <Strip tasks={['off', 'off', 'off', 'off', 'off', 'off']} />
        </Row>
      </Section>

      <Section title="Readout and glass">
        <Row>
          <Readout>
            <ReadoutValue value={6} unit="tasks" />
            <ReadoutValue value={3} unit="waves" />
            <ReadoutValue value={0} unit="dispatched" />
          </Readout>
          <Readout>
            <ReadoutValue value={5}>
              <Lamp state="green" decorative />
            </ReadoutValue>
            <ReadoutValue value={2}>
              <Lamp state="amber" decorative />
            </ReadoutValue>
            <ReadoutValue value={1}>
              <Lamp state="off" decorative />
            </ReadoutValue>
            <ReadoutValue value="54m45s" unit="wall" />
          </Readout>
          <Glass>1h31m</Glass>
        </Row>
      </Section>

      <Section title="Plate, model plate, severity, Kbd">
        <Row>
          <Plate>Needs you</Plate>
          <Plate>Run map</Plate>
          <Plate>tests · dwarf</Plate>
          <ModelPlate model="Sonnet" effort="high" />
          <ModelPlate model="Sol" effort="xhigh" />
          <ModelPlate model="Luna" />
          {([0, 1, 2, 3] as const).map((p) => (
            <Severity key={p} p={p} />
          ))}
          <Kbd>Ctrl K</Kbd>
        </Row>
      </Section>

      <Section title="Button">
        <Row>
          <Button size="lg">
            Approve and run
            <Icon name="arrow" size={14} />
          </Button>
          <Button>Send</Button>
          <Button variant="outline">Retry</Button>
          <Button variant="outline">Edit plan</Button>
          <Button variant="outline" size="sm">
            Update
          </Button>
          <Button variant="destructive">Delete run</Button>
          <Button variant="outline" disabled>
            Pin model
          </Button>
          <span className="mono-meta text-muted-foreground">no live scheduler</span>
          <Button variant="ghost" size="icon-sm" aria-label="New terminal">
            <Icon name="plus" size={14} />
          </Button>
          <Button variant="link">Marketplace</Button>
        </Row>
        <Row>
          <span className="mono-meta text-muted-foreground">on, and off for now</span>
          <Button variant="outline" size="sm" aria-pressed="true">
            Play
          </Button>
          <Button variant="outline" size="sm" aria-pressed="false">
            Play
          </Button>
          <Button variant="outline" size="sm" disabled>
            Play
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Find, on" aria-pressed="true">
            <Icon name="search" size={14} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Find" aria-pressed="false">
            <Icon name="search" size={14} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Find, off for now" disabled>
            <Icon name="search" size={14} />
          </Button>
        </Row>
        <Row>
          <span className="flex items-center gap-2 rounded-small bg-glass px-2 py-1.5">
            <span className="mono-meta text-glass-dim">on glass</span>
            <Button variant="glass" size="sm">
              Close
            </Button>
            <Button variant="glass" size="icon-sm" aria-label="Hide bash">
              <Icon name="minus" size={13} />
            </Button>
          </span>
        </Row>
      </Section>

      <Section title="Toggle group and toggle">
        <Row>
          <ToggleGroup aria-label="View" value={[view]} onValueChange={(v) => v[0] && setView(v[0])}>
            <ToggleGroupItem value="plan">Plan</ToggleGroupItem>
            <ToggleGroupItem value="execution">Execution</ToggleGroupItem>
            <ToggleGroupItem value="files">Files</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup aria-label="When a task fails" value={[policy]} onValueChange={(v) => v[0] && setPolicy(v[0])}>
            <ToggleGroupItem value="wait">
              {policy === 'wait' && <Lamp state="route" decorative />}
              Wait for me
            </ToggleGroupItem>
            <ToggleGroupItem value="split">Split</ToggleGroupItem>
            <ToggleGroupItem value="accept">Accept</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup aria-label="Notifications" size="sm" defaultValue={['on']}>
            <ToggleGroupItem value="on">On</ToggleGroupItem>
            <ToggleGroupItem value="off">Off</ToggleGroupItem>
          </ToggleGroup>
          <Toggle size="icon" aria-label="Show the left dock" defaultPressed>
            <Icon name="dock-l" size={15} />
          </Toggle>
        </Row>
      </Section>

      <Section title="Field">
        <FieldGroup>
          <Field className="flex-[1_1_280px]">
            <FieldLabel htmlFor={id('goal')}>Goal</FieldLabel>
            <Input id={id('goal')} size="lg" defaultValue="Add CSV export to the payouts report, with tests" />
          </Field>
          <Field>
            <FieldLabel htmlFor={id('repo')}>In</FieldLabel>
            <NativeSelect id={id('repo')} className="font-mono">
              <NativeSelectOption>payments-api</NativeSelectOption>
              <NativeSelectOption>catalog-service</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={id('answer')}>Answer</FieldLabel>
            <Input id={id('answer')} placeholder="Answer" />
          </Field>
          <Field>
            <FieldLabel htmlFor={id('pin')}>Pin</FieldLabel>
            <Input id={id('pin')} className="font-mono" defaultValue="astra:ultra!" aria-invalid="true" />
            <FieldError>No effort called ultra!</FieldError>
          </Field>
        </FieldGroup>
        <Field>
          <FieldLabel htmlFor={id('steer')}>Steer</FieldLabel>
          <Textarea id={id('steer')} rows={2} placeholder="Tell this dwarf something" />
        </Field>
      </Section>

      <Section title="Badge">
        <Row>
          <Badge>middleware</Badge>
          <Badge variant="label">skill</Badge>
          <Badge variant="warn">0.165.0 ready</Badge>
          <Badge variant="toggle" render={<button type="button" aria-pressed="true" />}>
            <Lamp state="route" decorative />
            Diff
          </Badge>
          <Badge variant="toggle" render={<button type="button" aria-pressed="false" />}>
            <Lamp state="off" decorative />
            Models
          </Badge>
        </Row>
      </Section>

      <Section title="Item">
        <ItemGroup className="max-w-[420px] rounded-panel border border-rule bg-module">
          <Item render={<a href="#/gallery" aria-current="true" />} role="listitem">
            <ItemMedia>
              <Lamp state="green" label="found" />
            </ItemMedia>
            <ItemTitle className="flex-1">codex</ItemTitle>
            <ItemDescription>0.164.0</ItemDescription>
            <ItemActions>
              <Button variant="outline" size="sm">
                Update
              </Button>
            </ItemActions>
          </Item>
          <Item render={<a href="#/gallery" />} role="listitem">
            <ItemMedia>
              <Lamp state="green" label="found" />
            </ItemMedia>
            <ItemTitle className="flex-1">claude</ItemTitle>
            <ItemDescription>2.1.312</ItemDescription>
          </Item>
          <Item role="listitem">
            <ItemMedia>
              <Lamp state="off" label="not installed" />
            </ItemMedia>
            <ItemTitle className="flex-1 text-ink-2">antigravity</ItemTitle>
            <ItemActions>
              <Button variant="outline" size="sm">
                Install
              </Button>
            </ItemActions>
          </Item>
        </ItemGroup>
      </Section>

      <Section title="Table">
        <div className="rounded-panel border border-rule bg-module">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Task</TableHead>
                <TableHead scope="col">Wave</TableHead>
                <TableHead scope="col">Dwarf</TableHead>
                <TableHead scope="col">QA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(
                [
                  ['cursor-model', 1, ['Sonnet', 'high'], ['Sol', 'high']],
                  ['query-builder', 1, ['Sol', 'xhigh'], ['Opus', 'high']],
                  ['docs', 3, ['Haiku', 'medium'], ['Luna', 'medium']],
                ] as const
              ).map(([task, wave, dwarf, qa], i) => (
                <TableRow key={task} aria-selected={i === 1}>
                  <TableHead scope="row" className="mono-value text-ink-strong">
                    {task}
                  </TableHead>
                  <TableCell className="font-mono">{wave}</TableCell>
                  <TableCell>
                    <ModelPlate model={dwarf[0]} effort={dwarf[1]} />
                  </TableCell>
                  <TableCell>
                    <ModelPlate model={qa[0]} effort={qa[1]} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section title="Data grid, 5,000 rows">
        <GalleryGrid theme={theme} />
      </Section>

      <Section title="Stepper">
        <Stepper value={3} aria-label="New run">
          <StepperItem step={1}>Goal</StepperItem>
          <StepperItem step={2}>Plan</StepperItem>
          <StepperItem step={3}>Approve</StepperItem>
          <StepperItem step={4}>Run</StepperItem>
          <StepperItem step={5}>Integrate</StepperItem>
        </Stepper>
      </Section>

      <Section title="Dropdown menu and toast">
        <Row>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Layouts</DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Built in</DropdownMenuLabel>
                <DropdownMenuItem>
                  <Lamp state="off" decorative />
                  Home
                  <DropdownMenuShortcut>Alt Shift 1</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <Lamp state="route" decorative />
                  <b className="font-semibold">Run</b>
                  <DropdownMenuShortcut>Alt Shift 2</DropdownMenuShortcut>
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Delete this layout</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            onClick={() => toast.add({ title: 'Remove the legacy XML exporter finished', data: { lamp: 'green' } })}
          >
            Show a notice
          </Button>
          <Button variant="outline" onClick={() => toast.add({ title: 'retry-backoff failed review', data: { lamp: 'red' } })}>
            Show a failure
          </Button>
        </Row>
      </Section>

      <Section title="Empty">
        <div className="rounded-panel border border-rule bg-module">
          <Empty>
            <EmptyIcon name="pulse" />
            <EmptyTitle>No runs yet</EmptyTitle>
            <EmptyDescription>Start one here, or with /forge in any agent CLI.</EmptyDescription>
            <EmptyContent>
              <Button>New run</Button>
            </EmptyContent>
          </Empty>
        </div>
      </Section>

      <Section title="Banner and command">
        <div className="flex flex-col gap-1.5">
          <Banner lamp={<Lamp state="off" decorative />} title="Read only." action={<Button size="sm">Settings</Button>}>
            The app shows each command to copy and runs nothing.
          </Banner>
          <Banner lamp={<Lamp state="hollow-amber" decorative />} title="In use by 2 sessions." tone="warn">
            The codex update waits for them.
          </Banner>
          <Banner lamp={<Lamp state="red" decorative />} title="forge's data server stopped.">
            <span className="text-ink-2">The data server exited (exit status 1).</span> Trying again in 4 s.
          </Banner>
          <CommandLine command="forge dash stop && forge dash open" />
        </div>
      </Section>

      <Section title="Shell: the area bar, the sidebar and the page header">
        <ShellPreview />
      </Section>
      <Section title="Icons">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-x-4 gap-y-2.5">
          {ICON_NAMES.map((name) => (
            <span key={name} className="inline-flex items-center gap-2 text-ink-2">
              <Icon name={name} size={18} />
              <span className="mono-meta">{name}</span>
            </span>
          ))}
        </div>
      </Section>
    </div>
  )
}

export default function Gallery() {
  return (
    <div className="flex min-h-full overflow-auto">
      <Parts theme="dark" />
      <Parts theme="light" />
    </div>
  )
}
