import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { aboutBoard, aboutFrame, boardIn, goalFor, goalOf } from '../../../internal/extensions/builtin/design/doc/goal.js'
import { bringNew } from '../../../internal/extensions/builtin/design/doc/landing.js'
import { captureOf } from './captured.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const page = (body) => `<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../tokens.css" /></head>\n  <body>${body}</body>\n</html>\n`

let shop
beforeEach(async () => {
  const { bridge } = fakeBridge({
    'shop/board.json': JSON.stringify({
      forge_design_board: 1,
      name: 'Shop',
      about: 'For who buys tea on a train.',
      tokens: 'tokens.css',
      frames: [
        { id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844, note: 'The first screen' },
        { id: 'bag', title: 'Bag', file: 'frames/bag.html', x: 500, y: 0, width: 390, height: 844 },
        { id: 'button', title: 'Button', file: 'components/button.html', x: 0, y: 1000, width: 200, height: 80 },
      ],
    }),
    'shop/tokens.css': ':root { --accent: #2f5fd0; }\n',
    'shop/frames/home.html': page('<a href="bag.html">Buy</a>'),
    'shop/frames/bag.html': page('<h1>Bag</h1>'),
    'shop/components/button.html': page('<a class="button">Buy</a>'),
    'shop/comments.json': JSON.stringify({
      comments: [
        { id: 'a', frame: 'home', x: 10, y: 10, text: 'Say what\n it costs', done: false },
        { id: 'b', frame: 'bag', x: 10, y: 10, text: 'Fixed long ago', done: true },
      ],
    }),
  })
  shop = await Board.open(bridge, 'shop')
})

describe('the goal of a run', () => {
  it('names the board, its screens in their order, and what they share', () => {
    const goal = goalOf(shop)
    expect(goal).toMatch(/^Build the screens of the design board "Shop" \(design\/boards\/shop\)\n\nFor who buys tea on a train\./)
    expect(goal).toContain('- Home: design/boards/shop/frames/home.html (390 × 844), The first screen\n- Bag: design/boards/shop/frames/bag.html (390 × 844)\n')
    expect(goal).toContain('The links between the pages are the flow')
    expect(goal).toContain('design/boards/shop/tokens.css')
    expect(goal).toContain('- On Home: Say what it costs')
    // A component's page is no screen, and a note that is answered is no work.
    expect(goal).not.toContain('- Button')
    expect(goal).not.toContain('Fixed long ago')
  })

  it('is about the frames that were picked', () => {
    const goal = goalOf(shop, [shop.frame('bag')])
    expect(goal).toMatch(/^Build a screen of the design board/)
    expect(goal).not.toContain('home.html')
    expect(goal).not.toContain('Say what it costs')
  })
})

