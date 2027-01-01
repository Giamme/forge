// The page of the OpenSpec extension from its own main.js, on the made-up shop: what it shows, what a person does on it, and
// what it asks the app for.
import { describe, expect, it, vi } from 'vitest'
import { today } from '../../../extensions/openspec/desk/words.js'
import { again, asked, change, facts, find, groups, heading, onShop, open, rows, settled, show, tab, tabs, typed, world } from './openspec-hands.js'
import { $, $$, app, button, drawn, emit, forge, item, key, nameless, press, until, words } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))
onShop()

describe('the open changes', () => {
  it('are listed by what waits for whom, each with its specs and how far it is', async () => {
    await open()
    expect(groups()).toEqual(['Waits for you2', 'Being built1', 'Ready to build2', 'Being written1'])
    await until(() => expect($('#rows .blocks').getAttribute('aria-label')).toBe('8 of 8 tasks done'))
    expect(rows().map((row) => row.replace(/\d+m\d+s/, 'some minutes'))).toEqual([
      'Show prices with tax | to take in | prices, tax',
      'Keep cart on failed payment | to archive | cart, payments',
      'Search while typing | some minutes | search',
      'Add discount codes | discounts, orders',
      'Save several addresses | accounts',
      'Add gift cards | no tasks yet | orders',
    ])
    const [tax] = $$('#rows .row')
    expect([$('fd-lamp', tax).getAttribute('state'), tax.getAttribute('aria-selected')]).toEqual(['green', 'true'])
    expect($('.sections fd-segmented').options.map(({ title, note }) => `${title} ${note}`)).toEqual(['Changes 6', 'Specs 6', 'Archive 2'])
    expect(nameless()).toEqual([])
    await until(() => expect(app.title).toBe('Show prices with tax'))
  })

  it('are found by a name, a requirement or a scenario, and a press opens that one', async () => {
    await open()
    await find('code too late')
    expect(rows()).toEqual(['Add discount codes | Valid codes: Code too late'])
    press($('#rows .row'))
    await drawn()
    expect([heading(), $('[data-found]')?.dataset.requirement]).toEqual(['Add discount codes', 'Valid codes'])
    await find('zebra')
    expect($('#left fd-empty').getAttribute('heading')).toBe('Nothing here fits')
    press('Show all again')
    await drawn()
    expect(rows()).toHaveLength(6)
  })

  it('are gone through with the keys, and a group that is folded is passed over', async () => {
    await open()
    await key(document.body, 'j')
    expect(heading()).toBe('Keep cart on failed payment')
    press($$('#rows .group')[1])
    await drawn()
    await key($('#rows'), 'ArrowDown')
    expect(heading()).toBe('Add discount codes')
    await key($('#rows'), 'ArrowLeft')
    expect(groups()).toEqual(['Waits for you2', 'Being built1', 'Ready to build2', 'Being written1'])
    expect(rows()).toHaveLength(3)
    await key($('#rows'), 'End')
    expect(heading()).toBe('Add gift cards')
    await key(document.body, '/')
    expect(document.activeElement).toBe($('#find input'))
  })

  it('are gone through with Caps Lock on as well, and on a keyboard with other letters', async () => {
    await open()
    await key(document.body, 'J', { code: 'KeyJ' })
    expect(heading()).toBe('Keep cart on failed payment')
    await key(document.body, 'ξ', { code: 'KeyJ' }) // Greek
    expect(heading()).toBe('Search while typing')
    await key(document.body, 'л', { code: 'KeyK' }) // Russian
    expect(heading()).toBe('Keep cart on failed payment')
    for (const more of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }]) await key(document.body, 'J', { code: 'KeyJ', ...more }) // other keys, that are not ours
    expect(heading()).toBe('Keep cart on failed payment')
    await key(document.body, 'é', { code: 'Digit2' }) // French, where the digits take Shift
    expect($('.sections fd-segmented').value).toBe('specs')
    await key(document.body, '&', { code: 'Digit1' })
    expect($('.sections fd-segmented').value).toBe('changes')
  })

  it('go away where they lie over the page, once one of them was picked', async () => {
    await open()
    const side = $('fd-pane-key')
    side.fits(1200)
    press($$('#rows .row')[1])
    expect(side.open).toBe(true)
    side.fits(600) // less than both need side by side
    expect(side.open).toBe(false)
    press('Show the list')
    await key($('#rows'), 'ArrowDown') // the keys go on through them
    expect(side.open).toBe(true)
    await key($('#rows'), 'Enter')
    expect([side.open, document.activeElement.id, heading()]).toEqual([false, 'reading', 'Search while typing'])
    press('Show the list')
    press($$('#rows .row')[3])
    await drawn()
    expect([side.open, document.activeElement.id, heading()]).toEqual([false, 'reading', 'Add discount codes'])
    side.fits(1200)
    expect(side.open).toBe(true)
  })

  it('come and go as somebody writes them, and what is open stays open', async () => {
    await open()
    await change('add-gift-cards')
    world.put('openspec/changes/send-a-receipt/proposal.md', '# Change: Send a receipt by mail\n\n## Why\nPeople ask for it.\n')
    await again()
    expect(rows()).toContain('Send a receipt by mail | no tasks yet | no spec yet')
    expect(heading()).toBe('Add gift cards')
    world.remove('openspec/changes/add-gift-cards')
    await again()
    expect([rows().length, heading()]).toEqual([6, 'Show prices with tax'])
  })
})

