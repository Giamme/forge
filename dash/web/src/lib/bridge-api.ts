// The bridge's method table (Contract 2 of the extensions plan): each method a frame may call, the
// permission it needs, and who answers it. The page is where the table is written; a test writes it to
// dash/internal/extensions/api.json, which the Go broker embeds, so the two never disagree about what a
// method needs. The kit (#363) is typed from the same file.
//
// answers: 'page' is a method about the workbench, which the page carries out; when it needs a
// permission, the broker is asked first (POST /app/extensions/call answers {page: true}) and decides.
// 'broker' is one the broker carries out itself. later names the issue a method comes with: until then
// it answers unavailable.

// The permissions a method can need, as the manifest's permissions name them.
export type Permission = '' | 'runs' | 'control' | 'projects' | 'notify' | 'programs' | 'hosts' | 'folders' | 'terminal' | 'local' | 'secrets'

export interface MethodDef {
  name: string
  permission: Permission
  answers: 'page' | 'broker'
  // click: only while the user has just clicked or typed in the frame (the browser's user activation).
  click?: boolean
  // changes: it changes files. Those of the project it leaves alone for a tool that only reads.
  changes?: boolean
  // events: what the frame is sent after it called this method.
  events?: string[]
  // long: the page gives it no time limit of its own; its own limits hold (an action's timeout, the
  // user's answer in the confirm dialog).
  long?: boolean
  later?: string
  about: string
}

export interface EventDef {
  name: string
  permission: Permission
  about: string
}

// RequestDef is what the app may ask of a frame, over the same port: a JSON-RPC request the page's kit
// answers (forge.tools.handle, forge.pieces.handle).
export interface RequestDef {
  name: string
  about: string
}

export const BRIDGE_API_VERSION = 1

