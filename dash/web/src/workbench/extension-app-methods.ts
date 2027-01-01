// The bridge's methods that make a page an app of its own (contracts 6, 7 and 11 of the extensions plan):
// the app's menus and dialogs, saving a file, the panel's tab and the page header's keys, commands for the
// palette, the channel between the extension's frames, files as bytes, its models, the programs of this
// computer it talks to, its long jobs, its sounds and its chats. The rest is extension-methods.ts, which puts
// the two together.
import { ERRORS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeError, flag, isBytes, shownText, text, type BrokerAnswer, type CallContext, type PageMethods, type Params } from '@/lib/bridge-host'
import { brokerPut } from '@/lib/extension-broker'
import { changeDesk, deskAt, MAX_CONTEXT, MAX_ITEMS, MAX_PICTURES, showChat, type ContextItem } from '@/lib/chat-desk'
import { MAX_MESSAGE } from '@/lib/chats'
import { answeringIn, chatPlace, setAbout, writeFor, type Question } from '@/lib/extension-chats'
import { iconOf } from '@/lib/extension-icons'
import { askMenu, menuItems } from '@/lib/extension-menu'
import { callLocal, changeLocal, LOCAL_TOPIC, LOOK_AGAIN, type LocalHears, type LocalState } from '@/lib/extension-local'
import { changeModel, listModels, MODELS_TOPIC, sizeText, type ModelState } from '@/lib/extension-models'
import { extensionNotice } from '@/lib/extension-notices'
import { askConfirm, askFetch, askLine, askModel } from '@/lib/extension-prompts'
import { intoFrame } from '@/lib/frame-focus'
import { inputFor } from '@/lib/frame-input'
import { endJob, progressJob, startJob } from '@/lib/jobs'
import { answered, mayAsk } from '@/lib/keeps-asking'
import { faceOf, setFace, type FrameCommand, type HeaderKey, type PanelFace } from '@/lib/panel-face'
import { saveBytes } from '@/lib/save'
import { playSound } from '@/lib/sounds'
import { MOST_SAID } from '@/lib/socket'
import { tellApp, tellFrames, tellHere } from './extension-frames'
import { MAX_DOCUMENT } from './documents'
import type { FrameEnv } from './extension-methods'
import { written } from './keys'
import { extensionPanelId, registry, scopeOf } from './registry'

const MAX_KEYS = 8
const MAX_COMMANDS = 40
const MAX_SOUND = 32 << 20
const MAX_SOUNDS = 4 // at once, of one page
const MAX_QUESTIONS = 16 // in all talks of a chat
const MAX_OPTIONS = 8

// resultOf is the broker's answer, or its refusal thrown.
export function resultOf(answer: BrokerAnswer): unknown {
  if (answer.error) throw new BridgeError(answer.error.kind in ERRORS ? (answer.error.kind as ErrorKind) : 'unavailable', answer.error.message)
  return answer.result
}

// rootOf is the project a call works in: the one the AI works in, for a call that answers a live tool,
// else the one that the page is about.
export function rootOf(env: FrameEnv, call: CallContext): string {
  return call.scope ? call.scope.project : (env.projectRoot?.() ?? '')
}

// ownProject is the project of a page that is about its own, whichever is picked: a piece in one of the app's panels is
// about that of its slot, and a tab of a run's page, or of a project's, about that one's.
const ownProject = (env: FrameEnv) => (env.piece || scopeOf(extensionPanelId(env.id, env.panel)) ? env.project() : null)

// projectFor is the project that what a call opens is about, where that need not be the picked one: the one an AI works in
// whose tool asks, and the page's own.
export const projectFor = (env: FrameEnv, call: CallContext): string | undefined => call.scope?.project || ownProject(env)?.root

// pickFor picks that project, for what opens next: a panel of an extension and its chat are about the picked one.
export function pickFor(env: FrameEnv, call: CallContext) {
  const about = ownProject(env)
  if (call.scope) env.store.pickProjectAt(call.scope.project)
  else if (about) env.store.pickProject(about.id)
}

