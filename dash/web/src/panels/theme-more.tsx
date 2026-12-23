// The other ways a theme comes in: an assistant writes one from a description, and the files in the themes folder.
import { useEffect, useState } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { useKept } from '@/lib/kept'
import type { ThemeDef } from '@/theme/palettes'
import { themePrompt, themeText } from '@/theme/schema'

// MakeWithAI: the person describes the look, copies a prompt that carries the theme schema to any
// assistant, and pastes the answer back; the app checks it and shows it. An agent with the forge theme
// skill can instead write the file into the themes folder (`forge dash theme add`).
export function MakeWithAI({ onAdd, onClose }: { onAdd: (data: unknown) => string | null; onClose: () => void }) {
  const [description, setDescription] = useKept('theme.ask:look', '')
  const [answer, setAnswer] = useKept('theme.ask:answer', '')
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null) // the prompt, to copy by hand when nothing could
  const copy = async () => {
    const prompt = themePrompt(description)
    try {
      await copyText(prompt)
      setCopied(true)
      setShown(null)
    } catch {
      setShown(prompt)
    }
  }
  const use = () => {
    let wrong: string | null
    try {
      wrong = onAdd(themeText(answer))
    } catch (error) {
      wrong = error instanceof Error ? error.message : String(error)
    }
    setProblem(wrong)
    if (wrong) return
    setDescription('')
    setAnswer('')
    onClose()
  }
  return (
    <section aria-label="Make a theme with AI" className="flex flex-col gap-3 border-t border-rule pt-3">
      <label className="flex flex-col gap-1">
        <span className="text-row text-ink-strong">1. Describe the look</span>
        <Textarea
          autoFocus
          value={description}
          onChange={(e) => {
            setDescription(e.target.value)
            setCopied(false)
          }}
          rows={2}
          placeholder="Cold Nordic blues, rounder corners, compact rows, bold titles, details in the body face…"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-row text-ink-strong">2. Ask an assistant</span>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy the prompt'}
        </Button>
        <span className="text-[12px] text-muted-foreground">
          Paste it into any AI chat. In a terminal, an agent can run <code className="font-mono">forge dash theme schema</code> and{' '}
          <code className="font-mono">forge dash theme add</code> itself (the forge-theme skill does).
        </span>
      </div>
      {shown !== null && (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-warn-ink">This window could not reach the clipboard. Here is the prompt: select it and copy it yourself.</span>
          <Textarea readOnly value={shown} rows={4} onFocus={(e) => e.currentTarget.select()} className="font-mono text-[12px]" aria-label="The prompt" />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-row text-ink-strong">3. Paste its answer</span>
        <Textarea
          value={answer}
          onChange={(e) => {
            setAnswer(e.target.value)
            setProblem(null)
          }}
          aria-invalid={!!problem || undefined}
          rows={4}
          placeholder='{ "forge_dash_theme": 2, "name": … }'
          className="font-mono text-[12px]"
        />
      </label>
      {problem && (
        <p role="alert" className="m-0 text-[12px] text-alert-ink">
          {problem}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!answer.trim()} onClick={use}>
          Add the theme
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  )
}

interface FolderFile {
  name: string
  text?: string
  modified: number
  problems?: string[]
}

// FolderThemes lists the theme files in the themes folder beside the settings (`forge dash theme add`
// copies one there), each to add, update, or with what is wrong with it.
export function FolderThemes({ custom, onAdd }: { custom: ThemeDef[]; onAdd: (data: unknown, source: string) => void }) {
  const [listing, setListing] = useState<{ dir: string; files: FolderFile[] } | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    api
      .get<{ dir: string; files: FolderFile[] }>('/app/themes/files')
      .then((answer) => live && setListing(answer))
      .catch(() => live && setListing(null))
    return () => {
      live = false
    }
  }, [version])
  if (!listing || listing.files.length === 0) return null
  return (
    <section aria-label="The themes folder" className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="text-row text-ink-strong">In the themes folder</span>
        <span className="min-w-0 truncate mono-meta text-muted-foreground" title={listing.dir}>
          {listing.dir}
        </span>
        <Tip label="Read the folder again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the themes folder again" onClick={() => setVersion((n) => n + 1)}>
            <Icon name="refresh" size={12} />
          </Button>
        </Tip>
      </div>
      <ul className="m-0 list-none p-0">
        {listing.files.map((file) => {
          const added = custom.some((t) => t.source === file.name)
          return (
            <li key={file.name} className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{file.name}</span>
              {file.text ? (
                <Button variant="outline" size="sm" onClick={() => onAdd(themeText(file.text!), file.name)}>
                  {added ? 'Update' : 'Add'}
                </Button>
              ) : (
                <span className="min-w-0 truncate text-[12px] text-alert-ink" title={file.problems?.join('\n')}>
                  {file.problems?.[0] ?? 'not a theme'}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