describe('the goal of a run that changes what the app has', () => {
  const came = page('<main class="app"><h1>Orders</h1><button class="go" style="padding: 8px">Buy</button><p class="hint">Old words</p></main>')
  const now = came.replace('>Buy<', '>Order<').replace('padding: 8px', 'padding: 12px').replace('<p class="hint">Old words</p>', '<section class="empty"><b>Nothing yet</b></section>').replace('</head>', '<style>.empty { gap: 4px; }</style></head>')
  const open = async (more = {}, frames = [{ id: 'orders', title: 'Orders', file: 'frames/orders.html', width: 1280 }, { id: 'orders-390', title: 'Orders, phone', file: 'frames/orders.html', width: 390 }]) => {
    const source = { url: 'http://localhost:5173/orders', route: '/orders', files: ['src/pages/orders.tsx', 'src/parts/Row.tsx'], export: 'Orders', commit: 'abcdef1' }
    const { bridge } = fakeBridge(Object.fromEntries(Object.entries({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: frames.map((frame, i) => ({ x: i * 1500, y: 0, height: 800, source, ...frame })) }),
      'shop/tokens.css': ':root { --accent: #111; }\n',
      'shop/frames/orders.html': now,
      'shop/imported/orders.html': came,
      'shop/imported/orders.css': ':root { --accent: #2f5fd0; }\n.go { color: red; }\n',
      ...more,
    }).filter(([, text]) => text !== undefined)))
    return Board.open(bridge, 'shop')
  }

  it('names the route and the files of each screen, and what the board has otherwise by now', async () => {
    const board = await open()
    const goal = await goalFor(board)
    expect(goal).toMatch(/^Change the screens of the app to what the design board "Shop" \(design\/boards\/shop\) shows\n/)
    expect(goal).toContain('- Orders and Orders, phone: /orders, made by src/pages/orders.tsx (Orders), src/parts/Row.tsx\n')
    for (const line of ['“Buy” says “Order”', 'empty is new', 'Old words is gone', 'Order: padding 8px → 12px', '--accent #2f5fd0 → #111', '.empty is new: gap 4px']) expect(goal).toContain(`  - ${line}\n`)
    expect(goal.match(/“Buy”/g)).toHaveLength(1)
    // The page of a run knows the board and its frames by the first of it.
    expect(boardIn(goal.slice(0, 500))).toEqual({ board: 'shop', files: ['frames/orders.html'] })
    expect(aboutFrame(board, board.frame('orders'))).toContain('/orders, made by src/pages/orders.tsx (Orders)')
  })

  it('says that nothing is another where nobody changed it, and no word of it where nobody kept how it was', async () => {
    expect(await goalFor(await open({ 'shop/frames/orders.html': came, 'shop/tokens.css': ':root { --accent: #2f5fd0; }\n' }))).toContain('It is on the board as it was in the app.')
    const bare = await open({ 'shop/imported/orders.html': undefined, 'shop/imported/orders.css': undefined })
    expect(await goalFor(bare)).toContain('src/pages/orders.tsx')
    expect(await goalFor(bare)).not.toMatch(/otherwise|as it was/)
  })

  it('tells what became of a screen that was brought in from a running app, and that its code moved on', async () => {
    serveFiles()
    const css = ':root { --accent: #2f5fd0; }\n.go { color: var(--accent); padding: 8px; }\n.row { gap: 4px; }\n'
    const shot = captureOf([{ id: 'orders', route: '/orders', title: 'Orders', hints: [{ component: 'Orders', file: 'src/pages/orders.tsx' }], views: [{ body: '<main class="row"><h1>Orders</h1><button class="go">Buy</button></main>', css }] }])
    const project = fakeBridge({}, { rooted: true })
    const { name } = await bringNew(project.bridge, shot, { title: 'Shop' })
    const changed = []
    const board = await Board.open({ ...project.bridge, act: async (what, { commit }) => (changed.push([what, commit]), { code: 0, stdout: 'src/pages/orders.tsx\0README.md\0' }) }, name)
    const as = (goal) => goal.split('\n').filter((line) => /^ {2}/.test(line))
    const goal = await goalFor(board)
    expect(goal).toContain('- Orders: /orders, made by src/pages/orders.tsx')
    expect(changed).toEqual([['changed', 'a'.repeat(40)]])
    expect(as(goal)).toEqual([expect.stringMatching(/^ {2}Its code moved on since it was drawn from it: src\/pages\/orders\.tsx\./), '  It is on the board as it was in the app.'])

    const draft = board.draft()
    const file = 'frames/orders.html'
    const sheet = [...board.texts].find(([path, text]) => path.endsWith('.css') && text.includes('padding: 8px'))?.[0]
    expect(sheet).toBeTruthy()
    draft.write(file, board.text(file).replace('>Buy<', '>Order<'))
    draft.write(sheet, board.text(sheet).replace('padding: 8px', 'padding: 12px'))
    board.commit(draft, { title: 'Change it', by: 'You' })
    await board.busy
    // Where git cannot be asked, the rest is told all the same.
    board.bridge = { ...project.bridge, act: async () => { throw new Error('no git') } }
    expect(as(await goalFor(board))).toEqual(['  What the board has otherwise than the app had:', '  - “Buy” says “Order”', '  - .go: padding 8px → 12px'])
  })

  it('builds the screens that the app does not have, beside those that it has', async () => {
    const goal = await goalFor(await open({ 'shop/frames/bag.html': page('<h1>Bag</h1>') }, [{ id: 'orders', title: 'Orders', file: 'frames/orders.html', width: 1280 }, { id: 'bag', title: 'Bag', file: 'frames/bag.html', width: 1280, source: undefined }]))
    expect(goal).toMatch(/^Build the screens of the design board/)
    expect(goal).toMatch(/do not build them a second time:\n- Orders: /)
    expect(goal).not.toMatch(/- Bag: .*made by/)
  })

  it('names the components that the code has with how to use them, and only the others are to be built', async () => {
    const board = await open({
      'shop/frames/orders.html': page('<main><button class="button" data-component="button" data-kind="quiet">Buy</button><i class="chip" data-component="chip">New</i></main>'),
      'shop/components/button.html': page('<link rel="stylesheet" href="../components.css" /><button class="button" data-component="button" data-kind="primary">Go</button>'),
      'shop/components/chip.html': page('<i class="chip" data-component="chip">Chip</i>'),
      'shop/components/lost.html': page('<i class="lost" data-component="lost">Lost</i>'),
      'shop/components.css': '.button { padding: 4px; }\n.button[data-kind="quiet"] { color: gray; }\n',
      'shop/components.json': JSON.stringify({ forge_design_components: 1, components: { button: { about: 'What can be pressed', source: { file: 'src/ui/Button.tsx', export: 'Button', import: "import { Button } from '@/ui/Button'" } }, lost: { source: { file: 'src/ui/Lost.tsx' } } } }),
    })
    const goal = await goalFor(board)
    expect(goal).toContain("do not draw them again:\n- button: `import { Button } from '@/ui/Button'` (src/ui/Button.tsx). What can be pressed. It takes kind (primary or quiet), its words between the tags.\n\n")
    expect(goal).toContain('is in design/boards/shop/components: chip')
    expect(goal).not.toContain('Lost.tsx')
  })

  it('says where the project keeps the tokens that the board has from it', async () => {
    const board = await open()
    await board.bridge.store.set({ key: 'look:shop', scope: 'project', value: { takes: [{ files: ['src/theme.css'], said: {} }] } })
    expect(await goalFor(board)).toContain('The project keeps them in src/theme.css')
  })

  it('has room in what a run takes, however much changed: the files say the rest', async () => {
    const many = (n, say) => page(`<main>${Array.from({ length: n }, (_, i) => `<p class="row-${i}" style="padding: ${say(i)}px">${'Some words '.repeat(12)}${say(i)}</p>`).join('')}</main>`)
    const files = Object.fromEntries(Array.from({ length: 30 }, (_, n) => [[`shop/frames/s${n}.html`, many(40, (i) => i + 1)], [`shop/imported/s${n}.html`, many(40, (i) => i)]]).flat())
    const goal = await goalFor(await open(files, Array.from({ length: 30 }, (_, n) => ({ id: `s${n}`, title: `Screen ${n}`, file: `frames/s${n}.html`, width: 1280 }))))
    expect(goal.length).toBeLessThanOrEqual(9000)
    for (const words of ['- Screen 29: /orders, made by', 'compare the page with design/boards/shop/imported/s29.html', 'Match the frames']) expect(goal).toContain(words)
  })
})