export const METHODS: MethodDef[] = [
  { name: 'hello', permission: '', answers: 'page', about: "The contract version, the extension and panel, the theme, the granted permissions, the settings and the app's keys; the project, as project.get answers it, and the picked run when runs is granted" },
  { name: 'runs.list', permission: 'runs', answers: 'page', about: "Forge's runs, as the app's own panels read them, but for the chat that started one, which is the person's own. One is of the project whose root is its repo_root, or its repo where it has none: repo alone is the folder it was started in. One that works in several repositories names them in repos and is told as the page's project has it: repo_root, repo, repo_branch and landed are then of its repository there" },
  { name: 'runs.get', permission: 'runs', answers: 'page', about: 'One run with its tasks: {run}. The parts of a task that was split are in its decomposition.tasks. Wherever else a task is named, a part is by its path: cart/cart-code. One in several repositories is told as in runs.list, integration too; repo of a task is the name of the one that it works in' },
  { name: 'runs.pictures', permission: 'runs', answers: 'page', about: 'The pages that forge took pictures of in a run: {run}. Answers {pictures: [{id, name, route, width, wide, state, about, notes, before}]}, the newest look at each page: wide is its width in CSS pixels, null where it is not known, notes what stood out on it, and before says that there is one from before the run too. An id stays the same while the run goes on, and in another run with the same pages' },
  { name: 'runs.picture', permission: 'runs', answers: 'page', about: 'One of those pictures: {run, id}, and {before: true} for how the page was before the run. Answers {type, data}, an ArrayBuffer' },
  { name: 'runs.follow', permission: 'runs', answers: 'page', events: ['runs.changed'], about: 'runs.changed for the list, or for one run with {run}; {on: false} stops it' },
  { name: 'project.get', permission: 'runs', answers: 'page', events: ['project.changed'], about: 'The picked project, or for a tab with a scope that of its page or run: {id, name, root}, with missing: true while its folder is not there; null when there is none. A page that asks while it is missing has the app look again: project.changed says when the folder is back' },
  { name: 'projects.list', permission: 'projects', answers: 'page', about: 'All projects of the app, the picked one among them: {projects: [{id, name, root}]}, each with missing: true while its folder is not there. forge.for(project) reads in any of them, and changes nothing in one that is not picked' },
  { name: 'selection.get', permission: 'runs', answers: 'page', events: ['selection.changed'], about: 'The picked run and task' },
  { name: 'selection.pick', permission: 'runs', answers: 'page', about: 'Picks a run, and a task in it, for the user who just did in the extension: {run, task}' },
  {
    name: 'scope.get',
    permission: 'runs',
    answers: 'page',
    events: ['scope.changed'],
    about: "What a tab with a scope is about: {scope: 'project', project: {id, name, root}} on a project page, {scope: 'run', run} on a run page; {scope: null} for a panel without one",
  },
  {
    name: 'runs.events',
    permission: 'runs',
    answers: 'broker',
    about: 'The run events after a number, to catch up: {after, limit}; answers {events, last, gap}. Each event also comes unasked while the frame is open',
  },
  {
    name: 'runs.control',
    permission: 'control',
    answers: 'broker',
    long: true,
    about:
      "Asks for one of forge's run controls that its controls list names: {kind, run, ...that command's fields}. The confirm dialog shows the forge line and the extension that asks; it answers {stdout, stderr, code} once it ended, or cancelled",
  },
  {
    name: 'ui.open',
    permission: '',
    answers: 'page',
    about:
      'Opens one of its own panels or chats, or an app panel, by id: {panel, context}; its own panel hears opened with the context. With {panel, document, title, context}, one of its own pages in a tab of its own, for one document, such as a file’s path: the page finds it in hello.document, and the tab that a document has comes to the front when it is asked for again; busy with 12 open. With tab: false besides it makes none: the document shows in the tab that it has, or else in the page itself, which hears opened with the context. With {extension, panel, context}, a page of another extension, or unavailable when that is not on. With {file}, the page of an extension that opens such a file (app.opens), or of the one named by with. Answers {opened}; or {offered}, with a notice whose key opens it, when the user’s last click or key was not in the extension: from the background page, a page they left, or a handler that answers an AI',
  },
  { name: 'ui.openers', permission: '', answers: 'page', about: 'The other extensions that open a kind of file, for an entry such as Open in SVG Studio: {file}. With {extension, panel}, that extension when it is on and has the page. Answers {openers: [{id, title, icon}]}; ui.open takes an id as with' },
  { name: 'ui.toast', permission: '', answers: 'page', about: 'A toast: {title, description, lamp}, cut at 200 and 400 characters. Three of an extension show or wait at a time, and the next takes the place of one of them. The same words once more are the same toast' },
  { name: 'ui.status', permission: '', answers: 'page', about: "The extension's status bar item: {text, lamp}; an empty text takes it away" },
  {
    name: 'ui.notify',
    permission: 'notify',
    answers: 'broker',
    about:
      "A notification in the bell, told once per key: {key, title, meta, panel, context}. A press on it opens panel, one of the extension's own, in the project the call was about, and that page hears opened with the context (4 KB at most); without panel, the extension's first page",
  },
  { name: 'ui.start_run', permission: '', answers: 'page', about: "Opens Home with the goal of a run written in, in the frame's project: {goal, after, branch, commit}; the user sends it, and has an Undo for what they were writing there. Where the chat beside the page came from Forge, it goes back to that chat instead, with the goal in its composer, unless the goal says after or branch. after is the key of a run that the new one goes on from, once every task of that one is in. branch is the one that has what the goal is about: where it is not checked out, the app says that the run would not see it, with a key that switches to it. commit is the newest commit of that branch, else of the one that is checked out, as its server has it: while it is not on this computer, the app says so, with a key that brings the branch up to date. Offered where ui.open is" },
  { name: 'ui.open_url', permission: '', answers: 'page', click: true, about: 'Opens an http or https address in the browser: {url}' },
  { name: 'ui.copy', permission: '', answers: 'page', click: true, about: 'Copies text: {text}' },
  {
    name: 'ui.menu',
    permission: '',
    answers: 'page',
    long: true,
    about:
      'The app’s own menu, at a point of the frame the user just pressed in: {x, y, items: [{id, title, icon, keys, checked, disabled, danger, items} or {separator: true}]}. Answers {picked}: the id, or null when the user closed it. An entry {id, paste: true, disabled} is the app’s own Paste, for the capability clipboard: with its id comes text, what the clipboard holds',
  },
  { name: 'ui.confirm', permission: '', answers: 'page', long: true, about: 'Asks the user in the app’s dialog: {title, text, confirm, cancel, danger}. Answers {confirmed}. After three noes in a row the extension’s questions are busy for a minute, or until the user presses something in its page' },
  {
    name: 'ui.prompt',
    permission: '',
    answers: 'page',
    long: true,
    about: 'Asks for a line of text in the app’s dialog: {title, text, label, value, placeholder, confirm}. Answers {value}, null when the user cancelled',
  },
  {
    name: 'ui.save',
    permission: '',
    answers: 'page',
    click: true,
    long: true,
    about: 'Saves a file among the user’s downloads, 256 MB at most: {name, text} or {name, data} (an ArrayBuffer, a typed array or a Blob). Answers {path}, the file’s place when the app knows it',
  },
  { name: 'ui.key', permission: '', answers: 'page', about: 'Hands a key the frame did not use to the app, so the workbench keys work from it: {key, code, ctrl, alt, shift, meta, repeat}. A Tab past the last control (Shift+Tab before the first) goes on through the app' },
  {
    name: 'panel.set',
    permission: '',
    answers: 'page',
    about:
      "This panel's own tab: {title, dirty, badge}. dirty marks work not saved yet, badge is a short count; null gives one back to the manifest. On an app's main panel the title joins the page's, after the extension's name. home: true makes a key of that name, for there is something to go back to, such as all documents: a press is told as panel.action with the id home. document is another one that the page shows by now, in the tab of a document",
  },
  {
    name: 'panel.actions',
    permission: '',
    answers: 'page',
    events: ['panel.action'],
    about:
      "The keys the app draws in the header of the page this panel is on: {actions: [{id, title, icon, label, on, disabled, primary, menu: [items as ui.menu's]}]}, 8 at most, in place of the last ones; a press comes back as panel.action",
  },
  {
    name: 'commands.set',
    permission: '',
    answers: 'page',
    events: ['command.run'],
    about: 'What the command palette offers of this frame while it is open: {commands: [{id, title}]}, 40 at most, in place of the last ones; a pick comes back as command.run',
  },
  { name: 'bus.send', permission: '', answers: 'page', events: ['bus.message'], about: "Tells the extension's other open frames something at once, in every window of the app: {topic, data, here}, 300,000 characters of JSON at most; with here: true only in this window, where data may hold a Blob. They hear bus.message" },
  { name: 'state.get', permission: '', answers: 'page', about: "This panel's own small state, kept with the layout" },
  { name: 'state.set', permission: '', answers: 'page', about: "Keeps this panel's state: {state}, 64 KB at most" },
  { name: 'store.get', permission: '', answers: 'broker', about: 'A stored value: {key, scope}; scope global (the default) or project. Answers {found, value, version}' },
  {
    name: 'store.set',
    permission: '',
    answers: 'broker',
    about: 'Stores a value: {key, value, scope}; 5 MB in all. The extension’s other frames hear store.changed. With the version that store.get answered it is refused as changed once another page wrote the value: store.update of the kit does both',
  },
  { name: 'store.remove', permission: '', answers: 'broker', about: 'Removes a stored value: {key, scope}' },
  { name: 'store.keys', permission: '', answers: 'broker', about: 'The stored keys: {scope, prefix}' },
  { name: 'settings.get', permission: '', answers: 'broker', events: ['settings.changed'], about: "The extension's settings, as the user set them or by default" },
  {
    name: 'act',
    permission: 'programs',
    answers: 'broker',
    long: true,
    about:
      'Runs a declared action: {name, fields}. A read answers {stdout, stderr, code} at once; a change asks the user in the confirm dialog first and answers the same once it ended, or cancelled. 4 MB of output at most: past it the program is stopped, and truncated is true. Output that is no text, a picture for one, comes with base64: true: data then holds it in base64, 16 MB of it at most, and stdout is empty. In the kit that is act(name, fields, { base64: true }), for a read only',
  },
  {
    name: 'net.fetch',
    permission: 'hosts',
    answers: 'broker',
    long: true,
    about:
      'A request to a listed host, over https: {url, method, headers, body, secret}. GET and HEAD answer at once; any other method asks the user in the app’s dialog first. A secret fills its header and never comes back. Answers {status, url, headers, body, base64}, a body of 4 MB at most: text, or base64 with base64: true',
  },
  { name: 'secrets.status', permission: 'secrets', answers: 'broker', about: 'Which of its secrets the user typed in: answers {set: [names]}' },
  {
    name: 'local.status',
    permission: 'local',
    answers: 'page',
    events: ['local.changed'],
    about:
      "Whether a program of the manifest's local runs on this computer: {program}. Answers {program, title, port, state, said, problem}: state is running, missing, locked (it wants a key) or off (the user switched it off), said what its probe has under its name, such as a version. local.changed tells of each change after, looked for every few seconds while the page shows",
  },
  {
    name: 'local.fetch',
    permission: 'local',
    answers: 'page',
    long: true,
    about:
      "Makes one of the calls that the manifest's local lists: {program, method, path, query, headers, body}, where body is text or bytes, 16 MB at most. Answers {status, headers, body}, the body an ArrayBuffer of 64 MB at most, whatever the status is. A call marked changes asks the user in the app's dialog first. forge.local(id) has it as fetch and json",
  },
  {
    name: 'local.stream',
    permission: 'local',
    answers: 'page',
    long: true,
    events: ['local.answer', 'local.part'],
    about:
      'As local.fetch, for a call marked stream, and its answer is taken as it comes: local.answer has the status and the headers, then each line, event or piece is a local.part, and the call answers once all of it came. cancel ends it. forge.local(id).stream has it as a loop',
  },
  { name: 'secrets.ask', permission: 'secrets', answers: 'page', click: true, about: 'Opens the app’s dialog where the user types a secret in: {name}; answers {set}' },
  {
    name: 'files.list',
    permission: 'folders',
    answers: 'broker',
    about:
      "A declared folder's files, in the picked project: {folder, path, deep}. Answers {entries: [{path, dir, size, modified, href}], truncated}; 2,000 entries at most; href loads the file in a frame. With the folder '.', the files of the kinds in permissions.files, wherever the project keeps them: files only, those git ignores left out; kinds, such as ['svg'], lists only those, and after, a path, only what comes after it, to go on where a listing was truncated. With late: true too, looking through the project took too long, and files that git does not have yet can be missing. The folder '~own', here and in every files.* method, holds the files the extension keeps for itself on this computer, with the capability own-files: no project is needed, and they are 2 GB in all at most",
  },
  { name: 'files.read', permission: 'folders', answers: 'broker', about: 'Reads a file of a declared folder, or of its kinds in the folder ".": {folder, path}. Answers {path, size, modified, version, href, text} or data (base64) for one that is not text; 2 MB at most' },
  {
    name: 'files.write',
    permission: 'folders',
    answers: 'broker',
    changes: true,
    about:
      'Writes a file of a declared folder, making its folders: {folder, path, text} or data (base64). No dot files, only the file types the app serves, 2 MB at most; refused in read-only mode. In the folder ".", only the kinds of permissions.files.write, and an .svg that brings a script is refused. With the version that files.read answered, or "" for a new file, it is refused as changed once somebody else wrote the file: files.update of the kit does both',
  },
  {
    name: 'files.put',
    permission: 'folders',
    answers: 'page',
    changes: true,
    long: true,
    about: 'Writes a file from bytes as they are: {folder, path, data}, data an ArrayBuffer, a typed array or a Blob. As files.write, and 512 MB at most with the capability large-files',
  },
  { name: 'files.move', permission: 'folders', answers: 'broker', changes: true, about: 'Gives a file, or a folder of files the extension may write, another path in the same folder: {folder, path, to}. It never writes over a file; folders it leaves empty go' },
  { name: 'files.remove', permission: 'folders', answers: 'broker', changes: true, about: "Moves a file, or a folder of files the extension may write, to the extension's trash: {folder, path}. Answers {trash}, which files.restore takes. With gone: true one of its own files is deleted instead, for good" },
  { name: 'files.restore', permission: 'folders', answers: 'broker', changes: true, about: 'Puts back what files.remove took: {folder, path, trash}' },
  { name: 'files.watch', permission: 'folders', answers: 'broker', events: ['files.changed'], about: 'files.changed when a file of a declared folder comes, changes or goes: {folder}; "." for the files of its kinds, which a very large project tells of after ten seconds or so, and "~own" for its own files' },
  {
    name: 'terminal.open',
    permission: 'terminal',
    answers: 'page',
    click: true,
    about: 'Opens a terminal in the picked project (else the home folder) with one line typed in and not run: {line, title}; the user presses Enter. Answers {id}',
  },
  {
    name: 'models.list',
    permission: '',
    answers: 'page',
    events: ['models.changed'],
    about:
      'The models of the manifest, with what of each is here: {models: [{id, title, about, license, home, hosts, files, state, have, size, rate, problem, url}], memory}. memory is how many GB the computer has, where the app knows it; hosts are where it comes from, files its paths; state is missing, waiting, getting, paused, ready or failed; url is the folder its files load from (fetch, with ranges) once it is ready',
  },
  {
    name: 'models.get',
    permission: '',
    answers: 'page',
    long: true,
    about: 'Asks the user, in the app’s dialog, to let the app fetch a model: {model}. Answers {state}; models.changed tells how it goes on. One that was paused or failed goes on without asking again',
  },
  { name: 'models.pause', permission: '', answers: 'page', about: "Stops a model's download and keeps what came: {model}" },
  {
    name: 'jobs.start',
    permission: '',
    answers: 'page',
    events: ['jobs.stop'],
    about: 'Says that something long runs in this frame, such as a model at work: {title, text}. The status bar shows it with a Stop key; one runs at a time in the app, and another answers busy. Answers {id}',
  },
  { name: 'jobs.progress', permission: '', answers: 'page', about: 'How far it is: {id, done, text}; done from 0 to 1, left out when it is not known' },
  { name: 'jobs.end', permission: '', answers: 'page', about: 'It ended: {id}' },
  {
    name: 'sound.play',
    permission: '',
    answers: 'page',
    events: ['sound.over'],
    about: 'With the capability sound: the app’s own page plays a sound once, for a page nobody sees, which Safari never lets be heard. {data} is a WAV, Ogg or MP3 file as an ArrayBuffer, a typed array or a Blob, 32 MB at most. Answers {id, seconds} when it begins, or {refused: true} as long as nobody has pressed anything in the app',
  },
  { name: 'sound.stop', permission: '', answers: 'page', about: 'Stops one: {id}' },
  {
    name: 'chat.open',
    permission: '',
    answers: 'page',
    about: "Opens one of the extension's chats beside the page, with words in its composer for the user to send, if given: {chat, text, talk}. They have an Undo for what they were writing there. With talk it turns to that one of the talks in it: its key, or null for a new one. Offered where ui.open is, but only a panel may ask",
  },
  {
    name: 'chat.send',
    permission: '',
    answers: 'page',
    click: true,
    about: "Sends the user's words, typed in the frame, to one of the extension's chats, and opens it: {chat, text, talk}, talk as in chat.open. The chat's context goes with them; while its agent still answers, they wait in its composer. With behind: true the chat stays where it is, and comes only where they cannot go out",
  },
  {
    name: 'chat.context',
    permission: '',
    answers: 'page',
    events: ['chat.changed'],
    about:
      "What one of its chats is about now, such as what is selected, as chips on the composer that go with each message: {chat, items: [{id, title, icon, text, image}]}, 8 at most, 8,000 characters in all, 4 with an image (a Blob); in place of the last ones. talk is the key of the talk that belongs to what the page shows, null for none yet: the chat turns to it when the page names another than before. asks is what the agent waits for, each with answers to press at the end of its talk: [{talk, title, text, options: [{title, text}]}], 16 at most with 8 options each; a press sends the title of the question with that of the answer. Answers {running, talks}, the keys of the talks that are being answered, and chat.changed tells when the agent starts and ends",
  },
  {
    name: 'pieces.changed',
    permission: '',
    answers: 'page',
    about: "What the extension's marks, keys and menu entries in the app's own panels say has changed: the app asks piece.state again for the rows it shows. {piece} names one; without it, all of them",
  },
  {
    name: 'pieces.pick',
    permission: '',
    answers: 'page',
    about: 'In a panel a composer opened to pick something in (hello.piece.kind is provider): what the user picked, as chips on that composer that go with the next message: {items: [{id, title, icon, text, image}]}, as chat.context takes them. It closes the panel',
  },
  {
    name: 'pieces.resize',
    permission: '',
    answers: 'page',
    about: "In a section: how high its page is, in its pixels: {height, busy}; the section follows, up to 320, and gets smaller once the pointer has left the sections. With busy the page still waits for what it shows, and the section keeps the room that it had the last time; a height of 0 with it: there is nothing in the page yet, and the app says that it loads. The kit says it by itself when the manifest gives the section no height, and is busy while the page opens, asks for its files or the runs, or has something with aria-busy",
  },
]

