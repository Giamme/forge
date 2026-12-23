// lucide.js: every icon of Lucide, for a page that a person or an AI puts icons in: icons() answers a Map of
// name -> [what it is also called, its drawing], read from lucide.json when it is first asked for, and
// findIcons(all, words) the names that fit. The icons of an extension's own keys are icons.js.
//
// They are Lucide's (https://lucide.dev, version 1.94.0), ISC and MIT: see icons.js.

// LICENCE is what a file of one of them says of whose it is.
export const LICENCE = 'lucide 1.94.0 - ISC'

// What most screens use, for somebody who has not said yet what they look for.
const FIRST = 'house search menu x check plus minus chevron-right chevron-down chevron-left arrow-right arrow-left arrow-up-right external-link user users user-plus log-in log-out settings sliders-horizontal bell mail phone message-circle send calendar clock map-pin globe heart star bookmark thumbs-up share-2 download upload link copy pencil trash eye eye-off lock key-round shield-check credit-card wallet shopping-cart shopping-bag package truck gift tag percent chart-line chart-column file-text folder image camera video play pause volume-2 mic headphones wifi battery-full sun moon cloud zap sparkles rocket leaf coffee info circle-question-mark circle-check circle-x triangle-exclamation-point ellipsis funnel list layout-grid refresh-cw quote'.split(' ')

const here = import.meta.url
let reading = null
export const icons = () =>
  (reading ??= fetch(new URL('./lucide.json', here))
    .then((answer) => answer.json())
    .then((data) => new Map(Object.entries(data)))
    .catch((error) => {
      reading = null
      throw error
    }))

// findIcons lists the names that fit some words, the closest first; without words, the usual ones.
export function findIcons(all, text = '') {
  const words = text.toLowerCase().split(/[\s-]+/).filter(Boolean)
  if (!words.length) return FIRST.filter((name) => all.has(name))
  const whole = words.join('-')
  const usual = new Set(FIRST)
  const close = (name, also) => {
    const said = also.split(', ')
    if (name === whole) return 0
    if (`${name}-`.startsWith(`${whole}-`)) return usual.has(name) ? 1 : 2
    if (`-${name}-`.includes(`-${whole}-`)) return usual.has(name) ? 1 : 4
    if (said.includes(words.join(' '))) return usual.has(name) ? 3 : 5
    if (name.startsWith(whole)) return 6
    if (name.includes(whole)) return 7
    return words.every((word) => name.includes(word) || said.some((one) => one.startsWith(word))) ? 8 : null
  }
  return [...all]
    .map(([name, [also]]) => ({ name, at: close(name, also) }))
    .filter((one) => one.at !== null)
    .sort((a, b) => a.at - b.at || a.name.length - b.name.length)
    .map((one) => one.name)
}

// iconHtml is one as an element of a page, drawn in the colour of the text.
export const iconHtml = (drawing) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${drawing}</svg>`
