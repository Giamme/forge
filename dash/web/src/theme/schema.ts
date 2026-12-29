// The theme file, described for a person or a model that writes one: every value a theme may set, with
// what it is for, its default (Forge's), its bounds and the pattern it must match, and the pairs of
// colours that must read at 4.5:1. The app's "Make one with AI" prompt carries it, and the forge-dash
// binary embeds the same text (dash/internal/themes/schema.json) for `forge dash theme schema` and
// `forge dash theme check`; schema.test.ts keeps that file current.
import { PAIRS } from './contrast'
import { BUILT_IN, COLOUR_TOKENS, newId, newName, PATTERNS, SHARED_TOKENS, validValue, type ThemeDef } from './palettes'
import tokens from './tokens.json'

export const THEME_FORMAT = 2

export function themeSchema() {
  return {
    format: 'forge_dash_theme',
    version: THEME_FORMAT,
    about:
      "A Forge dashboard theme: a JSON object. `dark` and `light` set colours for each mode, `shared` sets what both modes share (faces, type, sizes, corners, spacing, shadows, emphasis). Leave out any value to keep Forge's default. No value may contain ; { } < > or a backslash, and each bracket and quote in it is closed.",
    file: {
      forge_dash_theme: THEME_FORMAT,
      name: 'A short name, 1 to 60 characters',
      about: 'One sentence on the look (optional)',
      dark: { '<colour token>': '<colour>' },
      light: { '<colour token>': '<colour>' },
      shared: { '<shared token>': '<value>' },
    },
    colours: tokens.color.tokens
      .filter((t) => COLOUR_TOKENS.includes(t.name))
      .map((t) => ({ name: t.name, usage: t.usage, dark: t.value.dark, light: t.value.light })),
    shared: SHARED_TOKENS.map((t) => ({
      name: t.name,
      group: t.group,
      label: t.label,
      kind: t.kind,
      default: t.value,
      ...(t.usage ? { usage: t.usage } : {}),
      ...(t.min !== undefined ? { min: t.min, max: t.max } : {}),
      ...(t.options ? { options: t.options.map((o) => o.value) } : {}),
    })),
    patterns: PATTERNS,
    contrast: { min: 4.5, pairs: PAIRS.map(([text, ground]) => ({ text, ground })) },
  }
}

export function schemaText(): string {
  return JSON.stringify(themeSchema(), null, 1) + '\n'
}

// What came out of a theme file: a theme and the values of it the app does not take, or why there is none.
export type FromFile = { theme: ThemeDef; left: string[]; problem?: undefined } | { theme?: undefined; problem: string }

// themeFromFile reads a theme file (an export, a file from the themes folder, a model's answer) into a theme of the
// user's, with a name and an id none of the others has. A file is not refused for a value the app does not take, a
// colour a newer version has or a mistake of a model's: the theme comes without it, and left says which. called is the
// name of a file that gives itself none.
export function themeFromFile(data: unknown, others: ThemeDef[], source?: string, called = 'Imported theme'): FromFile {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { problem: 'It holds no theme.' }
  const d = data as Record<string, unknown>
  const maps: Record<'dark' | 'light' | 'shared', Record<string, string>> = { dark: {}, light: {}, shared: {} }
  const left: string[] = []
  let good = 0
  for (const key of ['dark', 'light', 'shared'] as const) {
    const value = d[key]
    if (typeof value !== 'object' || value === null) continue
    for (const [token, v] of Object.entries(value)) {
      const known = key === 'shared' ? SHARED_TOKENS.some((t) => t.name === token) : COLOUR_TOKENS.includes(token)
      if (known && typeof v === 'string' && validValue(token, v)) {
        maps[key][token] = v.trim()
        good++
      } else left.push(`${key}.${token}`)
    }
  }
  if (!good) return { problem: left.length ? 'None of its values is one a Forge theme takes.' : 'It is not a Forge theme: it sets no colour, face or shape.' }
  const name = newName((typeof d.name === 'string' && d.name.trim()) || called, [...BUILT_IN, ...others].map((t) => t.name))
  const theme: ThemeDef = {
    id: newId(name, others.map((t) => t.id)),
    name,
    ...(typeof d.about === 'string' && d.about.trim() ? { about: d.about.trim().slice(0, 200) } : {}),
    ...(source ? { source } : {}),
    dark: maps.dark,
    light: maps.light,
    shared: maps.shared,
  }
  return { theme, left }
}

// themeText reads the text of a theme file or of a model's answer: the JSON object in it, fenced or not, and with the
// comma too many that models and people leave at the end of a list. What it cannot read it says in plain words.
export function themeText(text: string): unknown {
  if (!text.trim()) throw new Error('It is empty.')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0) throw new Error('There is no theme in it: a theme file is JSON, between { and }.')
  if (end <= start) throw new Error('It stops halfway: the last } is missing.')
  const body = text.slice(start, end + 1)
  try {
    return JSON.parse(body)
  } catch (error) {
    try {
      return JSON.parse(body.replace(/,(\s*[}\]])/g, '$1'))
    } catch {
      const line = lineOf(error, text, start)
      throw new Error(line ? `It is not good JSON: look at line ${line}.` : 'It is not good JSON.')
    }
  }
}

// lineOf is the line of text a JSON error is about, or null when the browser's message gives no place.
function lineOf(error: unknown, text: string, start: number): number | null {
  const message = error instanceof Error ? error.message : ''
  const before = text.slice(0, start).split('\n').length - 1
  const line = /line (\d+)/.exec(message)
  if (line) return before + Number(line[1])
  const at = /position (\d+)/.exec(message)
  if (at) return text.slice(0, start + Number(at[1])).split('\n').length
  return /end of|Unterminated/i.test(message) ? text.trimEnd().split('\n').length : null
}

// themePrompt is what "Make one with AI" copies: the person's description, the rules and the schema,
// for any assistant to answer with one theme file.
export function themePrompt(description: string): string {
  return [
    'Write a theme for the Forge dashboard app (a desktop workbench for coding agents: panels, tables, terminals, a 3D map).',
    '',
    `The look I want: ${description.trim() || 'surprise me, but keep it calm and easy to read for long sessions.'}`,
    '',
    'Answer with ONE JSON object and nothing else, shaped like `file` in the schema below:',
    `- "forge_dash_theme": ${THEME_FORMAT}, a short "name", one sentence of "about";`,
    '- "dark" and "light": colours for each mode, keyed by colour token. Set the surfaces, text, lines and accent at least; both modes must work;',
    '- "shared": anything else the look needs, keyed by shared token: faces, type (size, weight, line, tracking, face, case per style), sizes, corners, spacing (density), shadows, emphasis.',
    'Rules: only tokens the schema names; each value must match its kind\'s pattern, stay within min and max, and be one of the options where it has them; no ; { } < > or backslash in any value.',
    'Text colours must read at 4.5:1 or more on their grounds (the contrast pairs). Lamps keep their meaning: green done, amber running, red failed.',
    'Prefer fonts a computer already has (system-ui, Georgia, Menlo…), or name a web font with a system fallback after it.',
    '',
    'The schema:',
    '```json',
    JSON.stringify(themeSchema()),
    '```',
  ].join('\n')
}
