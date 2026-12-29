import { describe, expect, it } from 'vitest'
import { unreadOf } from './config'

describe('unreadOf', () => {
  const file = '/home/u/.config/forge/decide.json'
  const said = (error: string) => unreadOf([error])[0]

  it('says where a file has its slip, and that all of the file goes with it', () => {
    expect(said(`${file}: not valid JSON (Expecting value: line 2 column 1 (char 14))`)).toEqual({ file, why: 'Not valid JSON at line 2, column 1: Expecting value.', whole: true })
    expect(said(`${file}: 'utf-8' codec can't decode byte 0xe9 in position 2: invalid continuation byte`)).toEqual({ file, why: 'It is not UTF-8 text.', whole: true })
    expect(said(`${file}: [Errno 13] Permission denied: '${file}'`)).toEqual({ file, why: 'Permission denied.', whole: true })
    expect(said(`${file}: not a JSON object`)).toEqual({ file, why: 'Not a JSON object.', whole: true })
    expect(said('C:\\Users\\u\\forge\\decide.json: not a JSON object').file).toBe('C:\\Users\\u\\forge\\decide.json')
  })

  it('keeps apart one setting that is wrong, and says each thing once', () => {
    const drift = `${file}: gates.drift.mode 'maybe' is not one of off, shadow, on`
    const word = "user profile 'word' is not an object; skipped"
    expect(unreadOf([drift, word, drift])).toEqual([
      { file, why: "gates.drift.mode 'maybe' is not one of off, shadow, on", whole: false },
      { file: null, why: "User profile 'word' is not an object; skipped", whole: false },
    ])
  })
})