export const EVENTS: EventDef[] = [
  { name: 'theme.changed', permission: '', about: 'The theme again, after the user changed it or the system went dark or light. The kit sends the same one once more when the window comes to a screen with other dots' },
  { name: 'keys.changed', permission: '', about: "The app's keys, after an extension with keys of its own came or went: {keys}, each {code, letter, ctrl, alt, shift}, as hello.keys. The kit hands the app these, and leaves every other to the browser" },
  { name: 'openers.changed', permission: '', about: 'Another extension was turned on or off, or one of its pages came or went: ask ui.openers again' },
  { name: 'visible.changed', permission: '', about: 'The panel was shown or hidden: {visible}' },
  {
    name: 'page.left',
    permission: '',
    about:
      "Nobody sees the page any more: its panel was closed, or another page of the app came in its place. It lives on until it has written what the person did last, a few seconds at most, and can only call files.*, store.* and ui.toast. The kit does what that takes: it leaves the field in use, and waits for what was typed. So this is for what has to stop, such as a sound",
  },
  { name: 'focus.entered', permission: '', about: "Tab brought the focus into the frame: {from: 'start' | 'end'}; the kit puts it on the page's first or last control" },
  { name: 'press.passed', permission: '', about: 'The browser gave the app a press that was in the frame, or its way down, as it may while another frame comes or changes its size: {type, button, times, x, y, ctrl, alt, shift, meta}, type mousedown, click, dblclick or contextmenu, x and y as shares of its width and height. The kit does the press there' },
  { name: 'runs.changed', permission: 'runs', about: 'The run list, or the run followed: {runs} or {run, detail}' },
  { name: 'project.changed', permission: 'runs', about: 'Another project, as project.get answers it' },
  { name: 'selection.changed', permission: 'runs', about: 'The picked run and task' },
  { name: 'scope.changed', permission: 'runs', about: 'The project or run a tab with a scope is about, when the page shows another' },
  { name: 'settings.changed', permission: '', about: 'The settings, after the user changed them' },
  { name: 'store.changed', permission: '', about: 'Another frame of the same extension stored or removed a value: {key, scope}' },
  { name: 'files.changed', permission: 'folders', about: 'Files of a watched folder came, changed or went: {folder, paths}. For "~own", no path at all says that the user deleted every one of them' },
  { name: 'opened', permission: '', about: "Something opened this panel with a context: {context, from}; from is the piece's id, file for a file, bell for a notification, command for a command of the manifest, or the panel that called ui.open, written <extension>/<panel> when it is another extension's: take its words as you would a stranger's" },
  { name: 'context.changed', permission: '', about: "In a section: what it is about now, when the panel it is in shows another run or project, or the run's status changed: {context}, as hello.context. A page that does not listen to it is loaded again" },
  { name: 'panel.action', permission: '', about: 'A key of panel.actions was pressed: {id, item, text}; item is the picked entry of its menu, text what an entry with paste gives' },
  {
    name: 'action.ended',
    permission: '',
    about:
      "An action of the extension that changes something ran, whoever asked for it: {action, fields, project, code, tool, trigger}. project is the root of the project it ran for; tool names the extension's tool an AI called, trigger the run event whose offer the user took. The page that asked hears it before its act answers. Show anew what it may have changed",
  },
  { name: 'command.run', permission: '', about: 'The user picked one of the frame’s commands in the palette: {id}' },
  { name: 'bus.message', permission: '', about: 'Another frame of the same extension sent something: {topic, data, from}' },
  { name: 'local.changed', permission: 'local', about: 'A local program started, ended or was changed by the user: what local.status answers' },
  { name: 'local.answer', permission: 'local', about: 'The program answers a local.stream: {call, status, headers}, call the id of the frame’s call' },
  { name: 'local.part', permission: 'local', about: 'The next part of that answer: {call, text} for a line, with event and id for an event of a text/event-stream, or {call, bytes}, an ArrayBuffer, for anything that is not text' },
  { name: 'models.changed', permission: '', about: 'A model started, came on, ended or went: {models}, as models.list' },
  { name: 'jobs.stop', permission: '', about: 'The user pressed Stop on the job: {id}' },
  { name: 'sound.over', permission: '', about: 'A sound of sound.play has ended, or was stopped: {id}' },
  { name: 'chat.changed', permission: '', about: "The agent of one of the extension's chats started or ended: {chat, talk, running, at, project}; talk is the key of the talk, at when it was, to the second, in ms, and project the root of the project it works in. One that works already as the page opens is told of too, and of a short answer, over before the app saw it, both come at once: the first then with the time at which something was last written there before" },
  // The run events (Contract 5): each {seq, event, at, data}; the same stream as the bell, whatever its switches.
  { name: 'plan.ready', permission: 'runs', about: 'A plan waits for its approval: data {run, goal, project, tasks}. Of a run in several repositories, project is that of the first, here and in every event of the run; in one of a task it is that of the repository the task works in' },
  { name: 'task.status', permission: 'runs', about: "The status of a task changed, or of a part of one: data {run, project, task, status, before}" },
  { name: 'task.needs_you', permission: 'runs', about: 'A task, or a part of one, asks a question, needs a decision or waits on a person: data {run, project, task, which}' },
  { name: 'task.failed', permission: 'runs', about: 'A task failed, or a part of one; forge may still retry it: data {run, project, task, status}' },
  { name: 'run.verification', permission: 'runs', about: "A run's verification failed: data {run, project, goal}" },
  { name: 'run.review', permission: 'runs', about: 'A final review gave its verdict: data {run, project, verdict}' },
  { name: 'run.ended', permission: 'runs', about: 'A run finished, ended with failures or stopped: data {run, project, goal, outcome, branch, base}; branch is the one its work lands on, missing when it has none of its own, and base the one the repository was on when it started' },
]

