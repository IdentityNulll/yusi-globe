/* main.js — canvas setup, the render loop, input and the controls. */
(function () {
  'use strict';

  var canvas = document.getElementById('scene');
  var ctx = canvas.getContext('2d', { alpha: true });
  var globeEl = document.getElementById('globe');
  var stageEl = document.getElementById('stage');
  var hintEl = document.getElementById('hint');
  var motionNote = document.getElementById('motion-note');

  var cam = new Camera();
  var field = new SnowField(cam);
  var yusi = null;
  var spriteSet = 'christmas';
  var ready = false;

  var size = 0, dpr = 1;
  var PITCH_DEG = 13;        // camera tilt: we look slightly down into the globe
  var EYE_RADII = 3.0;       // eye distance in sphere radii
  var shakeEnergy = 0;
  var scripted = 0;          // seconds left of a button-triggered shake
  var shakePhase = 0;
  var lastTx = 0, lastTy = 0;
  var wob = { x: 0, y: 0, vx: 0, vy: 0 };
  var running = true;
  var lastT = 0;
  var rafId = 0;        // only ever one scheduled frame

  /* ---------------- sizing ---------------- */

  function resize() {
    var rect = globeEl.getBoundingClientRect();
    var css = Math.max(120, Math.round(rect.width));
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (css === size && canvas.width === Math.round(css * dpr)) return;
    size = css;
    canvas.width = Math.round(css * dpr);
    canvas.height = Math.round(css * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cam.configure(size / 2, size / 2, size / 2 - 1, PITCH_DEG, EYE_RADII);
    field.layout();
    if (yusi) yusi.wx = Math.max(-field.R * 0.55, Math.min(field.R * 0.55, yusi.wx));
  }

  if (window.ResizeObserver) new ResizeObserver(resize).observe(globeEl);
  window.addEventListener('resize', resize);

  /* ---------------- sky ---------------- */

  var skyCache = null, skyCacheSize = -1;

  function drawSky() {
    if (skyCacheSize !== size) {
      skyCache = document.createElement('canvas');
      skyCache.width = Math.round(size * dpr);
      skyCache.height = Math.round(size * dpr);
      var g = skyCache.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      var grad = g.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#060d22');
      grad.addColorStop(0.42, '#11224a');
      grad.addColorStop(0.78, '#1d3666');
      grad.addColorStop(1, '#2b4b82');
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);

      // a cold moon glow behind the snowfall
      var moon = g.createRadialGradient(size * 0.68, size * 0.22, 0,
                                        size * 0.68, size * 0.22, size * 0.5);
      moon.addColorStop(0, 'rgba(198, 222, 255, 0.34)');
      moon.addColorStop(0.3, 'rgba(150, 185, 245, 0.12)');
      moon.addColorStop(1, 'rgba(150, 185, 245, 0)');
      g.fillStyle = moon;
      g.fillRect(0, 0, size, size);

      // a few far stars
      g.fillStyle = 'rgba(226, 238, 255, 0.55)';
      for (var i = 0; i < 26; i++) {
        var a = (i * 2.399);
        var r = size * 0.47 * Math.sqrt((i % 11) / 11) * 0.8;
        var x = size / 2 + Math.cos(a) * r;
        var y = size / 2 + Math.sin(a) * r * 0.75 - size * 0.12;
        g.globalAlpha = 0.25 + ((i * 37) % 60) / 140;
        g.beginPath();
        g.arc(x, y, 0.7 + ((i * 13) % 5) / 6, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      skyCacheSize = size;
    }
    ctx.drawImage(skyCache, 0, 0, size, size);
  }

  /* ---------------- render ---------------- */

  function render() {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cam.cx, cam.cy, cam.screenR, 0, Math.PI * 2);
    ctx.clip();

    drawSky();

    field.bucket();
    var split = field.slabIndexFor(yusi ? yusi.wz : 0);

    field.drawSurface(ctx);
    if (yusi) yusi.drawPrints(ctx);
    field.drawSlabs(ctx, 0, split);        // snow behind the cat
    if (yusi) yusi.draw(ctx, spriteSet);
    field.drawSlabs(ctx, split, SnowConfig.SLABS);   // snow in front of her

    drawInterior();
    ctx.restore();
  }

  /* Shading that belongs to the inside of the glass: the far wall falling
     into shadow, and the ambient occlusion where the sphere curves away. */
  var interiorCache = null, interiorSize = -1;

  function drawInterior() {
    if (interiorSize !== size) {
      interiorCache = document.createElement('canvas');
      interiorCache.width = Math.round(size * dpr);
      interiorCache.height = Math.round(size * dpr);
      var g = interiorCache.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      var S = cam.screenR;

      // ambient occlusion ring: the interior darkens toward the silhouette
      var ao = g.createRadialGradient(cam.cx, cam.cy, S * 0.52, cam.cx, cam.cy, S);
      ao.addColorStop(0, 'rgba(4, 10, 26, 0)');
      ao.addColorStop(0.72, 'rgba(4, 10, 26, 0.22)');
      ao.addColorStop(1, 'rgba(3, 7, 20, 0.74)');
      g.fillStyle = ao;
      g.fillRect(0, 0, size, size);

      // light falls from the upper left, so the lower right sits deeper
      var dir = g.createLinearGradient(cam.cx - S * 0.6, cam.cy - S * 0.6,
                                       cam.cx + S * 0.8, cam.cy + S * 0.8);
      dir.addColorStop(0, 'rgba(160, 200, 255, 0.10)');
      dir.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
      dir.addColorStop(1, 'rgba(2, 6, 18, 0.42)');
      g.fillStyle = dir;
      g.fillRect(0, 0, size, size);

      interiorSize = size;
    }
    ctx.drawImage(interiorCache, 0, 0, size, size);
  }

  /* ---------------- wobble spring ---------------- */

  function updateWobble(step) {
    var K = 210, D = 7.5;      // under-damped on purpose: it should ring
    wob.vx += (-K * wob.x - D * wob.vx) * step;
    wob.vy += (-K * wob.y - D * wob.vy) * step;
    wob.x += wob.vx * step;
    wob.y += wob.vy * step;
    var lim = 26;
    wob.x = Math.max(-lim, Math.min(lim, wob.x));
    wob.y = Math.max(-lim * 0.65, Math.min(lim * 0.65, wob.y));
    /* Whole-pixel translation only. A CSS rotate() (or a fractional offset)
       makes the compositor resample the rasterised layer, which visibly
       softens the canvas and the text while the globe is moving. */
    var tx = Math.round(wob.x);
    var ty = Math.round(wob.y);
    if (tx !== lastTx || ty !== lastTy) {
      lastTx = tx; lastTy = ty;
      stageEl.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
    }
  }

  function impulse(ix, iy) {
    wob.vx += Math.max(-900, Math.min(900, ix));
    wob.vy += Math.max(-700, Math.min(700, iy));
  }

  /* ---------------- loop ---------------- */

  function startLoop() {
    if (rafId || !running) return;
    lastT = 0;
    rafId = requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function frame(t) {
    rafId = 0;
    if (!running) return;
    if (!lastT) lastT = t;
    var step = Math.min((t - lastT) / 1000, 1 / 20);
    lastT = t;

    if (scripted > 0) {
      scripted -= step;
      shakeEnergy = Math.min(1, shakeEnergy + step * 7);
      // drive the spring near its own frequency so the wobble builds up
      shakePhase += step * 16.5;
      impulse(Math.cos(shakePhase) * 3200 * step,
              Math.cos(shakePhase * 2.1 + 1) * 1500 * step);
    }

    shakeEnergy *= Math.pow(0.30, step);
    if (shakeEnergy < 0.0015) shakeEnergy = 0;

    updateWobble(step);
    field.update(step, shakeEnergy, wob.vx * 0.02);
    if (yusi) yusi.update(step, shakeEnergy);
    render();

    rafId = requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      running = false;
      stopLoop();
    } else if (ready) {
      running = true;
      startLoop();
    }
  });

  /* ---------------- pointer shake ---------------- */

  var drag = null;

  function localPoint(e) {
    var rect = canvas.getBoundingClientRect();
    var k = rect.width ? size / rect.width : 1;
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
  }

  globeEl.addEventListener('pointerdown', function (e) {
    globeEl.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    fadeHint();
  });

  globeEl.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    var dist = Math.hypot(dx, dy);
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += dist;
    if (dist <= 0) return;

    shakeEnergy = Math.min(1, shakeEnergy + dist / 230);
    impulse(dx * 14, dy * 9);
    e.preventDefault();
  });

  function endDrag(e) {
    if (!drag) return;
    if (drag.moved < 8 && yusi) {
      var p = localPoint(e);
      if (yusi.hit(p.x, p.y)) yusi.onClick();
    }
    drag = null;
  }
  globeEl.addEventListener('pointerup', endDrag);
  globeEl.addEventListener('pointercancel', function () { drag = null; });

  /* ---------------- device motion ---------------- */

  var motionOn = false;
  var lastAccel = null;

  /* Some desktop browsers expose DeviceMotionEvent (and even
     requestPermission) on machines with no accelerometer, so gate the whole
     motion path on the device actually being a touch device. */
  function motionCapable() {
    if (!window.DeviceMotionEvent) return false;
    if (navigator.maxTouchPoints > 0) return true;
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }

  function onMotion(e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x === null) return;
    if (lastAccel) {
      var d = Math.abs(a.x - lastAccel.x) + Math.abs(a.y - lastAccel.y) + Math.abs(a.z - lastAccel.z);
      if (d > 3.5) {
        shakeEnergy = Math.min(1, shakeEnergy + (d - 3.5) / 40);
        impulse((a.x - lastAccel.x) * 60, (a.y - lastAccel.y) * 40);
        fadeHint();
      }
    }
    lastAccel = { x: a.x, y: a.y, z: a.z };
  }

  function enableMotion() {
    if (motionOn) return Promise.resolve(true);
    if (!motionCapable()) return Promise.resolve(false);
    var DME = window.DeviceMotionEvent;
    if (typeof DME.requestPermission === 'function') {
      return DME.requestPermission().then(function (state) {
        if (state === 'granted') {
          window.addEventListener('devicemotion', onMotion);
          motionOn = true;
          motionNote.hidden = true;
          return true;
        }
        return false;
      }).catch(function () { return false; });
    }
    window.addEventListener('devicemotion', onMotion);
    motionOn = true;
    return Promise.resolve(true);
  }

  /* iOS only hands out motion from inside a user gesture, so ask on first tap. */
  function firstTap() {
    document.removeEventListener('pointerdown', firstTap);
    enableMotion();
  }
  if (motionCapable()) document.addEventListener('pointerdown', firstTap);

  if (motionCapable() && typeof window.DeviceMotionEvent.requestPermission === 'function') {
    motionNote.hidden = false;
    hintEl.textContent = 'Shake your phone, or drag the globe';
    document.getElementById('btn-motion').addEventListener('click', function () {
      enableMotion().then(function (ok) {
        if (!ok) document.getElementById('btn-motion').textContent = 'Motion access was declined';
      });
    });
  }

  /* ---------------- controls ---------------- */

  function fadeHint() {
    if (hintEl && hintEl.style.opacity !== '0') hintEl.style.opacity = '0';
  }

  document.getElementById('btn-shake').addEventListener('click', function () {
    scripted = 0.9;
    shakePhase = Math.random() * Math.PI * 2;
    impulse((Math.random() < 0.5 ? -1 : 1) * 520, -200);
    fadeHint();
  });

  document.getElementById('btn-reset').addEventListener('click', function () {
    field.reset();
    if (yusi) yusi.prints.length = 0;
  });

  var slider = document.getElementById('intensity');
  var sliderValue = document.getElementById('intensity-value');
  slider.addEventListener('input', function () {
    var n = parseInt(slider.value, 10);
    sliderValue.textContent = n;
    field.setActive(n);
  });

  var setBtn = document.getElementById('btn-set');
  var setLabel = document.getElementById('set-label');
  setBtn.addEventListener('click', function () {
    spriteSet = spriteSet === 'christmas' ? 'plain' : 'christmas';
    setLabel.textContent = spriteSet === 'christmas' ? 'Christmas' : 'Everyday';
    setBtn.setAttribute('aria-pressed', spriteSet === 'christmas' ? 'true' : 'false');
  });

  /* ---------------- boot ---------------- */

  resize();
  field.setActive(parseInt(slider.value, 10));
  render();

  Sprites.loadAll().then(function (res) {
    if (res.failures.length) {
      console.warn('Yusi: ' + res.failures.length + ' sprite frame(s) failed to load',
                   res.failures.slice(0, 5));
    }
    yusi = new Yusi(field);
    yusi.wx = 0;
    ready = true;
    running = !document.hidden;
    startLoop();
  });
})();
