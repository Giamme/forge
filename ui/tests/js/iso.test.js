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