function given(params: Params, name: string): boolean {
  return params[name] !== undefined && params[name] !== null
}

function listOf(params: Params, name: string, most: number): Record<string, unknown>[] {
  const value = params[name]
  if (!Array.isArray(value) || value.length > most || value.some((v) => !v || typeof v !== 'object' || Array.isArray(v))) {
    throw new BridgeError('invalid', `${name} is a list of ${most} at most`)
  }
  return value as Record<string, unknown>[]
}

// The user is asked only from a panel they look at: never by a background page, on its own or for an AI.
function fromPanel(env: FrameEnv, call: CallContext, what: string) {
  if (!env.ask || call.scope) throw new BridgeError('unavailable', `a background page cannot ask the user: ${what} from a panel`)
}

// goTo takes the person to a panel for a page of an extension, when they are at that: what they did last, they did there.
// A page that nobody sees, one they left and an AI at work take nobody away: they get a notice with a key that goes.
export async function goTo(env: FrameEnv, call: CallContext, panel: string, title: string, go: (here: boolean) => void) {
  if (await call.here()) {
    go(true)
    return { opened: panel }
  }
  extensionNotice(env.id, { title, description: env.extension()?.name ?? env.id, actionProps: { children: 'Show', onClick: () => go(false) } })
  return { offered: panel }
}

// askedOf puts a question of the extension's to the person, who may have pressed something in its page just before, and
// answers what they said: nothing, false or null is a no. One that asks again and again has to wait. A yes that goes back
// to a press of theirs is one in the page too, as an entry of its menu is: it may copy or save what they said yes to.
export async function askedOf<T>(env: FrameEnv, call: CallContext, ask: (pressed: boolean) => Promise<T>): Promise<T> {
  const pressed = await call.here()
  if (!mayAsk(env.key)) throw new BridgeError('busy', 'the user said no several times in a row: ask again when they press something in the page')
  const said = await ask(pressed)
  if (call.signal.aborted) return said
  const yes = said !== undefined && said !== false && said !== null
  answered({ key: env.key, id: env.id, name: env.extension()?.name ?? env.id }, yes)
  if (yes && pressed) inputFor(env.frame())
  return said
}

// shows says whether the user sees the frame now.
function shows(env: FrameEnv): boolean {
  const frame = env.frame()
  return !!env.ask && frame?.ownerDocument.visibilityState === 'visible' && (env.api?.isVisible ?? true)
}

// wordsOf is what a call sends, for the person who is asked whether it goes: its text, or how much there is of it.
function wordsOf(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return `${sizeText(data.byteLength)} that are no text`
  }
}

// itemsOf reads what a message is about, as chat.context and pieces.pick take it.
function itemsOf(params: Params): ContextItem[] {
  const items = listOf(params, 'items', MAX_ITEMS).map((item): ContextItem => {
    const { image } = item
    if (given(item, 'image') && !(isBytes(image) && image instanceof Blob && /^image\/(png|jpeg|webp|gif)$/.test(image.type))) {
      throw new BridgeError('invalid', 'an item’s image is a Blob of a PNG, JPEG, WebP or GIF')
    }
    return {
      id: text(item, 'id', 128),
      title: text(item, 'title', 200),
      icon: text(item, 'icon', 80, false) || undefined,
      text: text(item, 'text', MAX_CONTEXT, false) || undefined,
      image: image instanceof Blob ? image : undefined,
    }
  })
  if (items.reduce((sum, i) => sum + (i.text?.length ?? 0), 0) > MAX_CONTEXT) throw new BridgeError('too_large', `the items’ texts are ${MAX_CONTEXT} characters at most in all`)
  if (items.filter((i) => i.image).length > MAX_PICTURES) throw new BridgeError('invalid', `${MAX_PICTURES} items at most have an image`)
  return items
}

// talkOf is which of a chat's talks a call means, by its key: null for a new one, undefined where it names none.
function talkOf(params: Params): string | null | undefined {
  return params.talk === null ? null : params.talk === undefined ? undefined : text(params, 'talk', 64)
}

