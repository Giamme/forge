'use strict';
// node --test: the pace of what moves on its own on the 3D stage.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { withoutThree } = require('./three-stub.js');

test('lamps that breathe leave the page three quarters of its time', async () => {
  withoutThree();
  const { breather } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'iso.js')).href);
  const timers = [], real = { setTimeout: globalThis.setTimeout, now: performance.now };
  let clock = 0, drawn = 0;
  globalThis.setTimeout = (f, ms = 0) => timers.push({ f, ms });
  performance.now = () => clock;
  try {
    const breathe = breather(() => drawn++);
    const pause = (took) => {
      const began = clock;
      breathe(began, 33);
      breathe(began, 33);                                  // asked twice in a frame, it waits once
      assert.equal(timers.length, 1);
      clock += took;                                       // the frame is drawn
      timers.shift().f();
      assert.equal(timers.length, 1);
      const { f, ms } = timers.shift();
      const before = drawn;
      f();
      assert.equal(drawn, before + 1);
      return ms;
    };
    assert.equal(pause(4), 33);                            // a light scene keeps its 30 frames a second
    assert.equal(pause(200), 600);                         // a heavy one does not take the window with it
    assert.equal(pause(4), 33);
  } finally {
    globalThis.setTimeout = real.setTimeout;
    performance.now = real.now;
  }
});

test('a label is drawn half as fine again as the screen shows it, and never finer than its finest', async () => {
  withoutThree();
  const { sharpnessFor } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'iso.js')).href);
  // canvas pixels per plan unit, for a label whose finest is 4, seen at so many pixels of the screen per unit
  for (const [px, s] of [[10, 4], [1.5, 4], [1.3, 2], [.6, 1], [.3, .5], [.01, .5]]) assert.equal(sharpnessFor(4, px), s, `${px} px`);
  assert.equal(sharpnessFor(.6, .01), .3);                 // a very long one starts coarser
  for (let px = .4; px < 9; px += .1) assert.ok(sharpnessFor(3, px) >= Math.min(3, px * 1.5));
});