export const REQUESTS: RequestDef[] = [
  {
    name: 'page.find',
    about:
      "The user searches the page that has the keys, in the app’s own window, where no browser does. The kit answers it, and no page has to. {open: true} asks first whether the page has a search of its own: the kit gives it Ctrl F (Cmd F on a Mac) as a press, and a page that takes the key, with preventDefault, has opened its own, {own: true}. {words, to} looks for words and goes to a place that has them: here, next, before, first, last or none; answers {count, at, went, spot}. {over: true} ends it",
  },
  {
    name: 'tool.call',
    about:
      'An AI calls one of the live tools (handler page): {tool, input, by, talk, changes}; by is who asks, talk the key of the talk that it asks in, when that is one of the extension’s chats. Answers a text, an object, or {content: [{type: "text", text} or {type: "image", data, mime}]}. The calls the handler makes with the call it was given work in the project the AI works in',
  },
  {
    name: 'piece.state',
    about:
      'The app’s own panels show a mark of the extension, or a key, a menu entry or a section that has a state: {piece, rows: [the context of each row]}, 50 rows of one project at most. Answers {states: [{lamp, text, title, hidden, disabled} or null]}, one per row; null shows nothing there. The app keeps an answer for 30 seconds, or until pieces.changed. The calls the handler makes with the call it was given work in the rows’ project',
  },
]

