# picture: notes as I go
- 21:1x begun. Copy of the extension: goal/picture/dash/extensions/model (from check/). Pictures in goal/picture/out.
- PREMISE IS PARTLY WRONG: view/painter.js already averages many renderings (settle: 96 in the page, shoot: 32 for `look` with 1-4 pictures, 16 above), each with
  another lamp of the sky (importance sampled, 256 lamps, view/skies.js lampsOf), own shadow map, jittered camera. So diffuse occlusion + AA are there. Missing: dark sky,
  shadows for what shines (env specular has none), floor with reflection, contrast, depth of field.
- my page that stays open: node desk.mjs 47951 (old = check, new = copy), ./ask.sh call '{"which":"old","tool":"look","input":{"model":"crate"},"out":"name"}'
- TRAP: when a picture that a stroke stamps is missing the body is not made; look answers with an EMPTY sheet and says nothing (only check tells).
- before: look at 2 x 640x560, 32 samples each = 168 ms in all on this M1 Max under load 180 (balls, 19k tris). So hundreds of samples are cheap here.
- before is flat because: sky 'studio' is 0.36-0.42 even all round (view/skies.js); env specular has no shadow (gloss() = 0 for lamps); Khronos neutral curve squares darks (6.25x^2 below 0.08): black rubber
  is a hole; ROOMS.light in ai/look.js puts it on #dfe2dd; aoMap (baked) does nothing once settled because it only acts on indirect light and skyShare is 0 then.
- PLAN: sky 'dark'; lamps give specular with shadow by roughness; floor 'concrete' + mirror pass per sample with a random shear (glossy, exact); film curve; vignette; lens jitter = focus depth.
