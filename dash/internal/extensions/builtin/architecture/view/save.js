// save.js: the map taken along: as a picture, as SVG, as Mermaid for a README, and the whole architecture in words.
import { fileName } from '../~kit/names.js'
import { toBlob } from '../~kit/picture.js'
import { aboutOf, labelOf, titleOf } from '../map/names.js'
import { layerOf, ruleWords } from '../map/rules.js'
import { wordsOf } from '../map/compare.js'
import { paperOf } from '../map/talks.js'
import { markdownOf } from '../map/told.js'
import { flowText } from './flows.js'
import { Painter } from './paint.js'
import { SvgPen } from './pen.js'
import { paperName } from './talk.js'
import { Solid } from './solid.js'

const slug = (words) => fileName(words, 60) || 'architecture'

// save gives the person what they asked for: png, svg, mermaid, text, changes or flow.
export async function save(studio, what) {
  if (what === 'mermaid') return studio.copy(mermaidOf(studio, studio.map.here))
  const { name, text, data } = await fileOf(studio, what)
  // As bytes: the app takes a text of up to a million letters only, and the map of a large project is longer as SVG.
  return studio.give({ ready: `${name} is ready`, key: 'Save it', icon: 'download', run: () => studio.forge.ui.save({ name, data: data ?? new TextEncoder().encode(text) }) })
}

async function fileOf(studio, what) {
  const { atlas, map } = studio
  if (what === 'text') return { name: `${slug(studio.title)}-architecture.md`, text: architectureOf(studio) }
  if (what === 'changes') return { name: `${slug(studio.compare.title)}.md`, text: markdownOf({ compare: studio.compare, atlas, book: studio.book, felt: studio.felt }) }
  if (what === 'talk') return { name: `${paperName(studio.talks.talk)}.md`, text: paperOf(studio.talks.talk) }
  if (what === 'flow') return { name: `${slug(studio.openFlow.title)}.md`, text: flowText(studio, studio.openFlow) }
  const name = slug(`${studio.title} ${map.here === '' ? 'architecture' : titleOf(atlas, map.here)}`)
  if (what === 'svg') return { name: `${name}.svg`, text: svgOf(studio) }
  const picture = document.createElement('canvas')
  shoot(studio, picture, 2)
  return { name: `${name}.png`, data: await (await toBlob(picture)).arrayBuffer() }
}

// framed is what the map shows now without the bare ground around it: where the view stands, and its size.
function framed({ map, scene }, margin = 24) {
  const { size, stage } = map
  const all = map.frame('')
  const [left, top] = [Math.max(0, all.x - Math.max(margin, map.camera.flat ? scene.aside(stage.at.zoom) : 0)), Math.max(0, all.y - margin)]
  const [width, height] = [Math.min(size.width, all.x + all.width + margin) - left, Math.min(size.height, all.y + all.height + margin) - top]
  if (width < margin * 3 || height < margin * 3) return { at: stage.at, size }
  return { at: { ...stage.at, x: stage.at.x - left, y: stage.at.y - top }, size: { width: Math.ceil(width), height: Math.ceil(height) } }
}
// drawn paints that on a canvas, or with a pen of another kind.
function drawn(studio, canvas, scale, pen) {
  const { map, scene } = studio
  const { at, size } = framed(studio)
  const painter = new (map.camera.flat ? Painter : Solid)(canvas, pen)
  painter.draw({ scene, at, camera: map.camera, size, scale, colours: map.colours, look: { ...studio.look(), hover: null, calm: true } })
  return { ctx: painter.ctx, size }
}

// shoot paints it on the theme's ground.
export function shoot(studio, canvas, scale = 2) {
  const { ctx, size } = drawn(studio, canvas, scale)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = studio.map.colours.desk
  ctx.fillRect(0, 0, size.width, size.height)
  return canvas
}

// svgOf draws the same with a pen that writes shapes in place of pixels.
export function svgOf(studio) {
  const pen = new SvgPen(framed(studio).size, studio.map.colours)
  drawn(studio, { width: 0, height: 0 }, 1, pen)
  return pen.text()
}

