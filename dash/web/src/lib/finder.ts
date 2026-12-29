// The search within a page as the app and an extension's page both have it: how a page is read, what is alike, and how one
// goes from match to match. An extension's page is another document, which only its own kit can read, so it stands there.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { Finder as Plain, markedWords as marked, MOST_FOUND as most } from '../../../internal/extensions/kit/find.js'

export const MOST_FOUND = most as number // as many as are counted and lit

// Spot is where a match stands on the screen.
export interface Spot {
  left: number
  right: number
  top: number
  bottom: number
}

// To is where one goes from where one is: here is the first match from there on, that place itself among them.
export type To = 'here' | 'next' | 'before' | 'first' | 'last'

export interface Finder {
  readonly count: number // MOST_FOUND may be more
  readonly at: number // which of them one is at, from 0; -1: at none
  readonly spot: Spot | null
  from(place: { node: Text; offset: number }): void
  look(words: string): void
  go(to: To): boolean // whether there is one
  leave(): void
  close(): void
}

export const Finder = Plain as new (root: Element, parts: () => Element[], changed: () => void) => Finder

// markedWords are the words that the person marked in the page, when they stand on one line, and where they begin.
export const markedWords = marked as () => { words: string; node: Text; offset: number } | null
