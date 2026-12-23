// pack.js: the icons of an app as files: which ones each place asks for, where in the project they go and what they are
// called there, and the words that a page or an app names them with. How a drawing looks on them is tile.js.
import { folderOf } from './library.js'

// TARGETS are what icons are made for.
export const TARGETS = [
  { id: 'web', title: 'A web page', about: 'The browser’s tab, bookmarks, and a phone’s home screen' },
  { id: 'install', title: 'An installed web app', about: 'What people see who install it, on a desktop or a phone' },
  { id: 'iphone', title: 'An iPhone or iPad app', about: 'For Xcode: on light, on dark and tinted' },
  { id: 'android', title: 'An Android app', about: 'In layers, whole for older phones, and for the store' },
]
const DENSITIES = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 } // px of a launcher's icon
const LAYER = 432 // px of a layer at the highest of them
const WIDE = 1.7 // a drawing so much longer than it is high is small on a square
const LARGE = 40_000 // characters that a tab's icon is too large with

// What a site's icons are called; the first is what a new one gets.
const NAMES = {
  ico: [/^favicon\.ico$/i, 'favicon.ico'],
  svg: [/^(favicon|icon)\.svg$/i, 'favicon.svg'],
  apple: [/^apple-(touch-)?icon(-180x180|-precomposed)?\.png$/i, 'apple-touch-icon.png'],
  small: [/^(?!.*(mask|apple)).*192(x192)?\.png$/i, 'icon-192.png'],
  large: [/^(?!.*(mask|apple)).*512(x512)?\.png$/i, 'icon-512.png'],
  mask: [/^(?=.*mask).*512(x512)?\.png$/i, 'icon-maskable-512.png'],
}
const isSites = (name) => Object.values(NAMES).some(([like]) => like.test(name))
const SERVED = /(^|\/)(public|static|www|wwwroot|htdocs|webroot)(?=\/|$)/ // folders that a site serves as its root
const NEXT = /(^|\/)app$/ // Next.js has its icons beside its pages, and finds them by their names

const lastOf = (path) => path.split('/').at(-1)
const joined = (...parts) => parts.filter(Boolean).join('/')
// most is the one of some that there is most of, the first of those that are equal.
function most(list) {
  const count = Map.groupBy(list, (one) => one)
  return [...count].sort((a, b) => b[1].length - a[1].length || a[0].length - b[0].length)[0]?.[0]
}

