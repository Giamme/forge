// The kit's surface that pans and zooms: where it goes to show something.
import { beforeEach, describe, expect, it } from 'vitest'
import { stage } from '../../../internal/extensions/kit/stage.js'

let s
const at = () => Object.values(s.at).map((n) => Math.round(n * 100) / 100)

beforeEach(() => {
  const view = document.createElement('div')
  Object.defineProperties(view, { clientWidth: { value: 600 }, clientHeight: { value: 400 } })
  s = stage(view, view.appendChild(document.createElement('div')), { padding: 50 })
})

describe('show', () => {
  const box = (x, y, width = 100, height = 100) => ({ x, y, width, height })
  it('leaves the view alone when the thing is in it', () => {
    s.show(box(480, 290), { smooth: false })
    expect(at()).toEqual([0, 0, 1])
  })
  it('puts what is out of it in the middle, at the same zoom', () => {
    s.show(box(900, 0), { smooth: false })
    expect(at()).toEqual([-650, 150, 1])
  })
  it('with near, goes no further than it must', () => {
    s.show(box(900, 200), { smooth: false, near: true })
    expect(at()).toEqual([-450, 0, 1])
    s.show(box(200, -300), { smooth: false, near: true })
    expect(at()).toEqual([-150, 350, 1])
  })
  it('fits in what is larger than the view', () => {
    s.show(box(0, 0, 1000, 300), { smooth: false, near: true })
    expect(at()).toEqual([50, 125, 0.5])
  })
  it('centres on the one axis on which the thing takes nearly all of the room', () => {
    s.show(box(700, 10, 100, 340), { smooth: false, near: true })
    expect(at()).toEqual([-250, 20, 1])
  })
})
