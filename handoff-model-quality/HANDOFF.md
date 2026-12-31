# Handoff: agents that make professional-looking models with forge's Model extension

Written on 31 December 2026 for a cloud session that has none of the context. Repository: `Giamme/forge` (public).

> **DELETE WHEN DONE.** This folder lives on a branch of its own, `temp/model-quality-handoff`, and nowhere else. It is never merged, and
> none of its files go into a pull request. The user wants it gone once the job is done: when the quality pull request is merged,
> delete the branch with `git push origin --delete temp/model-quality-handoff` and tell the user that it is gone.

> **Status of this file: draft.** The first pull request (the high-poly step) is not open yet. The places marked **[FILL IN]** are
> completed once it is. Begin only when they are filled in.

## 1. The job in short

forge has a dashboard app with an extension called **Model** (`dash/extensions/model`): a 3D modeller in the browser, for people and
above all for AI agents, who work in it by tools. The user wants it to be "the number one spot for any agent to make models and edit
them".

Agents can now go the whole way of a game asset with it: rough form, high-poly sculpt, light version, bake, texture, export. The user
looked at what agents made and said it is "not super bad but still not our goal". They sent three pictures of what an agent **using
this extension** should be able to achieve. **Your job is to close that gap**, in one pull request into `dev`.

It is not about these three things: the pictures are examples. A result counts only when an agent that never saw this file makes
something of that quality by itself, with nothing but the extension's own skills, guide and tools.

## 2. What the user decided

| Decision | In their words, or as agreed |
|---|---|
| Two pull requests: the high-poly step first, this quality work second | "ok make two" |
| **No hair.** No hair, fur, brows or whiskers, though the goblin's picture shows some | "forget about the hairs in the picture btw" |
| Everything a person can do in the page an agent can do by a tool, and the other way round | agreed for the whole extension |
| The user merges. You never push to or merge into `main` or `dev` | standing rule |
| Plain, full English sentences in docs, messages and comments | house style |

Still open, asked but never answered (it is not about this job, so do not act on it): whether the skills of built-in extensions go on
updating by themselves, or forge asks first.

## 3. The goal: three pictures

Look at them at full size and cut them up to look at the parts from near.

**`references/crate-reference.png`, a worn military crate.** Real small parts: corner plates with a rim, hex bolts with washers, rows
of screws and rivets, latches with hook, lever and grip lines, a ribbed handle on mounts, a vent with slats, small status lights in
recesses, ribs pressed into the lid. Labels with small print, barcodes, warning signs. Paint that chips at edges and round dents
down to bright metal, rust that creeps out from there, fine scratches, dust. A dark studio with large soft lights and a floor of concrete.

**`references/goblin-reference.png`, a living head.** Wrinkles that follow the smile, bags under the eyes, lids with a thickness, ears
with a rim and a hollow, a creased chin and neck, moles; skin that light goes into (red ears, nose and lids), uneven in colour and gloss;
wet eyes with a real iris; a stand; the same dark studio. The middle view shows the large forms without the fine detail. **Leave out the hair.**

**`references/propeller-reference.png`, a machine.** Parts that hold one another as they would in reality: twisted blades of a wing's
section in collars, a turned nose cone with seams and rows of rivets that follow it, a flanged hub with bolts all round, shaft,
bearing, a stand of steel profiles with gussets. Several kinds of metal side by side, stencils, oil and rust that ran from the seams.
Three views on one sheet, with a frame and captions.

## 4. What is known already

Four studies ran for some twelve minutes and two hardly began before they were paused. What they found is worth a lot; their notes
are in `notes/study-*.md`, written as they went, so expect shorthand.

### Finding 1: most of the gap is what agents are told. This is proven.

- An agent made `evidence/crate-1-first-agent-light-version.png` with the skills as they are. It used 9 objects. The goal has about 45 kinds
  of parts and more than 180 copies.
- With **the same tools** and better instructions, one call made `evidence/crate-2-better-instructions-corner.png`: 124 forms, 24 bolts, over
  100 rivets and screws, latches with levers, lamps, labels with barcodes (scene: `scenes/crate-better-instructions.json`, made by
  `prototypes/crate.mjs`). Still worse than the goal: green too bright, rust too orange and too much, edges outlined as in a cartoon,
  letters collide, floor too light.
- In plain clay, `evidence/crate-3-clay-forms-corner.png` took about ten calls and is already near the goal in form
  (`scenes/crate-clay-calls/`, in their order).
- The reason: **every number an agent reads is a ceiling, and none is a floor.** "Five to fifteen parts", "keep it light", "three to five
  materials", "quiet beats loud", "two or three rounds are usual", "would somebody know what it is?". The check only ever pushes down,
  and otherwise says "it is fine: the check finds nothing". Nothing speaks of what the real thing consists of, of labels, of the story
  that wear tells, of light for a picture, or of judging one's own work from near.
- It can be measured: how much light-and-dark there is at each width. The large forms of our crate are as strong as the goal's. What is
  missing is finer than 1 cm (at 3 mm the goal has almost twice as much, on the latches almost three times). `prototypes/bands.mjs` does it.

