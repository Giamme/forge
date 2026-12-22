import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { aboutBoard, aboutFrame, boardIn, goalOf } from '../../../internal/extensions/builtin/design/doc/goal.js'
import { fakeBridge } from './fake-bridge.js'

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
    expect(goal).toMatch(/^Build the screens of the design board "Shop" \(design\/boards\/shop\)\.\n\nFor who buys tea on a train\./)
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

describe('what goes with a message', () => {
  it('says where a frame and its tokens are', () => {
    expect(aboutFrame(shop, shop.frame('home'))).toBe(
      'A frame of the design board "Shop", which the picture shows. Home: design/boards/shop/frames/home.html (390 × 844), The first screen\nThe colours, type and spacing it uses are in design/boards/shop/tokens.css.',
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