describe('a change', () => {
  it('says what becomes of each requirement, what is new in it, and how it will read', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    expect([heading(), words($('.top-line .pill'))]).toEqual(['Add discount codes', 'Ready to build'])
    expect($$('.steps li').map((el) => `${words($('b', el))} ${el.dataset.is}`)).toEqual(['Write done', 'Check done', 'Build now', 'Take in todo', 'Archive todo'])
    expect($$('.req').map((el) => `${words($('h3', el))} ${words($('fd-badge', el))}`)).toEqual(['Valid codes New', 'One code per order New', 'Order total Changed'])
    const total = $$('.req')[2]
    expect($$('.says ins', total).map(words).join(' ')).toContain('less the percentage of its discount code')
    expect($$('.cases li', total).map((el) => el.dataset.how)).toEqual(['same', 'new'])
    await key(document.body, 'c')
    expect([$$('.req ins, .req del, .req fd-badge').length, $('.how').value]).toEqual([0, 'after'])
    await key(document.body, 'c')
  })

  it('has its tabs turned on a Mac whose keyboard writes [ with Option', async () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    await open({ context: { change: 'add-discount-codes' } })
    const now = () => words($('.tabs [aria-selected="true"]'))
    const first = now()
    await key(document.body, ']', { code: 'Digit6', altKey: true }) // German
    expect(now()).not.toBe(first)
    await key(document.body, '[', { code: 'BracketLeft', altKey: true }) // Italian
    expect(now()).toBe(first)
    platform.mockRestore()
  })

  it('has its papers and tasks in tabs, and the facts beside them', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    expect(tabs()).toEqual(['Requirements3', 'Proposal', 'Design', 'Tasks0/7'])
    await until(() => expect(facts()).toMatchObject({ Checked: 'OpenSpec finds nothing wrong' }))
    expect(facts()).toMatchObject({ 'Also changes Order total': expect.stringContaining('Add gift cards'), 'In the code': expect.stringMatching(/src\/discounts\.ts ?not there yet/), 'Its folder': expect.stringContaining('Not committed yet') })
    await tab('Proposal')
    expect($('fd-markdown').text).toContain('Codes already go out by mail')
    await key(document.body, ']')
    await key(document.body, ']')
    expect(words($('.tabs [aria-selected="true"]'))).toBe('Tasks0/7')
    expect([$$('.tasks h3').map(words), $$('.tasks li').length]).toEqual([['Codes', 'The total', 'The page'], 7])
  })

  it('goes to New run with its goal in the words of its files', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    press('Build it')
    expect(asked('startRun')).toEqual([{ goal: expect.stringMatching(/^Add discount codes\n\nBuild the OpenSpec change in openspec\/changes\/add-discount-codes: its proposal says why/) }])
    await key(document.body, 'b')
    expect(asked('startRun')).toHaveLength(2)
  })

  it('has its run beside it, and the tests that have the names of its scenarios', async () => {
    await open({ context: { change: 'search-while-typing' } })
    await until(() => expect(tabs()).toEqual(['Requirements2', 'Proposal', 'Design', 'Tasks5/9', 'Tests2/3']))
    expect(facts()['Its run']).toMatch(/^At work ?1 of 3 tasks done, \d+m\d\ds$/)
    await tab('Tests')
    expect($$('.proof tbody tr').map(words)).toEqual(['Three letterstests/search.test.ts:4', 'A late answertests/search.test.ts:8', 'A typing mistakeNo test has this name'])
    press('Open its run')
    await until(() => expect(asked('open')).toEqual([{ panel: 'selected-run' }]))
    expect(forge.selection.pick.mock.calls).toEqual([[{ run: 'run-search-while-typing' }]])
  })

  it('asks for the tests that its run left out, once that is done', async () => {
    await open({ before: ({ runs }) => runs.forEach((run) => run.key === 'run-search-while-typing' && Object.assign(run, { at_work: null, counts: { MERGED: 3 }, task_statuses: run.task_statuses.map(({ id }) => ({ id, status: 'MERGED' })), verification_status: 'PASS', final_review: 'PASS' })), context: { change: 'search-while-typing', tab: 'tests' } })
    press('Ask for one')
    expect(asked('startRun')).toEqual([{ goal: expect.stringContaining('- A typing mistake (search, “Nothing found”)'), after: 'run-search-while-typing' }])
  })

  it('says what is wrong with it, where that is', async () => {
    await open({ before: ({ put }) => put('openspec/changes/save-several-addresses/specs/accounts/spec.md', '## MODIFIED Requirements\n### Requirement: Password by mail\nThe system SHALL send a link.\n'), context: { change: 'save-several-addresses' } })
    expect(words($('.top-line .pill'))).toBe('To mend')
    expect($$('.req .fault').map(words)[0]).toMatch(/scenario/i)
    expect(button('Build it', $('.head-row'))).toBeUndefined()
    await until(() => expect(facts().Checked).toMatch(/^\d things? to mend/))
    press('More')
    expect(item('Build it as it is')).toBeTruthy()
  })
})

