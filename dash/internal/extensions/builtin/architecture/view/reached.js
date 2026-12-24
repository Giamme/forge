// reached.js: what a change reaches, for the pane on the right: the pages, the addresses and the commands it is felt in,
// the tests that would notice, and what no test calls. A press on one of the first goes along the way from there down to
// what changed.
import { html, nothing } from '../~kit/html.js'
import { titleOfDoor } from '../map/found.js'
import { baseOf } from '../read/resolve.js'
import { DOOR_ICONS } from './flows.js'
import { thingKey } from './thing.js'
import { coded, number, plural } from './words.js'

// reachKey asks what a change of a part would reach; pressed again the map shows it no more.
export const reachKey = (studio, id) => html`<button type="button" class="fd-key" data-size="small" aria-pressed=${studio.aimed === id} data-tip="What a change here would reach: pages, addresses, commands and tests" @click=${() => studio.reach(id)}><fd-icon name="radar" size="14"></fd-icon>Its reach</button>`

const calls = (far) => (far === 1 ? '1 call' : `${number(far)} calls`)

// reached lists it for a comparison, or for a part that somebody asks of what a change there would reach.
//   pane: the inspector; felt: map/felt.js, or undefined where nobody has asked yet
export function reached(pane, felt) {
  const { studio } = pane
  const { atlas } = studio
  if (!felt) return nothing
  const { of, doors, tests, untold, nodes, starts, left, unread: closed, some, busy, done } = felt
  const compared = !of
  const others = nodes.size - starts.length
  const far = Math.max(0, ...[...nodes.values()].map((node) => node.far))
  const looking = html`<p class="fd-caption looking" role="status"><fd-icon class="turning" name="loader" size="13"></fd-icon>Going back along the calls</p>`
  const { files, unread } = atlas.root
  const said =
    others > 0
      ? `${plural(others, 'function')} ${others === 1 ? 'calls' : 'call'} ${compared ? 'what changed' : 'it'}${far > 1 ? `, up to ${calls(far)} away` : ''}${left ? ', and more' : ''}.`
      : compared
        ? 'Nothing else in the project calls what changed.'
        : closed
          ? 'Nothing that was looked into calls it by its name.'
          : 'Nothing in the project calls it by its name.'
  const door = ({ id, door, far, was }) => html`<div class="to"><button
      type="button"
      class="use"
      data-was=${was || nothing}
      title=${`${titleOfDoor(atlas, door)}\n${door.path}:${door.line}`}
      @click=${() => studio.attempt(() => studio.openFelt(felt, id))}
      @pointerenter=${() => studio.attempt(() => studio.hintFelt(felt, id))}
      @pointerleave=${() => studio.hint(null)}
    ><fd-icon name=${DOOR_ICONS[door.kind]} size="14"></fd-icon>${coded(door.kind, titleOfDoor(atlas, door))}<small>${was || (far ? calls(far) : compared ? 'changed' : 'here')}</small></button></div>`
  const test = ({ path, line, to }) => html`<div class="to"><button type="button" class="use" title=${`${path}:${line}`} @click=${() => studio.peek({ path, line })}><fd-icon name="flask-conical" size="14"></fd-icon><span>${baseOf(path)}</span><small>${calls(to.far + 1)}</small></button></div>`
  const tested = [...atlas.after.files.values()].some((file) => file.test)
  return html`
    ${pane.section(
      compared ? 'Felt in' : 'A change is felt in',
      html`${doors.length ? html`<div class="tos">${pane.some(`felt ${of}`, doors, door, 10)}</div>` : nothing}
        ${busy ? looking : html`<p class="fd-caption">${doors.length ? '' : `No page, address or command leads ${compared ? 'to what changed' : 'here'}. `}${said}</p>`}
        ${done && some && some[0] < some[1] ? html`<p class="fd-caption">Told by the first ${number(some[0])} of ${number(some[1])} files.</p>` : done && unread ? html`<p class="fd-caption">Told by the ${number(files - unread)} files that are read, of ${number(files)}.</p>` : nothing}
        ${done && closed ? html`<p class="fd-caption">${plural(closed, 'more file')} ${closed === 1 ? 'uses' : 'use'} a file on the way. ${closed === 1 ? 'It was' : 'They were'} not looked into.</p>` : nothing}`,
      { count: doors.length },
    )}
    ${tests.length ? pane.section('Tests that call it', html`<div class="tos">${pane.some(`tests ${of}`, tests, test, 5)}</div>`, { count: tests.length }) : nothing}
    ${done && tested && untold.length
      ? pane.section(compared ? 'Changed, and no test calls it' : 'No test calls', html`<div class="tos">${pane.some(`untold ${of}`, untold, (one) => thingKey(studio, one, { note: baseOf(one.path) }), 5)}</div>`, { count: untold.length })
      : nothing}`
}
