// parts.js: components, for an AI: made of what is drawn or of nothing, told about, varied, and moved between a board and the
// project's design system. A copy goes back to what its component says, leaves it, or has the component change to match.
import { icons } from '../~kit/lucide.js'
import { alike } from '../doc/alike.js'
import { duplicateComponent } from '../doc/apart.js'
import { slug } from '../doc/board.js'
import { componentOf, copiesOf, detach, nameIn, renameComponent, reset } from '../doc/components.js'
import { contractOf, setContract, STATUSES } from '../doc/contract.js'
import { differencesOf, giveUp, matchTo } from '../doc/differs.js'
import { lockIn, locksOf, refOf } from '../doc/edit.js'
import { calledGuise, guiseOf, named, propertyFor } from '../doc/guise.js'
import { asksIcons } from '../doc/icons.js'
import { makeComponent } from '../doc/making.js'
import { elements as kidsOf, value } from '../doc/markup.js'
import { propertiesOf, propertyBy, setProperties } from '../doc/properties.js'
import { newComponent } from '../doc/ready.js'
import { setSlot } from '../doc/slots.js'
import { onOthers } from '../doc/spread.js'
import { addCss } from '../doc/style.js'
import { suggestions } from '../doc/suggest.js'
import { mergeComponents, swapAll } from '../doc/swap.js'
import { needsOf, toBoard, toSystem } from '../doc/system.js'
import { tellComponent } from '../doc/telling.js'
import { makeVariant, variantsOf } from '../doc/variants.js'
import { makeAll } from '../view/makeall.js'
import { inSystem } from './boards.js'
import { place } from './change.js'
import { before, brought, drawn, reachSay, said, tell, warnings } from './told.js'
import { ruleFor, wantedComponent } from './variants.js'
import { called, count, lostSay } from './words.js'

// copiesNamed are the copies of a component that an AI names on a frame: {one, view, keys, name}.
async function copiesNamed(sheet, { frame, element, elements }) {
  if (!frame) throw new Error('Say in frame where the copy stands.')
  const one = sheet.frame(frame)
  const view = await sheet.draw(one)
  const selectors = elements ?? (element ? [element] : [])
  if (!selectors.length) throw new Error('Say in element which copy.')
  const keys = [...new Set(selectors.flatMap((selector) => sheet.keys(view, one, selector)))]
  sheet.mind(view.page, keys)
  const names = keys.map((key) => value(view.page.node(key), 'data-component'))
  if (names.includes(null)) throw new Error(`${refOf(view.page, view.page.node(keys[names.indexOf(null)]))} is no copy of a component.`)
  return { one, view, keys, name: names[0] }
}

// wantedThings are the differences of a copy that an AI names by what they are called, or all of them.
function wantedThings(draft, { one, view }, key, things) {
  const list = differencesOf(draft, one.file, key, view)
  if (!things?.length) return list
  return things.map((word) => {
    const found = list.find(({ id }) => id.toLowerCase() === String(word).toLowerCase())
    if (!found) throw new Error(`This copy says nothing of its own of ${word}. ${list.length ? `Its own are ${list.map(({ id }) => id).join(', ')}.` : 'It says all as its component does.'}`)
    return found
  })
}

// told is what there is to know of a component, without the lines of its icons.
const told = async ({ board }, name) => tellComponent(board, name, { icons: asksIcons(board.text(componentOf(board, name).file)) ? await icons() : null })

// single is the one copy that some work is for.
function single({ keys }, words) {
  if (keys.length > 1) throw new Error(`${words}: say which.`)
  return keys[0]
}

// freshGuise is a variant that a component is to have by what an AI calls it: "quiet", or {"size": "small"}.
function freshGuise(from, name, asked) {
  if (!asked) throw new Error('Say in variant what it is called: "quiet", or {"size": "small"}.')
  const { props } = variantsOf(from, name)
  const { tag } = componentOf(from, name).node
  const things = typeof asked === 'string' ? [named(asked, propertyFor(asked, props), tag)] : Object.entries(asked).map(([key, to]) => named(String(to), /^(data|aria)-/.test(key) ? key : `data-${slug(key)}`, tag))
  if (things.some((thing) => !thing)) throw new Error(`${JSON.stringify(asked)} is no name for a variant.`)
  return things.map(guiseOf).reduce((all, one) => ({ attributes: { ...all.attributes, ...one.attributes }, words: [...all.words, ...one.words] }))
}