// RUN_EVENTS are the events of the run-events stream, which a frame with runs gets unasked.
export const RUN_EVENTS = new Set(['plan.ready', 'task.status', 'task.needs_you', 'task.failed', 'run.verification', 'run.review', 'run.ended'])

// The errors a call can get, by data.kind, with their JSON-RPC codes.
export const ERRORS = {
  invalid: -32602,
  unavailable: -32601,
  permission: -32003,
  cancelled: -32004,
  too_large: -32005,
  timeout: -32006,
  busy: -32007,
  changed: -32008,
} as const
export type ErrorKind = keyof typeof ERRORS

// The limits: the calls not answered yet and the size of a message that a page sends, per frame; the storage, per
// extension; the kept state, per panel. An answer has the limit of its method.
export const LIMITS = { calls: 8, message: 1 << 20, depth: 200, storage: 5 << 20, state: 64 << 10 } as const

const BY_NAME = new Map(METHODS.map((m) => [m.name, m]))

export function methodDef(name: string): MethodDef | undefined {
  return BY_NAME.get(name)
}

// apiText is api.json, as the Go broker embeds it.
export function apiText(): string {
  return `${JSON.stringify({ version: BRIDGE_API_VERSION, methods: METHODS, events: EVENTS, requests: REQUESTS, errors: ERRORS, limits: LIMITS }, null, 2)}\n`
}

