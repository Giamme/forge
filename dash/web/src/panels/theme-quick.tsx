// The quick part of the theme editor: a look from a few choices, each shown on the whole app as it is made. The colours
// are worked out (theme/quick.ts), so the text stays readable whatever is picked; what was set by hand in the other
// parts stays as it was set.
import { type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { radioKeys } from '@/lib/radio-keys'
import { cn } from '@/lib/utils'
import { hexOf } from '@/theme/colour'
import type { Draft } from '@/theme/draft'
import { colours, type Mode, type ThemeDef } from '@/theme/palettes'
import {
  ACCENTS,
  CORNERS_MAX,
  cornersOf,
  hueOf,
  roomOf,
  ROOMS,
  surprise,
  TINT_MAX,
  TINTS,
  withCorners,
  withQuick,
  withRoom,
  withWords,
  WORDS,
  wordsOf,
  type Quick,
  type Room,
} from '@/theme/quick'

const TINT_FIRST = 0.022 // how strong a tint is when its hue is picked

export function ThemeQuick({ draft, mode, onChange }: { draft: Draft; mode: Mode; onChange: (next: { theme?: ThemeDef; quick?: Quick }, what: string) => void }) {
  const { theme, from, quick } = draft
  const pick = (next: Quick, what: string) => onChange({ theme: withQuick(theme, from, quick, next), quick: next }, what)
  const start = colours(from, mode)
  const now = colours(theme, mode)
  const accent = quick.accent
  const known = accent && ACCENTS.some(({ hue }) => hue.h === accent.h && hue.c === accent.c)
  const tint = quick.tint
  const ground = quick.ground ?? 0
  const corners = cornersOf(theme)
  const swatch = (h: number, c: number) => hexOf({ l: mode === 'dark' ? 0.8 : 0.5, c, h })
  const tinted = (h: number) => hexOf({ l: mode === 'dark' ? 0.42 : 0.8, c: 0.07, h })

  return (
    <div className="flex flex-col gap-1">
      <Row id="quick-accent" label="Accent" about="The primary key and what has the focus.">
        <div role="radiogroup" aria-labelledby="quick-accent" onKeyDown={radioKeys} className="flex flex-wrap items-center gap-1.5">
          <Swatch name="As it is" colour={start.route} on={!accent} stop={!known} onPick={() => pick({ ...quick, accent: undefined }, 'accent')} />
          {ACCENTS.map(({ name, hue }) => (
            <Swatch key={name} name={name} colour={swatch(hue.h, hue.c)} on={accent?.h === hue.h && accent.c === hue.c} onPick={() => pick({ ...quick, accent: hue }, 'accent')} />
          ))}
        </div>
        <OwnColour
          colour={now.route}
          on={!!accent && !known}
          onPick={(colour) => {
            const hue = hueOf(colour)
            if (hue) pick({ ...quick, accent: hue }, 'accent')
          }}
        />
      </Row>
      <Row id="quick-tint" label="Tint" about="A colour over every surface.">
        <div role="radiogroup" aria-labelledby="quick-tint" onKeyDown={radioKeys} className="flex flex-wrap items-center gap-1.5">
          <Swatch name="As it is" colour={start['rule-2']} on={!tint} stop={!tint || !(tint.c === 0 || TINTS.some(({ h }) => h === tint.h))} onPick={() => pick({ ...quick, tint: undefined }, 'tint')} />
          <Swatch name="Grey" colour={hexOf({ l: mode === 'dark' ? 0.42 : 0.8, c: 0, h: 0 })} on={tint?.c === 0} onPick={() => pick({ ...quick, tint: { h: 0, c: 0 } }, 'tint')} />
          {TINTS.map(({ name, h }) => (
            <Swatch key={name} name={name} colour={tinted(h)} on={!!tint?.c && tint.h === h} onPick={() => pick({ ...quick, tint: { h, c: tint?.c || TINT_FIRST } }, 'tint')} />
          ))}
        </div>
        <Slider
          className="w-36"
          aria-label="How strong the tint is"
          aria-valuetext={tint ? `${Math.round((tint.c / TINT_MAX) * 100)} percent` : 'As it is'}
          disabled={!tint?.c}
          min={4}
          max={100}
          value={Math.round(((tint?.c ?? 0) / TINT_MAX) * 100)}
          onValueChange={(value) => tint && pick({ ...quick, tint: { ...tint, c: (Number(value) / 100) * TINT_MAX } }, 'strength')}
        />
      </Row>
      <Row id="quick-ground" label="Ground">
        <Ends from="Darker" to="Lighter">
          <Slider
            className="w-44"
            aria-label="How light the ground is"
            aria-valuetext={ground === 0 ? 'As it is' : ground < 0 ? `${-ground * 100} percent darker` : `${ground * 100} percent lighter`}
            min={-10}
            max={10}
            value={Math.round(ground * 10)}
            onValueChange={(value) => pick({ ...quick, ground: Number(value) / 10 || undefined }, 'ground')}
          />
        </Ends>
      </Row>
      <Row id="quick-corners" label="Corners">
        <Ends from="Square" to="Round">
          <Slider
            className="w-44"
            aria-label="How round the corners are"
            aria-valuetext={`${corners} pixels`}
            min={0}
            max={CORNERS_MAX}
            value={Math.min(CORNERS_MAX, Math.round(corners))}
            onValueChange={(value) => onChange({ theme: withCorners(theme, from, Number(value)) }, 'corners')}
          />
        </Ends>
      </Row>
      <Row id="quick-room" label="Rows">
        <ToggleGroup size="sm" aria-labelledby="quick-room" value={[roomOf(theme, from) ?? '']} onValueChange={(v) => v[0] && onChange({ theme: withRoom(theme, from, v[0] as Room) }, 'room')}>
          {ROOMS.map((room) => (
            <ToggleGroupItem key={room.id} value={room.id}>
              {room.title}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
      <Row id="quick-words" label="Words">
        <ToggleGroup size="sm" aria-labelledby="quick-words" value={[wordsOf(theme, from) ?? '']} onValueChange={(v) => v[0] && onChange({ theme: withWords(theme, from, v[0]) }, 'words')}>
          {WORDS.map((words) => (
            <ToggleGroupItem key={words.id} value={words.id} style={words.face ? { fontFamily: words.face } : undefined}>
              {words.title}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
      <div className="flex items-center gap-2 pt-1.5">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const look = surprise()
            onChange({ theme: withCorners(withQuick(theme, from, quick, look.quick), from, look.corners), quick: look.quick }, `surprise ${Date.now()}`)
          }}
        >
          <Icon name="sparkle" size={13} />
          Surprise me
        </Button>
        <span className="text-[12px] text-muted-foreground">Whatever you pick, the text stays readable.</span>
      </div>
    </div>
  )
}

function Row({ id, label, about, children }: { id: string; label: string; about?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1.5 py-1">
      <span className="flex w-28 flex-none flex-col">
        <span id={id} className="text-[13px] text-ink-strong">
          {label}
        </span>
        {about && <span className="sr-only">{about}</span>}
      </span>
      {children}
    </div>
  )
}

function Ends({ from, to, children }: { from: string; to: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5 text-[12px] text-muted-foreground">
      {from}
      {children}
      {to}
    </span>
  )
}

const SWATCH = 'relative size-6 flex-none cursor-pointer rounded-full border border-rule-2 outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-offset-2 focus-visible:ring-offset-module'
const ON = 'shadow-[0_0_0_2px_var(--fd-module),0_0_0_3px_var(--fd-ink-strong)]'

// Swatch is one colour of a group. stop is the one Tab stops at when none is picked.
function Swatch({ name, colour, on, stop = on, onPick }: { name: string; colour: string; on: boolean; stop?: boolean; onPick: () => void }) {
  return <button type="button" role="radio" aria-checked={on} aria-label={name} title={name} tabIndex={stop ? 0 : -1} onClick={onPick} style={{ background: colour }} className={cn(SWATCH, on && ON)} />
}

// OwnColour is an accent of the person's own: the hue counts, the lightness is what each mode needs.
function OwnColour({ colour, on, onPick }: { colour: string; on: boolean; onPick: (colour: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(colour) ? colour : undefined
  return (
    <label className={cn('flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-2 hover:text-ink-strong', on && 'text-ink-strong')}>
      <span className={cn(SWATCH, 'flex items-center justify-center overflow-hidden has-focus-visible:ring-2 has-focus-visible:ring-route', on && ON)} style={on ? { background: colour } : undefined}>
        {!on && <Icon name="plus" size={12} />}
        <input type="color" aria-label="An accent of your own" value={hex} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </span>
      Your own
    </label>
  )
}
