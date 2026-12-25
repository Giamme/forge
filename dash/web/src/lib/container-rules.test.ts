import { afterEach, describe, expect, it, vi } from 'vitest'
import { asDrawn } from './container-rules'

describe('asDrawn', () => {
  it('leaves a class whose name is the rule', () => {
    const says = String.raw`{ .\[\@container_panel_\(max-height\:260px\)\]\:hidden { display: none } }`
    expect(asDrawn(`@container panel (height <= 260px) ${says}`, 1.25)).toBe(`@container panel (height <= 325px) ${says}`)
  })

  it('scales what a rule asks of its container, in the rules within it too, and nothing of what it says', () => {
    const rule = '@container home not (width >= 920px) { .row { width: 920px } @container (300px <= width < 400.5px) { .row { gap: 8px } } }'
    expect(asDrawn(rule, 1.25)).toBe(
      '@container home not (width >= 1150px) { .row { width: 920px } @container (375px <= width < 500.625px) { .row { gap: 8px } } }',
    )
  })
})

describe('tellContainers', () => {
  const SHEET = '@layer utilities { .plain { width: 10px } @container panel (max-height: 260px) { .empty { display: none } } }'
  const heads = (sheet: HTMLStyleElement) => (sheet.sheet!.cssRules[0] as CSSGroupingRule).cssRules[1].cssText.split('{')[0].trim()

  // A browser as it takes the probe: its rule holds, or not, and 100cqi are so many pixels.
  const engine = (holds: boolean, width: number) => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      el instanceof HTMLElement && 'fdProbe' in el.dataset ? ({ zIndex: holds ? '1' : 'auto' } as CSSStyleDeclaration) : real(el, pseudo),
    )
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
  }

  const start = async () => {
    vi.resetModules()
    const sheet = document.createElement('style')
    sheet.textContent = SHEET
    document.head.append(sheet)
    return { sheet, tell: (await import('./container-rules')).tellContainers }
  }

  afterEach(() => {
    vi.restoreAllMocks()
    document.head.replaceChildren()
    document.documentElement.removeAttribute('style')
  })

  it('tells the rules as drawn where the browser takes them so, and anew at every size', async () => {
    engine(true, 100)
    const { sheet, tell } = await start()
    tell(0.9)
    expect(heads(sheet)).toMatch(/\b234px\)$/)
    tell(1.25)
    expect(heads(sheet)).toMatch(/\b325px\)$/)
    tell(1)
    expect(heads(sheet)).toMatch(/\b260px\)$/)
    expect(document.documentElement.style.getPropertyValue('--fd-cqi')).toBe('')
    expect(document.body.childElementCount).toBe(0)
  })

  it('leaves them as they are elsewhere', async () => {
    engine(false, 100)
    const { sheet, tell } = await start()
    tell(1.25)
    expect(heads(sheet)).toMatch(/\b260px\)$/)
    expect(document.documentElement.style.getPropertyValue('--fd-cqi')).toBe('')
  })

  it('says how much of 100cqi is meant where the browser scales it twice', async () => {
    engine(false, 50)
    const { sheet, tell } = await start()
    tell(1.25)
    expect(heads(sheet)).toMatch(/\b260px\)$/)
    expect(document.documentElement.style.getPropertyValue('--fd-cqi')).toBe('0.8')
  })
})