// mermaidOf writes the parts of a folder and the roads between them as a Mermaid chart, for a README: as the map shows
// them, in their folders or in their layers.
export function mermaidOf(studio, folder = '') {
  const { atlas } = studio.scene
  const { parts } = atlas.get(folder)
  const ids = new Map(parts.map((id, i) => [id, `p${i + 1}`]))
  const words = (text) => `"${text.replaceAll('"', '#quot;')}"`
  const box = (id) => {
    const name = words(labelOf(atlas, id))
    const part = atlas.get(id)
    return `${ids.get(id)}${part.kind === 'system' ? `[(${name})]` : part.kind === 'file' ? `[${name}]` : `(${name})`}`
  }
  const lines = ['flowchart TD']
  const layers = folder === '' ? (studio.book.layers ?? []) : []
  const left = new Set(parts)
  for (const [i, layer] of layers.entries()) {
    const own = parts.filter((id) => !atlas.get(id).outside && layerOf(atlas, id)?.id === layer.id)
    if (!own.length) continue
    lines.push(`  subgraph l${i + 1}[${words(layer.title)}]`, ...own.map((id) => `    ${box(id)}`), '  end')
    own.forEach((id) => left.delete(id))
  }
  const { roads } = atlas.inside(folder)
  const joined = new Set(roads.flatMap((road) => [road.from, road.to]))
  // Files nothing joins would make a long row of boxes.
  for (const id of left) if (joined.has(id) || atlas.get(id).kind !== 'file') lines.push(`  ${box(id)}`)
  for (const road of roads) lines.push(`  ${ids.get(road.from)} ${road.kind === 'call' || road.kind === 'sent' || road.kind === 'said' || road.soft ? '-.->' : '-->'} ${ids.get(road.to)}`)
  return `\`\`\`mermaid\n${lines.join('\n')}\n\`\`\`\n`
}

// architectureOf writes the project's architecture as a document: what is on the map, in words.
export function architectureOf(studio) {
  const { atlas, book } = studio
  const { root } = atlas
  const out = [`# Architecture of ${studio.title}`, '']
  const { text } = aboutOf(atlas, '')
  if (text) out.push(text, '')
  out.push(`${root.files.toLocaleString('en')} files, ${root.lines.toLocaleString('en')} lines. ${studio.state?.commit ? `Read at commit \`${studio.state.commit.slice(0, 10)}\`${studio.state.now ? ', with what was not committed yet' : ''}.` : ''}`, '', mermaidOf(studio, ''), '## Parts', '')
  const row = (id, depth) => {
    const part = atlas.get(id)
    if (part.outside || part.kind === 'file') return
    const about = aboutOf(atlas, id).text
    const uses = atlas.neighbours(id, 'from').filter((one) => !one.soft).slice(0, 6).map((one) => titleOf(atlas, one.part))
    out.push(`${'  '.repeat(depth)}- **${titleOf(atlas, id)}** (\`${atlas.homeOf(id)}\`)${about && `: ${about}`}${uses.length ? `${/[.!?…]$/.test(about) ? '' : '.'} Uses ${uses.join(', ')}.` : ''}`)
    if (depth < 1) part.parts.forEach((child) => row(child, depth + 1))
  }
  root.parts.forEach((id) => row(id, 0))
  if (book.layers.length) out.push('', '## Layers', '', 'Each may use those under it.', '', ...book.layers.map((layer, i) => `${i + 1}. **${layer.title}**${layer.about ? `: ${layer.about}` : ''}`))
  if (book.rules.length) out.push('', '## Rules', '', ...book.rules.map((rule) => `- ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `: ${rule.why}` : ''}`))
  const systems = atlas.outside().filter((one) => one.sort !== 'package')
  if (systems.length) out.push('', '## Talks to', '', ...systems.map((one) => `- ${one.title}, from ${[...new Set(one.at.map(({ path }) => `\`${path}\``))].slice(0, 3).join(', ')}`))
  if (book.flows.length) out.push('', '## Flows', '', ...book.flows.map((flow) => flowText(studio, flow).replace(/^## /, '### ')))
  const grave = studio.compare ? [] : studio.findings.filter((one) => one.level !== 'low')
  if (grave.length) out.push('', '## Worth a look', '', ...grave.slice(0, 30).map((one) => `- ${wordsOf(atlas, one.say)}`))
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}
