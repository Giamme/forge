# agent: notes
(started)
harness: agent-lab.mjs (tools in headless Chrome, memory project). Scripts agent-a.mjs ...
1. BREAKS ungroup of a sculpt group (Case high) with light version: light has no form any more ("there is no object called Case high"), parts lose high+hidden, export then has the sculpt's parts and NOT the light one, says nothing. (agent-a.mjs) edit.js ungroup -> remove without leftWithout/frozenIn; high not handed to children
2. BREAKS copy a light body, light on the copy with fewer triangles: both share material "Rock baked"; original now wears the pictures of the copy (rock-2-*.png, other uv); check silent (agent-b.mjs, agent-copy.png)
3. copy light to_model without its sculpt: no form there ("no object called Rock high") - remove freezes it, copy does not
4. light on a part of a group with high:true: the light body is put INTO that group, counts high; export "nothing for a game", though light says it is the light version
5. BREAKS high child in a join: export hides it, so the join is written without it (Cup = only the box that cuts), 2 KB
6. two names with one slug ("Rock 1","Rock-1") overwrite one another's textures (dressedIn has no taken check) - look if before had it
5b. proven: joined.glb without high has Cup = 12 triangles, only the cutter (agent-c.mjs)
7. sculpt is a file (art/rock.glb) that another program writes anew: (a) in the running session the light body keeps the OLD form (sculpt itself is new); (b) after a restart it has the new form with the old pictures; check says nothing either way (pair.js told goes by the path). agent-d.mjs
   (7a root was there before: builder.forget drops only what is read from files, not what is made of it; agent-e.mjs before+check)
   6: slug clash was there before in bake (textures.js dressedIn), light makes it common
8. .png with palette index beyond its table (colour 3, PLTE 2 entries, pixel 7) -> NaN heights -> NaN points: pattern/displace write a body with "holds NaN", check silent (agent-g.mjs). picture.js greysOf table[...] undefined
9. stamp of a one-coloured picture on fine mesh: "the mesh is too coarse for a radius of 0.15 m: not one point of it lies under the brush, as its edges are 0.00745 m long. remesh makes it finer" - untrue, real reason: picture has nothing in it. displace with white.png: 4x faces, no form, no word.
OK: 60000 wide, cut, empty, magic only, text, ../, absolute, http: refused with plain words, nothing changed
10. small: zip bomb png (64x64, 680 KB file, 700 MB unpacked) is unpacked whole: heap 946 MB (agent-h.mjs); was so before in plainPng
11. small: frozen .glb with extras.quads [5] or [null]: every tool on that model fails with ".for is not iterable" (check, measure), no file named (agent-i.mjs). tags [5] the same (older). all other lies of counts taken well
12. picture pressed into the sculpt replaced at the same path: light body gets new form (0.978->1.004 m), check says nothing (agent-j.mjs) -> same root as 7: signs go by path
13. small: model renamed when the sculpt is frozen (its path changes) -> check falsely says "Rock high is not as it was when baked"
14. small: looksOf itself: check "Me is the light version of Me ... bake"; bake: "leave out from" though none was said; light "name that one"
OK: light of a light refused in words; with high:true a chain works; wrong fields in scene.json left out and told
2b. BREAKS same root: a pair (sculpt+light) is copied, copy's sculpt changed as check asks, bake on the copy -> material "Rock baked" now names rock-2-bumps.png, the original wears the copy's bumps, check silent (agent-k.mjs, agent-pair.png)
15. light's "It lies N mm from the sculpt" is too large for a body with mirror/repeat: 13.1/62.7 mm said, 4.5/21.4 for the same body without (scale taken from the box round all copies, ai/light.js:48)
16. small: sculpt in a hidden group: light body is put there too, shows nowhere, export leaves it out, light says nothing of it
OK: scaled+turned group, reach, rename group, ungroup of a plain group, separate of mirrored light and high, names with quotes/slashes, export for unity, undo of light/freeze/export takes files along
17. HINDERS light with flow: places are taken as the body's own, not of the scene as in the tool flow and all others; the example in skill game and in the description of light ("round": [0.03, 1.6, 0.1]) fails on a head at y 1.6: "1.48 m off the surface"; no field places, message does not say it (agent-m.mjs)
18. small: light how even 300 -> 336 triangles though "at most"; then check: "more than its budget"
19. small: export for + objects ["Head"]: the .glb has all bodies (Crate too) though "these bodies alone" (look if older)
OK: light + for is one undo; best/soft/fewer keep "at most" down to 20
4b. light of a group and then of its part "Shell": Shell light lies in Case high, Shell is hidden -> Case (light of the group) is now made of Shell light, not of the sculpt (agent-n.mjs [6])
5c. group join union of two high bodies: Joined counts for the game, its parts are left out: export "nothing for a game" / nothing of it
20. hinders: reparent the light body into its own sculpt group: accepted, body gone, "Case: Maximum call stack size exceeded" (agent-n [10])
21. small: light takes name as it comes ("My  rock", " Boulder ", "constructor"): answer names it so, file is read as "My rock"/"constructor 1", next call with the answered name fails
OK: freezing sculpt and light keeps high, looksOf, budget, baked, and no false stale; bake after that works; light then says in words why not
OK: undo of a second light brings the old pictures back byte for byte; all 20 guide topics answer without undefined; both recipes of skill game run and give the numbers it says, check fine
22. HINDERS main loop: after light the sculpt is hidden. Work on it (skill: "Changed the sculpt?"): sculpt and mesh answer with pictures of the LIGHT body (old bumps) captioned "all of it"/"nearer, where the strokes were"; paint, look only, look choose give an empty picture; texture says "Nothing is made of it yet: objects puts it on some" though objects was said, and shows a sample ball. No word that it is hidden. (agent-p.mjs, agent-sheet2.png)
23. small: bake for on a high body, and gameSay in bake/light: "high true takes it along" - bake and light have no field high (manifest), the app refuses it
24. BREAKS light, rename the light body (Rock->Boulder), make a second sculpt "Rock high", light: it takes material "Rock baked" and textures/rock-*.png: Boulder turns red with the other's bumps; check silent (agent-q.mjs, agent-sheet3.png). same root as 2, 6: neither material nor file names are looked at whether taken
25. small: stamp picture gone + restart: export says "nothing for a game yet ... light makes the version", though the light body is there and the picture is what is missing
OK: clips: rotation and form go along, glb has only the light node with rotation+weights; remove sculpt with forms -> light frozen with form
26. small: skill game "A crate is a box with a bevel: 44 triangles": the field bevel gives 972, only the change bevel (mesh) gives 44 (agent-s.mjs)
27. small: skill table + light's answer name `loose`, light has no such field (only mesh change on modifier 1)
28. old recipe Beast (skill form of before) gives another mesh now: 22094 -> 22208 faces; all other old recipes and starters the same (agent-s-before.txt / agent-s-check.txt) - narrowing
slug clash (6) and .glb with all bodies (19) were there before.
28 narrowed: draw with a list radius and mesh made finer under it (detail): 10408 -> 10428 faces; crease, snake follow. Same without detail. (agent-t.mjs) brush.js, maybe meant (7c4ac95cc)
DONE with trying; report follows.