export function parting(desk) {
  // ofCopies does something with copies and tells what stands there then.
  const ofCopies = (work, titled) => (input, call) =>
    desk.on(call, input.board, async (sheet) => {
      const at = await copiesNamed(sheet, input)
      const own = componentOf(sheet.board, at.name)
      const was = own ? before(sheet, { file: own.file }) : null
      const draft = sheet.board.draft()
      const says = work(draft, at, input) ?? []
      const done = await sheet.commit(draft, input.title ?? titled(at), [{ frame: at.one, keys: at.keys }])
      if (!done) return 'Nothing changed: it was so already.'
      return tell(sheet, at.one, at.keys, done, { more: [says, input.do === 'match' && was ? reachSay(sheet, { file: own.file }, was) : []] })
    })

  // ofOne does something with a component that is named.
  // One goes by its name, or by the frame of its page as the other tools have it: component:tea.
  const ofOne = (work) => (input, call) =>
    desk.on(call, input.board, (sheet) => {
      const word = input.name ?? /^component:(.+)$/.exec(input.frame ?? '')?.[1]
      if (!word) throw new Error('Say in name which component.')
      return work(sheet, wantedComponent(sheet.board, word).name, input)
    })

  const DO = {
    make: ({ board, frame, element, name, alike: all = false, title }, call) =>
      desk.on(call, board, async (sheet) => {
        if (!frame || !element) throw new Error('Say in frame and element what to make a component of. Of nothing that is drawn, do "new" makes one of html and css.')
        const one = sheet.frame(frame)
        const view = await sheet.draw(one)
        const key = sheet.key(view, one, element)
        const node = view.page.node(key)
        if (node === view.page.body) throw new Error('The page itself is no component: say an element of it.')
        sheet.mind(view.page, [key], { whole: true })
        const draft = sheet.board.draft()
        const like = nameIn(one.file) ? [] : alike(view.page, node).filter((other) => !locksOf(other).length && !lockIn(other)).map((other) => other.key)
        const made = makeComponent(draft, view, key, name ?? called(view.page, [key]), all ? like : [])
        await sheet.commit(draft, title ?? `Make ${made} a component`, [{ frame: one, keys: [key, ...(all ? like : [])] }])
        const page = sheet.board.page(one.file)
        const now = refOf(page, page.node(key) ?? node)
        return said(
          all && like.length ? `${made} is a component, and ${now} in ${one.id} with the ${like.length} built like it its first copies.` : `${made} is a component, and ${now} in ${one.id} its first copy.`,
          `Put more with write, component "${made}". To change it, change the frame "component:${made}": every copy follows, and keeps its own words, icons, pictures and links. A rule there makes a variant, such as ${ruleFor(sheet.board, made)} { … }.`,
          !all && like.length ? `${like.length} more on the page ${like.length > 1 ? 'are' : 'is'} built like it. To have ${like.length > 1 ? 'them' : 'it'} follow too: undo, and make it again with alike true.` : '',
        )
      }),

    // take makes one component of all that is built alike on the board, as read says it of suggestions.
    // Several at once are one step, and each is made of what the ones before it left, so that a part of a card is a copy in it.
    take: ({ board, name, title, names }, call) =>
      desk.on(call, board, async (sheet) => {
        const list = suggestions(sheet.board)
        const wanted = names ? Object.entries(names) : [[name, title]]
        const chosen = wanted.map(([one, called]) => {
          const found = list.find((other) => other.name === one)
          if (!found) throw new Error(`Nothing is suggested as ${one}. ${list.length ? `There are ${list.map((other) => other.name).join(', ')}.` : 'Nothing is, just now.'}`)
          return { ...found, title: called || found.name }
        })
        const byFile = Map.groupBy(chosen.flatMap(({ items }) => items), ({ file }) => file)
        for (const [file, items] of byFile) sheet.mind(sheet.board.page(file), items.map(({ key }) => key), { whole: true })
        const frames = [...new Set(chosen.flatMap((one) => one.frames))]
        let made = []
        const failed = await makeAll(sheet.board, chosen, {
          commit: async (draft, step, called) => {
            made = called
            await sheet.commit(draft, step, frames.map((id) => ({ frame: { id } })))
          },
        })
        const lost = failed.map(({ title: called, why }) => `${called}: ${why}`)
        if (!made.length) throw new Error(`No component was made. ${lost.join('; ')}`)
        return said(
          made.map((one) => {
            const { source } = contractOf(sheet.board, one)
            return `- ${one}: ${count(copiesOf(sheet.board, one).length, 'copy', 'copies')}${source?.file ? `, in the code ${source.file}` : ''}`
          }),
          lost.length ? `Not made: ${lost.join('; ')}.` : '',
          `What was built alike are copies now, on ${frames.join(', ')}, each with its own words. Look at one frame, and say what each is for${made.some((one) => !contractOf(sheet.board, one).source?.file) ? ' and where the code has it' : ''}: do "describe".`,
        )
      }),

    new: ({ board, name, html, css, title }, call) =>
      desk.on(call, board, async (sheet) => {
        if (!name) throw new Error('Say in name what the component is called.')
        const draft = sheet.board.draft()
        const made = newComponent(draft, name, { isBare: !!html })
        const { file, node } = componentOf(draft, made)
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, file, whole, css)
        if (parts.whole) throw new Error('Give the component alone, one element, and not a whole page.')
        if (parts.html) {
          place(draft, file, node.key, 'replace', parts.html)
          if (kidsOf(draft.page(file).body).length !== 1) throw new Error('A component is one element: put yours into one that holds them.')
        }
        if (parts.css) addCss(draft, file, parts.css)
        await sheet.commit(draft, title ?? `Make the component ${made}`, [], true)
        const one = sheet.frame(`component:${made}`)
        return said(
          await told(sheet, made),
          html ? '' : `It is an empty box: write, with frame "component:${made}" and where "replace", draws it.`,
          `write with component "${made}" puts a copy, and rows several with their words.`,
          says,
          await warnings(sheet, one, { text: `${html ?? ''} ${css ?? ''}`, html, css: parts.css, lost }),
        )
      }),

    describe: ofOne(async (sheet, name, { about, use, avoid, status, instead, source, properties }) => {
      if (status && !STATUSES.includes(status)) throw new Error(`status is ${STATUSES.join(', ')}, or null.`)
      const draft = sheet.board.draft()
      const fields = Object.fromEntries(Object.entries({ about, use, avoid, status, instead, source }).filter(([, to]) => to !== undefined).map(([field, to]) => [field, to === '' ? null : to]))
      if (Object.keys(fields).length) setContract(draft, name, fields)
      let none = ''
      if (properties) {
        const list = propertiesOf(draft, name)
        const [known, lost] = [[], []]
        for (const { name: word, called: label, about: words } of properties) {
          const found = propertyBy(list, word)
          if (found) known.push([found, { ...found, isSaid: true, ...(label && { label }), ...(words !== undefined && { about: words }) }])
          else lost.push(word)
        }
        if (lost.length) none = `${name} has nothing called ${lost.join(', ')}, so nothing is said of ${lost.length > 1 ? 'those' : 'that'}. It has ${list.map((one) => one.label).join(', ') || 'nothing that a copy can set'}: the words in it, its variants, its parts with data-slot, and what can be shown or not.`
        if (lost.length && !known.length && !Object.keys(fields).length) throw new Error(none)
        // They stand in the order that they were given in, and the rest behind them.
        if (known.length) setProperties(draft, name, [...known.map(([, next]) => next), ...list.filter((one) => !known.some(([was]) => was === one))])
      }
      if (!(await sheet.commit(draft, `Say what ${name} is for`, [], true))) return said(none, 'Nothing changed: it says this already.')
      return said(none, await told(sheet, name))
    }),

    rename: ofOne(async (sheet, name, { title }) => {
      if (!title) throw new Error('Say its new name in title.')
      const draft = sheet.board.draft()
      const to = renameComponent(draft, name, title)
      await sheet.commit(draft, `Rename ${name} to ${to}`, [], true)
      return `The component ${name} is called ${to} now, in its ${count(copiesOf(sheet.board, to).length, 'copy', 'copies')} too.`
    }),

    duplicate: ofOne(async (sheet, name, { title }) => {
      const draft = sheet.board.draft()
      const made = duplicateComponent(draft, name, title ?? `${name}-2`)
      await sheet.commit(draft, `Duplicate ${name}`, [], true)
      return `The component ${made} is as ${name} is, with its variants, and goes its own way from here.`
    }),

    slot: ofOne(async (sheet, name, { element, slot = 'content' }) => {
      if (!element) throw new Error(`Say in element which part of ${name} copies fill in.`)
      const one = sheet.frame(`component:${name}`)
      const view = await sheet.draw(one)
      const key = sheet.key(view, one, element)
      const draft = sheet.board.draft()
      const to = slot ? slug(slot, 40) : null
      setSlot(draft, one.file, key, to)
      if (!(await sheet.commit(draft, to ? 'Let copies fill this in' : 'Let copies fill this in no more', [], true))) return 'Nothing changed: it is so already.'
      return to ? `Copies of ${name} fill in ${element} themselves now: rows of write, and set of change, take HTML for ${to}.` : `${element} of ${name} is no slot any more.`
    }),

    show: ofOne(async (sheet, name) => {
      const draft = sheet.board.draft()
      const { id } = sheet.placed(draft, `component:${name}`)
      const done = await sheet.commit(draft, `Show the component ${name}`, [{ frame: { id } }])
      const { width, height, x, y } = sheet.board.frame(id)
      return `${name} is on the canvas${done ? '' : ' already'}, in the frame ${id}, ${width}×${height} at ${x},${y}.`
    }),

    merge: ofOne(async (sheet, name, { into }) => {
      const other = wantedComponent(sheet.board, into ?? '').name
      const isShared = sheet.board.isSystem || !!componentOf(sheet.board, name).system
      if (isShared && !sheet.board.isSystem && !componentOf(sheet.board, other).system) throw new Error(`${name} is of the design system and stands on other boards, too: only another of that can take its place everywhere.`)
      const draft = sheet.board.draft()
      const left = mergeComponents(draft, name, other) // it says so before anything is written where that cannot be
      // Those on other boards first: once the component is gone, they are copies of nothing.
      if (isShared && !sheet.call.tries) await onOthers(sheet.call, sheet.board.name, (theirs) => (componentOf(theirs, name)?.system && componentOf(theirs, other) ? swapAll(theirs, name, other) : []))
      await sheet.commit(draft, `Use ${other} in place of ${name}`, [], true)
      return said(`${other} stands wherever ${name} did, in ${count(copiesOf(sheet.board, other).length, 'copy', 'copies')}, and ${name} is gone.`, left.length ? lostSay(other, left) : '')
    }),

    to_system: ofOne(async (sheet, name) => {
      if (sheet.board.isSystem || componentOf(sheet.board, name).system) return `${name} is of the design system already.`
      const { got } = await inSystem(sheet, `Move ${name} to the design system`, (board) => needsOf(board, name), (draft, added) => toSystem(draft, name, { added }))
      const { names = [name], others = [] } = got ?? {}
      return said(`${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} in the design system now, for every board that uses it.`, others.length ? `${others.slice(0, 8).join(', ')} ${others.length > 1 ? 'are' : 'is'} said otherwise there than on this board, so it looks a little different on others.` : '')
    }),

    to_board: ofOne(async (sheet, name) => {
      if (!componentOf(sheet.board, name).system) return `${name} is this board's own already.`
      const draft = sheet.board.draft()
      toBoard(draft, name)
      await sheet.commit(draft, `Make ${name} this board’s own`, [], true)
      return `${name} is this board's own now: it looks as it did, and follows the design system no more.`
    }),

    reset: ofCopies((draft, at, { things }) => {
      for (const key of at.keys) {
        if (!things?.length) reset(draft, at.one.file, key)
        else for (const { id } of wantedThings(draft, at, key, things)) giveUp(draft, at.one.file, key, id, at.view)
      }
    }, ({ name }) => `Reset ${name}`),

    detach: ofCopies((draft, at) => {
      for (const key of at.keys) detach(draft, at.one.file, key)
      return [`It follows ${at.name} no more, and looks as it did.`]
    }, ({ name }) => `Detach ${name}`),

    match: ofCopies((draft, at, { things }) => {
      const key = single(at, 'A component is matched to one copy')
      const list = wantedThings(draft, at, key, things).filter((one) => things?.length || one.canMatch)
      if (!list.length) throw new Error('This copy says nothing of its own that its component has a place for.')
      for (const { id } of list) if (differencesOf(draft, at.one.file, key, at.view).some((one) => one.id === id)) matchTo(draft, at.one.file, key, id, at.view)
      return [`${at.name} says as this copy does now: ${list.map(({ id }) => id).join(', ')}.`]
    }, ({ name }) => `Change ${name} to match a copy`),

    variant: ofCopies((draft, at, { variant }) => {
      const key = single(at, 'A variant is made of how one copy looks')
      const guise = freshGuise(draft, at.name, variant)
      const n = makeVariant(draft, at.name, guise, { view: at.view, key })
      const words = calledGuise(guise)
      return [n ? `${at.name} has the variant ${words} now, which looks as this copy did, and this copy is one.` : `${at.name} has the variant ${words} now. Nothing was styled on this copy alone, so it looks as ${at.name} does: say with css on component:${at.name} what is different, ${ruleFor(draft, at.name, Object.values(guise.attributes)[0] || guise.words[0] || 'quiet')} { … }.`]
    }, ({ name }) => `Make a variant of ${name}`),
  }

  return { component: (input, call) => DO[input.do](input, call) }
}
