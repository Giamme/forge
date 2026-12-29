// Imagine's work on files: what a picture is called, which shape and size it gets, what its first bytes say, the mark that
// a model made it, and the rows of the wall.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { fileName, free, made, titleOf } from '../../../extensions/imagine/library/names.js'
import { canvas, canvasOf, fileOf, smallOf, usual, within, writable } from '../../../extensions/imagine/pictures/canvas.js'
import { cropOf, fit, gains, sizeOf } from '../../../extensions/imagine/pictures/fit.js'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { marked } from '../../../extensions/imagine/pictures/mark.js'
import { Project, folderOf } from '../../../extensions/imagine/pictures/project.js'
import { SHAPES, ratioOf, shapeById, shapeOf, sized } from '../../../extensions/imagine/pictures/shapes.js'
import { beside, rowsOf } from '../../../extensions/imagine/view/rows.js'
import { bytes, dayOf, lasts } from '../../../extensions/imagine/view/words.js'
import { png } from '../../e2e/comfy.mjs'
import { browser, drawing, written } from './imagine-world.js'

const TYPE = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia'
const textOf = (data) => new TextDecoder('latin1').decode(data)
const read = async (blob) => new Uint8Array(await blob.arrayBuffer())

beforeEach(drawing)

describe('a name', () => {
  it('comes from the words that say what is on the picture', () => {
    expect(fileName('A red enamel kettle on a wooden table, morning light')).toBe('red-enamel-kettle-wooden')
    expect(fileName('Una vecchia bicicletta rossa. Luce del pomeriggio')).toBe('vecchia-bicicletta-rossa')
    expect(fileName('Ein Fahrrad in Zürich')).toBe('ein-fahrrad-zurich')
    expect(fileName('湖の上の月')).toBe('湖の上の月')
    expect(fileName('ガラスの瓶、赤いテーブル。朝')).toBe('ガラスの瓶')
    expect(fileName('of the')).toBe('of-the')
    expect(fileName('!!')).toBe('picture')
    expect(fileName('x'.repeat(90))).toHaveLength(40)
  })

  it('is one that is free, and says how wide a smaller file is', () => {
    const taken = (path) => ['a/hero.webp', 'a/hero-2.webp', 'a/hero-600.webp'].includes(path)
    expect(free('a/hero.webp', taken)).toBe('a/hero-3.webp')
    expect(free('a/new', taken)).toBe('a/new')
    expect(made('a/hero.png', { kind: 'webp', width: 600, was: 1200 }, taken)).toBe('a/hero-600-2.webp')
    expect(made('a/hero.png', { kind: 'webp', width: 1200, was: 1200 }, taken)).toBe('a/hero-1200.webp')
    expect(made('a/other.png', { kind: 'webp', width: 1200, was: 1200 }, taken)).toBe('a/other.webp')
    // In the place of the old one it keeps the name, but for the ending.
    expect(made('a/hero.webp', { kind: 'webp', width: 300, was: 1200, instead: true }, taken)).toBe('a/hero.webp')
    expect(made('a/other.png', { kind: 'webp', width: 300, was: 1200, instead: true }, taken)).toBe('a/other.webp')
    expect(made('a/hero.png', { kind: 'webp', width: 300, was: 1200, instead: true }, taken)).toBe('a/hero-300.webp')
  })

  it('is cut between two words where a line is short', () => {
    expect(titleOf('A lighthouse on a cliff above the sea', 24)).toBe('A lighthouse on a cliff…')
    expect(titleOf('  A \n kettle ')).toBe('A kettle')
  })
})

describe('a shape', () => {
  it('is one that the model can draw', () => {
    for (const { id, width, height } of SHAPES) {
      expect([width % 16, height % 16], id).toEqual([0, 0])
      expect(width * height, id).toBeLessThanOrEqual(1024 * 1024)
      expect(shapeOf(shapeById(id)).id).toBe(id)
    }
    expect(sized({ width: 1000, height: 90 })).toEqual({ width: 1008, height: 256 })
    expect(sized({ width: 5000, height: 777 })).toEqual({ width: 1920, height: 784 })
  })

  it('is said as people say it', () => {
    expect(SHAPES.map(ratioOf)).toEqual(['1 : 1', '3 : 2', '16 : 9', '12 : 5', '40 : 21', '2 : 3', '9 : 16'])
    expect(ratioOf({ width: 1000, height: 160 })).toBe('25 : 4')
  })
})

