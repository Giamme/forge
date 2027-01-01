// OpenSpec's part of the WebKit pass (webkit.mjs). What is marked on a page, and who has the keys, this engine sees to in a
// way of its own. So here a person marks words of a change, with the mouse and then with the keys alone, and says something
// of them. Then they write in a requirement by hand, save it and take it back, and no press comes in between.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { layOut } from './fixtures/openspec/lay-out.mjs'

const NAME = 'add-discount-codes'
const SPEC = `changes/${NAME}/specs/discounts/spec.md`
const [ENTER, TAB, SHIFT, RIGHT] = ['\uE007', '\uE004', '\uE008', '\uE014']
const CTRL = process.platform === 'darwin' ? '\uE03D' : '\uE009' // Cmd on a Mac

export async function openspec({ webkit, app, box, env, config, root, go, look, inside, pointOn, until, step, fail }) {
  const shop = join(box, 'openspec-shop')
  const read = (path) => (existsSync(join(shop, 'openspec', path)) ? readFileSync(join(shop, 'openspec', path), 'utf8') : '')
  const said = () => JSON.parse(read(`changes/${NAME}/comments.json`) || '{"comments":[]}').comments.map(({ words, text }) => `${words}: ${text}`)
  const { runs } = layOut(shop, join(box, 'openspec-runs'), { env })
  writeFileSync(join(config, 'forge', 'runs', 'openspec.txt'), Object.values(runs).map((one) => `${one}\n`).join(''))
  cpSync(join(root, 'dash', 'extensions', 'openspec'), join(config, 'forge', 'dash', 'extensions', 'openspec'), { recursive: true })
  const project = await until(async () => (await app('GET', '/api/projects')).projects?.find((one) => one.root === shop)?.id, 30)
  const own = await until(async () => (await app('GET', '/app/extensions')).extensions.find((one) => one.id === 'openspec'))
  if (!project || !own) throw new Error(`the shop that uses OpenSpec is ${project ?? 'not listed'}, and its extension ${own?.key ?? 'did not show'}`)
  await app('POST', '/app/extensions/allow', { key: own.key, digest: own.digest })
  await app('PUT', '/app/prefs/projects.picked', project)
  await go('#/extensions/openspec/openspec')
  const ask = (script, ...args) => inside('openspec', () => webkit.script(script, ...args))
  if (!(await until(() => ask('return !!window.page && window.desk.ready && window.desk.changes.size > 1').catch(() => false), 30))) throw new Error('OpenSpec’s page did not come')
  await ask(`window.page.open({ kind: 'change', name: arguments[0] })`, NAME)
  // middleOf is the middle of a letter, or of a key, on the page of the app.
  const middleOf = async (find, ...args) => {
    const spot = await until(() => ask(`const at = (() => { ${find} })()
      if (!at) return null
      const { left, top, width, height } = at.getBoundingClientRect()
      return [left + width / 2, top + height / 2, innerWidth]`, ...args))
    if (!spot) throw new Error(`OpenSpec’s page has nothing at ${find} ${args.join(' ')}`)
    return pointOn('openspec', spot)
  }
  const letter = (words, last) => middleOf(`const all = document.createTreeWalker(document.getElementById('reading'), NodeFilter.SHOW_TEXT)
      for (let node = all.nextNode(); node; node = all.nextNode()) {
        const i = node.data.indexOf(arguments[0])
        if (i < 0) continue
        const range = document.createRange(), n = i + (arguments[1] ? arguments[0].length - 1 : 0)
        range.setStart(node, n)
        range.setEnd(node, n + 1)
        return range
      }`, words, !!last)
  await until(() => ask(`return document.querySelectorAll('#reading .req').length > 2`))

  // ---- Words, with the mouse: the key beside them, and the card, which has the keys at once.
  await webkit.pull(...(await letter('end of its last day')), ...(await letter('end of its last day', true)))
  await webkit.click(...(await middleOf(`return document.getElementById('comment-key')`)))
  const isCard = () => ask(`return document.activeElement?.id === 'comment'`)
  await until(isCard)
  await webkit.type('Until which hour?')
  await webkit.chord(CTRL, ENTER)
  const first = await until(() => said().length === 1 && said()[0])
  // further is the arrow with Shift. Safari's driver calls it \x1d there, where a keyboard says ArrowRight, so on a Mac the
  // page hears of this one key from here.
  const further = () => (process.platform === 'darwin' ? ask(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }))`) : webkit.chord(SHIFT, RIGHT))
  // With the keys alone, from where that left them: M, an arrow goes on a word, with Shift it takes one more, and Enter.
  await until(() => ask(`return !document.getElementById('comment') && !!document.activeElement?.closest('.req')`))
  await webkit.type('m')
  await webkit.type(RIGHT)
  await further()
  const marked = await until(() => ask('return String(getSelection()).trim()'))
  await webkit.type(ENTER)
  await until(isCard)
  await webkit.type('Say which.')
  await webkit.chord(CTRL, ENTER)
  const both = await until(() => said().length === 2 && said())
  if (!both || first !== 'end of its last day: Until which hour?' || !marked.includes(' ') || both[1] !== `${marked}: Say which.`) fail(`OpenSpec, words that are marked: with the mouse ${first}; with the keys “${marked}”, and then ${JSON.stringify(said())}`)
  else step('OpenSpec: words of a change are marked with the mouse and with the keys alone, and what is said of them is in its folder')
  await look('openspec')

  // ---- By hand: E opens the requirement that has the keys, what one types goes into its fields, and Ctrl Enter saves it.
  // The keys are on the requirement again then, where Ctrl Z takes it back.
  const was = read(SPEC)
  await until(() => ask(`return !document.getElementById('comment') && !!document.activeElement?.closest('.req')`))
  await webkit.type('e')
  const opens = await until(() => ask(`return document.activeElement?.id === 'hand-name'`))
  await webkit.type(TAB)
  const goesOn = await until(() => ask(`return document.activeElement?.id === 'hand-text'`))
  await webkit.type('quux')
  const grows = await ask(`const { scrollHeight, clientHeight } = document.activeElement; return scrollHeight - clientHeight < 3`)
  await webkit.chord(CTRL, ENTER)
  const saved = await until(() => read(SPEC) !== was && read(SPEC).replace('quux', '') === was)
  const back = await until(() => ask(`return !document.getElementById('by-hand') && !!document.activeElement?.closest('.req')`))
  await webkit.chord(CTRL, 'z')
  const undone = await until(() => read(SPEC) === was)
  if (!opens || !goesOn || !grows || !saved || !back || !undone) fail(`OpenSpec, by hand: E opens it with the keys in its name ${opens}, Tab goes to its text ${goesOn}, which has the height of its words ${grows}; saved ${saved}, the keys are on the requirement again ${back}, and Ctrl Z takes it back ${undone}`)
  else step('OpenSpec: a requirement is written by hand, saved and taken back, all with the keys')
}