### Finding 2: the light version breaks on a rich sculpt

`evidence/crate-4-light-version-breaks.png`: asked for 6,000 triangles, got 25,170; corner plates crumpled to slanted triangles, letters torn. All parts
become one mesh and one reduction, in which small parts go first. The more detail the sculpt has, the worse its light version. The
way out that was planned: **build the light version anew** out of the same parts with few steps and without what is fine, instead of
reducing the finished mesh; and give each small part a light form of its own, or let it go into the bumps as a whole.
Bakes of single small parts were mended in the first pull request **[FILL IN: what exactly, and what is left]**.

### Finding 3: the surface is soft because of its masks more than of its pixels

- From the distance of the goal's picture a 2048 texture has enough pixels. The softness comes from masks with wide soft ends. Hard ends,
  grain and brightness at the edges are possible today for who knows how (`prototypes/best.py` made a scene of that kind).
- From near the pixels do run out, and a quarter of the texture is wasted on empty middles of frame-shaped pieces.
- What does not exist: a mask that takes another layer's edge as a distance (the lip of a chip, a halo of rust, runs down from it), wear that
  knows of dents, dirt round parts that are other objects, a maker of labels, flat clean letters. `prototypes/surface.patch` has a beginning
  of the first (`paint/anchor.js`).

### Finding 4: the renderer is better than it looks

`view/painter.js` already adds up 32 to 96 renderings, each with another lamp and its own shadows, so soft shadows and smooth edges are there,
and hundreds of them cost little. It looks flat because the studio is evenly bright all round, shiny things get no shadow in their
reflections, dark tones are crushed, and the floor is almost white. `prototypes/picture.patch` has a beginning: a sky `dark`, a floor of concrete,
highlights with shadow. Focus depth, reflection in the floor and a film-like curve were planned.

Both patches applied cleanly to the joined code of the first pull request on 31 December, and neither was finished, tested or reviewed.
Take them as sketches.

### Living things: hardly studied

The two studies of the goblin were stopped before they found anything. What agents reach today: `evidence/goblin-1-clay.png` and
`goblin-2-textured.png`, about 900,000 faces. What an agent met on the way is in `notes/trial-goblin.md`.

## 5. What I would build, in this order

1. **What agents are told, and how they judge themselves.** The largest gain for the least work, so begin here.
   - The level that is wanted (a phone game, a game, a hero piece for a picture), known from the user's words or asked for, with **floors** as well as ceilings for each.
   - A way of working in the skills: list what the real thing consists of; large, middle and small forms; what holds, opens and moves; where it wears and why; labels; light; then judge from far, from the middle and from near.
   - `check` tells what is **too little** too: nothing smaller than 5 cm on it, too few pixels for its size, a machine without a screw.
   - A picture as the goal: `look` puts one's own work beside it from the same side, part by part, and says by numbers what is missing. Today `look` with `beside` compares outlines only.
2. **The picture.** A dark studio, shadows in reflections, the floor, contrast, focus depth, and a sheet of several views with a frame and captions. While a hand moves the view stays as quick as it is.
3. **Parts.** Ready ones with a few parameters (bolt, screw, rivet, washer, latch, hinge, handle, vent, lamp, corner plate, knob, plug, foot, wheel, gusset), one's own on the shelf, and one call that sets many: in a row along an edge, at the corners of a panel, round a ring, standing on the surface and turned with it. Steel profiles along a path; blades and wings from a few sections. Today the same screw had to be written out 14 times, since an object cannot be a copy of another.
4. **Light versions that are built anew**, as Finding 2 says.
5. **The surface.** Masks from another layer's edge, wear that knows dents and neighbours, a maker of labels (words, lines, barcodes, signs; `.svg` as a decal), letters that are free to ship, ready materials of this quality, less waste in the texture.
6. **Living things.** A head, a hand or a figure to begin from, with named places ("left brow", "corner of the mouth") that strokes can go by; folds that follow the form; skin that lets light through, also in some form in an export; eyes. Study this first, as was done for the crate. No hair.

Change the order if you find a reason, but **prove early**: after step 1 have a fresh agent make the crate again. If that alone brings
most of it, the rest gets smaller.

## 6. How to know that it is done

1. A fresh agent gets **one sentence** ("Make me a sci-fi medical supply crate for my game", "Sculpt me a goblin's head", "Make an old aircraft propeller on its stand") and only what the extension itself gives. It must not see this file or the pictures.
2. The same with the picture given to it as the goal.
3. The same for things that nobody prepared for: a leather satchel, a street lamp, an old man's face, a radio, a dragon's claw. This shows whether the extension got better or only the crate.
4. Lay each result beside the goal's picture, from far and from near. Somebody who did not build it says what is still worse. Go on until the honest answer is "as good, or nearly".
5. The light versions keep to their number of triangles, no part is crumpled, and an export opens in a fresh viewer looking as it did in Model.
6. Nothing that worked before got worse: the starters and the models without the new features give the same meshes.

