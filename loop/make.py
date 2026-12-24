import os, re
TREE = os.environ.get('TREE', '/tmp/w/fix509')
OUT = os.environ.get('OUT', '')
src = open(TREE + '/dash/web/e2e/model.mjs', encoding='utf8').read()
old = src[src.index('async function byKeys('):src.index('// byHand begins with an empty model')]
new = r'''
async function byKeys({ page, step, fail, frame, studio, wall, view, keys }) {
  const TIMES = Number(process.env.TIMES ?? 20)
  const WAIT = Number(process.env.WAITS ?? 30)
  const rate = Number(process.env.THROTTLE ?? 1)
  const spy = () => {
    const log = (window.spied = [])
    const name = (el) => (el === window ? 'window' : el === document ? 'document' : el?.dataset?.path ?? el?.getAttribute?.('aria-label') ?? el?.getAttribute?.('role') ?? el?.tagName)
    for (const kind of ['focusin', 'focusout', 'keydown']) document.addEventListener(kind, (e) => log.push([Date.now(), kind, name(e.target), e.key ?? '', document.hasFocus(), name(document.activeElement)].join(' ')), true)
    for (const kind of ['focus', 'blur']) window.addEventListener(kind, (e) => e.target === window && log.push([Date.now(), `window ${kind}`, document.hasFocus(), name(document.activeElement)].join(' ')), true)
  }
  await page.evaluate(spy)
  await frame.evaluate(spy)
  await frame.evaluate(() => {
    const { studio } = window.model
    const log = window.spied
    for (const name of ['mark', 'reload', 'back', 'open', 'enter', 'turnTo', 'follow', 'renamed', 'fail', 'attempt', 'start', 'leave']) {
      const was = studio[name]
      studio[name] = function (...args) {
        log.push([Date.now(), `studio.${name}`, args.map((one) => (typeof one === 'object' && !Array.isArray(one) ? '{}' : JSON.stringify(one))).join().slice(0, 120)].join(' '))
        const got = was.apply(this, args)
        if (got?.then) got.then(() => log.push([Date.now(), `studio.${name} done`, [...studio.marked].join(), 'active', document.activeElement.dataset.path ?? document.activeElement.tagName].join(' ')))
        return got
      }
    }
  })
  await frame.evaluate(() => {
    const { studio } = window.model
    const { paint } = studio
    let last = ''
    studio.paint = function (...args) {
      const got = paint.apply(this, args)
      const cards = [...document.querySelectorAll('#wall .cards [role=option]')].map((one) => one.dataset.path.slice(7)).join()
      const now = `${cards || 'no card'} @ ${document.activeElement.dataset.path ?? document.activeElement.tagName}${document.hasFocus() ? '' : ' (no keyboard)'}`
      if (now !== last) window.spied.push(`${Date.now()} drawn ${(last = now)}`)
      return got
    }
  })
  if (rate > 1) {
    const one = await page.context().newCDPSession(page)
    await one.send('Emulation.setCPUThrottlingRate', { rate })
    const two = await page.context().newCDPSession(frame).catch(() => null)
    if (two) await two.send('Emulation.setCPUThrottlingRate', { rate })
  }
  const late = Number(process.env.LATE ?? 0)
  if (late) await page.route('**/app/extensions/call', async (route) => {
    const response = await route.fetch().catch(() => null)
    if (!response) return route.abort().catch(() => {})
    await new Promise((done) => setTimeout(done, Math.random() ** 2 * late))
    await route.fulfill({ response }).catch(() => {})
  })
  const here = (wanted) => until(() => frame.evaluate((wanted) => [document.activeElement.dataset.path, document.activeElement.getAttribute('aria-label')].includes(wanted), wanted), 4)
  const menu = page.getByRole('menu')
  const opensAndCloses = async (line, wanted) => {
    await keys('Shift+F10')
    await menu.getByRole('menuitem', { name: line }).first().waitFor()
    await until(() => page.evaluate(() => !!document.activeElement?.closest('[role=menu]')))
    await keys('Escape')
    await menu.waitFor({ state: 'detached' })
    return here(wanted)
  }
  let bad = 0
  for (let i = 0; i < TIMES; i++) {
    await page.evaluate(() => (window.spied.length = 0))
    await frame.evaluate(() => (window.spied.length = 0))
    const began = Date.now()
    await wall.locator('[data-path="models/buoy"]').focus()
    await keys('Space', 'F2')
    await page.getByRole('alertdialog').filter({ hasText: 'Rename Buoy' }).getByRole('textbox').fill('Red buoy')
    await keys('Enter')
    const named = await here('models/red-buoy')
    const asked = await opensAndCloses(/^Rename/, 'models/red-buoy')
    const pressed = Date.now()
    await keys('Control+KeyZ')
    const back = await here('models/buoy')
    const ok = !!named && !!asked && !!back
    if (!ok || process.env.TELL) {
      if (!ok) bad++
      console.log(JSON.stringify({ i, named: !!named, asked: !!asked, back: !!back, took: Date.now() - began }))
      const [a, b] = [await page.evaluate(() => window.spied), await frame.evaluate(() => window.spied)]
      const all = [...a.map((l) => [l, 'app  ']), ...b.map((l) => [l, 'frame'])].sort((x, y) => Number(x[0].split(' ')[0]) - Number(y[0].split(' ')[0]))
      for (const [l, who] of all) { const [t, ...rest] = l.split(' '); console.log(`   ${String(Number(t) - pressed).padStart(6)} ${who} ${rest.join(' ')}`) }
      console.log('   active', await frame.evaluate(() => [document.hasFocus(), document.activeElement.dataset.path ?? document.activeElement.outerHTML.slice(0, 80)].join(' ')))
    }
    if (!back) { await until(() => frame.evaluate(() => !!document.querySelector('[data-path="models/buoy"]')), 5); await wall.locator('[data-path="models/buoy"]').focus() }
    await keys('Enter')
    await frame.waitForFunction(() => window.model.studio.doc?.name === 'buoy', null, { polling: 50, timeout: 3000 }).catch(async () => {
      console.log(`round ${i}: not opened`)
      const [a, b] = [await page.evaluate(() => window.spied), await frame.evaluate(() => window.spied)]
      const all = [...a.map((l) => [l, 'app  ']), ...b.map((l) => [l, 'frame'])].sort((x, y) => Number(x[0].split(' ')[0]) - Number(y[0].split(' ')[0]))
      for (const [l, who] of all) { const [t, ...rest] = l.split(' '); console.log(`   ${String(Number(t) - pressed).padStart(6)} ${who} ${rest.join(' ')}`) }
      console.log('   active', await frame.evaluate(() => [document.hasFocus(), document.activeElement.dataset.path ?? document.activeElement.outerHTML.slice(0, 80)].join(' ')))
      await wall.locator('[data-path="models/buoy"]').focus().catch(() => {})
      await keys('Enter')
      await frame.waitForFunction(() => window.model.studio.doc?.name === 'buoy', null, { polling: 50, timeout: 5000 }).catch(() => console.log('  nor then'))
    })
    await keys('Control+Backspace')
    await frame.waitForFunction(() => !window.model.studio.doc && document.querySelector('[data-path="models/buoy"]'), null, { polling: 50, timeout: 10000 }).catch(() => console.log(`round ${i}: not back`))
    await new Promise((done) => setTimeout(done, WAIT * (i % 5)))
  }
  step(`${TIMES} rounds, ${bad} bad`)
}

'''
src = src.replace(old, new)
open(TREE + '/dash/web/e2e/zz-model-loop.mjs', 'w', encoding='utf8', newline='\n').write(src)
run = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run-model.mjs'), encoding='utf8').read()
run = run.replace("createRequire('/home/user/forge/dash/web/package.json')", 'createRequire(import.meta.url)')
run = run.replace("await import('/home/user/forge/dash/web/e2e/model.mjs')", "await import('./zz-model-loop.mjs')")
run = run.replace("await import('/home/user/forge/dash/web/e2e/hands.mjs')", "await import('./hands.mjs')")
run = run.replace("const here = '/home/user/forge/dash/web/e2e'", 'const here = dirname(fileURLToPath(import.meta.url))')
assert '/home/user' not in run, [l for l in run.split('\n') if '/home/user' in l]
i = run.index("  await model({ page")
j = run.index("} catch (error) {\n  fail(`the pass stopped", i)
line = run[i:run.index("\n", i)]
assert line.rstrip().endswith('axe })')
line = line.rstrip()[:-1] + ", ['byKeys'])"
run = run[:i] + line + "\n" + run[j:]
open(TREE + '/dash/web/e2e/zz-run-loop.mjs', 'w', encoding='utf8', newline='\n').write(run)
