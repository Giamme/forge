# creature (AI agent asked for the goblin's head) — notes as I go
Driver: node <old scratch folder>/check/creature/serve.mjs <ext> 42917 [scene] ; ask: <old scratch folder>/check/creature/ask.sh calls.json
- 20:50 blockout+middle forms went well (scene4.json). Next: remesh 900k, displace with skin.png, stamps, keep, light, flow.
- remesh 98k->900k faces: 33 s (load 123), all quads, closed. Lid rims (boolean) come out saw-toothed (shots/s011), facets of the coarser mesh show at the mouth corners -> added smooth 0.0011.
- stamp small prints (path, radius 2.6mm) on 900k: refused, "a detail of 0.00014 m makes more than 1000000 faces": says larger detail, does not say detail 0 leaves the mesh, nor how long the edges are now (0.36mm).
- stamps (detail 0) and displace file on 900k: 8 s each, good. BUT displace {file skin.png size 0.026 height 0.0009 detail 0} on edges of 0.36 mm gives a woven/blocky pattern along the grid of the mesh (shots/s015); the answer says nothing about the mesh being too coarse for the picture.
- displace file without detail on 900k: "edges of that length make more than 1000000 faces of it: take longer ones" - nobody said a length; it names neither the length nor the field detail (nor that detail 0 leaves the mesh).
- size 0.055 h 0.0012: good reptile skin (s016, s017), still traces of the grid.
- keep 0.012 with four wide grabs on 900k: 13.5 s, detail stays on top (s018, s020). Works very well. memory after GC: 1.4 GB with workers.
- texture (5 layers, size 2048, hollows+edges, look false) on 900k body + eyes took ~2 min of the 300 s it may (load 60); looks superb (s021, s022). Measuring again.
- opening the model anew (scene9, 900k, 15 changes + 2 textures): first look took 192 s (load 100-170); look may take 120 s in the app (manifest has no timeout for look, default 2 min) -> would time out. processor time: see below.
80106 0:03.64 145632 other
80133 0:00.30 76864 gpu
80134 0:00.17 50272 other
80135 0:00.04 34592 other
80141 0:00.14 80464 renderer
80143 3:12.77 179104 renderer
80147 0:00.05 49024 renderer
- sculpt with form smile (3 grabs, keep 0.012) on the textured 900k body: 147 s wall AND ~2.4 min processor time of the page; before the textures the same kind of stroke took 13 s. Its picture shows nothing: "At rest there is none of it, so the picture shows it not".
- BREAKS: sculpt form "smile" answers "give it a value under forms"; change {name Skin, forms:{smile:{value:1}}} writes forms {"smile":{"value":1,"modifiers":[]}}: the strokes of the smile are gone, no word of it (change says "What you do not say stays"). Look after it 139 s (look may take 120 s).
- light {group, triangles 5000, size 2048, flow lines+dense}: 33 s, excellent. But 5052 triangles though it says "at most" and budget is 5000.
- look flat:true map [normal,colour] of the baked light body: "Goblin has no texture of its own: nothing on it has layers" though three baked pictures lie on it. The baked normal map cannot be seen flat.
- light with flow says nothing of how the lines came out, share of quads, distance to sculpt; then flow {object: Goblin} says only "Nothing changed: it was so already." So no report without changing something.
- BAKE of warts: the wart at [-0.048,0.157,0.08] (r 5 mm, 3.4 mm high) comes out as a mosaic of flat patches in normal, colour (shots/s011, s012), looks like a hole with facets. No word in the answer. Default reach too short? Testing reach 0.006.
- EYES in a group with the skin (as the toad recipe does): light mesh has skin colour with ragged edge on the eyeball and black gaps (s014, s015). Skill does not say to keep eyes out for a face that is to move.
- CONFIRMED: bake {object Goblin, reach 0.006} repairs warts, chin wart and eye rims (s016, s017). Cause: brush.js onto(): reach left out = 1.3 x the furthest of ~600 sampled spots, so a wart (0.1 % of the skin) is not seen; missed below 2 % is never told -> silent. 
- occlusion map has a hard step where two pieces of the uv meet (s012/s016 middle).
- round on an eye with a real opening (hole/socket): "no ring of 0.021 m lies about ...: the surface ends before, or folds there; ... or draw the ring as a closed path" good message; but the flow guide says round for each eye.
- light {Skin, 4600, flow: lid rim closed path (from probe as edges), outer closed path, 2 lip paths, neck ring, dense x2 r .055}: fails after 240 s "what is done to it takes too long: have it work on fewer faces" (c25.json). The group with round+paths took 33 s in all. Finding which line.
- without the outer ring: also 240 s, then the same error. Narrowing on the 98k body (scene4) with a second driver.
- NARROWED (98k body scene4, flow faces 2300 mirror x): rim 10.7 s, neck 2.1 s, lip2 2.3 s, lip1 alone 34.7 s, lip1 + dense [{at [0,0.155,0.08], radius .055, times 2}] never ends (240 s, twice also on the 900k one). Message "have it work on fewer faces" is no help. flow with lines [] is refused.
- a change that ran out of time is remembered: the same flow call again fails after 7 ms with the same "takes too long", nothing is tried again (page must be opened anew).
- in Node the same flow (Skin 98k faces, lip1 + dense x2) takes 2.2 s (flowtime.mjs), in the page 240 s and never ends. Looking for the difference (denseIn takes the triangle mesh).
- STUCK CASE reproduced in a fresh page: node creature/stuck.mjs <ext> 0 scene4.json f-lip1dense.json 45 -> worker sits in geo/flow/grid.js hold/inTurn (lines 97-127) for good; in Node (flowtime2.mjs, same packed body) the same call ends in 2 s.
- CAUSE of the hang: geo/flow/whole.js inTurn: while(left.size) picks k by "much < least"; with z NaN nothing is less, k = -1, left never gets smaller -> endless loop (seen in the paused worker: many=1, left=Set(1)). Where the NaN comes from: looking.
- !!! CAUSE FOUND, smallest case: a ball {sphere r .1, remesh edge .004}; flow {object:"Skin", name:"T", faces:2300, mirror:"x", dense:[{at:[0,0.155,0.08],radius:.055,times:2}]} never ends (240 s, then "takes too long"). times 2.01: 1.4 s. times left out: never ends too. 2 is the default: doc/fields.js drops it (a value as when left out is not written) and geo/ops/flow.js does not put it back -> fine.js Math.max(said, undefined)=NaN -> whole.js inTurn endless. The tool description itself gives "times": 2 as its example. Reproduce: node creature/stuck.mjs <ext> 0 ball.json d-t2.json 15 inTurn
- light {object: "Skin"} where Skin lies in a group that is hidden+high (from an earlier light on the group, light version removed since): the new light body is put INTO that group: unseen, high. Answer = success, all three pictures EMPTY (s018), check "it is fine", export for godot: "it has nothing for a game yet, as Goblin high is high-poly: light makes the version for it". (scene16.json)
- After reparent + own light eyes: very good, usable (s020-s022). check found "runs through itself at [0.01,0.176,0.096]" = my outer lid ring ran on to the nose; light itself did not say so (body was hidden).
- RESULT: smile clip, light mesh 4680 tris + eyes 448, bake, export for Godot: very good looking (s025), glb has morph "smile", tangents, clip, orm. 
- export for godot writes the baked 2048 pictures as 1024 x 1024 (out/*.png), also in the .glb; the answer names KB, not the size. "size ... as the paint of each body says, or 1024".
- budget 4600, has 4680 / budget 5000, has 5052: check silent (guide: "the check says when it has more").
- One more stroke (keep, chin) on the sculpt after the light version is there: the sculpt is hidden, so the stroke's picture shows the LIGHT body, whose mesh was made anew at once (4680 -> 4548 tris) under the old pictures: shreds of wrong skin all over (s027). Until bake (142 s) nothing can be judged; the sculpt itself is never shown.
- After that bake a bright sliver stands beside the inner corner of the eye (s028 right, dot 845,182) - face standing out? checking.
- memory after the session: measureUserAgentSpecificMemory 4436 MB (window 1053, workers 270+2217+774+114).
- FOLDS: flow with a line round the eye makes faces that are folded over (158-177 degrees between neighbours) beside the inner corner; no word from flow, light or check. In the final goblin at [0.0136,0.178,0.0864] (s029, s030); in Node on the 98k body at 1500, 3000, 4000 faces (flowtime3.mjs), none without lines.
- (fold: with 3000 faces on scene4 the check does say "runs through itself at [0.013,0.176,0.087]"; for the final goblin, folded by 162 degrees, it said nothing. shot.mjs scene4.json x.png f-fold.json)
- forms {smile:{value:1}} losing the strokes: the same in before/ (dev), so it was there before. shot.mjs ball.json x.png forms.json
- texture costs on a 900k ball, size 2048 (load 20-57): first layer 27 s (laying flat), edges 4.7 s, hollows 29 s (100k ball: 6.0, 1.2, 2.6). Every stroke on a textured sculpt pays it anew.
- first look (clay!) after opening scene9 (900k, painted): 174 s at load 35-62.
- scene8 (same without textures), first clay look: 46 s at load 36-87. So 128 s of the 174 are the paint, which a clay picture does not show.
- small cases made and seen: r-wart.json on ball.json (rw-2 default reach = scrambled, rw-3 reach .008 = right; also flat:true refused; stroke on hidden sculpt shows Low), r-group.json on group.json (rg-1 empty pictures).
- 994,030 faces (ball): made+looked 14.7 s, stamp without detail refused, pattern+keep grab 6.2 s, fine. pattern file size 0.006 on 0.45 mm edges: no word that the mesh is too coarse for the picture (million-2).
- bake's reach code (brush.js onto) is the same in before/.
- displace file: the length "as short as the picture needs" is capped by the area without a word (deform.js pictured: max(leastFor, leastOn)): weave on 900k ball with and without detail 0 (weave-1.png, r-weave.json on t900.json).
- My first four guide calls went by mistake to port 47811, which was the desk of "prop" (only reads of the guide; nothing changed there).
- DONE; driver stopped, large files removed. Kept: scene4..20.json, r-*.json, f-*.json, d-*.json, stuck.mjs, serve.mjs, shots.