describe('the archive', () => {
  const NAME = 'keep-cart-on-failed-payment'
  const folder = () => `${today()}-${NAME}`

  it('is written by OpenSpec, once the person said yes', async () => {
    await open({ context: { change: NAME } })
    expect($$('.archiving li').map((el) => $$('span, small', el).map(words).join(' '))).toEqual(['specs/cart/spec.md 1 changed requirement', 'specs/payments/spec.md 1 new requirement', `changes/archive/${folder()} its folder moves`])
    world.answer = 'no'
    press('Archive it')
    await settled()
    expect([world.asked.filter(([name]) => name === 'archive'), heading(), world.text(`openspec/changes/${NAME}/proposal.md`) !== null]).toEqual([[['archive', { change: NAME }]], 'Keep cart on failed payment', true])
    expect(asked('toast')).toEqual([])

    world.answer = 'yes'
    press('Archive it')
    await until(() => expect(asked('toast')).toEqual([{ title: 'Archived Keep cart on failed payment', lamp: 'green' }]))
    await settled()
    expect([window.page.section, window.page.shown]).toEqual(['archive', { kind: 'old', folder: folder() }])
    expect(words($('.notice p'))).toBe('Archived, and not committed yet: 7 files in openspec/')
    expect(world.text('openspec/specs/payments/spec.md')).toContain('### Requirement:')
  })

  it('goes into one commit with the specs that it wrote', async () => {
    press('Commit them')
    const [{ line }] = typed()
    expect(line).toBe(`git add -- openspec/changes/archive/${folder()} openspec/changes/${NAME} openspec/specs/cart openspec/specs/payments; git commit -m "Archive ${NAME}" -- openspec/changes/archive/${folder()} openspec/changes/${NAME} openspec/specs/cart openspec/specs/payments`)
    for (const one of line.split('; ')) world.git(...one.replace(/"[^"]*"/, 'message').split(' ').slice(1))
    await again()
    expect([$('.notice'), world.git('status', '--porcelain', '--', `openspec/changes/${NAME}`, 'openspec/specs')]).toEqual([null, ''])
  })

  it('leaves somebody where they went while OpenSpec was at it', async () => {
    // begins has OpenSpec archive the change, and end only once the function that it gives is called.
    const begins = async () => {
      await open({ context: { change: NAME } })
      const { openspec } = world
      let ends
      const end = new Promise((done) => (ends = done))
      world.openspec = async (args, root) => {
        const answer = openspec(args, root)
        if (args[0] === 'archive') await end
        return answer
      }
      press('Archive it')
      await drawn()
      return async () => (ends(), settled())
    }
    let ends = await begins()
    window.page.open({ kind: 'change', name: 'add-discount-codes' })
    await ends()
    expect([heading(), window.page.section]).toEqual(['Add discount codes', 'changes'])
    expect(asked('toast').map(({ title }) => title)).toEqual(['Archived Keep cart on failed payment'])

    ends = await begins()
    emit('files.changed', { folder: 'openspec' }) // the app tells of the files before OpenSpec has ended
    await until(() => expect(window.page.shown).toEqual({ kind: 'old', folder: folder() }))
    window.page.show('changes')
    await ends()
    expect([heading(), window.page.section]).toEqual(['Keep cart on failed payment', 'changes'])
  })

  it('says in its own words why it would not', async () => {
    await open({ context: { change: NAME } })
    world.openspec = () => ({ code: 1, stderr: '', stdout: JSON.stringify({ archive: null, status: [{ severity: 'error', code: 'x', message: 'The schema “own” has no specs artifact.', fix: 'Pass --skip-specs.' }] }) })
    press('Archive it')
    await settled()
    expect(words($('.trouble'))).toBe('OpenSpec did not archive it. The schema “own” has no specs artifact. Pass --skip-specs.')
    expect(heading()).toBe('Keep cart on failed payment')
  })

  it('takes the branch that has the work, and OpenSpec on this computer', async () => {
    await open({ before: ({ git }) => git('switch', '-q', '-c', 'try'), context: { change: NAME } })
    press('Switch to main')
    expect(typed()).toEqual([{ line: 'git switch main', title: 'Switch to main' }])
    await open({ before: (one) => (one.openspec = null), context: { change: NAME } })
    await until(() => expect(button('Archive it').disabled).toBe(true))
    press('Install it in a terminal')
    expect(typed().at(-1).line).toBe('npm install -g @fission-ai/openspec@latest')
    world.openspec = () => ({ code: 0, stderr: '', stdout: '{"items":[{"issues":[]}]}' })
    press('I have it now')
    await until(() => expect(button('Archive it').disabled).toBe(false))
  })

  it('has each change as it was, with the specs that it changed', async () => {
    await open({ context: { show: 'archive' } })
    expect([groups(), rows()]).toEqual([[expect.stringMatching(/20\d\d1$/), expect.stringMatching(/20\d\d1$/)], [expect.stringContaining('Cancel an order'), expect.stringContaining('First version')]])
    await key($('#rows'), 'Home')
    await settled()
    expect([heading(), facts()['The spec it changed'], facts()['Its run']]).toEqual(['Cancel an order', 'orders', expect.stringMatching(/^In main/)])
    press('orders', $('.facts'))
    await settled()
    expect([heading(), window.page.section]).toEqual(['orders', 'archive'])
    press('Back')
    await settled()
    expect(heading()).toBe('Cancel an order')
  })
})

describe('a spec', () => {
  it('says what changed each requirement, which has a test, and what is about to change it', async () => {
    await open({ context: { spec: 'orders', requirement: 'Cancelling an order' } })
    expect([heading(), $('[data-found]')?.dataset.requirement]).toEqual(['orders', 'Cancelling an order'])
    const cancel = $$('.req').find(({ dataset }) => dataset.requirement === 'Cancelling an order')
    await until(() => expect($('footer .mono', cancel)).toBeTruthy())
    expect(words($('footer', cancel))).toMatch(/^Cancel an order, .*Its scenario has a test ?tests\/orders\.test\.ts$/)
    expect(facts()['Changes that touch it']).toMatch(/Add discount codes.*Add gift cards|Add gift cards.*Add discount codes/)
    await tab('What changed it')
    expect($$('.past li').map((el) => words($('button', el)))).toEqual(['Cancel an order', 'First version'])
    press('Cancel an order')
    await settled()
    expect(heading()).toBe('Cancel an order')
  })

  it('leads to the map where there is one', async () => {
    app.openers = [{ extension: 'architecture' }]
    await emit('openers.changed')
    await open({ context: { spec: 'orders' } })
    press('See it on the map')
    expect(asked('open')).toEqual([{ extension: 'architecture', panel: 'map', context: { tab: 'specs' } }])
    app.openers = []
    await emit('openers.changed')
  })
})

describe('opened from somewhere else', () => {
  it('shows the change of a run, one that is archived, or says that it is gone', async () => {
    await open({ context: { run: 'run-show-prices-with-tax' } })
    expect(heading()).toBe('Show prices with tax')
    await emit('opened', { context: { change: 'cancel-an-order' }, from: null })
    await settled()
    expect([heading(), window.page.shown.kind]).toEqual(['Cancel an order', 'old'])
    await emit('opened', { context: { change: 'something-else' }, from: null })
    expect(asked('toast')).toEqual([{ title: 'Something else is not here any more', lamp: 'off' }])
    expect(heading()).toBe('Cancel an order')
  })
})

describe('an AI that asks the page', () => {
  const ask = async (topic, data = {}) => {
    world.bridge.bus.send.mockClear()
    await emit('bus.message', { topic, data: { project: world.project.id, ask: '7', ...data } })
    return world.bridge.bus.send.mock.calls.map(([{ data: said }]) => said)
  }

  it('hears what is before the person, and can bring something there', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    expect(await ask('where')).toEqual([{ ask: '7', words: expect.stringMatching(/^Before the person is the change add-discount-codes \(“Add discount codes”\), in openspec\/changes\/add-discount-codes: Ready to build\./) }])
    expect(await ask('show', { what: { spec: 'cart' } })).toEqual([{ ask: '7', shown: true }])
    await settled()
    expect(heading()).toBe('cart')
    expect(await ask('where', { project: 'another' })).toEqual([])
  })

  it('brings nothing while the person writes, or while the page is out of sight', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    $('#find input').focus()
    expect(await ask('show', { what: { spec: 'orders' } })).toEqual([{ ask: '7', shown: false }])
    expect(heading()).toBe('cart')
    hasFocus.mockRestore()
    await emit('visible.changed', { visible: false })
    expect(await ask('where')).toEqual([])
    await emit('visible.changed', { visible: true })
  })
})