**Show the user pictures early and often.** They judge by looking, and they saw more in one picture than all tests had told.

## 7. The first pull request, on which this stands

**[FILL IN: number, link, whether it is merged, last commit. Which faults are known and were left.]**

What it brings, in the words of the file format (all of it told in `dash/extensions/model/skills/forge-model/references/format.md`):

| Feature | Where |
|---|---|
| Up to 1,000,000 faces a body | `geo/limits.js`, measured by `dash/web/e2e/million.mjs` |
| Sculpting with one's own pictures: `stamp`, `pattern` with `file`, `displace` with `file` | `geo/brush.js`, `geo/stamp.js`, `geo/picture.js` |
| Strokes that keep the fine detail on top: `keep` | `geo/riding.js`, `geo/large.js` |
| High-poly bodies and their light versions: `high`, `looksOf`, `budget`, the tool `light` | `doc/pair.js`, `ai/light.js`, `geo/ops/light.js` |
| A light mesh along drawn lines: the changes `flow` and `lay`, the tool `flow`, and by hand in the view | `geo/flow.js`, `geo/flow/`, `geo/lay.js`, `view/flowing.js`, `view/laying.js` |
| The whole way of a game asset, as a skill | `skills/game/SKILL.md` |

Read `notes/how-the-extension-hangs-together.md` (the rules that every part was built to; where it names the branch `model-studio`, take yours,
and an extension may have **96** tools now, not 32) and `notes/the-high-poly-step.md` (what was agreed for the first pull request).

## 8. Getting started on a new computer

```bash
git clone https://github.com/Giamme/forge.git && cd forge
git fetch origin temp/model-quality-handoff
git worktree add ../handoff origin/temp/model-quality-handoff     # this folder is then ../handoff/handoff-model-quality
git switch dev && git pull          # when the first pull request is merged; otherwise begin from its branch
git switch -c model-quality
(cd dash/web && npm ci)
```

Tests of Model (never the whole suite: it takes long, and each file by itself is quick):

```bash
cd dash/web && npx vitest run src/extensions/model-mesh src/extensions/model-ai --maxWorkers=2
cd dash && npx --prefix web eslint --max-warnings 0 -c web/eslint.extensions.config.js extensions/model
```

Pictures of what the tools make, in a real browser, without the app (start it in the root of the repository):

```bash
# Chrome, or any Chromium by its path: export CHROME=/path/to/chrome
node <this folder>/tools/shot.mjs <this folder>/scenes/crate-better-instructions.json out.png '{"views":["corner","front"]}'
```

Without a graphics card the browser draws with the processor. That works and is slower, so **do not judge speed there**; `million.mjs`
has its targets from a Mac with a graphics card, and `FORGE_DASH_MILLION_SLACK` loosens them.

## 9. Rules of the house

- Everything that is done to a model is readable text in `scene.json`, played again in its order. The same file gives the same body, always. No chance without a seed.
- No new packages in the extension, no build step, no network. What ships is made here or free to ship, with its licence named (`THIRD_PARTY_NOTICES.md`).
- `skills/forge-model/references/*.md` is generated. After any change of a field, a topic or a skill: `UPDATE_SKILLS=1 npx vitest run src/extensions/model-ai`.
- The description of a tool has 2,048 characters at most. Each is read by every session, so a tool has to earn its place.
- Never a silent failure: when something cannot be done, the answer says what is wrong and what to do instead.
- Conventional commits (`feat(model): …`). A line in `.changelog/unreleased/` for each thing that a user notices; look at those that are there.
- The pull request goes into `dev`. Say in it plainly what was not tried.
- The repository is public: nothing about the user or their other projects goes into it.

## 10. Traps that cost others time

- **`bevel` over a whole body fails as a whole** when one edge is too short, and the body is then shown without it. Order that works: inset, extrude, bevel of the panel, large outer bevels, boolean, then bevel of what is new.
- **Sculpting a body with few large faces** can bend it far away from the stroke. Put `finer` before the sculpt.
- **A missing picture that a stamp needs** gives an empty view without a word; only `check` tells. **[FILL IN: still so?]**
- `look` takes the names of views, or one free angle, not several free angles in one call.
- Pictures from several objects at once hide what is wrong: look at each kind of part from near.
- Too many browsers at a time bring a computer down: with ten helpers at work this Mac ran out of memory. Three at a time went well.
- A test page without a real browser says "cannot be read as a picture" of every baked texture. That is the test, not the bake.

## 11. What is in this folder

| Folder | What it is |
|---|---|
| `references/` | The user's three pictures: the goal |
| `evidence/` | What was reached so far, numbered in the order of the findings |
| `notes/` | The studies, two trials by agents, and the rules that the extension was built to |
| `prototypes/` | Two unfinished patches (picture, surface), the script that wrote the better crate, and the measuring of detail |
| `scenes/` | The crates as models, to open and look at |
| `tools/shot.mjs` | Runs the extension's tools in a real browser and saves the pictures |
