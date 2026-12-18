// The theme file, described for a person or a model that writes one: every value a theme may set, with
// what it is for, its default (Forge's), its bounds and the pattern it must match, and the pairs of
// colours that must read at 4.5:1. The app's "Make one with AI" prompt carries it, and the forge-dash
// binary embeds the same text (dash/internal/themes/schema.json) for `forge dash theme schema` and
// `forge dash theme check`; schema.test.ts keeps that file current.
import { PAIRS } from './contrast'
import { COLOUR_TOKENS, isThemeDef, newId, PATTERNS, SHARED_TOKENS, validValue, type ThemeDef } from './palettes'
import tokens from './tokens.json'

export const THEME_FORMAT = 2

export function themeSchema() {
  return {
    format: 'forge_dash_theme',
    version: THEME_FORMAT,
    about:
      "A Forge dashboard theme: a JSON object. `dark` and `light` set colours for each mode, `shared` sets what both modes share (faces, type, sizes, corners, spacing, shadows, emphasis). Leave out any value to keep Forge's default. No value may contain ; { } < > or a backslash.",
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

// themeFromFile reads a theme file (an export, a file from the themes folder, a model's answer) into a
// theme of the user's, under an id no theme has, or says what is wrong with it, key by key.
export function themeFromFile(
  data: unknown,
  taken: string[],
  source?: string,
): { theme: ThemeDef; problems?: undefined } | { theme?: undefined; problems: string[] } {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { problems: ['it is not a JSON object'] }
  const d = data as Record<string, unknown>
  const problems: string[] = []
  if (d.forge_dash_theme !== 1 && d.forge_dash_theme !== THEME_FORMAT) problems.push(`"forge_dash_theme" must be 1 or ${THEME_FORMAT}`)
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 60) : ''
  if (!name) problems.push('"name" must be text')
  const maps: Record<'dark' | 'light' | 'shared', Record<string, string>> = { dark: {}, light: {}, shared: {} }
  for (const key of ['dark', 'light', 'shared'] as const) {
    const value = d[key]
    if (value === undefined) continue
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      problems.push(`"${key}" must be an object`)
      continue
    }
    for (const [token, v] of Object.entries(value)) {
      const known = key === 'shared' ? SHARED_TOKENS.some((t) => t.name === token) : COLOUR_TOKENS.includes(token)
      if (!known) problems.push(`${key}.${token}: no such ${key === 'shared' ? 'value' : 'colour'}`)
      else if (typeof v !== 'string' || !validValue(token, v)) problems.push(`${key}.${token}: ${JSON.stringify(v)} is not a value it takes`)
      else maps[key][token] = v.trim()
    }
  }
  if (problems.length) return { problems }
  const theme: ThemeDef = {
    id: newId(name, taken),
    name,
    ...(typeof d.about === 'string' && d.about.trim() ? { about: d.about.trim().slice(0, 200) } : {}),
    ...(source ? { source } : {}),
    dark: maps.dark,
    light: maps.light,
    shared: maps.shared,
  }
  return isThemeDef(theme) ? { theme } : { problems: ['a value in it is not one a theme takes'] }
}

// parseAnswer finds the theme in a model's answer: the JSON object in it, fenced or not.
export function parseAnswer(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('there is no JSON object in it')
  return JSON.parse(text.slice(start, end + 1))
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
