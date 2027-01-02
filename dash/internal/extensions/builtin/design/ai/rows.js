// rows.js: a copy of a component filled in by what it calls its things (doc/properties.js): {"Title": "Sencha", "Price": "12 €",
// "variant": "quiet", "leads_to": "tea"}. A list of such rows makes as many copies, each with its own words, in one step.
import { asksIcons } from '../doc/icons.js'
import { addressOf, clean, setAttribute, setHtml } from '../doc/edit.js'
import { icons } from '../~kit/lucide.js'
import { besideOf } from '../doc/copy.js'
import { leadFrom } from '../doc/linking.js'
import { propertiesOf, propertyBy, saidOf, setProperty } from '../doc/properties.js'
import { slotsOf } from '../doc/slots.js'
import { brought, drawn } from './told.js'
import { become, wanted } from './variants.js'

const OWN = /^(variant|leads_to|name)$/ // what a row says that is no property of the component

// labelsSay lists what a copy of a component can say, for who named something else.
const labelsSay = (list) => {
  const sets = list.filter((one) => !one.isGone)
  return sets.length ? `It takes ${sets.map(({ label, kind, values }) => (kind === 'choice' ? `${label} (${values.join(', ')} or default)` : kind === 'text' ? label : `${label} (${kind})`)).join(', ')}, and variant and leads_to.` : 'Nothing of it can be set but variant and leads_to.'
}

// ready reads rows for copies of a component, and has the files of the project that they name come to the board: file is the page
// that they go to. It answers {rows, lost, says}: the rows as fill takes them, the icons that there are none of, and what is to be
// told. A name that means nothing there is refused before anything is written.
export async function ready(sheet, file, name, rows) {
  const { board } = sheet
  const list = propertiesOf(board, name)
  const [read, lost, says] = [[], [], []]
  for (const [i, row] of rows.entries()) {
    const one = { own: {}, sets: [] }
    for (const [word, to] of Object.entries(row)) {
      if (OWN.test(word)) {
        one.own[word] = to
        continue
      }
      const property = propertyBy(list, word)
      if (!property || property.isGone) throw new Error(`${name} has nothing called ${word}${rows.length > 1 ? `, in row ${i + 1}` : ''}. ${labelsSay(list)}`)
      if (property.slot !== undefined) {
        const { html, lost: none } = await drawn(String(to ?? ''))
        const { parts, says: more } = await brought(sheet, file, html)
        if (parts.css) throw new Error(`${word} is a slot and takes HTML, without <style>: give css beside it.`)
        lost.push(...none)
        says.push(...more)
        one.sets.push([property, clean(parts.html)])
      } else if (property.kind === 'picture' && to) {
        const got = await sheet.bring(file, (lead) => lead(String(to)))
        says.push(...got.says)
        one.sets.push([property, got.said])
      } else if (property.kind === 'choice') {
        const value = to === null || /^(none|default)$/i.test(to) ? property.first : property.values.find((said) => said.toLowerCase() === String(to).toLowerCase())
        if (value === undefined) throw new Error(`${word} of ${name} is ${property.values.join(', ')}, not ${to}.`)
        one.sets.push([property, value])
      } else one.sets.push([property, property.kind === 'switch' ? !!to && !/^(false|no|off)$/i.test(to) : to])
    }
    if (one.own.variant !== undefined) one.own.variant = wanted(board, name, one.own.variant)
    if (one.own.leads_to) one.own.leads_to = sheet.frame(one.own.leads_to).file
    read.push(one)
  }
  const library = rows.some((row) => Object.keys(row).some((word) => propertyBy(list, word)?.kind === 'icon')) || asksIcons(JSON.stringify(rows)) ? await icons() : null
  return { rows: read, lost, says: [...new Set(says)], library }
}

// fill has a copy on a page say what one of those rows does. A thing that the copy hides or has no more is told, and the rest done.
export function fill(draft, file, key, { own, sets }, library) {
  const missing = []
  if (own.variant) become(draft, file, key, own.variant)
  for (const [property, to] of sets) {
    const beside = besideOf(draft, file, key)
    if (property.slot !== undefined) {
      const slot = slotsOf(beside.mine.root).get(property.slot)
      if (slot) setHtml(draft, file, slot.key, to)
      else missing.push(property.label)
      continue
    }
    if (!saidOf(beside, property)) missing.push(property.label)
    else setProperty(draft, file, key, property, to, { library })
  }
  if (own.name !== undefined) setAttribute(draft, file, key, 'data-name', own.name || null)
  if (own.leads_to !== undefined) leadFrom(draft, file, key, own.leads_to === null ? null : addressOf(file, own.leads_to))
  return missing
}
