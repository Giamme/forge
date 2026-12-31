# Model extension: the contract every part works to

Goal (the user's words): make the Model extension "the number one spot for any agent to make models and edit them":
mesh editing, sculpting, deformation, materials and textures, animation. All of it lands as ONE pull request into `dev`.
The foundation is committed on `model-studio`; five parts are built side by side, each in its own worktree and branch.

Extension: `dash/extensions/model`. Tests: `dash/web/src/extensions/model-*.test.js`. Read first, in this order:
`README.md` ("How it is built"), `geo/body.js` (head comment), `geo/net.js`, `geo/select.js`, `geo/change.js`,
`geo/ops/marks.js` (what an op looks like), `geo/make.js`, `geo/build.js` (Builder), `doc/fields.js`, `ai/tools.js`
(`tell`, `change`, the `kit` at "What the tools of a kind of their own work with"), `ai/desk.js`,
`src/extensions/model-mesh.test.js` and `model-kit.js`.

## How it hangs together

- A model is a readable `scene.json`. **Every edit is an entry in an object's `modifiers`** `{ kind, …fields }`, replayed
  in order. So undo, diffs, the check and the inspector work without anything more. Never write big number lists where
  a few words say it; never use random numbers without a seed; the same file must always give the same body.
- An op is an entry of a table in `geo/ops/*.js`: `{ label, about, group: whole|mesh|sculpt|remesh|unwrap, heavy, fields,
  make(body, change, context), steps?(change) }`. `context` = `{ kit (Manifold module or null), others: { name: [{ mesh,
  matrix }] } (for fields of kind 'object', already in this body's place), form (true while a form is made: then only move
  points) }`. `heavy: true` runs it in the worker. `steps(change)` splits a many-step change so the cache can resume.
- Field kinds (doc/fields.js): length, offset (signed), size, sheet, lengths, count, angle, part, factor, flag, choice,
  text, point, points, turn, scale, colour, select, way, object, names, fields, list, … `needed: true` = has to be said.
  `refers: 'material' | 'object'` on a text/names field has renames go along (doc/refs.js). A field's `about` is what
  the AI reads in the guide: say what it does and what is sensible.
- Body = `{ points (flat), faces, uvs (per face corner), crease, looks?, tags?, colours?, marks? }`. An op that makes new
  faces/points uses `carry()` so all of that goes along, and tags the faces it made with `fresh(of, faces)`, so that
  `{ "tag": "new" }` finds them next. Keep quads quads, keep closed bodies closed, keep winding outward.
- `builder.of(object, scene)` → `{ mesh, box, shift, open, error, note, waiting, key, packed, forms, skin }`;
  `bodyIn(made)` is its Body (in body space: mesh = body + shift).
- `poseOf(scene, clip, seconds)` (anim/pose.js) is the only way to a pose.
- Limits: at most 32 AI tools in the manifest and all 32 are taken (yours is already declared). Tool descriptions max
  2048 characters. `LARGEST` 250 000 faces a body.

## House style (the linter and reviewers hold to it)

- Plain ES modules, no build step, no new npm packages, no network. Works in Chrome, Safari/WebKit and Firefox.
- Comments and messages are plain full English sentences in the style of the files around them; wide lines (up to 120 in
  prose) are fine. Errors say what is wrong and what to do instead; an agent reads them.
- A tool's answer: what is there now, what the check newly says, a picture. Never a silent no-op: when a choice finds
  nothing, throw an error that says so and what there is.
- No feature is "done" when it only runs. Prove the geometry with numbers in tests: closed, volume/area as expected,
  winding, no degenerate faces, deterministic, within time.

## Working rules

- Work only in your worktree. Stay in your files (your brief names them); where you must touch a shared file, make the
  smallest possible change, since four others do too.
- `ripwire` is on PATH: `ripwire . --for='…'` before searching by hand.
- The machine is heavily loaded by other work. Run only targeted tests, with few workers:
  `cd dash/web && npx vitest run src/extensions/model-<yours> --maxWorkers=2`. Before you finish run your own tests,
  `model-mesh model-ai model-scene model-shapes model-check` and the linter
  (`cd dash && npx --prefix web eslint --max-warnings 0 -c web/eslint.extensions.config.js extensions/model`).
  `model-stage` fails now and then under load ("the view never rests"): run it alone before you believe it.
- `skills/forge-model/references/*.md` is generated: `UPDATE_SKILLS=1 npx vitest run src/extensions/model-ai`. The
  manifest is `forge-extension.json`; keep its formatting. Guide topics are in `ai/words.js` (`TOPICS`) and in the
  manifest's enum, in the same order.
- Commit on your branch in small steps, conventional commits (`feat(model): …`), ending with the line
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, do not open a pull request, do not merge.
- Do not start other agents or model runs. Report at the end: what works, how you proved it, what you left out or doubt,
  any contract you changed, and which shared files you touched. Say plainly what does not work.

## Places

Changes are stored in the body's own place. AI tools take places as they are in the scene by default, with
`places: "body"` for the other; `ai/within.js` (`frameOf`, `intoBody`, `choiceIntoBody`) does it. So a `point` field that
is a place says `place: true`; one that is a movement does not. Lengths are divided by the body's size in the scene.