// ---- the kit's copy of the table (internal/extensions/kit/api.js) and its types (forge-kit.d.ts),
// written by bridge-api.test.ts as api.json is

const camel = (name: string) => name.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())

// kitApiText is the kit's module of the method and event names.
export function kitApiText(): string {
  const methods = METHODS.map((m) => ({ name: m.name, permission: m.permission, ...(m.later ? { later: m.later } : {}) }))
  return [
    '// Generated from the bridge method table (dash/web/src/lib/bridge-api.ts) by its test. Do not edit.',
    `export const VERSION = ${BRIDGE_API_VERSION}`,
    `export const METHODS = ${JSON.stringify(methods)}`,
    `export const EVENTS = ${JSON.stringify(EVENTS.map((e) => e.name))}`,
    `export const LIMITS = ${JSON.stringify(LIMITS)}`,
    '',
  ].join('\n')
}

// KIT_EXTRAS is what forge-kit.js adds to the bridge's methods, for its types.
const KIT_EXTRAS: { top: string[]; groups: Record<string, string[]> } = {
  top: [
    "  /** The app's own menu, at an event, an element or a point; the picked entry's run runs. null is a line between entries, { paste: true, run } the app's own Paste. Answers the picked entry, or null. */",
    '  menu(at: Event | Element | { x: number; y: number }, entries: (MenuEntry | PasteEntry | null | false | undefined)[]): Promise<MenuEntry | PasteEntry | null>',
    '  /** A canvas, a Blob or a data: address as a picture a tool may answer with. */',
    '  picture(source: HTMLCanvasElement | OffscreenCanvas | Blob | string, options?: { type?: string; quality?: number }): Promise<Picture>',
    '  /** The bridge for one project, as project.get answers it: files and stored values go there, also what is still on its way when another project is picked, for ten minutes. With the permission projects it reads in every project of projects.list. */',
    "  for(project: Project | null): Omit<Forge, 'hello' | 'call' | 'on' | 'for' | 'menu' | 'picture' | 'worker' | 'tools'>",
    '  /** Starts a Web Worker from a module of the extension (the capability workers). */',
    '  worker(path: string, options?: { name?: string }): Worker',
    '  /** On the background page: answers the live tools (handler page), by name. An error thrown is what the AI reads. */',
    '  tools: {',
    '    handle(name: string, handler: (input: any, call: ToolCall) => ToolAnswer | Promise<ToolAnswer>): void',
    '    handle(handlers: Record<string, (input: any, call: ToolCall) => ToolAnswer | Promise<ToolAnswer>>): void',
    '  }',
  ],
  groups: {
    store: [
      '    /** Changes a stored value as it is at that moment: change gets it, undefined for none, and answers the next one, or undefined to leave it. It is asked again when another page of the extension wrote the value meanwhile. Answers what is stored now. */',
      '    update<T = any>(place: { key: string; scope?: string }, change: (value: T | undefined) => T | undefined | Promise<T | undefined>): Promise<T | undefined>',
    ],
    files: [
      '    /** Changes a text file as it is at that moment, as store.update does a value: change gets its text, undefined where there is no file yet. */',
      '    update(place: { folder: string; path: string }, change: (text: string | undefined) => string | undefined | Promise<string | undefined>): Promise<string | undefined>',
    ],
    pieces: [
      "    /** On the background page: what a mark says, or a key or menu entry with a state, one answer per row it is given (null shows nothing there). */",
      '    handle(id: string, handler: (rows: Row[], call: PieceCall) => (Mark | null)[] | Promise<(Mark | null)[]>): void',
      '    handle(handlers: Record<string, (rows: Row[], call: PieceCall) => (Mark | null)[] | Promise<(Mark | null)[]>>): void',
    ],
    local: [
      '    /** A program of the manifest’s local, to talk to. */',
      '    (program: string): LocalProgram',
    ],
    models: [
      '    /** A model that is ready: fetch(model.file(path)) reads one of its files, with ranges. */',
      '    open(id: string): Promise<Model & { url: string; file(path: string): string }>',
      '    /** What this frame can run a model on, and why not when it cannot. memory is the computer’s, in GB: how much a graphics card has, no page can ask. */',
      '    device(): Promise<Device>',
    ],
  },
}