// foldersIn finds where a project keeps its icons, or would, by the paths of its drawings and pictures: a folder for
// each of TARGETS.
export function foldersIn(paths) {
  const sites = paths.filter((path) => isSites(lastOf(path)))
  const first = sites.find((path) => /(^|\/)favicon\.ico$/i.test(path))
  const web = first ? folderOf(first) : most(sites.map(folderOf))
  const served = [...new Set(paths.map((path) => /^(.*?(^|\/)(public|static|www|wwwroot|htdocs|webroot))\//.exec(path)?.[1]).filter(Boolean))].sort((a, b) => a.length - b.length)[0]
  const page = web ?? served ?? 'public'
  const next = NEXT.test(page)
  const catalogues = paths.map(folderOf).filter((folder) => /\.appiconset$/.test(folder))
  const assets = paths.map((path) => /^(.*\.xcassets)\//.exec(path)?.[1]).filter(Boolean)
  const res = paths.map((path) => /^((.*\/)?res)\/(mipmap|drawable)[^/]*\//.exec(path)?.[1]).filter(Boolean)
  return {
    web: page,
    install: next ? joined(page.replace(NEXT, '').replace(/(^|\/)src$/, ''), 'public') : page,
    iphone: most(catalogues) ?? joined(most(assets) ?? 'ios/Assets.xcassets', 'AppIcon.appiconset'),
    android: most(res) ?? 'android/app/src/main/res',
  }
}

// filesFor are the files of some targets in their folders, {path, target, as (one of LOOKS), px, sizes (of an .ico), type,
// about}. paths are the project's own, so that those that have a name there keep it; flat says that the drawing can be
// told by its shape alone.
export function filesFor(targets, folders, paths, { flat = false } = {}) {
  const there = Map.groupBy(paths, folderOf)
  const files = []
  const put = (target, folder, name, as, px, about, more = {}) => files.push({ path: joined(folder, name), target, as, px, type: name.split('.').at(-1), about, ...more })
  const called = (folder, what) => there.get(folder)?.map(lastOf).find((name) => NAMES[what][0].test(name)) ?? NAMES[what][1]
  for (const target of targets) {
    const folder = folders[target]
    if (target === 'web') {
      const next = NEXT.test(folder)
      put(target, folder, called(folder, 'ico'), 'tab', 48, 'for older browsers, and whoever asks for it by name', { sizes: [16, 32, 48] })
      put(target, folder, next ? 'icon.svg' : called(folder, 'svg'), 'tab', null, 'the tab’s, sharp at any size')
      put(target, folder, next ? 'apple-icon.png' : called(folder, 'apple'), 'square', 180, 'on the home screen of an iPhone')
    } else if (target === 'install') {
      put(target, folder, called(folder, 'small'), 'tile', 192, 'in the list of apps')
      put(target, folder, called(folder, 'large'), 'tile', 512, 'large, as while it starts')
      put(target, folder, called(folder, 'mask'), 'mask', 512, 'for phones that cut it to a shape of theirs')
    } else if (target === 'iphone') {
      put(target, folder, 'AppIcon.png', 'square', 1024, 'on light, and in the App Store')
      put(target, folder, 'AppIcon-dark.png', 'dark', 1024, 'on dark: the phone lays its own ground under it')
      put(target, folder, 'AppIcon-tinted.png', 'gray', 1024, 'grey, for the colour that people choose')
    } else {
      put(target, joined(folder, 'mipmap-xxxhdpi'), 'ic_launcher_foreground.png', 'layer', LAYER, 'the drawing, which moves over its ground')
      if (flat) put(target, joined(folder, 'mipmap-xxxhdpi'), 'ic_launcher_monochrome.png', 'shape', LAYER, 'its shape, for the phone’s own colours')
      // A phone before Android 8 takes the whole icon, as large as it finds it: one is enough, unless there are others that
      // would go on showing.
      for (const [density, px] of Object.entries(DENSITIES)) {
        const own = joined(folder, `mipmap-${density}`)
        for (const [name, as] of [['ic_launcher', 'old'], ['ic_launcher_round', 'disc']]) {
          const has = there.get(own)?.map(lastOf).find((one) => one.replace(/\.\w+$/, '') === name)
          if (has || density === 'xxxhdpi') put(target, own, /\.webp$/.test(has ?? '') ? has : `${name}.png`, as, px, `whole, for phones before Android 8${as === 'disc' ? ' with round ones' : ''}`)
        }
      }
      put(target, folderOf(folder), 'ic_launcher-playstore.png', 'square', 512, 'for the store')
    }
  }
  return files
}

// notesOf are what one should know of the icons before they are made. tab is the text of the tab's file, where there is
// one.
export function notesOf(source, plan, tab = null) {
  const { width, height } = source.box
  const long = Math.max(width, height) / Math.min(width, height)
  const whole = source.parts && source.part !== 'mark'
  const notes = []
  if (long > (source.part === 'mark' ? 2 * WIDE : WIDE)) notes.push(`It is ${long.toFixed(1)} times as ${width > height ? 'wide as it is high' : 'high as it is wide'}, and small on a square. ${whole ? 'Its mark alone shows better.' : 'A part of it would show better.'}`)
  if (tab !== null && source.thin && !plan.thick) notes.push(`Its finest line is ${source.thin.toFixed(1)} pixels wide in a tab, and all but gone.`)
  if (tab !== null && tab.length > LARGE) notes.push(`For a tab it is large: ${Math.round(tab.length / 1000)} KB. Something simpler shows as much in 16 pixels.`)
  return notes
}

// ---- how they were made

const KEPT = { key: 'pack', scope: 'project' }
const MOST = 12 // drawings of which that is kept

// keyOf is another one when the files of an icon would be others.
export const keyOf = (source, plan, files) => JSON.stringify([hash(source.whole.text), plan, files.map((file) => [file.path, file.as, file.px])])
// hash is a short name for a text.
function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

// remembered says how the icons of a project's drawings were made last: [{path (of the drawing), said (of the plan, and
// part), on (the targets), folders (that somebody chose), key (keyOf what was made), when}].
export async function remembered(bridge) {
  const { found, value } = await bridge.store.get(KEPT)
  return found && Array.isArray(value) ? value : []
}
// remember keeps that of one drawing, and answers all of it.
export async function remember(bridge, one) {
  const value = [{ ...one, when: Date.now() }, ...(await remembered(bridge)).filter(({ path }) => path !== one.path)].slice(0, MOST)
  await bridge.store.set({ ...KEPT, value })
  return value
}

// ---- the words that name them

// addressOf is where a page finds a file, from the root of its site.
function addressOf(path) {
  const { index, 0: found } = SERVED.exec(path) ?? {}
  return `/${found ? path.slice(index + found.length).replace(/^\//, '') : lastOf(path)}`
}
const link = (rel, href, more = '') => `<link rel="${rel}" href="${href}"${more}>`
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const inLine = (value) => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ')
const xml = (inside) => `<?xml version="1.0" encoding="utf-8"?>\n${inside}\n`

// wordsFor are the texts that go with the files, which an extension may not write itself: {id, title, path (of the file
// it is, or is a part of), about, text}. ground is the colour under the icon.
export function wordsFor(files, folders, { ground, name = 'App' }) {
  const of = (target) => files.filter((file) => file.target === target)
  const words = []
  const [ico, svg, apple] = of('web')
  const installed = of('install')
  if (ico && !NEXT.test(folders.web)) {
    words.push({
      id: 'head',
      title: 'In the page’s head',
      about: 'The first is for browsers that take no SVG.',
      text: `${[link('icon', addressOf(ico.path), ' sizes="32x32"'), link('icon', addressOf(svg.path), ' type="image/svg+xml"'), link('apple-touch-icon', addressOf(apple.path)), ...(installed.length ? [link('manifest', '/manifest.webmanifest')] : [])].join('\n')}\n`,
    })
  }
  if (installed.length) {
    words.push({
      id: 'manifest',
      title: 'In the web app’s manifest',
      about: 'manifest.webmanifest, beside whatever else it says.',
      text: `{\n  "name": ${JSON.stringify(name)},\n  "icons": [\n${installed.map(({ path, px, as }) => `    ${inLine({ src: addressOf(path), type: 'image/png', sizes: `${px}x${px}`, ...(as === 'mask' && { purpose: 'maskable' }) })}`).join(',\n')}\n  ]\n}\n`,
    })
  }
  if (of('iphone').length) {
    const [light, dark, tinted] = of('iphone')
    const image = ({ path }, value) => ({ ...(value && { appearances: [{ appearance: 'luminosity', value }] }), filename: lastOf(path), idiom: 'universal', platform: 'ios', size: '1024x1024' })
    words.push({ id: 'contents', title: 'Contents.json', path: joined(folders.iphone, 'Contents.json'), about: 'Beside the pictures. Xcode writes one itself when you drop them on the icon in the catalogue.', text: json({ images: [image(light), image(dark, 'dark'), image(tinted, 'tinted')], info: { author: 'xcode', version: 1 } }) })
  }
  const android = of('android')
  if (android.length) {
    const layer = (kind, drawable) => `    <${kind} android:drawable="${drawable}" />`
    const mono = android.some(({ as }) => as === 'shape')
    words.push(
      {
        id: 'launcher',
        title: 'ic_launcher.xml',
        path: joined(folders.android, 'mipmap-anydpi-v26/ic_launcher.xml'),
        about: 'And the same as ic_launcher_round.xml beside it.',
        text: xml(`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n${[layer('background', '@color/ic_launcher_background'), layer('foreground', '@mipmap/ic_launcher_foreground'), ...(mono ? [layer('monochrome', '@mipmap/ic_launcher_monochrome')] : [])].join('\n')}\n</adaptive-icon>`),
      },
      { id: 'ground', title: 'ic_launcher_background.xml', path: joined(folders.android, 'values/ic_launcher_background.xml'), about: 'The colour under it.', text: xml(`<resources>\n    <color name="ic_launcher_background">${ground.toUpperCase()}</color>\n</resources>`) },
    )
  }
  return words
}

// goalOf is what a run has to do so that the icons are used.
export function goalOf(files, words, drawing) {
  const named = files.map(({ path, px, sizes }) => `- ${path}${sizes ? ` (${sizes.join(', ')} px)` : px ? ` (${px} px)` : ''}`)
  return [
    `Put the app's new icons to use. SVG Studio made them from ${drawing}, and these files are in the project:`,
    ...named,
    'What is left is to name them where they are used. Do not draw or change a picture.',
    ...words.map(({ title, path, text }) => `\n${path ? `Write ${path}` : `${title.replace('’', "'")}`}:\n\n${text.trimEnd()}`),
    '\nTake out what named the icons that were there before, and delete those that nothing names any more. Check that each address or name above leads to its file, as this project builds and serves them.',
  ].join('\n')
}

// ---- an .ico

// ico is a file with one picture in several sizes, {px, bytes: a PNG} each.
export function ico(pictures) {
  const HEAD = 6
  const ENTRY = 16
  const all = pictures.map(({ px, bytes }) => ({ px, bytes: new Uint8Array(bytes) }))
  const out = new Uint8Array(HEAD + ENTRY * all.length + all.reduce((sum, { bytes }) => sum + bytes.length, 0))
  const view = new DataView(out.buffer)
  view.setUint16(2, 1, true) // it is an icon
  view.setUint16(4, all.length, true)
  let at = HEAD + ENTRY * all.length
  for (const [i, { px, bytes }] of all.entries()) {
    const entry = HEAD + ENTRY * i
    out[entry] = out[entry + 1] = px % 256 // 256 is written as 0
    view.setUint16(entry + 4, 1, true) // planes
    view.setUint16(entry + 6, 32, true) // bits of a pixel
    view.setUint32(entry + 8, bytes.length, true)
    view.setUint32(entry + 12, at, true)
    out.set(bytes, at)
    at += bytes.length
  }
  return out.buffer
}
