/* sprites.js — loads Yusi's SVG poses and bakes each frame into an offscreen
   canvas once, so the render loop only ever does a cheap canvas-to-canvas blit. */
(function (global) {
  'use strict';

  // Frame counts read off the asset folders.
  var CHRISTMAS_FRAMES = {
    blep: 2, blink: 1, click: 1, curious: 6, dance: 2, deadpan: 4, deer: 2,
    drag: 1, gift: 2, grin: 1, idle: 1, lie: 2, love: 2, sing: 2, sit: 2,
    sleep: 1, snow: 2, stretch: 2, sulk: 1, surprised: 1, treat: 1, wake: 2,
    walk: 2, wave: 2, wink: 1
  };

  // The everyday set has no christmas-only poses (snow / deer / gift / treat).
  var PLAIN_FRAMES = {
    blep: 2, blink: 1, click: 1, curious: 6, dance: 2, deadpan: 4,
    drag: 1, grin: 1, idle: 1, lie: 2, love: 2, sing: 2, sit: 2,
    sleep: 1, stretch: 2, sulk: 1, surprised: 1, wake: 2,
    walk: 2, wave: 2, wink: 1
  };

  // What the everyday set uses when a christmas-only pose is requested.
  var PLAIN_SUBSTITUTE = {
    snow: 'surprised',
    deer: 'dance',
    gift: 'love',
    treat: 'grin'
  };

  var SETS = {
    christmas: { dir: 'assets/christmas', frames: CHRISTMAS_FRAMES },
    plain: { dir: 'assets/plain', frames: PLAIN_FRAMES }
  };

  // Source art is 200x200; bake at 384 so it stays crisp on hi-dpi screens.
  var BAKE_PX = 384;

  var baked = { christmas: {}, plain: {} };
  var failures = [];

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function bake(img) {
    var c = document.createElement('canvas');
    c.width = BAKE_PX;
    c.height = BAKE_PX;
    var g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, BAKE_PX, BAKE_PX);
    return c;
  }

  function loadOne(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        // Safari needs a tick before an SVG <img> reports usable dimensions.
        try { resolve(bake(img)); }
        catch (e) { failures.push(src); resolve(null); }
      };
      img.onerror = function () { failures.push(src); resolve(null); };
      img.src = src;
    });
  }

  function loadAll() {
    var jobs = [];
    Object.keys(SETS).forEach(function (setName) {
      var set = SETS[setName];
      Object.keys(set.frames).forEach(function (state) {
        var count = set.frames[state];
        baked[setName][state] = new Array(count);
        for (var i = 0; i < count; i++) {
          (function (idx) {
            jobs.push(
              loadOne(set.dir + '/' + state + '/' + pad(idx + 1) + '.svg')
                .then(function (canvas) { baked[setName][state][idx] = canvas; })
            );
          })(i);
        }
      });
    });
    return Promise.all(jobs).then(function () {
      return { failures: failures.slice() };
    });
  }

  /* Resolve a (set, state) pair to a real state that exists in that set. */
  function resolveState(setName, state) {
    var frames = SETS[setName].frames;
    if (frames[state]) return state;
    var sub = PLAIN_SUBSTITUTE[state];
    if (sub && frames[sub]) return sub;
    return 'idle';
  }

  function frameCount(setName, state) {
    return SETS[setName].frames[resolveState(setName, state)] || 1;
  }

  function getFrame(setName, state, index) {
    var real = resolveState(setName, state);
    var list = baked[setName][real];
    if (!list || !list.length) return null;
    return list[((index % list.length) + list.length) % list.length] || null;
  }

  global.Sprites = {
    SETS: SETS,
    BAKE_PX: BAKE_PX,
    loadAll: loadAll,
    getFrame: getFrame,
    frameCount: frameCount,
    resolveState: resolveState
  };
})(window);