describe('a file for its purpose', () => {
  const whole = { width: 1200, height: 800 }

  it('is the largest cut in a shape, about a point of it', () => {
    expect(cropOf(whole, { width: 1, height: 1 })).toEqual({ x: 200, y: 0, width: 800, height: 800 })
    expect(cropOf(whole, { width: 1, height: 1 }, { x: 0.9, y: 0.5 })).toEqual({ x: 400, y: 0, width: 800, height: 800 })
    expect(cropOf(whole, { width: 1536, height: 640 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0, width: 1200, height: 500 })
  })

  it('gets no larger than it was', () => {
    expect(sizeOf(whole, { width: 600 })).toEqual({ width: 600, height: 400 })
    expect(sizeOf(whole, { width: 5000 })).toEqual(whole)
    expect(sizeOf(whole, { width: 600, height: 100 })).toEqual({ width: 150, height: 100 })
    expect(within({ width: 3000, height: 10 }, { width: 100, height: 100 })).toEqual({ width: 100, height: 1 })
  })

  it('is cut, scaled, written and marked in one go', async () => {
    const file = new Blob([written('image/png', { ...whole, weight: 90_000 })], { type: 'image/png' })
    const { file: made, width, height } = await fit(file, { shape: shapeById('square'), width: 400, kind: 'jpg', tool: 'Bonsai Image 4B' })
    expect({ width, height, type: made.type }).toEqual({ width: 400, height: 400, type: 'image/jpeg' })
    expect(headOf(await read(made))).toMatchObject({ kind: 'jpg', width: 400, height: 400 })
    expect(textOf(await read(made))).toContain(TYPE)
    // A file of the project is nobody's drawing.
    expect(textOf(await read((await fit(file, { kind: 'webp' })).file))).not.toContain(TYPE)
  })

  it('is worth it only when much is spared', () => {
    expect([gains(80, 100), gains(95, 100), gains(120, 100)]).toEqual([true, false, false])
  })

  it('is not another kind than what was asked for, where a browser cannot write that', async () => {
    browser.writes = ['image/png', 'image/jpeg']
    await expect(fileOf(canvas(8, 8), 'webp')).rejects.toMatchObject({ kind: 'cannot', message: 'This browser cannot write WebP: take JPEG or PNG.' })
    // The wall does with the next best.
    expect((await smallOf(canvas(8, 8))).type).toBe('image/jpeg')
  })

  it('is of the kind next to WebP where a browser writes none and nobody names one', async () => {
    const [clear, full] = [canvas(600, 40), canvas(600, 40)]
    full.getContext('2d').fillRect(0, 0, 600, 40)
    expect(await Promise.all([usual(), usual(full), usual(clear)])).toEqual(['webp', 'webp', 'webp'])
    browser.writes = ['image/png', 'image/jpeg']
    expect(await writable()).toEqual(['jpg', 'png'])
    expect(await Promise.all([usual(), usual(full), usual(clear)])).toEqual(['jpg', 'jpg', 'png'])
  })

  it('stands on white where a kind has nothing to see through', async () => {
    const clear = canvas(40, 40)
    const flat = await canvasOf({ blob: await fileOf(clear, 'jpg') })
    expect([...flat.getContext('2d').getImageData(0, 0, 1, 1).data]).toEqual([255, 255, 255, 255])
    const png = await canvasOf({ blob: await fileOf(clear, 'png') })
    expect(png.getContext('2d').getImageData(0, 0, 1, 1).data[3]).toBe(0)
  })
})

describe('the first bytes of a file', () => {
  const box = (name, data) => [0, 0, 0, data.length + 8, ...[...name].map((one) => one.charCodeAt(0)), ...data]
  const four = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]

  it('say its size, for each kind that pages show', () => {
    expect(headOf(new Uint8Array(png(320, 200, 3)))).toEqual({ kind: 'png', width: 320, height: 200, moves: false })
    expect(headOf(new Uint8Array(readFileSync('../extensions/imagine/looks/photo.webp')))).toEqual({ kind: 'webp', width: 176, height: 176, moves: false })
    expect(headOf(written('image/jpeg', { width: 640, height: 480 }))).toEqual({ kind: 'jpg', width: 640, height: 480, moves: false })
    expect(headOf(Uint8Array.from([...'GIF89a'].map((one) => one.charCodeAt(0)).concat([16, 0, 9, 0])))).toEqual({ kind: 'gif', width: 16, height: 9, moves: true })
    const avif = Uint8Array.from([...box('ftyp', [...'avif'].map((one) => one.charCodeAt(0))), ...box('ispe', [0, 0, 0, 0, ...four(64), ...four(64)]), ...box('ispe', [0, 0, 0, 0, ...four(1600), ...four(900)])])
    expect(headOf(avif)).toEqual({ kind: 'avif', width: 1600, height: 900, moves: false })
  })

  it('say when it moves, and when they are no picture', () => {
    const moving = written('image/png', { width: 8, height: 8 })
    moving.set([...'acTL'].map((one) => one.charCodeAt(0)), 60)
    expect(headOf(moving).moves).toBe(true)
    for (const data of [[], [1, 2, 3], [...'<svg xmlns='].map((one) => one.charCodeAt(0)), [137, 80, 78, 71]]) expect(headOf(Uint8Array.from(data))).toBeNull()
    // A photograph can have more before its size than was read.
    expect(headOf(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0, 0]))).toEqual({ kind: 'jpg', width: null, height: null, moves: false })
  })
})

