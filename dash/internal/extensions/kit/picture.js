// picture.js: an element of a page as a picture, just as the browser draws it: import { pictureOf } from
// './~kit/picture.js'.
//
//   const canvas = await pictureOf(element, { scale: 2 })          // a canvas
//   return { content: [await forge.picture(canvas)] }              // in a tool: the AI sees it
//   await forge.ui.save({ name: 'chart.png', data: await (await toBlob(canvas)).arrayBuffer() })
//   await forge.ui.save({ name: 'chart.svg', text: await svgOf(element) })
//
// The browser draws a copy of the page, with all that dresses it, inside an SVG image: its styles, its
// pictures and the fonts in use go into it, since such an image loads nothing. What a script draws outside
// the page's elements (a WebGL canvas that keeps nothing) and what a page inside an iframe shows are not in it.

const SVG = 'http://www.w3.org/2000/svg'
const HTML = 'http://www.w3.org/1999/xhtml'
const XLINK = 'http://www.w3.org/1999/xlink'
const NAME = /^[A-Za-z_][\w.-]*(:[\w.-]+)?$/
const HANDED = ['color', 'font', 'letter-spacing', 'text-align', 'direction']
const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s"')]+))\s*\)/g

const IDLE = 150 // ms

// toBlob is a canvas as a file. The browser makes one when it has nothing else to do, which can be seconds away:
// by then it is made here.
export const toBlob = (canvas, type = 'image/png', quality = undefined) =>
  new Promise((resolve, reject) => {
    const late = setTimeout(() => fetch(canvas.toDataURL(type, quality)).then((file) => file.blob()).then(resolve, reject), IDLE)
    const done = (blob) => (clearTimeout(late), resolve(blob))
    canvas.toBlob(done, type, quality)
  })

// pictureOf answers a canvas with an element as it looks now. box is a part of it, in its own pixels; scale is
// how many dots a pixel gets, made smaller where the picture would be wider or higher than most; background is
// what shows where the page has nothing, and nothing is see-through.
export async function pictureOf(element, { box = null, scale = window.devicePixelRatio, most = 8192, background = null } = {}) {
  const { root, inShadow, size, part } = measured(element, box)
  const drawn = Math.min(scale, most / part.width, most / part.height)

  // What a shadow root holds is made larger itself where the browser cannot scale all of it: it knows no size of a window.
  const zoom = inShadow && drawn !== 1 && !(await shadowsScale()) ? drawn : 1
  const image = await imageOf(root, inShadow, size, new Map(), zoom)
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(part.width * drawn)), height: Math.max(1, Math.round(part.height * drawn)) })
  const context = canvas.getContext('2d')
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.scale(drawn / zoom, drawn / zoom)
  context.drawImage(image, -part.x * zoom, -part.y * zoom, size.width * zoom, size.height * zoom)
  return canvas
}

// svgOf is the same as the text of an SVG file, as large as it is on the page. The page stands in it as it is, as HTML in a
// <foreignObject>: a browser draws that, and most drawing programs do not.
export async function svgOf(element, { box = null } = {}) {
  const { root, inShadow, size, part } = measured(element, box)
  return (await svgFor(root, inShadow, size, new Map(), 1, part)).text
}

// measured is where an element stands in its page, or in the shadow root that it is in, and the part of it that is wanted.
function measured(element, box) {
  const root = element.getRootNode()
  const inShadow = root instanceof ShadowRoot
  const top = inShadow ? root.host : document.documentElement
  const [outer, inner] = [top.getBoundingClientRect(), element.getBoundingClientRect()]
  // Something around it may have scaled it.
  const by = top.offsetWidth ? outer.width / top.offsetWidth : 1
  const at = { x: (inner.x - outer.x) / by, y: (inner.y - outer.y) / by, width: inner.width / by, height: inner.height / by }
  const size = { width: Math.max(1, Math.ceil(outer.width / by), Math.ceil(at.x + at.width)), height: Math.max(1, Math.ceil(outer.height / by), Math.ceil(at.y + at.height)) }
  const part = box ? { x: at.x + box.x, y: at.y + box.y, width: box.width, height: box.height } : at
  if (part.width < 1 || part.height < 1) throw new Error('There is nothing to see of it: it has no size')
  return { root, inShadow, size, part }
}