describe('where there is less', () => {
  it('a project without OpenSpec says how to begin, and has its changes once they are there', async () => {
    await open({ before: ({ move }) => move('openspec', 'away') })
    expect([$('#app').hidden, words($('#nothing h1'))]).toEqual([true, 'Shop has no specs yet'])
    press('Set it up in a terminal')
    expect(typed()).toEqual([{ line: 'openspec init', title: 'Set up OpenSpec' }])
    world.move('away', 'openspec')
    await again()
    expect([$('#app').hidden, rows().length]).toEqual([false, 6])
  })

  it('a folder with nothing in it yet says what comes', async () => {
    await open({ before: ({ remove, put }) => (remove('openspec'), put('openspec/config.yaml', 'schema: spec-driven\n')) })
    await key(document.body, '1')
    expect([words($('#pane h1')), $('#left fd-empty').getAttribute('heading')]).toEqual(['No change is open', 'No open changes'])
    await key(document.body, '2')
    expect(words($('#pane h1'))).toBe('No specs yet')
  })

  it('a project without git shows the rest', async () => {
    await open({ before: ({ remove }) => remove('.git'), context: { change: 'save-several-addresses' } })
    expect([rows().length, facts()['Its folder']]).toEqual([6, expect.stringContaining('No git repository')])
  })

  it('what cannot be read is told, and what was read stays', async () => {
    await open()
    const { list } = world.bridge.files
    world.bridge.files.list = async () => Promise.reject(Object.assign(new Error('the folder does not answer'), { kind: 'failed' }))
    await again()
    expect([words($('.strip')), rows().length]).toEqual([expect.stringContaining('the folder does not answer'), 6])
    world.bridge.files.list = list
    press('Try again')
    await until(() => expect($('.strip')).toBeNull())
  })
})
