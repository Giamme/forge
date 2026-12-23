// drawn.js: which template a name stands for. Each framework has its own folder for them, and leaves out what is always
// the same: 'orders/form' is app/views/orders/_form.html.erb in Rails, resources/views/orders/form.blade.php in Laravel,
// src/main/resources/templates/orders/form.html in Spring, and Views/Orders/Form.cshtml in ASP.NET.
import { isView } from './languages.js'

const FOLDERS = /(^|\/)(views?|templates?|jinja2|layouts|pages|jsp|partials|includes|snippets|sections|_includes|_layouts|mailers|emails?|prompts)\/$/i
const last = (path) => path.slice(path.lastIndexOf('/') + 1)
const over = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
// plain is a template's path without what frameworks leave out: _form.html.erb is form.
const plain = (path) => (over(path) ? `${over(path)}/` : '') + last(path).replace(/^_+/, '').replace(/(?<=.)\..*$/, '')

// drawnOf knows all templates among some paths: { by, within }, by the last step of their own path and of their folder.
export function drawnOf(paths) {
  const [by, within] = [new Map(), new Map()]
  const add = (map, name, one) => map.get(name)?.push(one) ?? map.set(name, [one])
  for (const path of paths) {
    if (!isView(path)) continue
    const one = { path, plain: plain(path), part: last(path)[0] === '_' }
    add(by, last(one.plain), one)
    add(within, last(over(one.plain)), one)
  }
  return { by, within }
}

// Where what a page loads stands, below the application: its scripts by their names.
const LOADED = ['app/javascript/entrypoints/', 'app/javascript/packs/', 'app/javascript/', 'app/frontend/entrypoints/', 'app/assets/javascripts/', 'app/assets/stylesheets/', 'app/assets/builds/', 'static/', 'assets/', 'assets/js/', 'resources/', 'public/', 'wwwroot/', '']

// shown answers the files a name of the kind 'view' stands for (lang/views.js says how it is written). near counts the
// folders that two paths share.
export function shown(finder, from, said, near) {
  for (const name of said.split('|')) {
    const found = name.startsWith('asset:') ? loaded(finder, from, name.slice(6)) : /\.(?:php|py|vue|tsx|jsx|svelte)$/.test(name) ? [finder.ending(name, from)] : drawn(finder, from, name, near)
    const files = found.filter((path) => path && path !== from)
    if (files.length) return files
  }
  return []
}

function loaded(finder, from, name) {
  const own = name.replace(/^[~@]?\//, '')
  for (let folder = over(from); ; folder = over(folder)) {
    for (const place of LOADED) {
      const found = finder.script((folder ? `${folder}/` : '') + place + own)
      if (found) return [found]
    }
    if (!folder) return [finder.ending(`static/${own}`, from)]
  }
}

function drawn(finder, from, said, near) {
  const { by, within } = finder.once('templates', () => drawnOf(finder.paths))
  const [name, ...but] = said.split(' ')
  const [, folder, parts] = /^(.*)\/(_?)\*$/.exec(name) ?? []
  const all = folder !== undefined
  const beside = /^\.{1,2}\//.test(name)
  const want = folder ?? plain(name)
  const placeOf = (one) => (all ? over(one.plain) : one.plain)
  const some = (all ? within : by).get(last(want)) ?? []
  const here = finder.join(over(from), want)
  const right = some.filter((one) => placeOf(one) === here || (!beside && placeOf(one) === want))
  const rooted = beside || right.length ? right : some.filter((one) => placeOf(one).endsWith(`/${want}`) && FOLDERS.test(placeOf(one).slice(0, -want.length)))
  // The nearest of several, and of two as near the one below a folder called like the page's own: Django has templates/
  // and jinja2/ side by side. There every way it is written in, and for code what stands for it in another language of
  // templates.
  const root = (place) => (place.endsWith(`/${want}`) ? place.slice(0, -want.length - 1) : place)
  const under = (place) => (root(place) === place ? place : over(root(place)))
  const own = (place) => Number(from.split('/').includes(last(root(place))))
  const [best] = rooted.map(placeOf).sort((a, b) => near(`${b}/x`, from) - near(`${a}/x`, from) || own(b) - own(a) || a.length - b.length)
  // A name without a folder says little: it means what stands close by, or the only one that is called so in two words.
  if (best === undefined || (!all && !want.includes('/') && !(some.length === 1 && /\w[_-]\w/.test(want)) && near(`${under(best)}/x`, from) < under(best).split('/').length - 1)) return []
  const there = rooted.filter((one) => placeOf(one) === best || (!right.length && !isView(from) && under(placeOf(one)) === under(best)))
  if (all) return there.filter((one) => (parts ? one.part : !one.part) && !but.includes(last(one.plain))).map(({ path }) => path)
  const exact = there.filter(({ path }) => last(path) === last(name))
  // A part of a page has a mark before its name, and is what another page means; what answers an address means a page.
  const fits = there.filter((one) => one.part === isView(from))
  return (exact.length ? exact : fits.length ? fits : there).map(({ path }) => path)
}