// shadowsScale says that a picture which is drawn larger has the shadows of its page where they belong. WebKit leaves
// them as far off as they were.
let scales = null
const shadowsScale = () =>
  (scales ??= (async () => {
    const image = new Image()
    const box = 'width: 4px; height: 4px; box-shadow: 8px 0 #000'
    image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${SVG}" width="16" height="4"><foreignObject width="16" height="4"><div xmlns="${HTML}" style="${box}"></div></foreignObject></svg>`)}`
    try {
      await image.decode()
      const context = Object.assign(document.createElement('canvas'), { width: 32, height: 8 }).getContext('2d')
      context.drawImage(image, 0, 0, 32, 8)
      return context.getImageData(20, 4, 1, 1).data[3] > 0
    } catch {
      return true
    }
  })())

// imageOf is a page, or what a shadow root holds, as an SVG image of its size, times zoom.
async function imageOf(root, inShadow, size, files, zoom) {
  const { text, css } = await svgFor(root, inShadow, size, files, zoom)
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
  await image.decode()
  // Its fonts are read when it is first drawn, which does not wait for them.
  if (/@font-face/.test(css)) {
    Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d').drawImage(image, 0, 0)
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  return image
}

// svgFor is the text of that image, and its CSS. part has it show no more than a box of it.
async function svgFor(root, inShadow, { width, height }, files, zoom, part = null) {
  const css = await Promise.all([...sheetsOf(root), ...(inShadow ? fontsOf(document) : [])].map(({ text, base }) => packed(text, base, files)))
  const doc = document.implementation.createDocument(SVG, 'svg')
  const svg = doc.documentElement
  svg.setAttribute('width', (part?.width ?? width) * zoom)
  svg.setAttribute('height', (part?.height ?? height) * zoom)
  if (part) svg.setAttribute('viewBox', `${part.x} ${part.y} ${part.width} ${part.height}`)
  // The page's own root is not this image's: what :root says goes by what it wears.
  for (const { name, value } of document.documentElement.attributes) if (/^(class|data-|lang|dir)/.test(name)) svg.setAttribute(name, value)
  const style = doc.createElementNS(SVG, 'style')
  style.textContent = css.join('\n')
  const page = doc.createElementNS(SVG, 'foreignObject')
  for (const [name, value] of Object.entries({ x: 0, y: 0, width: part ? width : '100%', height: part ? height : '100%' })) page.setAttribute(name, value)
  svg.append(style, page)
  let holder = page
  if (inShadow) {
    // What a shadow root holds takes its ink and its type from around it.
    const around = getComputedStyle(root.host)
    holder = page.appendChild(doc.createElementNS(HTML, 'div'))
    holder.setAttribute('style', [...HANDED.map((name) => `${name}: ${around.getPropertyValue(name)}`), ...(zoom === 1 ? [] : [`zoom: ${zoom}`])].join('; '))
  }
  const tasks = []
  for (const child of inShadow ? root.childNodes : [document.documentElement]) {
    const copy = copyOf(child, doc, files, tasks)
    if (copy) holder.append(copy)
  }
  await Promise.all(tasks)
  // eslint-disable-next-line no-control-regex -- XML has no way to say these
  const text = new XMLSerializer().serializeToString(doc).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  return { text, css: style.textContent }
}

// ---- its styles

// sheetsOf lists the text of a page's or a shadow root's stylesheets, each with where its addresses start.
function sheetsOf(root) {
  return [...root.styleSheets, ...(root.adoptedStyleSheets ?? [])].filter((sheet) => !sheet.disabled).flatMap((sheet) => textsOf(sheet, sheet.href ?? document.baseURI))
}

function textsOf(sheet, base) {
  let rules
  try {
    rules = [...sheet.cssRules]
  } catch {
    return [] // a stylesheet of another origin
  }
  const media = sheet.media?.mediaText
  const list = []
  const own = []
  for (const rule of rules) {
    if (rule instanceof CSSImportRule) {
      if (rule.styleSheet) list.push(...textsOf(rule.styleSheet, rule.styleSheet.href ?? base))
    } else if (!(rule instanceof CSSFontFaceRule) || inUse(rule)) own.push(rule.cssText)
  }
  const text = own.join('\n')
  return [...list, { text: media ? `@media ${media} {\n${text}\n}` : text, base }]
}

// fontsOf are a document's fonts, which hold in its shadow roots as well.
const fontsOf = (doc) =>
  sheetsOf(doc).flatMap(({ text, base }) => {
    const faces = text.match(/@font-face\s*\{[^}]*\}/g)
    return faces ? [{ text: faces.join('\n'), base }] : []
  })

