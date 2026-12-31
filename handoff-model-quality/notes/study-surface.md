# surface: notes as I go (begun 21:08)
- prototype: goal/surface/dash/extensions/model (copy of check; look tiles made larger: 1536 for one, 768 for two), shot.sh runs it. Today's crate high in a dark studio: shots/today-1..3.png (scene high-today.json)
- M1 crate shell at 2048: front 1 m = ~770 px -> 7.7 px/cm (1.3 mm a pixel). The goal's picture itself has 6.6 px/cm on the front. So from the goal's distance pixels suffice; softness there comes from the masks + no fine detail. From near (0.5 m wide = 30 px/cm on screen) each texel is 4 screen px: blur by pixels.
- M2 layout wastes: pieces that are frames (walls of the groove, 1 x .64 m rings 8 mm wide) keep their whole inside empty: ~25 % of the square (today-3.png, lower left)
- MEASURE (meas.py: luminance bands/mean at the goal's scale; bands of ~1, 2, 4 mm …): finest band goal .091 panel, .057 plain paint, .082 guard; today .046, .022, .041 (half and less). Coarse bands equal. Highlights p99 on guard .91 vs .57.
- best.py/best-2048.json = today's layers used by somebody who knows (formula masks with hard ends, grain, stains): shots/best-1..3.png: finest band .054/.036/.078. Chips crisp. So: hard thresholds (smooth(t, t+.03)) + grain + edge brightness are POSSIBLE today; default masks (edges .25-.6, soft) are what blurs. Texture of 2048 with 13 layers, 4 formulas with 11 octaves: ~28 s at load 190.
- formula `edge` has a fixed width of 1/50 of the body, formulas cannot take a width
- hollows/light masks see only the body itself: no grime around latches/guards that are other objects
- PLAN prototype: mask {by:"layer"} (anchor: another layer's cover as a distance field: lips, halos, runs down), dents mask, neighbours in hollows, dings layer, better scratches, label maker with flat letters, packing into frames
