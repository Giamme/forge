// tokening.js: the tokens of a board, for an AI: their values, for always, in the dark and in a mode, what each is for, the text
// styles, the modes themselves, typefaces of font files, and tokens that come from a file of the project or go to one.
import { FORMS, GIVES, compare, give, readTokens, takeIn } from '../doc/bringing.js'
import { componentsOf } from '../doc/components.js'
import { addFonts, FONT, looseFonts } from '../doc/fonts.js'
import { newStyle, PARTS, setPart, styleNamed, textStyles } from '../doc/lettering.js'
import { tokensFile } from '../doc/links.js'
import { replaceOnOthers } from '../doc/spread.js'
import { dropMode, newMode, renameMode } from '../doc/switching.js'
import { dropToken, nameColor, renameToken, replaceToken, setAbout, setToken, tokensIn, tokensOf } from '../doc/tokens.js'
import { tokensBrief } from './brief.js'
import { takeLook } from './own.js'
import { tidiedTokens } from './review.js'
import { said } from './told.js'
import { count, tokensSay } from './words.js'

const named = (word) => (word.startsWith('--') ? word : `--${word}`)
const WORDS = ['about', 'outdated', 'instead']
const LONG = 16 // tokens that come at once: more of them are told in brief

// setAll gives a draft what set says: a value alone, or {value, dark, about, outdated, instead, modes: {"density=compact": …}}.
function setAll(draft, set, own) {
  for (const [name, to] of Object.entries(set)) {
    const { value, dark, modes = {}, ...said } = typeof to === 'object' && to ? to : { value: to }
    // One of the design system is changed there, for every board, unless this board is to have its own.
    for (const [mode, one] of [['base', value], ['dark', dark], ...Object.entries(modes)]) if (one !== undefined && one !== null) setToken(draft, null, name, String(one), mode, { own })
    if (!WORDS.some((word) => word in said)) continue
    const now = tokensIn(draft).list.find((token) => token.name === name)
    if (!now) throw new Error(`${name} needs a value first.`)
    setAbout(draft, name, { about: now.about, outdated: now.outdated, instead: now.instead, ...Object.fromEntries(WORDS.filter((word) => word in said).map((word) => [word, said[word] || null])) })
  }
}

// setStyles makes text styles, or changes parts of them: {"Title": {"size": "28px", "weight": 700}}.
function setStyles(draft, styles) {
  return Object.entries(styles).map(([title, parts]) => {
    const name = title.startsWith('--') ? title : styleNamed(title)
    const wrong = Object.keys(parts ?? {}).filter((part) => !PARTS.includes(part))
    if (wrong.length) throw new Error(`A text style has ${PARTS.join(', ')}, and no ${wrong.join(', ')}.`)
    if (textStyles(tokensIn(draft)).some((one) => one.name === name)) for (const [part, to] of Object.entries(parts)) setPart(draft, name, part, to === null ? null : String(to))
    else {
      if (!parts?.size) throw new Error(`The new text style ${title} needs a size.`)
      newStyle(draft, tokensFile(draft), name, { slant: null, weight: '400', line: '1.4', family: 'inherit', ...Object.fromEntries(Object.entries(parts).map(([part, to]) => [part, to === null ? null : String(to)])), size: String(parts.size) })
    }
    return name
  })
}

// setModes makes modes, takes them away and calls them otherwise: {"density=compact": true}, null, or another name.
function setModes(draft, modes) {
  return Object.entries(modes).map(([mode, to]) => {
    const [group, name] = mode.split('=')
    if (!name) throw new Error(`Say a mode with its group, such as density=compact, and not ${mode}. The dark is dark in set.`)
    if (to === null || to === false) return dropMode(draft, group, name), `${mode} is gone`
    if (to === true) return newMode(draft, group, name), `${mode} is there: say in set what is another in it, {"--space-3": {"modes": {"${mode}": "8px"}}}`
    const next = String(to).replace(`${group}=`, '')
    renameMode(draft, group, name, next)
    return `${mode} is ${group}=${next} now`
  })
}

// bringAll takes tokens of a file that an AI read, {"tokens.json": "its text"}, and answers what came of them.
function bringAll(draft, files, now) {
  const { form, tokens, problems } = readTokens(Object.entries(files).map(([name, text]) => ({ name, text: String(text) })), now)
  const rows = compare(now, tokens)
  const of = (state) => rows.filter((row) => row.state === state)
  takeIn(draft, [...of('new'), ...of('changed')])
  const list = (all) => `${all.slice(0, 12).map(({ token }) => token.name).join(', ')}${all.length > 12 ? ` and ${all.length - 12} more` : ''}`
  const [fresh, changed, same, clash] = ['new', 'changed', 'same', 'clash'].map(of)
  return {
    names: [...fresh, ...changed].map(({ token }) => token.name),
    says: [
      `Read as ${[form].flat().map((one) => FORMS[one] ?? one).join(' and ')}: ${fresh.length} new, ${changed.length} changed, ${same.length} the same.`,
      changed.length ? `Changed: ${list(changed)}.` : '',
      clash.length ? `Left out, for they clash with what is here: ${clash.slice(0, 8).map(({ token, why }) => `${token.name}${why ? ` (${why})` : ''}`).join(', ')}.` : '',
      ...(problems ?? []).slice(0, 8).map(({ where, text }) => `${where} ${text}`),
    ],
  }
}