describe('what goes with a message', () => {
  it('says where a frame and its tokens are', () => {
    expect(aboutFrame(shop, shop.frame('home'))).toBe(
      'A frame of the design board "Shop". Home: design/boards/shop/frames/home.html (390 × 844), The first screen\nThe colours, type and spacing it uses are in design/boards/shop/tokens.css.',
    )
  })

  it('says what a whole board holds, without asking to build it', () => {
    const words = aboutBoard(shop)
    expect(words).toContain('- Bag: design/boards/shop/frames/bag.html (390 × 844)')
    expect(words).not.toMatch(/^Build/)
  })
})

describe('boardIn', () => {
  it('finds the board a goal names, and the frames of it', () => {
    expect(boardIn(goalOf(shop))).toEqual({ board: 'shop', files: ['frames/home.html', 'frames/bag.html'] })
    expect(boardIn(`Look at this.\n\n---\n\n${aboutFrame(shop, shop.frame('bag'))}`)).toEqual({ board: 'shop', files: ['frames/bag.html'] })
  })

  it('takes the name as it is written, up to the end of a sentence', () => {
    expect(boardIn('Build design/boards/check-out.v2.')).toEqual({ board: 'check-out.v2', files: [] })
    expect(boardIn('Build "design\\boards\\Shop\\frames\\home.html"')).toEqual({ board: 'Shop', files: ['frames/home.html'] })
    expect(boardIn('design/boards/a/frames/x.html and design/boards/b/frames/y.html')).toEqual({ board: 'a', files: ['frames/x.html'] })
  })

  it('finds none in a goal that names none', () => {
    for (const goal of ['', undefined, 'Make the boards better', 'Read design/boards first', 'See design/boards/ and design/boards/../secrets']) expect(boardIn(goal), String(goal)).toBeNull()
  })
})
