// forge configuration (H7, #346, board 20 right): every key `forge config show` prints, for you or for a
// project's repository, with its value and where it comes from. Picking a key opens its edit below the
// table, with the exact command it will run (`forge config set KEY VALUE [--repo DIR]`, or `unset`),
// which goes through the confirm dialog; the table is read again after it, so it shows what forge
// itself now reads. Values from the environment and the registry are shown, never edited. Profiles:
// which one every run uses by default (`forge config profile use NAME`).
import { useMemo, useState } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { CommandLine } from '@/components/command-line'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { useAsk } from '@/lib/ask'
import { rowsOf, useConfig, useConfigProject, type ConfigRow, type ConfigShow, type Edit } from '@/lib/config'
import { useKept } from '@/lib/kept'
import { useProjects, type ProjectRow } from '@/lib/projects'
import { shellWord } from '@/lib/utils'
import { Bar, Say } from './library-parts'

export default function ForgeConfigPanel() {
  const [project, setProject] = useConfigProject()
  const [version, setVersion] = useState(0)
  const [projects] = useProjects()
  const choices = (projects.value?.projects ?? []).filter((p) => p.exists)
  const known = !project || choices.some((p) => p.id === project) || !projects.value
  const asked = known ? project : ''
  const [show, again] = useConfig(asked, version)
  const [picked, setPicked] = useKept<string | null>('config.row', null)
  const rows = useMemo(() => (show.value ? rowsOf(show.value, !!asked) : []), [show.value, asked])
  const table = useDataGrid({ id: 'config', columns: COLUMNS, data: rows, getRowId: (row) => row.id })
  const root = choices.find((p) => p.id === asked)
  const row = rows.find((r) => r.id === picked) ?? null
  const changed = () => {
    setVersion((n) => n + 1)
    again()
  }

  return (
    <div data-slot="forge-config" className="flex h-full min-h-0 flex-col">
      <Bar>
        <label className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="label-small text-muted-foreground">Repository</span>
          <NativeSelect size="sm" value={asked} onChange={(e) => setProject(e.target.value)} className="min-w-0 flex-1">
            <NativeSelectOption value="">none: your settings only</NativeSelectOption>
            {choices.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Tip label="Read the configuration again (forge config show)">
          <Button variant="ghost" size="icon-sm" aria-label="Read the configuration again" onClick={changed}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      {!show.value ? (
        show.error ? (
          <Say alert>Could not read forge's configuration: {show.error}</Say>
        ) : (
          <Say busy>Reading forge's configuration…</Say>
        )
      ) : (
        <>
          <div className="min-h-[160px] flex-1">
            <DataGrid
              table={table}
              label="forge configuration"
              selected={picked}
              onSelect={setPicked}
              empty={<Say>forge printed no configuration.</Say>}
              rowHeight={32}
            />
          </div>
          {row && <Editor key={`${asked}:${row.id}`} row={row} project={root} onChanged={changed} />}
          <Profiles show={show.value} onChanged={changed} />
        </>
      )}
    </div>
  )
}

const COLUMNS: GridColumn<ConfigRow>[] = [
  {
    id: 'key',
    header: 'Key',
    accessorFn: (row) => row.key,
    size: 190,
    enableHiding: false,
    cell: ({ row }) => <span className="block truncate font-mono text-[12px] text-ink-strong" title={row.original.key}>{row.original.key}</span>,
  },
  {
    id: 'value',
    header: 'Value',
    accessorFn: (row) => row.value,
    size: 170,
    cell: ({ row }) => (
      <span className="block truncate font-mono text-[12px] text-ink" title={row.original.value}>
        {row.original.value.split('\n')[0]}
      </span>
    ),
  },
  {
    id: 'from',
    header: 'From',
    accessorFn: (row) => row.from,
    size: 110,
    cell: ({ row }) => (
      <span className="truncate mono-meta text-muted-foreground" title={row.original.note ?? row.original.from}>
        {row.original.from}
      </span>
    ),
  },
]

const NOTHING: Record<string, string> = {}

// Editor is the picked key's edit: its value, the command it will run, and Set or Unset.
function Editor({ row, project, onChanged }: { row: ConfigRow; project: ProjectRow | undefined; onChanged: () => void }) {
  const ask = useAsk()
  const [which, setWhich] = useState(0)
  const edit: Edit | undefined = row.edits[which]
  const [values, setValues] = useKept<Record<string, string>>(`config:${project?.id ?? ''}:${row.id}`, NOTHING)
  if (!edit)
    return (
      <section aria-label="Edit" className="flex-none border-t border-rule px-3 py-2.5">
        <span className="mono-meta text-muted-foreground">{row.note ?? 'Read only here.'}</span>
      </section>
    )
  const value = values[edit.key] ?? edit.current
  const repoKey = edit.key.startsWith('repo.')
  const onRepo = repoKey && project ? ` --repo ${shellWord(project.root)}` : ''
  const line = `forge config set ${edit.key} ${shellWord(value)}${onRepo}`
  const blank = !value.trim()
  const same = value === edit.current
  const set = () =>
    ask({
      title: `Set ${edit.key}?`,
      text: repoKey
        ? `Writes .forge/${edit.key.slice(5)} in ${project?.name ?? 'the repository'}: every run there reads it.`
        : 'Writes your forge settings: every run reads them.',
      action: 'Set',
      request: { kind: 'config.set', key: edit.key, value, ...(repoKey && project ? { project: project.id } : {}) },
      onDone: () => {
        setValues(NOTHING)
        onChanged()
      },
    })
  const unset = () =>
    ask({
      title: `Unset ${edit.key}?`,
      text: repoKey ? `Removes .forge/${edit.key.slice(5)} from ${project?.name ?? 'the repository'}.` : 'forge goes back to its default.',
      action: 'Unset',
      destructive: repoKey,
      request: { kind: 'config.unset', key: edit.key, ...(repoKey && project ? { project: project.id } : {}) },
      onDone: () => {
        setValues(NOTHING)
        onChanged()
      },
    })
  const change = (next: string) => setValues((all) => ({ ...all, [edit.key]: next }))
  return (
    <section aria-label="Edit" className="flex flex-none flex-col gap-2 border-t border-rule px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[12px] text-ink-strong">{row.key}</span>
        {row.edits.length > 1 && (
          <NativeSelect size="sm" aria-label="Which" value={String(which)} onChange={(e) => setWhich(Number(e.target.value))}>
            {row.edits.map((e, i) => (
              <NativeSelectOption key={e.key} value={String(i)}>
                {e.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
      </div>
      {edit.options ? (
        <NativeSelect size="sm" aria-label={edit.label} value={value} onChange={(e) => change(e.target.value)}>
          {edit.options.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {option}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : edit.multiline ? (
        <Textarea aria-label={edit.label} value={value} rows={2} onChange={(e) => change(e.target.value)} className="font-mono text-[12px]" />
      ) : (
        <Input size="sm" aria-label={edit.label} value={value} onChange={(e) => change(e.target.value)} className="font-mono" />
      )}
      {edit.hint && <span className="mono-meta text-muted-foreground">{edit.hint}</span>}
      <span className="label-small text-muted-foreground">An edit will run</span>
      <CommandLine command={blank && edit.unset ? `forge config unset ${edit.key}${onRepo}` : line} />
      <div className="flex gap-1.5">
        <Button disabled={blank || same} onClick={set}>
          Set
        </Button>
        {edit.unset && (
          <Button variant="outline" onClick={unset}>
            Unset
          </Button>
        )}
      </div>
    </section>
  )
}

// Profiles: the named profiles forge knows, and which one every run uses when it names none.
function Profiles({ show, onChanged }: { show: ConfigShow; onChanged: () => void }) {
  const ask = useAsk()
  const list = show.profiles?.profiles ?? []
  if (!list.length) return null
  const current = show.profiles?.default?.name ?? null
  return (
    <section aria-labelledby="config-profiles" className="flex-none border-t border-rule px-3 py-2">
      <h3 id="config-profiles" className="m-0 mb-1 label-small text-muted-foreground">
        Profiles{current ? '' : ' · none is the default'}
      </h3>
      <ul className="m-0 list-none p-0">
        {list.map((p) => (
          <li key={`${p.level}:${p.name}`} className="flex min-h-7 items-center gap-2">
            <span className="font-mono text-[12px] text-ink-strong">{p.name}</span>
            <span className="flex-1 mono-meta text-muted-foreground">
              {p.level}
              {p.shadowed?.length ? ` · hides ${p.shadowed.join(', ')}` : ''}
            </span>
            {p.default || p.name === current ? (
              <span className="mono-meta text-ink-2">the default</span>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Make default: ${p.name}`}
                onClick={() =>
                  ask({
                    title: `Use ${p.name} by default?`,
                    text: 'Every run that names no profile takes its models and policies.',
                    action: 'Use',
                    request: { kind: 'profile.use', name: p.name },
                    onDone: onChanged,
                  })
                }
              >
                Make default
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