// givesSay is the tokens of a board in a form that the project reads, for an AI to write there. was is a DESIGN.md to bring up to date.
export function givesSay({ board }, form, was = null) {
  const { files, left = [], gone = [] } = give(form, { tokens: tokensOf(board), board, name: board.title, about: String(board.data.about ?? ''), components: componentsOf(board), was })
  return said(
    files.map(({ name, text }) => `${name}:\n${text}`),
    left.length ? `Left out: ${left.slice(0, 12).map((one) => (typeof one === 'string' ? one : `${one.name ?? one.where ?? ''} ${one.why ?? one.text ?? ''}`.trim())).join('; ')}.` : '',
    gone.length ? `It says tokens that the board does not have: ${gone.slice(0, 12).join(', ')}.` : '',
  )
}
export const GIVEN = GIVES.map(({ id }) => id)

export function tokening(desk) {
  // fontsOf has font files that an AI names in the board's folder, and answers those that no sheet speaks of yet.
  async function loose(sheet, asked) {
    const here = (file) => sheet.board.assets.some((asset) => asset.path === file)
    // One of the project is copied into the board first.
    const { paths, says } = await sheet.take(asked.filter((file) => FONT.test(file) && !here(file)))
    const fonts = asked.map((file) => paths.get(file) ?? file)
    const lost = fonts.find((file) => !FONT.test(file) || !here(file))
    if (lost) throw new Error(says.length ? says.join(' ') : `There is no font file ${lost}, neither in ${sheet.board.place} nor elsewhere in the project: a woff2, woff, ttf or otf file has to be there first.`)
    // One that a stylesheet speaks of already stays as it is said there.
    return looseFonts(sheet.board).flatMap(({ faces }) => faces.map((face) => face.path)).filter((file) => fonts.includes(file))
  }

  return {
    set_tokens({ board, set: wanting = {}, rename = {}, replace = {}, remove = [], name_colors: colors = {}, styles = {}, modes = {}, bring = null, project = null, fonts: asked = [], own = false, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if (project) {
          if (Object.keys({ ...wanting, ...rename, ...replace, ...colors, ...styles, ...modes }).length || remove.length || bring || asked.length) throw new Error('project is a step of its own: take the look first, and change it in another call.')
          const { says, names, done } = await takeLook(sheet, project, { own, title })
          if (!names.length && !done) return said(says, 'Nothing was changed.')
          // Of many tokens the ones that a screen begins with are enough to go on.
          return said(says, names.length > LONG ? tokensBrief(sheet.board, names) : tokensSay(sheet.board, names))
        }
        const now = tokensOf(sheet.board)
        const has = (word) => now.list.some((token) => token.name === named(word))
        for (const word of [...Object.keys(rename), ...Object.keys(replace), ...remove]) if (!has(word)) throw new Error(`There is no token ${named(word)}.`)
        // One that gets another name in the same call goes by either of them in the rest of it.
        const newly = new Map(Object.entries(rename).map(([from, to]) => [named(from), named(to)]))
        const nowIs = (word) => newly.get(named(word)) ?? named(word)
        const { set, says: wrong } = tidiedTokens(wanting, (word) => now.list.find((token) => token.name === named(word) || newly.get(token.name) === named(word)), named)
        const told = Object.keys(set).map(nowIs)
        const twice = told.find((word, i) => told.indexOf(word) < i)
        if (twice) throw new Error(`set says ${twice} twice, once by its old name: say it once.`)
        const gone = new Set(remove.map(named))
        const torn = [...newly.keys(), ...told.filter((word) => ![...newly.values()].includes(word))].find((word) => gone.has(word))
        if (torn) throw new Error(`${torn} is in remove and in ${newly.has(torn) ? 'rename' : 'set'}: say one of them.`)
        const n = [set, rename, replace, colors, styles, modes].reduce((sum, group) => sum + Object.keys(group).length, 0) + remove.length
        if (!n && !bring && !asked.length) throw new Error(wrong ? `${wrong}\nNothing was changed.` : 'Say what to do: set, styles, modes, rename, replace, remove, name_colors, bring, project or fonts.')
        const fresh = await loose(sheet, asked)
        if (!n && !bring && !fresh.length) return 'Nothing changed: every page can use these already.'
        const draft = sheet.board.draft()
        const path = tokensFile(draft)
        const families = addFonts(draft, fresh)
        const brought = bring ? bringAll(draft, bring, now) : { names: [], says: [] }
        for (const [from, to] of Object.entries(replace)) replaceToken(draft, named(from), named(to))
        for (const word of remove) dropToken(draft, path, named(word))
        for (const [from, to] of newly) renameToken(draft, path, from, to)
        // In all of its spellings: #fff is white, too.
        for (const [color, to] of Object.entries(colors)) nameColor(draft, color, nowIs(to))
        const switched = setModes(draft, modes)
        setAll(draft, Object.fromEntries(Object.entries(set).map(([word, to]) => [nowIs(word), to])), own)
        const styled = setStyles(draft, styles)
        const what = [n && `set ${count(n, 'token')}`, bring && `bring in ${count(brought.names.length, 'token')}`, families.length && `add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`].filter(Boolean).join(' and ')
        const step = title ?? what.replace(/^./, (first) => first.toUpperCase())
        if (!(await sheet.commit(draft, step, []))) return said(wrong, brought.says, 'Nothing changed: the tokens said this already.')
        // What another token takes the place of in the design system, it does on the other boards, too.
        const isTheirs = (word) => !!now.list.find((token) => token.name === named(word))?.system || sheet.board.isSystem
        if (!sheet.call.tries) for (const [from, to] of Object.entries(replace)) if (isTheirs(from) && isTheirs(to)) await replaceOnOthers(sheet.call, sheet.board.name, named(from), named(to), step)
        const names = [...told, ...newly.values(), ...Object.values(colors).map(nowIs), ...styled, ...Object.values(replace).map(named)]
        return said(wrong, brought.says, switched.length ? `${switched.join('. ')}.` : '', names.length || !(switched.length || bring) ? tokensSay(sheet.board, [...new Set(names)]) : '')
      })
    },
  }
}
