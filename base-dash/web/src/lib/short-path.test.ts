import { describe, expect, it } from 'vitest'
import { shortPath } from './short-path'

describe('shortPath', () => {
  it('writes the home folder with ~, on Linux and on a Mac', () => {
    expect(shortPath('/home/dana/code/shop')).toBe('~/code/shop')
    expect(shortPath('/Users/dana/code/shop')).toBe('~/code/shop')
    expect(shortPath('/home/dana')).toBe('~')
  })

  it('leaves out the long folders of nvm', () => {
    expect(shortPath('/home/dana/.nvm/versions/node/v24.1.0/bin/codex')).toBe('~/.nvm/…/v24.1.0/bin/codex')
  })

  it('leaves any other path as it is', () => {
    expect(shortPath('/srv/homes/shop')).toBe('/srv/homes/shop')
    expect(shortPath('src/home/page.ts')).toBe('src/home/page.ts')
    expect(shortPath(undefined)).toBe('')
  })
})