describe('the mark that a model made it', () => {
  const size = { width: 320, height: 200 }

  it('goes into each kind, which stays the picture that it was', async () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      const data = type === 'image/png' ? png(320, 200, 3) : written(type, size)
      const file = await marked(new Blob([data], { type }), size, 'Bonsai <"Image"> 4B')
      const all = await read(file)
      expect(file.type).toBe(type)
      expect(headOf(all), type).toMatchObject(size)
      expect(textOf(all), type).toContain(TYPE)
      expect(textOf(all), type).toContain('xmp:CreatorTool="Bonsai Image 4B"')
    }
  })

  it('has the sums and lengths right that a program checks', async () => {
    const { crc32 } = await import('node:zlib')
    const all = Buffer.from(await read(await marked(new Blob([png(320, 200, 3)], { type: 'image/png' }), size)))
    const seen = []
    for (let at = 8; at < all.length; ) {
      const long = all.readUInt32BE(at)
      const kind = all.toString('latin1', at + 4, at + 8)
      seen.push(kind)
      expect(all.readUInt32BE(at + 8 + long), kind).toBe(crc32(all.subarray(at + 4, at + 8 + long)))
      at += 12 + long
    }
    expect(seen).toEqual(['IHDR', 'iTXt', 'IDAT', 'IEND'])
    const webp = Buffer.from(await read(await marked(new Blob([readFileSync('../extensions/imagine/looks/photo.webp')], { type: 'image/webp' }), { width: 176, height: 176 })))
    expect(webp.readUInt32LE(4)).toBe(webp.length - 8)
    const parts = []
    for (let at = 12; at < webp.length; at += 8 + webp.readUInt32LE(at + 4) + (webp.readUInt32LE(at + 4) % 2)) parts.push(webp.toString('latin1', at, at + 4))
    expect(parts).toEqual(['VP8X', 'VP8 ', 'XMP '])
    // The head says that there is such a text, and how large the picture is.
    expect(webp[20] & 4).toBe(4)
    expect([webp.readUIntLE(24, 3) + 1, webp.readUIntLE(27, 3) + 1]).toEqual([176, 176])
  })
})

