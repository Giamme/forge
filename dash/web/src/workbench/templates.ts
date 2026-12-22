// The templates a new workspace can start from (Z24): today's built-in layouts (Home, Run, Terminals,
// Review and the rest), so no arrangement a user knows is lost. A workspace made from one is kept with a
// mark naming it, and the first time it is shown the template is laid out and kept as its arrangement.
import { LAYOUTS } from './layouts'

const MARK = 'forge_template'

export const BLANK = 'blank'

export interface Template {
  id: string
  name: string
}

export const TEMPLATES: Template[] = LAYOUTS.map(({ id, name }) => ({ id, name }))

// templateMark is what a workspace made from a template is kept as until it is first shown.
export function templateMark(template: string): Record<string, unknown> {
  return { [MARK]: template }
}

// templateOf is the template a kept workspace still waits for: a template's id, BLANK, or null.
export function templateOf(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const id = (value as Record<string, unknown>)[MARK]
  if (typeof id !== 'string') return null
  return id === BLANK || TEMPLATES.some((t) => t.id === id) ? id : null
}