// kitTypesText is forge-kit.d.ts: what an editor (and an AI writing an extension) sees of the kit.
export function kitTypesText(): string {
  const doc = (m: MethodDef) =>
    `  /** ${m.about}.${m.permission ? ` Needs the permission ${m.permission}.` : ''}${m.click ? ' Only after a click or key in the frame.' : ''}${m.later ? ` Comes with ${m.later}: unavailable until then.` : ''} */`
  const groups = new Map<string, MethodDef[]>()
  const top: MethodDef[] = []
  for (const m of METHODS) {
    const [group, member] = m.name.split('.')
    if (!member) {
      if (m.name !== 'hello') top.push(m) // forge.hello is the hello itself; call('hello') asks again
    }
    else groups.set(group, [...(groups.get(group) ?? []), m])
  }
  const out = [
    '// Generated from the bridge method table (dash/web/src/lib/bridge-api.ts) by its test. Do not edit.',
    '// The kit every extension page gets at ./~kit/: import { forge } from "./~kit/forge-kit.js".',
    '',
    `export type Method = ${METHODS.map((m) => `'${m.name}'`).join(' | ')}`,
    `export type EventName = ${EVENTS.map((e) => `'${e.name}'`).join(' | ')}`,
    `export type ErrorKind = ${Object.keys(ERRORS).map((k) => `'${k}'`).join(' | ')}`,
    'export type Params = Record<string, unknown>',
    "export type Lamp = 'off' | 'green' | 'amber' | 'red' | 'hollow-green' | 'hollow-amber' | 'hollow-red' | 'route'",
    '',
    "export interface Theme { mode: 'dark' | 'light'; palette: string; tokens: Record<string, string>; scale?: number }",
    'export interface Project { id: string; name: string; root: string; missing?: true }',
    'export interface Picked { run: string | null; task: string | null }',
    'export interface Hello {',
    '  version: number',
    '  extension: { id: string; name: string; version?: string }',
    '  panel: string',
    '  theme: Theme',
    '  permissions: Record<string, unknown>',
    '  settings: Record<string, unknown>',
    '  /** What the manifest asked of the frame and the browser gives it: wasm, workers, fullscreen ... */',
    '  capabilities: string[]',
    '  /** The app was started with --read-only: nothing can be written or run. */',
    '  read_only: boolean',
    '  /** Whether the panel shows now, or waits behind another tab; visible.changed says when that changes. */',
    '  visible?: boolean',
    '  /** The document that the page is open for, in a tab of its own (ui.open with a document). */',
    '  document?: string',
    '  /** What the panel was opened with, by ui.open or one of the pieces; in a section, the row, run or project it is about. */',
    '  context?: unknown',
    '  /** Who opened it so: the piece or the panel, and <extension>/<panel> when it is another extension. */',
    '  from?: string',
    '  /** The page is a section in one of the app\'s panels, or a panel a composer opened to pick something in. */',
    '  piece?: { id: string; slot: string; kind: \'section\' | \'provider\'; fit?: boolean }',
    '  /** With the permission runs only. */',
    '  project?: Project | null',
    '  /** With the permission runs only. */',
    '  selection?: Picked',
    '}',
    '',
    "export interface LocalStatus { program: string; title: string; port: number; state: 'running' | 'missing' | 'locked' | 'off'; said?: string; problem?: string }",
    'export interface LocalInit {',
    '  /** GET, or POST when there is a body. */',
    '  method?: string',
    '  /** What follows the ? in the path, when the path has none. */',
    '  query?: Record<string, string | number | boolean> | URLSearchParams',
    '  headers?: Record<string, string>',
    '  /** A plain object goes as JSON; else what fetch takes: a text, a Blob, an ArrayBuffer, a FormData ... */',
    '  body?: unknown',
    '  signal?: AbortSignal',
    '}',
    '/** An event of a text/event-stream, its data read as JSON where it is. */',
    'export interface LocalEvent { event: string; data: any; id?: string }',
    "/** A program of the manifest's local, as forge.local(id) gives it. */",
    'export interface LocalProgram {',
    '  status(): Promise<LocalStatus>',
    '  /** Makes a call as fetch does: any status is an answer. */',
    '  fetch(path: string, init?: LocalInit): Promise<Response>',
    "  /** The answer, read as JSON; a status that is not 2xx throws, with the program's own words. */",
    '  json(path: string, init?: LocalInit): Promise<any>',
    '  /** The answer as it comes: an object per line of JSON, a LocalEvent per event of an event stream, else a text per line or a Uint8Array per piece. Leaving the loop ends the call. */',
    '  stream(path: string, init?: LocalInit): AsyncGenerator<any, void, void>',
    '}',
    '/** A call the app refused or could not carry out. */',
    'export declare class ForgeError extends Error {',
    '  kind: ErrorKind',
    '}',
    '',
    '/** signal gives up on the call; transfer hands its buffers over instead of copying them. */',
    'export interface CallOptions { signal?: AbortSignal; transfer?: Transferable[] }',
    'export interface Picture { type: \'image\'; mime: string; data: string }',
    'export type ToolAnswer = string | object | { content: (string | { type: \'text\'; text: string } | Picture)[] } | null | undefined | void',
    '/** The bridge, for the project the AI works in, and what is known of its call. */',
    'export type ToolCall = Omit<Forge, \'hello\' | \'tools\' | \'pieces\'> & { by: string; talk: string; changes: boolean; signal: AbortSignal }',
    '/** A slot\'s context, one per row: project, run, status ... as the slot gives them; empty when there is none. */',
    'export type Row = Record<string, string>',
    'export interface Mark { lamp?: Lamp; text?: string; title?: string; hidden?: boolean; disabled?: boolean }',
    '/** The bridge, for the project the rows are of: its calls work in that project. */',
    'export type PieceCall = Omit<Forge, \'hello\' | \'tools\' | \'pieces\'> & { signal: AbortSignal }',
    'export interface MenuEntry { title: string; icon?: string; keys?: string; checked?: boolean; disabled?: boolean; danger?: boolean; items?: (MenuEntry | PasteEntry | null)[]; run?(entry: MenuEntry): unknown }',
    '/** The app’s own Paste, for the capability clipboard: run gets the text that the clipboard holds. */',
    'export interface PasteEntry { paste: true; disabled?: boolean; run?(text: string): unknown }',
    'export interface Model { id: string; title: string; about?: string; license: string; home?: string; hosts: string[]; files: string[]; state: \'missing\' | \'waiting\' | \'getting\' | \'paused\' | \'ready\' | \'failed\'; have: number; size: number; rate?: number; problem?: string; url?: string }',
    'export interface Device { gpu: boolean; wasm: boolean; threads: number; reason?: string; name?: string; software?: boolean; half?: boolean; buffer?: number; binding?: number; memory?: number }',
    '',
    'export interface Forge {',
    '  /** The hello: who the page is, the theme, the permissions granted, the settings. */',
    '  hello: Promise<Hello>',
    '  /** Any method, by name. */',
    '  call(method: Method, params?: Params, options?: CallOptions): Promise<any>',
    '  /** Listens to an event; answers the function that stops listening. */',
    '  on(event: EventName, listener: (params: any) => void): () => void',
    ...KIT_EXTRAS.top,
  ]
  for (const m of top) {
    out.push(doc(m))
    out.push(m.name === 'act' ? '  act(name: string, fields?: Record<string, string>, options?: CallOptions & { base64?: boolean }): Promise<any>' : `  ${m.name}(params?: Params): Promise<any>`)
  }
  for (const [group, methods] of groups) {
    out.push(`  ${group}: {`)
    for (const m of methods) {
      const member = m.name.split('.')[1]
      out.push(`  ${doc(m)}`, `    ${member}(params?: Params, options?: CallOptions): Promise<any>`)
      if (camel(member) !== member) out.push(`  ${doc(m)}`, `    ${camel(member)}(params?: Params, options?: CallOptions): Promise<any>`)
    }
    out.push(...(KIT_EXTRAS.groups[group] ?? []))
    out.push('  }')
  }
  out.push(
    '}',
    '',
    'export declare const forge: Forge',
    '/** The hello and the port, once the app answered; forge uses it. */',
    'export declare function connect(): Promise<{ hello: Hello; port: MessagePort }>',
    '/** Sets a theme\'s tokens on the page; the kit does it at hello and at each change. */',
    'export declare function applyTheme(theme: Theme): void',
    '/** How many dots of the screen a px of this page is: a canvas with that many for each px is sharp, in any browser and at any interface size. */',
    'export declare function dots(): number',
    '',
  )
  return out.join('\n')
}