describe('the rows of the wall', () => {
  const items = (...shapes) => shapes.map(([width, height], i) => ({ key: `p${i}`, width, height }))

  it('fill the width, but for the last one, which is no higher than the one above it', () => {
    const rows = rowsOf(items([3, 2], [1, 1], [2, 3], [16, 9], [1, 1]), { width: 1000, high: 220, gap: 8 })
    expect(rows).toHaveLength(2)
    expect(rows[0].items.reduce((sum, { width }) => sum + width, 0) + 8 * (rows[0].items.length - 1)).toBe(1000)
    expect(rows[0].height).toBeLessThanOrEqual(220)
    expect(rows[1].height).toBe(rows[0].height)
    for (const { height, items: some } of rows) for (const { item, width } of some) expect(Math.abs(width / height - item.width / item.height)).toBeLessThan(0.05)
  })

  it('leave room for the others beside what is very wide, or not known', () => {
    const [row] = rowsOf(items([4000, 100], [undefined, undefined]), { width: 2000, high: 200 })
    expect(row.items.map(({ width }) => Math.round(width / row.height * 100) / 100)).toEqual([3, 1.34])
    expect(rowsOf([], { width: 500 })).toEqual([])
  })

  it('are walked by the arrows, up and down to what lies nearest', () => {
    const rows = rowsOf(items([1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]), { width: 640, high: 210, gap: 8 })
    expect(rows.map((row) => row.items.length)).toEqual([3, 3])
    const go = (from, way) => beside([{ rows }], from, way)
    expect([go('p0', 'ArrowRight'), go('p2', 'ArrowRight'), go('p0', 'ArrowLeft'), go('p5', 'ArrowRight')]).toEqual(['p1', 'p3', 'p0', 'p5'])
    expect([go('p1', 'ArrowDown'), go('p4', 'ArrowUp'), go('p4', 'ArrowDown'), go('p1', 'Home'), go('p1', 'End')]).toEqual(['p4', 'p1', 'p4', 'p0', 'p5'])
    expect(go('gone', 'ArrowDown')).toBe('p0')
  })
})

describe('the folder that new pictures go to', () => {
  const among = (...paths) => Object.assign(new Project({}), { files: paths.map((path) => ({ path, folder: folderOf(path) })) })

  it('is the one with the most pictures of the product', () => {
    const files = among('src/assets/team.jpg', 'site/images/hero.png', 'site/images/map.webp', ...[1, 2, 3].map((n) => `tests/fixtures/${n}.png`))
    expect(files.goes).toBe('site/images')
    files.place = 'docs' // one that was picked
    expect(files.goes).toBe('docs')
  })

  it('is not one that has the app’s icons', () => {
    const icons = ['public/icon-192.png', 'public/icon-512.png', 'public/apple-touch-icon.png', 'public/favicon-32x32.png', 'ios/Assets.xcassets/AppIcon.appiconset/40.png', 'android/res/mipmap-hdpi/ic_launcher_round.webp']
    expect(among(...icons, 'src/assets/hero.jpg').goes).toBe('src/assets')
    expect(among(...icons).goes).toBe('assets/pictures')
    expect(among('public/icons.png').goes).toBe('public') // no app's icon
  })
})

describe('numbers', () => {
  it('read as a person says them', () => {
    expect([bytes(80), bytes(1500), bytes(241_000), bytes(3_867_865_900)]).toEqual(['80 bytes', '1.5 KB', '241 KB', '3.9 GB'])
    expect([lasts(0.4), lasts(12.4), lasts(200)]).toEqual(['less than a second', '12 s', '3 min'])
    const now = new Date(2026, 11, 23, 9).getTime()
    const ago = (days) => dayOf(new Date(2026, 11, 23 - days, 22), now)
    expect([ago(0), ago(1), ago(3), ago(20), ago(400)]).toEqual(['Today', 'Yesterday', 'Sunday', '3 December', '18 November 2025'])
  })
})
