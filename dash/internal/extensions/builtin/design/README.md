# Design

A built-in extension of the dashboard app: a tool to draw screens in, by hand and with an AI. Its guide is in
[docs/extensions.md](../../../../../docs/extensions.md#design-and-its-boards); this page is for who changes it.

A board is a folder of the project, `design/boards/<board>/`: `board.json`, a whole HTML page for each frame
(`frames/`) and component (`components/`), `tokens.css`, `components.css`, `assets/` and `comments.json`. The
format's schemas and its check are in `dash/internal/boards` (`forge dash board schema|check`), and `starter/`
holds the sheets that a new board begins with, the same as `forge dash board new` writes.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`). Three layers, each of which knows only those under
it:

| Folder | What it is |
|---|---|
| `doc/` | The document: files read into pages with stable keys (`markup.js`, `css.js`, `json.js`), and changes as small edits of their text. A `Draft` is a change being made; `Board.commit` writes it as one step, which `steps.js` keeps, to be taken back and done again. No layout, no page: it is tested in plain JavaScript |
| `view/` | What is seen: `frame.js` draws a page in a shadow root, `canvas.js` and `gestures.js` are the canvas, `studio.js` holds what is open and picked and is how everything acts on the board, and the panes stand beside it |
| `ai/` | The AI's tools (`tools.js`), which draw on a board out of sight (`desk.js`), say what is on it in words (`words.js`) and as pictures (`look.js`), and what a chat is told of the open board (`context.js`) |

`index.html` is the app's page. `background.html` answers the tools and says where a piece shows. `pieces.html` is
the page of the pieces in the app's own panels: a run's frames, a project's boards, the frames to attach. `bench.html` is
the check with no app: `forge dash board check --full` serves it with the board's files to a browser that it starts
(`dash/internal/boards/bench.go`), `doc/folder.js` answers there in place of the app's bridge, and `inAll` of `ai/review.js`
gives what the pane would show as plain data. `wear.js` has a page that `shot` draws wear the dark, or a mode.
`agents/` and `skills/` are the Designer's; `skills/forge-design-board` is for an AI in a terminal.

Four rules hold it together:

- **The files are the truth.** Nothing about a board is kept elsewhere but the steps to take back. A page is
  never written anew: an edit is a range of its text and what comes in its place, so a hand edit is a small diff
  and what somebody else writes at the same time stays.
- **What is only of use while drawing stays out of the picture.** A locked element carries the bare attribute
  `data-locked`: the pointer goes past it (`view/canvas.js`, `picks`), and the AI's tools refuse to touch it
  (`ai/desk.js`, `mind`). The guides and the columns of a frame stand in `board.json`, not in its page.
- **A board can have a tab of its own** (`view/tab.js`, on the kit's `tabs.js`). Such a page has its one board, and all of
  them, the form of a new one and every other board are at the page without one: `toBoard` of `main.js` opens another in
  a tab. The page that opens it hands on how it is set up (`studio.setUp`). A board that is gone stays at hand, to be put
  back (`studio.lost`). Of several pages the one that the person came to last says what is open and picked (`cameLast`).
- **A page is looked at, not run.** `frame.js` makes the elements itself, one by one, with neither scripts nor
  handlers nor addresses that lead out of the board's folder. Only **Play** (`view/play.js`) shows a page as a
  browser does, in a frame of its own from `~project-light/` or `~project-dark/`, whose rules let it load only the
  project's files and connect nowhere. The app has such a page say where it is and which link would leave the
  board (`dash/internal/server/live.js`), so Play follows it and no link breaks it. A link may say how the next frame comes
  (`doc/motion.js`). Play then has both in frames of their own and moves those; what is alike on both goes from one place to the
  other by where it was and is (FLIP), for no page can take part in a transition of another. What opens over a page is a frame over
  it, and a trail leads back.

## An app that comes in

An app that runs comes in through `doc/landing.js`: `bringNew` makes a board of a capture (`forge screens capture`, whose folder
`doc/capture.js` reads through a given `read(path)`), `bringOn` one step on a board that is there. A capture has a page once for each width and scheme, with
only the rules and elements that were in use there. `doc/blend.js` puts such views together: two lists of rules, or two trees, in the
order that both have. `doc/joining.js` finds what a width has alone: what the rules hide there needs nothing, what a script of the app
made gets `data-only` and a rule, and where that is more than a fifth of the page the width is a page of its own. `doc/bring.js` (`convert`) then takes
the tokens out, and says which rules several pages can share (`shareOut`): none that would reach something on a page that did not know it, and
none out of its turn with one that wins over it. Attributes that mean something in Design, such as shadcn's `data-slot`, are called
`data-was-slot` in the markup and in the rules. New files are written before the step and go with it (`Draft.assets`), for the store has
no room for whole pages. `doc/own.js` adds what the project's own files say (`doc/project.js`): where one of them says the same as the page by the same name, its
description and its modes come along (`goBy`), and a new board gets the tokens that no page wore as well (`addRest`). It does not use
`begin` of that file: a rule for `body` and one for `*` would have captured pages look otherwise than in the app.

`imported/` keeps each page as it came, with all of its CSS, and `about.json` what the captures were asked for. That is the base for
`doc/resync.js`: `doc/pairing.js` finds which element is which in two versions of a page, `doc/remark.js` takes over what changed in the markup and
`doc/restyle.js` what changed in the rules, wherever these stand by now. Both only write where the app says something else than the base does,
and ask `decide` where the board does too. `doc/source.js` is what a frame says of its code. In `view/`, `captures.js` alone talks to
the command and its folder and turns what goes wrong into words, `from-app.js` and `resync.js` are the two dialogs, `often.js` the
list of what comes back often (`makeall.js` makes components of several, for an AI as well), and `source.js` the pane, the mark on a frame and the picture over it.

## A board

A new board begins with an empty frame, or with a starting point (`doc/starters.js`): pages in `starter/points/`, listed in
`points.json`, which name nothing but the tokens of `starter/tokens.css`. `addPoint` puts them on any board, with the sheets that a
new page there links and the tokens that it has no word for. One that you add passes the check in the light and the dark, wide and on a
phone; its links may lead to the pages of other starting points, for they lead nowhere where those are not taken. The sample,
`starter/tea-shop/`, is a whole board, copied as it is.

The pages and sections of a board (`doc/leaves.js`) stand in `board.json`. A frame is on the page that it names, on the first where it
names none, and in the section that its middle lies in: no list says so. `view/kept.js` has the canvas keep only as many frames drawn as are
large enough to read; the others are pictures of themselves, and whoever needs a view of one asks `canvas.viewOf`, which draws it.

The project's own pictures and typefaces (`doc/library.js`: every file of those kinds outside of `design/boards`) are
offered among the assets (`view/library.js`), and an AI names one by its path in the HTML, the CSS or the attribute that
it writes. Because a page shows only what is in its board's folder, `takeIn` in `view/files.js` copies the file there
first, once; it goes again with the step that brought it. A tool that fails after it copied one takes it away
(`ai/desk.js`, `come`). Another extension has one put on the open board with
`ui.open({ extension: 'design', panel: 'design', context: { put: ['brand/logo.svg'] } })`.

An icon is said by its name, `<svg data-icon="truck">`: the tools draw its lines when an AI writes one
(`doc/icons.js`) and leave them out when it reads the page again. What is built alike on a page, such as the rows of a
list (`doc/alike.js`), is picked together with Ctrl Alt A, and becomes copies of one component together.

The board's fonts are files in `assets/` with an `@font-face` in the sheet of the tokens (`doc/fonts.js`). A
shadow root does not load a font that a sheet inside it names, so `useFonts` in `view/frame.js` says those rules
once more in the page's own sheet, with the addresses of the files.

A board's folder can go while it is open, as when another branch is checked out. `Board.follow` then fails and leaves the
board as it was held; `Studio.miss` looks once more, closes it, keeps it to be put back, and opens it again when the
folder returns. Nothing is written where there is no `board.json`.

A page can go while a step is written that several files share, such as a component's change in all of its copies. So the
store has a note of such a step before the first of its files is written (`doc/steps.js`), until all of them are and the
step is kept. Whoever opens the board next, a page or an AI's tool, and finds a note that nobody has been at for two seconds
does the rest of it (`Board.goOn`); the page says so. A step never takes along what was changed after it.

## On the canvas

What stands free is laid out by Shift A (`view/boxes.js`): `doc/laying.js` reads from the places of things how they go,
`lying` finds what lies on a box and so belongs in it, `partsOf` the rows and columns within them, and `laying` says a box's
gap, its room and what stands in the middle or at the end, so that nothing moves. What lies over each other stays free, in a
box that holds it (`loose` in `doc/box.js`).

What holds a free thing where it is, its left, its right, both or the middle, is read from `left`, `right`, its size and its
margins (`pinOf` in `doc/box.js`), as a person or an AI wrote them; `setPin` says another one so that the thing does not move,
and `shift`, `resize` and `setSizing` keep it. `view/pins.js` has the two lists and the dashed lines.

A component that leans on such a file cannot go to the design system as it is: the file speaks of all that stands on a page, and stays.
So before it goes, `sayThemselves` in `doc/itself.js` writes what the board's sheets say of each of its elements to `components.css`, by
a class of that element's own, fills in what these rules have from each other by name (`--tw-shadow`), and has the root say the type and
the colour that the page gave it. Its copies wear the new classes, and one that would look otherwise by that says the difference itself
(`keepCopies`). `doc/seen.js` is a page as its sheets dress it at any time, in every state, mode and width, without drawing it. When the
app is brought in again, `redress` has such a component say what the app's thing looks like by now.

One page may stand in several frames, each a window of another width. `doc/reach.js` says how far a change on one of them
goes: the first frame is for every size, another one for its width alone, as a rule in `@media (max-width: 768px)`, or in the words of the page's own widths, `(width <
48rem)` where it says something from 48rem on. A frame's
view knows its reach, and `doc/within.js` writes such a rule when `setStyle` is given that view, under a selector that wins
there; so nothing else that changes a style needs to know of widths. `studio.throughout` is for what is one for all sizes, such
as words, structure and new things. `ai/widths.js` tells an AI where what it did holds.

A narrow frame of a page is the way back, in three parts. `doc/measure.js` has how wide things are, and say that they are.
`doc/fitting.js` finds what has no room and how it can give way: `roomFor` for what sticks out (closer together, on in the
next line, in fewer columns, with less for what needs less, one under another, as wide as there is room, or by scrolling),
`narrowed` for what else the wide page shows to be too much for it (edges, a box that is too low, halves in percent, text in
columns, a word that is too long, type that goes by the window). `doc/room.js` writes that for this width alone (`makeRoom`).
A page that says how wide it is takes the window first, and large type gets smaller last: there may be room by then. Only what
needs the room itself (`inIt`) gives way, and not what is as wide because of something else in its column. What was only
placed somewhere makes no room at all: a page drawn so is laid out before it is shown on a narrower frame (`laidFor` in
`view/boxes.js`).

`give` in `view/giving.js` stands before `makeRoom`: things that are alike (`doc/alike.js`) give way alike, in one rule for
all of them (`ofAll` in `doc/within.js`), and what stands in a copy does so in its component, whose rules go to
`components.css`, but for where the copy itself stands, which its page says. The check offers one of them; a frame made for a
phone has all of them done, one after another, on a page drawn aside (`giveWay` in `view/framing.js`, for an AI in
`ai/desk.js`).

What a frame's own size follows is in `doc/framing.js`: a page that showed all of itself goes on doing so, and the frame of a
component is as large as the component, whose size its edges set (`view/framing.js`). It starts so, too: as wide as its first
copy, or as `aloneIn` says where it takes any width. That frame is only a look at the component: Delete puts it away, its name
is the component's.

A browser tells only the box around something that is turned. `doc/lean.js` finds the thing's own box in there, from how it and
all that it stands in are turned and scaled, and `hold` gives that one: a width, a pull of a side and a move are in the
thing's own pixels and those of what it stands in. `view.box` stays what is seen, for lining things up and for the box around
several. `turnOf` and `turnTo` read and write the angle in the words that are there, `rotate` or a `transform`
(`view/turning.js`).

`doc/colors.js` reads the colours of what is picked with all that is in it: what each element's winning rule says, a part of a
gradient or a shadow too. `recolor` writes another one into a rule that finds nothing outside of what is picked, and else on
the elements themselves, so that nothing beside them changes. `view/recolor.js` has the rows.

Words are written where they stand (`view/words.js`), and the bar over some of them (`view/chosen.js`) gives those alone a
face. Which words is said by their letters, from one to another and without the spaces, for a file breaks its lines as its
writer likes: `view/letters.js` asks the browser, `doc/faces.js` writes. Bold and the like are the browser's work and go
into the page with what was typed. A colour and a link are steps of the board: the writing ends for one and goes on with
the same words chosen, so Ctrl Z takes it back from within the words. Where an element puts what is in it in a row, such as
a button with an icon, its words go into one `<span>` as soon as some of them have a face, else each piece would be a thing
of that row; `asWords` in `doc/keeping.js` and `say` in `ai/change.js` know such a `<span>` for the words it holds.

What is pasted over something (`over` in `view/adding.js`) stands as that did: `doc/place.js` reads the words of a place, from
the rules too, and gives them to another element. A copy on the same page goes without the ids of the first one, but where a
rule or something in it needs one: there it gets its own, and the rule names it as well (`doc/ids.js`).

## What a page's CSS says

It is read in two places. `doc/selector.js` and the kit's `css.js` read a selector, with whatever is
escaped in a name: while it is taken apart such a letter stands as one of no alphabet (`masked`), so that `.md\:w-1\/2` is one
name. Never look for a class with `[\w-]+`: ask `classesIn`, and write one with `classText`. `doc/cascade.js` says which rule
wins: `sayersOf` lists what says something, a rule or a condition within one, with its number in its sheet; `layersOf` gives the
layers of all sheets of a page their turn; `byStrength` and `beats` are the order. `rulesOf` in `doc/style.js` is that for an
element, and `setStyle`, `setState` and `ownRule` write where it shows. What an element wears for itself goes by layer, too: a rule of
its own in no layer wins over every layer, but for what is important, which goes into the layer where it wins (`tiers` in
`doc/within.js`).

Whether a container is as a rule asks for, only the browser knows. `view/frame.js` puts one more sheet into the frame that asks the
same of every element and has it wear the answer in a property that is handed to nobody (`probeOf`); `view.meets` reads it. What the
frame itself says of a page, so that it stands still, is in a layer before all of the page's (`design-first`). The canvas loads
nothing by itself, so a part of a drawing that a page takes from a file, `<use href="icons.svg#cart">`, is read and put into the frame
by `view/sprites.js`. For `::before` and `::after` a view knows a `part` (`ofPart` in `doc/style.js`), as it knows its reach.

`doc/utility.js` tells a class that says one small thing of whatever wears it, as Tailwind's do, from one that is somebody's own:
by its layer, or by the names and the words of many in the same sheet. Such a rule is never changed for one element, and nothing is
named after it. `doc/wearing.js` says a style by such a class where the sheets have it, `view/classes.js` is the row in the pane.
A page's compiled stylesheet belongs in a file of the board that its pages link: what a component takes along of a page's own
`<style>` gets names of its own.

Looks that are said in several parts are read and written each in one place: `doc/tracks.js` the tracks, areas and places of a grid,
which `view/cells.js` shows on the canvas while `studio.celled` is set, and `doc/finer.js` filters, shapes, fades, transitions, how
text breaks and the part of a picture that shows, for `view/finer.js`. A reader answers null for what it cannot read, and the pane
then says that text and leaves it alone.

## Components

A component is a page with one element. When it changes, `refresh` in `doc/components.js` brings its markup to the copies,
which keep what is their own (`kept` in `doc/keeping.js`): the component is written anew for a copy, and what the copy says
otherwise than the component did finds its place there. `doc/twins.js` pairs the elements, and the words, of two versions of a
thing by what they have in common, wherever they went, and `doc/says.js` lists what a thing says. A list gets as many rows
first as the copy has. What has no place is in the draft (`lostIn`), and `view/lost.js` or an AI's tool tells it. What
dresses a copy that is detached goes to its page under classes of its own (`doc/apart.js`), for nothing to reach it.

`doc/ready.js` makes a component of no element of a page: an empty box, or a ready part of `view/parts.js`, whose styles become
rules. `doc/suggest.js` finds what would make good components (`suggestions`): things of one structure whose classes say that
they are one, on all frames, without drawing any; `makeOfAll` in `doc/making.js` makes one of such a group.

What a component looks like stands in `components.css`, which every page with a copy links:
`doc/home.js` knows a component's rules by its *mark*, a class of its outer element that nothing else wears, and
`doc/style.js` puts what its page is given there, held to that mark where a selector would find more. A variant is
nothing but rules for it that ask for something more, `.button[data-kind="quiet"]`, and a copy that wears the same
attribute: `doc/guise.js` reads and writes that, `doc/variants.js` makes, renames and deletes one. So the CSS is the only
place that says which variants there are, and what somebody wrote by hand is one too. `view/component.js` is the part of
the right pane, `ai/variants.js` how an AI names them.

A slot, `data-slot="content"` (`doc/slots.js`), is a place in a component whose content is the copy's alone: everything that
compares a copy with its component looks past it. `isGiven` says whether an element of a page is what a component gives it, and
so nothing to put things beside; `view/slots.js` has what is let go over a copy go into its slot, and draws an empty one.

`doc/copy.js` puts a copy beside its component (`besideOf`), and two things read that. `doc/properties.js` lists what can be set
of a copy, as the markup and the rules say it, under the names that `components.json` (`doc/contract.js`) gives them, and sets
one as an edit by hand would; `followElements` keeps those names on their elements when the component changes.
`doc/differs.js` lists what a copy says otherwise, each with how to give it up and how to give it to the component. The pane
of a copy is `view/filling.js`, that of a component `view/about.js`; `doc/telling.js` says a component in plain text.

`doc/swap.js` puts another icon in the place of one, or a copy of another component in the place of a copy: `saysOf`
(`doc/says.js`) lists what a copy says, `pair` finds each thing its place in the other one, and what has none is answered, to be
told. A slot of the same name takes over what was in it. `mergeComponents` does so for all copies of one.
`view/swap.js` is the panel. What it shows of a thing that is pointed at is a draft (`studio.preview`), so nothing is
written before a press.

## Tokens

A token is what the sheets of `board.tokenSheets` say of a custom property for the root of a page. `tokensOf` in `doc/tokens.js`
reads them as a browser does, by layer, selector and order, and each token keeps the places that say it (`says`), so that a
change goes where the value stands. `doc/modes.js` tells when a rule holds: always, in the light or the dark, or in a mode of a
group, in one word as `density=compact`. A look is `{scheme, modes}`: `valueIn` and `resolve` answer for one, `shownIn` has the one
of a frame, and `wearing` what a page's root wears for it, on the canvas (`dressed` in `view/frame.js`), for an AI's pictures and
in Play, which hands it to `live.js`. `use` of a token is what a style writes to have it: not always `var(--name)`, for a token may
hold only the numbers of `hsl()`. `doc/shade.js` reads a colour in every form of CSS, and `inForm` says another one in the form
of the first. `doc/lettering.js` knows text styles, `doc/switching.js` changes modes, `doc/uses.js` finds where a token is used.

What the project says itself is found by `doc/project.js`; its functions stand at its top. `lookIn` reads what the app lets Design read
by name (`files.list` with the folder `.`), a few files at a time and within a second and a half, those with a telling name first, and
gives each a score. `lookOf` reads some of them as one look, `beginWith` makes that what a new board begins with, `lookAgain` compares
and `bringIn` takes. None writes a file of the project, and one that is broken leaves the others be. `view/look.js` has it in the
forms of a new board and a design system, `view/bring.js` in those of the tokens, and an AI's tool calls `fromProject`.
The store keeps under `look:<board>` which files a board took and what each token said there (`originOf`), with the step that took it
for the last few times: where that is taken back (`isDone` in `doc/steps.js`), what was so before it counts.

What comes from elsewhere and goes there passes through `doc/bringing.js`: every reader answers `{tokens, problems}`, `compare` holds
that against the board and `takeIn` writes it in one step; `give` makes files. The readers know nothing of a page, and none runs what it
reads: `doc/dtcg.js` with `doc/dtcgvalues.js` (design tokens), `doc/tokensstudio.js`, `doc/tailwind.js`, `doc/scss.js`, and
`doc/designmd.js` on `doc/yaml.js`, which keeps where each value stands. A value that a format cannot say goes along in its own words
under `$extensions`, and counts for as long as nobody changed what stands beside it (`asWritten`).

## The design system

`design/system/` is the project's one design system: a board of `"kind": "system"`, so all that works on a board works on
it. `design/captures/` is for what `forge screens capture` takes of a running app; git leaves it out.

A board that uses the design system (`"system": true`) holds its files too, under `../../system/` (`SHARED` in
`doc/board.js`), the one way out of a board's folder: `within` in `doc/edit.js` refuses every other. So a page, a token or a
component of the system is a path like any other, a change of it is part of the step that makes it, and `at` alone knows
which folder of the project a path is in. `board.tokenSheets` are the sheets with tokens, the weakest first. By a name,
`fileOf` in `doc/home.js` finds the board's own component before the system's, and `homeOf` the sheet that dresses one.
The copies on the project's other boards follow once the step is written (`doc/spread.js`), as a change that is no step
there: it is taken back where it was made. `doc/system.js` has a board use the system, makes one of a board, and moves
components there and back, all on a draft; what a draft cannot do, reading a system that the board does not use yet and
copying pictures, comes before it (`board.meetSystem`, `share`). `view/system.js` is what a person does with it. A system
without frames shows each component in one that is not written down (`stood` in `doc/board.js`) until somebody changes one.

The names of the system's tokens and modes are followed on the other boards by what stood in the sheet and what stands there now
(`followed` in `doc/spread.js`), so to take a step back does the same. That one token took the place of another is written in no
sheet: `replaceOnOthers` makes it a step of each board.

The page of a design system (`view/book.js`, and `bookstart.js`, `booktokens.js`, `bookpart.js`, `bookhealth.js` for what is on
it) lies over the canvas on the board that is open, as Play does: `studio.covered` says so, and the canvas then draws its frames only
when nothing else is to do. It has no change of its own: the sheet of a token, the fields of a component and the rows of the check are
those of the panes. What more than one of them needs stands apart for that: `values.js` (the kinds, the control of a value),
`tokenwork.js` (make, rename, delete), `findings.js` (rows of what was found) and `places.js` (where a thing is used, and another in
its place). `view/users.js` holds the other boards that use the system, for all of these; what is done to one from here is a step
there, and it keeps a list of those, which `Book.turn` goes through together with the open board's own. What takes a while over all
boards is found out in bits and kept until one of them changes (`view/survey.js`): which colours stand on which (`doc/grounds.js`),
which copies look otherwise, `looking` of `doc/health.js`.

The copy that somebody tries things on (`view/example.js`) stands on a page that no file is of, in a draft that is never written.
"Save as a page" draws each component as the canvas does, out of sight, and writes down what stands then (`view/leaflet.js`), with the
rules that find something in it, in a shadow root that is written in the HTML (`doc/leaflet.js`).

## The check

The check (`view/check.js`) goes over a page as it is drawn, one frame at a time while nobody does anything, and measures each
element once (`still` in `view/shows.js`). On a long page that takes seconds, so the pane has it done in bits of a few ms
(`bitByBit` in `view/soon.js`): a check gives `null` wherever it may be interrupted. What is in the way of words is in
`view/cover.js`: it asks which things are over the letters of a text, whether the browser paints them later (`turnsOf` has the
order of CSS: layers, `z-index`, rows), and whether a point of the letters is really on them, with round corners, turns and what
cuts them off. `isMeant` leaves alone what lies over a page for a reason.

`reviewing` is the whole of it for one frame: the frame as it is drawn, then in the other scheme and, of a component, as each
variant, on a view that nobody sees (`view/spare.js`, drawn in bits, too: `drawing` in `view/frame.js`). `view/states.js` puts one
of all that look alike in a state that some rule has for it, measures and takes it out again within one step, so that no
picture falls in between. What has nothing to do with how a page is laid out needs no view and stands in `doc/`, for a check that
runs without the app: `spoken.js` (names, labels, headings, ids, landmarks, dialogs, tables), `pages.js` (what the files lack),
`slips.js` (CSS that no browser takes, with the nearest right word) and `health.js` (the design system), on `hues.js` (how far two
colours are apart for the eye, by what `shade.js` reads), `values.js` (what is written out, and which token says it) and `only.js` ("Our system only").

A finding is `{id, frame, keys, title, text, grave, as, mend}`. Its `id` is made of what it is about (`idOf` in `doc/found.js`), so
it is the same the next time, and `mend.work(draft, keys)` sees to it, for the press in the pane and for the tool `mend` alike
(`ai/review.js`). `mend.takes` marks a mend that takes something away or is for somebody to want: `mendAll` has it only when it is
named. `folded` leaves out of a copy what its component's page says, and `together` says once what several frames of a page have in
common.

## What an AI can do

An AI reads the list of tools with every message, so it is short and each tool does what belongs together. There are 25, and this is
the one place that lists them; a test holds it against `forge-extension.json`, which says what each takes:

- **Reading:** `read`, `find`, `look`, `matrix`, `compare`, `check`, `history`
- **Drawing:** `add_frame`, `write`, `change`, `mend`
- **Placing:** `move`, `layout`, `copy`, `remove`, `set_frame`, `arrange`
- **The whole:** `component`, `set_tokens`, `board`, `take_screens`, `bring_in`
- **With the person:** `note`, `show`, `hand_off`

What people do by hand and an AI does goes through the same functions of `doc/` and, for what needs a drawn page, the same commands
of `view/commands.js` (`ai/hand.js`). A new thing on the canvas is given to an AI as a field or a `do` of the tool it belongs to, and
hardly ever as another tool. Every tool that changes something takes `try`, where that makes sense: the draft is shown and thrown
away (`Sheet.tries`). The first answer after a step of somebody else says so (`meanwhile` in `ai/desk.js`).

What goes with each message of the app's own chat is made by `ai/context.js`: the board in at most 2,500 characters (`ai/brief.js`),
a line on what the look of the project's code has that the board does not (`unusedLook` in `ai/own.js`), and what is picked, or what was
marked with the tool Ask (`view/ask.js`). The app has room for 8,000 in all. An AI in a terminal gets none of that: its first
`read` is the brief. A tool runs in the background page, which nobody sees, so what a person has to say yes to is asked by a page
of Design that is in sight (`ai/asks.js`), or by the app itself, as for `take_screens`.

`agents/designer.md` says how the Designer works, and `skills/` how it goes about a kind of work. They name tools and fields as they
are: a test looks. A skill never has an AI write a page anew to change a part of it, or take away what the person made.

**Is it better now?** `node dash/web/scripts/design-bench/bench.mjs` has thirteen tasks, each on a board of its own in an app of its
own: a new screen in a system, a phone version, three directions, an import to clean up, a component to restructure, an audit, the
states of a screen, findings to mend, a new brand, words to edit, a flow, a picture to come near to, and a project whose look is to
be found in its code. Any client of MCP can take them, and code alone scores the files that are there then: components used, values
that no token says, words kept, findings of the check, and how many steps, calls and characters it took. It uses up the quota of
whoever runs it, so it starts nothing without `--yes`, and nothing runs it by itself.

## Versions and Play

A version (`doc/versions.js`) is the board's text files as one JSON file in `versions/`, which is no step and no file of the board
(`isAside`). `boardAt` makes a board of it that nothing writes; `studio.lookAt` shows it in the place of the one that is open, and
`studio.reads` says that nothing can be changed. `doc/changes.js` tells two states apart in words.

One known limit of Play: when a page there has a link to another host pressed, or its script goes to one, the
browser may look that host up and open a connection to it before the app stops it. The host's name leaves the
machine; no request is sent, and nothing comes back. Chrome and browsers like it do not, from version 152 on: the app
names the one address that such a page may reach (`Connection-Allowlist`). `forge dash board check` warns of every
link that leaves a board.

## Out of a board: code and files

`writtenAs(view, keys, 'react' | 'vue')` of `doc/written.js` gives a drawn page, or some of its elements, as a
component of a project: `{name, files: [{name, text}], text}`. It reads the page into a plain tree, with the spaces that a reader
sees; `doc/rows.js` makes lists of what is built alike there, `doc/writtencss.js` finds the rules that go along, and
`doc/frameworks.js` is all that knows how React and Vue write. On a page dressed by utility classes, those and what is said of bare
tags are left to the project (`leftBy`), and a rule that is weaker than such a class here goes into a layer below it (`underBy`). `doc/incode.js` says what a component is called in the code, by which
import, and which prop says what of a copy (`codeOf`, `propFor`). The tests run what comes out, and it has to be the page again.

What goes out of a board is made by `view/export.js`: pictures of what is drawn, a page that stands alone (`doc/alone.js`: the rules
that something of it meets, tokens and pictures written in), and a PDF, which `forge dash board shot --pdf` prints. That one runs in a
browser that prints in the light only: `internal/scheme` writes the pages of a dark frame anew for it. `doc/foreign.js` reads what comes
in from other programs.

## A run

**The goal of a run.** `goalFor(board, frames)` of `doc/goal.js` is what Start a run is given: it reads how a page was when it came
(`imported/`, through `cameAs` of `doc/since.js`), says what is another on the board by now (`sinceOf`) and in the code (`movedOn` of `doc/source.js`), and has `goalOf` write it, with less of
each thing until it fits. `goalOf` alone reads nothing, and leaves those lines out.

**What a run built.** `view/built.js` stands the frames that a run builds beside the pictures that forge took of its pages, which the
bridge gives (`runs.pictures`, `runs.picture`): on the run's page (`view/pieces.js`), and over Design where that page's key opens it
(`openBuilt`). `doc/built.js` says which picture goes with which frame (`matched`); what a person picked instead is in the store of the
project under `built:<board>`.

## Trying it

- `npx vitest run src/extensions` in `dash/web`: the document, the tools and the words they answer with.
- `node e2e/extensions.mjs` in `dash/web`: Design in a real browser, on a board of 31 frames.
- `forge dash ext dev dash/internal/extensions/builtin/design` loads this folder in the running app and reloads it
  on every save.