// inUse says that the page draws with a font already: the others need no place in the picture.
const bare = (text) => text.replace(/["']/g, '').toLowerCase()
const inUse = ({ style }) => {
  const [family, weight, slant] = ['font-family', 'font-weight', 'font-style'].map((name) => bare(style.getPropertyValue(name)))
  return [...document.fonts].some((face) => face.status === 'loaded' && bare(face.family) === family && (!weight || face.weight === weight) && (!slant || face.style === slant))
}

// packed puts into a style the files it loads.
async function packed(text, base, files) {
  const found = new Set()
  for (const [, a, b, c] of text.matchAll(URLS)) found.add(a ?? b ?? c)
  const got = new Map(await Promise.all([...found].map(async (address) => [address, await fileOf(address, base, files)])))
  return text.replace(URLS, (_, a, b, c) => `url("${got.get(a ?? b ?? c)}")`)
}

// fileOf is a file as a data: address; one that cannot be read is left out.
function fileOf(address, base, files) {
  if (!address || /^(data:|#)/i.test(address)) return address
  const url = new URL(address, base).href
  if (!files.has(url)) {
    files.set(url, fetch(url).then(async (answer) => (answer.ok ? dataOf(await answer.blob()) : 'data:,'), () => 'data:,'))
  }
  return files.get(url)
}

const dataOf = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

// ---- its elements

// copyOf copies a node with all in it, as it is now and not as its file says: what a person typed, what a
// canvas holds, how far a box is scrolled.
function copyOf(node, doc, files, tasks) {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.data)
  if (node.nodeType !== Node.ELEMENT_NODE || /^(script|noscript|template|link|meta|title|base|style)$/.test(node.localName)) {
    // A page's <style> is among its sheets already; one in a drawing belongs to it.
    return node.localName === 'style' && node.namespaceURI === SVG ? doc.importNode(node, true) : null
  }
  const drawn = stillOf(node)
  const tag = drawn ? 'img' : node.localName
  const copy = doc.createElementNS(node.namespaceURI, NAME.test(tag) ? tag : 'span')
  for (const { name, value, namespaceURI } of node.attributes) {
    if (!NAME.test(name) || /^(on|srcset$|sizes$|loading$|xmlns)/.test(name)) continue
    if (name.includes(':')) {
      if (namespaceURI === XLINK) copy.setAttributeNS(XLINK, name, value)
    } else copy.setAttribute(name, value)
  }
  const load = (name, address) => tasks.push(Promise.resolve(fileOf(address, document.baseURI, files)).then((data) => copy.setAttribute(name, data)))
  if (drawn) copy.setAttribute('src', drawn)
  else if (tag === 'img') load('src', node.currentSrc || node.src)
  else if (tag === 'image' && node.namespaceURI === SVG) load('href', node.getAttribute('href') ?? node.getAttributeNS(XLINK, 'href') ?? '')
  else if (tag === 'input') {
    if (node.type === 'image') load('src', node.src)
    copy.setAttribute('value', node.value)
    copy.toggleAttribute('checked', node.checked)
  } else if (tag === 'option') copy.toggleAttribute('selected', node.selected)
  const style = node.getAttribute('style')
  if (style?.includes('url(')) tasks.push(packed(style, document.baseURI, files).then((text) => copy.setAttribute('style', text)))
  if (tag === 'textarea') copy.append(doc.createTextNode(node.value))
  else if (!drawn && tag !== 'iframe') {
    for (const child of node.childNodes) {
      const kid = copyOf(child, doc, files, tasks)
      if (kid) copy.append(kid)
    }
  }
  if (node.scrollTop || node.scrollLeft) for (const kid of copy.children) kid.style?.setProperty('translate', `${-node.scrollLeft}px ${-node.scrollTop}px`)
  return copy
}

// stillOf is what a canvas or a film shows now, as a data: address; null for any other element.
function stillOf(node) {
  if (node.namespaceURI !== HTML || !/^(canvas|video)$/.test(node.localName)) return null
  try {
    if (node.localName === 'canvas') return node.toDataURL()
    if (!node.videoWidth) return null
    const still = Object.assign(document.createElement('canvas'), { width: node.videoWidth, height: node.videoHeight })
    still.getContext('2d').drawImage(node, 0, 0)
    return still.toDataURL()
  } catch {
    return null // it shows something of another origin
  }
}