// asksOf reads what a chat's agent asks the person, each in its talk.
function asksOf(params: Params): Question[] {
  if (!given(params, 'asks')) return []
  return listOf(params, 'asks', MAX_QUESTIONS).map((ask) => ({
    talk: text(ask, 'talk', 64),
    title: text(ask, 'title', 300),
    text: text(ask, 'text', 1000, false) || undefined,
    options: listOf(ask, 'options', MAX_OPTIONS).map((option) => ({ title: text(option, 'title', 200), text: text(option, 'text', 600, false) || undefined })),
  }))
}

const badName = /[/\\]|^\.|\p{Cc}/u

export function appMethods(env: FrameEnv): PageMethods {
  const panelId = env.face ?? extensionPanelId(env.id, env.panel)
  const name = () => env.extension()?.name ?? env.id
  const frameUrl = () => env.extension()?.frame
  const menuOf = () => ({ frame: frameUrl(), pastes: !!env.extension()?.manifest?.capabilities?.includes('clipboard') })

  // toPaste is what goes to the page with the app's own Paste. Where the browser gives nothing the person is told what does,
  // and it was no pick.
  const toPaste = (pasted: Promise<string>): Promise<string | null> =>
    pasted.catch(() => {
      extensionNotice(env.id, { title: 'Nothing was pasted', description: `This window may not read the clipboard: press ${written('Ctrl V')} in ${name()}`, data: { lamp: 'hollow-amber' } })
      return null
    })

  // The panel's face, made when the frame first says something of it. It goes when the frame closes.
  const change = (part: Partial<PanelFace>, call: CallContext) => {
    const face: PanelFace = {
      keys: [],
      commands: [],
      ...faceOf(panelId),
      ...part,
      extension: name(),
      // A press on a key in the header is one in the page: its panel is the one in use from there on, beside another too.
      press: (id, item, pasted) => {
        inputFor(env.frame())
        if (env.api && !env.api.isActive) env.api.setActive()
        if (!pasted) return call.emit('panel.action', item === undefined ? { id } : { id, item })
        void toPaste(pasted).then((text) => text !== null && call.emit('panel.action', { id, item, text }))
      },
      run: (id) => {
        inputFor(env.frame())
        call.emit('command.run', { id })
      },
      focus: () => intoFrame(env.frame()),
    }
    setFace(panelId, face)
  }

  // The extension's own models, as its pages see them: what the manifest says of each, how much of it is here, and
  // where its files load from once it is.
  const mine = (models: readonly ModelState[] | null | undefined) =>
    (models ?? [])
      .filter((m) => m.extension === env.key)
      .map((m) => ({
        id: m.id,
        title: m.title,
        ...(m.about ? { about: m.about } : {}),
        license: m.license,
        ...(m.home ? { home: m.home } : {}),
        hosts: m.hosts ?? [],
        files: m.files,
        state: m.state,
        have: m.have,
        size: m.size,
        ...(m.rate ? { rate: m.rate } : {}),
        ...(m.problem ? { problem: m.problem } : {}),
        ...(m.state === 'ready' && frameUrl() ? { url: `${frameUrl()}~models/${m.id}/` } : {}),
      }))
  const model = async (params: Params) => {
    const id = text(params, 'model', 64)
    const { models, read_only } = await listModels()
    const found = (models ?? []).find((m) => m.extension === env.key && m.id === id)
    if (!found) throw new BridgeError('invalid', `there is no model ${JSON.stringify(id)} in the manifest`)
    if (read_only) throw new BridgeError('permission', 'the app is read-only: it fetches no model')
    return found
  }
  const stateAfter = async (id: string, what: 'get' | 'pause') => {
    try {
      const { models } = await changeModel({ key: env.key, model: id, do: what })
      return { state: (models ?? []).find((m) => m.extension === env.key && m.id === id)?.state ?? 'missing' }
    } catch (error) {
      throw new BridgeError('unavailable', error instanceof Error ? error.message : String(error))
    }
  }

  const sounds = new Set<string>() // the ids of those that play

  // The extension's own local programs, as its pages see them.
  const program = (programs: readonly LocalState[] | undefined, id: string) => {
    const p = programs?.find((one) => one.extension === env.key && one.id === id)
    return p && { program: p.id, title: p.title, port: p.port, state: p.state || 'missing', ...(p.said ? { said: p.said } : {}), ...(p.problem ? { problem: p.problem } : {}) }
  }
  // talk makes one call to a local program. One that changes something goes once the user said yes to it in the app's
  // dialog: only the app says that they did.
  const talk = async (params: Params, call: CallContext, stream: boolean, hears: LocalHears) => {
    const id = text(params, 'program', 64)
    const { body } = params
    const ask = {
      key: env.key,
      program: id,
      method: text(params, 'method', 8, false) || 'GET',
      path: text(params, 'path', 2000),
      query: text(params, 'query', 8 << 10, false),
      headers: (given(params, 'headers') ? params.headers : {}) as Record<string, string>,
      stream,
    }
    let data: ArrayBuffer | null = null
    if (typeof body === 'string' || isBytes(body)) data = await new Response(body as BodyInit).arrayBuffer()
    else if (given(params, 'body')) throw new BridgeError('invalid', 'body is a text or bytes: an ArrayBuffer, a typed array or a Blob')
    if (await callLocal(ask, data, hears, call.signal)) return
    const local = env.extension()?.manifest?.local?.find((one) => one.id === id)
    fromPanel(env, call, 'a call that changes something is made')
    const prompt = {
      extension: name(),
      method: ask.method.toUpperCase(),
      url: ask.path + (ask.query && `?${ask.query}`),
      body: data?.byteLength ? wordsOf(data) : undefined,
      program: { title: local?.title ?? id, does: local?.calls.find((one) => one.changes && one.method === ask.method.toUpperCase() && one.path === ask.path)?.title },
    }
    const sent = await askedOf(env, call, (pressed) => askFetch({ ...prompt, unasked: !pressed }, call.signal))
    if (!sent) throw new BridgeError('cancelled', 'the user did not send it')
    await callLocal({ ...ask, confirmed: true }, data, hears, call.signal)
  }

  // chatIn is the chat a call names, by its id in the manifest.
  const chatIn = (params: Params) => {
    const id = text(params, 'chat', 64)
    if (!env.extension()?.manifest?.chats?.some((c) => c.id === id)) throw new BridgeError('invalid', `there is no chat ${JSON.stringify(id)} in the manifest`)
    return id
  }
  // chatAt is the chat's panel, and the desk of its composer in the project the page is about.
  const chatAt = (params: Params, call: CallContext) => {
    fromPanel(env, call, 'open a chat')
    const chat = chatIn(params)
    const panel = extensionPanelId(env.id, chat)
    const title = registry.get(panel)?.title
    if (title === undefined) throw new BridgeError('unavailable', 'the user hid this chat')
    return { panel, title, place: chatPlace(env.id, chat, rootOf(env, call)) }
  }

  return {
    'ui.menu': async (params, call) => {
      const frame = env.frame()
      if (!frame || !env.ask) throw new BridgeError('unavailable', 'a background page shows no menu')
      if (!(await call.here())) throw new BridgeError('unavailable', 'a menu opens where the user just pressed: they are not at this page')
      const { x, y } = params
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) throw new BridgeError('invalid', 'x and y are a point of the frame, in its pixels')
      const items = menuItems(params.items, menuOf())
      if (!items.length) throw new BridgeError('invalid', 'a menu has an entry at least')
      const within = (value: number, most: number) => Math.min(Math.max(0, value), most)
      const { id, pasted } = await askMenu({ frame, x: within(x, frame.clientWidth), y: within(y, frame.clientHeight), items }, call.signal)
      if (id !== null) inputFor(frame)
      if (!pasted) return { picked: id }
      const text = await toPaste(pasted)
      return text === null ? { picked: null } : { picked: id, text }
    },

    'ui.confirm': async (params, call) => {
      fromPanel(env, call, 'ask')
      return {
        confirmed: await askedOf(env, call, (pressed) =>
          askConfirm(
            {
              extension: name(),
              title: shownText(params, 'title', 200),
              text: shownText(params, 'text', 2000, false) || undefined,
              confirm: shownText(params, 'confirm', 40, false) || 'OK',
              cancel: shownText(params, 'cancel', 40, false) || 'Cancel',
              danger: params.danger === true,
              unasked: !pressed,
            },
            call.signal,
          ),
        ),
      }
    },

    'ui.prompt': async (params, call) => {
      fromPanel(env, call, 'ask')
      return {
        value: await askedOf(env, call, (pressed) =>
          askLine(
            {
              extension: name(),
              title: shownText(params, 'title', 200),
              text: shownText(params, 'text', 2000, false) || undefined,
              label: shownText(params, 'label', 80, false) || 'Name',
              value: text(params, 'value', 500, false),
              placeholder: shownText(params, 'placeholder', 200, false) || undefined,
              confirm: shownText(params, 'confirm', 40, false) || 'OK',
              unasked: !pressed,
            },
            call.signal,
          ),
        ),
      }
    },

    'ui.save': async (params) => {
      const file = shownText(params, 'name', 120)
      if (badName.test(file) || !/\.[a-z0-9]{1,8}$/i.test(file)) throw new BridgeError('invalid', 'name is a file name with its ending: drawing.svg')
      const data = typeof params.text === 'string' ? new Blob([params.text]) : params.data
      if (!isBytes(data)) throw new BridgeError('invalid', 'give the file’s text, or its bytes as data')
      const path = await saveBytes(file, data)
      return path ? { path } : {}
    },

    'panel.set': (params, call) => {
      if (!env.ask && !env.api) throw new BridgeError('unavailable', 'a background page has no panel')
      const part: Partial<PanelFace> = {}
      if ('title' in params) part.title = given(params, 'title') ? shownText(params, 'title', 120) : undefined
      if ('badge' in params) part.badge = given(params, 'badge') ? String(params.badge).slice(0, 8) : undefined
      if ('dirty' in params) part.dirty = params.dirty === true
      if ('home' in params) part.home = params.home === true
      // The tab of a document has the document's name, and the layout keeps both.
      const of = env.document?.() !== undefined && env.api
      if (of && part.title) of.setTitle(part.title)
      if (given(params, 'document')) {
        if (!of) throw new BridgeError('unavailable', 'the page is not open for a document: ui.open opens one in a tab')
        of.updateParameters({ ...env.params?.(), document: text(params, 'document', MAX_DOCUMENT) })
      }
      change(part, call)
      return {}
    },

    'panel.actions': (params, call) => {
      if (!env.ask && !env.api) throw new BridgeError('unavailable', 'a background page has no panel')
      const keys = listOf(params, 'actions', MAX_KEYS).map(
        (a): HeaderKey => ({
          id: text(a, 'id', 64),
          title: shownText(a, 'title', 80),
          icon: iconOf(text(a, 'icon', 80, false), frameUrl()),
          label: shownText(a, 'label', 24, false) || undefined,
          on: typeof a.on === 'boolean' ? a.on : undefined,
          disabled: a.disabled === true,
          primary: a.primary === true,
          menu: given(a, 'menu') ? menuItems(a.menu, menuOf()) : undefined,
        }),
      )
      change({ keys }, call)
      return {}
    },

    'commands.set': (params, call) => {
      const commands = listOf(params, 'commands', MAX_COMMANDS).map((c): FrameCommand => ({ id: text(c, 'id', 64), title: shownText(c, 'title', 80) }))
      change({ commands }, call)
      return {}
    },

    'bus.send': (params) => {
      const data = params.data ?? null
      const said = { topic: text(params, 'topic', 64), data, from: env.panel }
      const from = env.host?.() ?? undefined
      if (params.here === true) tellHere(env.key, 'bus.message', said, from)
      else if (JSON.stringify(data).length > MOST_SAID) throw new BridgeError('too_large', `data is more than ${MOST_SAID} characters of JSON: keep it in a file or the store, and say where`)
      else tellFrames(env.key, 'bus.message', said, from)
      return {}
    },

    'files.put': async (params, call) => {
      if (!isBytes(params.data)) throw new BridgeError('invalid', 'data is the file’s bytes: an ArrayBuffer, a typed array or a Blob (files.write takes a text)')
      const answer = await brokerPut(env.key, rootOf(env, call), text(params, 'folder', 256), text(params, 'path', 1024), params.data, { signal: call.signal, tool: !!call.scope })
      return resultOf(answer)
    },

    'models.list': async (_params, call) => {
      const { models, memory } = await listModels()
      call.keep('models', env.socket?.subscribe(MODELS_TOPIC, (message) => call.emit('models.changed', { models: mine((message as { models?: ModelState[] } | null)?.models) })) ?? null)
      return { models: mine(models), ...(memory && { memory }) }
    },

    'models.get': async (params, call) => {
      const found = await model(params)
      if (['ready', 'getting', 'waiting'].includes(found.state)) return { state: found.state }
      // One the user said yes to before goes on; a new one is theirs to say yes to.
      if (found.state === 'missing') {
        fromPanel(env, call, `the model ${found.title} is asked for`)
        const sure = await askedOf(env, call, (pressed) => askModel({ extension: name(), model: found, unasked: !pressed }, call.signal))
        if (!sure) throw new BridgeError('cancelled', 'the user did not get the model')
      }
      return stateAfter(found.id, 'get')
    },

    'models.pause': async (params) => stateAfter((await model(params)).id, 'pause'),

    'local.status': async (params, call) => {
      const id = text(params, 'program', 64)
      const { programs } = await changeLocal({ key: env.key, do: 'look' })
      const now = program(programs, id)
      if (!now) throw new BridgeError('invalid', `there is no program ${JSON.stringify(id)} in the manifest's local`)
      // Its page hears when that changes, and while it shows the app looks again.
      let last = JSON.stringify(now)
      const stop = env.socket?.subscribe(LOCAL_TOPIC, (message) => {
        const next = program((message as { programs?: LocalState[] } | null)?.programs, id)
        if (!next || JSON.stringify(next) === last) return
        last = JSON.stringify(next)
        call.emit('local.changed', next)
      })
      const timer = setInterval(() => {
        if (shows(env)) changeLocal({ key: env.key, do: 'look' }).catch(() => {})
      }, LOOK_AGAIN)
      call.keep(`local ${id}`, () => {
        stop?.()
        clearInterval(timer)
      })
      return now
    },

    'local.fetch': async (params, call) => {
      let answer = {}
      const pieces: ArrayBuffer[] = []
      await talk(params, call, false, { answer: (given) => (answer = given), part: ({ bytes }) => bytes && pieces.push(bytes) })
      return { ...answer, body: await new Blob(pieces).arrayBuffer() }
    },

    'local.stream': async (params, call) => {
      await talk(params, call, true, {
        answer: (given) => call.emit('local.answer', { call: call.id, ...given }),
        part: (part) => call.emit('local.part', { call: call.id, ...part }),
      })
      return {}
    },

    'jobs.start': (params, call) => {
      const job = startJob({ extension: env.key, name: name(), title: shownText(params, 'title', 80), text: shownText(params, 'text', 120, false) || undefined }, () => call.emit('jobs.stop', { id: job?.id }))
      if (!job) throw new BridgeError('busy', 'another job runs in this window: wait for it, or stop it in the status bar')
      call.keep('job', () => endJob(job.id))
      return { id: job.id }
    },

    'jobs.progress': (params) => {
      const { done } = params
      if (done !== undefined && done !== null && (typeof done !== 'number' || !(done >= 0 && done <= 1))) throw new BridgeError('invalid', 'done is from 0 to 1')
      return { going: progressJob(text(params, 'id', 64), { done: typeof done === 'number' ? done : undefined, text: shownText(params, 'text', 120, false) || undefined }) }
    },

    'sound.play': async (params, call) => {
      if (!env.extension()?.manifest?.capabilities?.includes('sound')) throw new BridgeError('permission', 'the manifest does not ask for the capability sound')
      const { data } = params
      if (!isBytes(data)) throw new BridgeError('invalid', 'data is the sound as a file: a WAV, an Ogg or an MP3')
      if (('size' in data ? data.size : data.byteLength) > MAX_SOUND) throw new BridgeError('too_large', 'a sound is 32 MB at most')
      if (sounds.size >= MAX_SOUNDS) throw new BridgeError('busy', `${MAX_SOUNDS} sounds of this page play already`)
      const id = `sound ${call.id}`
      sounds.add(id)
      const over = () => {
        if (!sounds.delete(id)) return
        call.emit('sound.over', { id })
        call.keep(id, null)
      }
      try {
        const sound = await playSound(data, over)
        if (!sound) {
          sounds.delete(id)
          return { refused: true }
        }
        if (sounds.has(id)) call.keep(id, sound.stop)
        return { id, seconds: sound.seconds }
      } catch {
        sounds.delete(id)
        throw new BridgeError('invalid', 'the browser cannot play this sound')
      }
    },

    'sound.stop': (params, call) => {
      const id = text(params, 'id', 80)
      if (sounds.has(id)) call.keep(id, null)
      return {}
    },

    'chat.open': (params, call) => {
      const words = text(params, 'text', MAX_MESSAGE, false)
      const { panel, title, place } = chatAt(params, call)
      const talk = talkOf(params)
      return goTo(env, call, panel, words ? `${title} has a message for you to send` : `${title} has something to show`, (here) => {
        pickFor(env, call)
        if (talk !== undefined) showChat(place, talk)
        writeFor(place, words || deskAt(place).text)
        if (here) env.store.openHere(panel)
        else env.store.openPanel(panel)
      })
    },

    'chat.send': (params, call) => {
      const { panel, place } = chatAt(params, call)
      const talk = talkOf(params)
      // A chat that is not on the page sends nothing: it has to come for that.
      const behind = params.behind === true && env.store.hasPanel(panel)
      if (talk !== undefined) showChat(place, talk)
      changeDesk(place, { send: text(params, 'text', MAX_MESSAGE), behind, ...(!behind && { focus: deskAt(place).focus + 1 }) })
      pickFor(env, call)
      if (behind) return {}
      env.store.openHere(panel)
      return { opened: panel }
    },

    'chat.context': (params, call) => {
      const chat = chatIn(params)
      const project = rootOf(env, call)
      setAbout(env.id, chat, itemsOf(params), panelId, { asks: asksOf(params), talk: talkOf(params), place: chatPlace(env.id, chat, project) })
      const talks = answeringIn(env.id, chat, project)
      return { running: talks.length > 0, talks }
    },

    // ---- pieces in the app's own panels (Contract 10)

    'pieces.changed': (params) => {
      tellApp(env.key, 'pieces.changed', { piece: text(params, 'piece', 64, false) || undefined })
      return {}
    },

    'pieces.pick': (params) => {
      if (!env.piece?.pick) throw new BridgeError('unavailable', 'nothing waits for a pick: a composer opens the page to pick something in (hello.piece.kind is provider)')
      env.piece.pick(itemsOf(params))
      return {}
    },

    'pieces.resize': (params) => {
      if (!env.piece?.resize) throw new BridgeError('unavailable', 'only a section of one of the app’s panels is as high as its page')
      const { height } = params
      if (typeof height !== 'number' || !(height >= 0)) throw new BridgeError('invalid', 'height is a number of pixels')
      env.piece.resize(height, flag(params, 'busy', false))
      return {}
    },

    'jobs.end': (params, call) => {
      const ended = endJob(text(params, 'id', 64))
      if (ended) call.keep('job', null)
      return { ended }
    },
  }
}
