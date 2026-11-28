/* snow.js — volumetric snowfall inside the sphere, the accumulation
   heightmap, and the 3D snow bed.

   Flakes live in world space (x, y, z) inside the sphere and are projected
   through the camera, so they shrink and dim as they go back, swell and
   brighten as they come forward, and pass behind and in front of Yusi.
   Accumulation is still a 1D heightmap across x; the bed is that ridge
   swept through z and clipped to the sphere. */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var COLUMNS = 160;

  /* Three parallax depth layers, each biased to its own slice of the sphere:
     nearer flakes are larger, faster and more opaque. */
  var LAYERS = [
    { zLo: -1.00, zHi: -0.28, fall: 0.46, rMin: 0.95, rMax: 1.75, alpha: 0.48, share: 0.42 },
    { zLo: -0.38, zHi:  0.38, fall: 0.72, rMin: 1.70, rMax: 2.80, alpha: 0.74, share: 0.34 },
    { zLo:  0.28, zHi:  1.00, fall: 1.00, rMin: 2.60, rMax: 4.30, alpha: 1.00, share: 0.24 }
  ];

  var FLOOR = 0.60;           // floor plane, as a fraction of R below centre
  var FALL_SPEED = 76;        // px/s at the reference radius, layer fall 1
  var DEPOSIT_SCALE = 0.95;   // depth units added per unit of flake radius
  var REF_R = 206;            // radius the tuning above was picked at
  var DIFFUSE_K = 0.07;       // how fast slopes relax, per 60fps frame
  var MAX_FLAKES = 460;
  var SLABS = 14;             // depth slabs used to batch the flake draws
  var MAX_DEPTH_FRAC = 0.38;  // hard cap, so the globe can never fill up

  function rand(a, b) { return a + Math.random() * (b - a); }

  function SnowField(cam) {
    this.cam = cam;
    this.R = 1;
    this.scale = 1;
    this.n = COLUMNS;

    this.height = new Float32Array(COLUMNS);    // snow depth above the floor
    this.base = new Float32Array(COLUMNS);      // floor world-y per column
    this.maxDepth = new Float32Array(COLUMNS);
    this.colX = new Float32Array(COLUMNS);      // world x per column
    this.flux = new Float32Array(COLUMNS);
    this.colW = 1;

    // reusable projected-rim buffers, so rendering allocates nothing
    this.farRim = new Float32Array(COLUMNS * 2);
    this.nearRim = new Float32Array(COLUMNS * 2);
    this.midRim = new Float32Array(COLUMNS * 2);

    this.flakes = [];
    this.active = 250;
    this.slabs = [];
    for (var s = 0; s < SLABS; s++) this.slabs.push([]);

    this.wind = 0;
    this.windTarget = 0;
    this.windTimer = 0;
    this.turbulence = 0;

    for (var i = 0; i < MAX_FLAKES; i++) this.flakes.push(this.makeFlake(true));
  }

  SnowField.prototype.makeFlake = function (initial) {
    var roll = Math.random(), acc = 0, li = 0;
    for (var i = 0; i < LAYERS.length; i++) {
      acc += LAYERS[i].share;
      li = i;
      if (roll <= acc) break;
    }
    var L = LAYERS[li];
    var f = {
      layer: li,
      fall: L.fall,
      r: rand(L.rMin, L.rMax),
      alpha: L.alpha * rand(0.72, 1),
      wx: 0, wy: 0, wz: 0,
      vx: 0, vy: 0, vz: 0,
      phase: Math.random() * TAU,
      phaseZ: Math.random() * TAU,
      swayAmp: rand(4, 15),
      swayFreq: rand(0.35, 1.1),
      airborne: false
    };
    this.respawn(f, initial);
    return f;
  };

  /* Put a flake back on the upper cap of the sphere, inside its depth band. */
  SnowField.prototype.respawn = function (f, anywhere) {
    var R = this.R || 1;
    var L = LAYERS[f.layer];
    var wz, wx, lim;
    // rejection-free: pick z in band, then x within the circle at that z
    wz = rand(L.zLo, L.zHi) * R * 0.97;
    lim = Math.sqrt(Math.max(0, R * R - wz * wz)) * 0.94;
    wx = rand(-lim, lim);
    var cap = Math.sqrt(Math.max(0, R * R - wx * wx - wz * wz));
    f.wx = wx;
    f.wz = wz;
    f.wy = anywhere ? rand(-cap * 0.97, Math.min(cap * 0.97, R * FLOOR * 0.6))
                    : -cap * rand(0.9, 0.985);
    f.vx = f.vy = f.vz = 0;
    f.airborne = false;
    f.phase = Math.random() * TAU;
  };

  /* Called on resize: recompute the floor profile in world space. */
  SnowField.prototype.layout = function () {
    var R = this.cam.R;
    var hadGeometry = this.R > 1;
    var oldR = this.R;
    this.R = R;
    this.scale = R / REF_R;
    this.colW = (2 * R) / this.n;

    var floorY = FLOOR * R;
    for (var i = 0; i < this.n; i++) {
      var dx = -R + (i + 0.5) * this.colW;
      this.colX[i] = dx;
      // flat floor across the middle, rising along the sphere wall at the sides
      var arc = Math.sqrt(Math.max(0, R * R - dx * dx));
      this.base[i] = Math.min(floorY, arc);
      this.maxDepth[i] = Math.max(0, Math.min(MAX_DEPTH_FRAC * R, this.base[i] + 0.18 * R));
      if (hadGeometry) this.height[i] *= R / oldR;
      if (this.height[i] > this.maxDepth[i]) this.height[i] = this.maxDepth[i];
    }

    // round off the hard corner where the flat floor meets the sphere wall
    var tmp = new Float32Array(this.n);
    for (var pass = 0; pass < 3; pass++) {
      for (var a = 0; a < this.n; a++) {
        var lo = a > 0 ? this.base[a - 1] : this.base[0];
        var hi = a < this.n - 1 ? this.base[a + 1] : this.base[this.n - 1];
        tmp[a] = (lo + this.base[a] * 2 + hi) * 0.25;
      }
      this.base.set(tmp);
    }

    if (!hadGeometry) {
      for (var k = 0; k < this.flakes.length; k++) this.respawn(this.flakes[k], true);
    }
  };

  SnowField.prototype.setActive = function (n) {
    n = Math.max(0, Math.min(MAX_FLAKES, Math.round(n)));
    for (var i = this.active; i < n; i++) this.respawn(this.flakes[i], false);
    this.active = n;
  };

  SnowField.prototype.reset = function () {
    this.height.fill(0);
    for (var i = 0; i < this.flakes.length; i++) this.respawn(this.flakes[i], true);
  };

  SnowField.prototype.colAt = function (wx) {
    var i = Math.floor((wx + this.R) / this.colW);
    return i < 0 ? 0 : (i >= this.n ? this.n - 1 : i);
  };

  /* Interpolated snow surface (world y) at an arbitrary world x. */
  SnowField.prototype.surfaceAt = function (wx) {
    var t = (wx + this.R) / this.colW - 0.5;
    var i = Math.floor(t);
    var frac = t - i;
    var a = i < 0 ? 0 : (i >= this.n ? this.n - 1 : i);
    var b = a + 1 >= this.n ? this.n - 1 : a + 1;
    var ya = this.base[a] - this.height[a];
    var yb = this.base[b] - this.height[b];
    return ya + (yb - ya) * Math.max(0, Math.min(1, frac));
  };

  SnowField.prototype.deposit = function (wx, amount) {
    var i = this.colAt(wx);
    var spread = [0.2, 0.6, 0.2];
    for (var k = -1; k <= 1; k++) {
      var j = i + k;
      if (j < 0 || j >= this.n) continue;
      this.height[j] = Math.min(this.maxDepth[j], this.height[j] + amount * spread[k + 1]);
    }
  };

  /* Press a dent into the snow (Yusi walking). */
  SnowField.prototype.dent = function (wx, depth, width) {
    var i = this.colAt(wx);
    var span = Math.max(1, Math.round(width / this.colW));
    for (var k = -span; k <= span; k++) {
      var j = i + k;
      if (j < 0 || j >= this.n) continue;
      var falloff = 1 - Math.abs(k) / (span + 1);
      this.height[j] = Math.max(0, this.height[j] - depth * falloff * falloff);
    }
  };

  /* Mass-conserving downhill diffusion: snow slides toward lower ground, so
     slopes smooth into drifts instead of standing up as spikes. */
  SnowField.prototype.relax = function (step) {
    var h = this.height, base = this.base, flux = this.flux, n = this.n;
    var k = Math.min(0.45, DIFFUSE_K * step);
    var i, f;
    for (i = 0; i < n - 1; i++) {
      var sa = base[i] - h[i];
      var sb = base[i + 1] - h[i + 1];
      f = k * (sb - sa) * 0.5;      // world y grows downward: positive = i+1 lower
      if (f > 0) f = Math.min(f, h[i] * 0.45);
      else f = Math.max(f, -h[i + 1] * 0.45);
      flux[i] = f;
    }
    for (i = 0; i < n - 1; i++) {
      h[i] -= flux[i];
      h[i + 1] += flux[i];
    }
    for (i = 0; i < n; i++) {
      if (h[i] < 0) h[i] = 0;
      else if (h[i] > this.maxDepth[i]) h[i] = this.maxDepth[i];
    }
  };

  /* Throw settled snow back into the air, spread through the full depth. */
  SnowField.prototype.lift = function (energy, step) {
    var budget = energy * 190 * step;
    var launches = Math.floor(budget) + (Math.random() < (budget % 1) ? 1 : 0);
    for (var n = 0; n < launches; n++) {
      // sample a few columns and take the deepest, so thin spots don't waste a launch
      var i = Math.floor(Math.random() * this.n), c;
      for (var tries = 0; tries < 3; tries++) {
        c = Math.floor(Math.random() * this.n);
        if (this.height[c] > this.height[i]) i = c;
      }
      if (this.height[i] <= 0.4) continue;
      var take = Math.min(this.height[i], 3 + energy * 9);
      this.height[i] -= take;

      var f = this.flakes[Math.floor(Math.random() * this.active)];
      if (!f) continue;
      var wx = this.colX[i] + rand(-this.colW, this.colW);
      var wy = this.base[i] - this.height[i] - rand(1, 6);
      var zLim = this.cam.zExtent(wx, wy) * 0.9;
      f.wx = wx;
      f.wy = wy;
      f.wz = rand(-zLim, zLim);
      f.vx = rand(-1, 1) * 240 * energy;
      f.vy = -rand(90, 420) * energy;
      f.vz = rand(-1, 1) * 170 * energy;
      f.airborne = true;
    }
  };

  SnowField.prototype.update = function (step, shakeEnergy, globeDrift) {
    var R = this.R;
    var sc = this.scale;

    /* --- wind: a slow random walk that always decays back toward zero --- */
    this.windTimer -= step;
    if (this.windTimer <= 0) {
      this.windTimer = rand(1.6, 4.5);
      this.windTarget = rand(-22, 22);
    }
    this.wind += (this.windTarget - this.wind) * Math.min(1, step * 0.8);
    this.wind *= Math.pow(0.86, step);
    var wind = this.wind + globeDrift * 0.55 + (Math.random() - 0.5) * shakeEnergy * 90;

    this.turbulence += (shakeEnergy * 320 - this.turbulence) * Math.min(1, step * 6);

    if (shakeEnergy > 0.06) this.lift(shakeEnergy, step);

    var gravity = 520 * sc;
    var drag = Math.pow(0.08, step);

    for (var i = 0; i < this.active; i++) {
      var f = this.flakes[i];

      if (f.airborne) {
        f.vy += gravity * step;
        f.vx *= drag;
        f.vz *= drag;
        f.vy *= Math.pow(0.5, step);
        f.wx += f.vx * step * sc;
        f.wy += f.vy * step * sc;
        f.wz += f.vz * step * sc;
        if (f.vy > 0 && Math.abs(f.vy) < 30 && shakeEnergy < 0.08) f.airborne = false;
      } else {
        f.phase += f.swayFreq * step * TAU * 0.25;
        f.phaseZ += f.swayFreq * step * TAU * 0.17;
        f.wx += (Math.sin(f.phase) * f.swayAmp * f.fall * sc + wind * f.fall * sc) * step;
        f.wz += Math.sin(f.phaseZ) * f.swayAmp * 0.5 * f.fall * sc * step;
        f.wy += (FALL_SPEED * f.fall * sc) * step;
      }

      if (this.turbulence > 1) {
        var t = this.turbulence * f.fall * step * sc;
        f.wx += (Math.random() - 0.5) * t;
        f.wy += (Math.random() - 0.5) * t * 0.8;
        f.wz += (Math.random() - 0.5) * t * 0.9;
      }

      /* keep flakes inside the glass */
      var inner = R - f.r;
      var d2 = f.wx * f.wx + f.wy * f.wy + f.wz * f.wz;
      if (d2 > inner * inner) {
        var d = Math.sqrt(d2) || 1;
        var k = inner / d;
        var wasLow = f.wy > 0;
        f.wx *= k; f.wy *= k; f.wz *= k;
        if (f.airborne) { f.vx *= 0.5; f.vy *= 0.3; f.vz *= 0.5; }
        else if (wasLow) { this.land(f); continue; }
      }

      /* landing on the snow surface */
      var surf = this.surfaceAt(f.wx);
      if (f.wy + f.r >= surf) {
        if (f.airborne && f.vy < -10) f.wy = surf - f.r;
        else this.land(f);
      }
    }

    this.relax(step * 60);
  };

  SnowField.prototype.land = function (f) {
    this.deposit(f.wx, f.r * DEPOSIT_SCALE * this.scale);
    this.respawn(f, false);
  };

  /* ---------- rendering ---------- */

  /* Project the snow ridge at a given depth slice into a flat [x,y,...] buffer.
     zSign -1 = far rim, +1 = near rim, 0 = the slice Yusi stands on. */
  SnowField.prototype.buildRim = function (out, zSign) {
    var cam = this.cam, n = this.n;
    for (var i = 0; i < n; i++) {
      var wx = this.colX[i];
      var wy = this.base[i] - this.height[i];
      var wz = zSign === 0 ? 0 : zSign * cam.zExtent(wx, wy);  // zSign may be any fraction in [-1, 1]
      var p = cam.project(wx, wy, wz);
      out[i * 2] = p.x;
      out[i * 2 + 1] = p.y;
    }
    return out;
  };

  /* Walk a rim buffer as a smooth curve through segment midpoints. */
  function strokeRim(ctx, rim, n, forward) {
    var i, x0, y0, x1, y1;
    if (forward) {
      ctx.lineTo(rim[0], rim[1]);
      for (i = 0; i < n - 1; i++) {
        x0 = rim[i * 2]; y0 = rim[i * 2 + 1];
        x1 = rim[(i + 1) * 2]; y1 = rim[(i + 1) * 2 + 1];
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      ctx.lineTo(rim[(n - 1) * 2], rim[(n - 1) * 2 + 1]);
    } else {
      ctx.lineTo(rim[(n - 1) * 2], rim[(n - 1) * 2 + 1]);
      for (i = n - 1; i > 0; i--) {
        x0 = rim[i * 2]; y0 = rim[i * 2 + 1];
        x1 = rim[(i - 1) * 2]; y1 = rim[(i - 1) * 2 + 1];
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      ctx.lineTo(rim[0], rim[1]);
    }
  }

  /* The ridge at Yusi's depth, closed downward — used to clip her against
     the snow so she can be partly buried. */
  SnowField.prototype.traceMidRidgeInto = function (ctx, zFrac) {
    var cam = this.cam, S = cam.screenR;
    var rim = this.buildRim(this.midRim, zFrac || 0);
    ctx.moveTo(cam.cx - S - 8, rim[1]);
    strokeRim(ctx, rim, this.n, true);
    ctx.lineTo(cam.cx + S + 8, rim[(this.n - 1) * 2 + 1]);
    ctx.lineTo(cam.cx + S + 8, cam.cy + S + 8);
    ctx.lineTo(cam.cx - S - 8, cam.cy + S + 8);
    ctx.closePath();
  };

  SnowField.prototype.drawSurface = function (ctx) {
    var cam = this.cam, n = this.n, S = cam.screenR;
    var far = this.buildRim(this.farRim, -1);
    var near = this.buildRim(this.nearRim, 1);

    var farY = far[Math.floor(n / 2) * 2 + 1];
    var nearY = near[Math.floor(n / 2) * 2 + 1];

    /* --- the front mass, from the near rim down to the bottom of the glass --- */
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cam.cx - S - 8, near[1]);
    strokeRim(ctx, near, n, true);
    ctx.lineTo(cam.cx + S + 8, near[(n - 1) * 2 + 1]);
    ctx.lineTo(cam.cx + S + 8, cam.cy + S + 8);
    ctx.lineTo(cam.cx - S - 8, cam.cy + S + 8);
    ctx.closePath();
    // soft blue-white glow hugging the lip
    ctx.shadowColor = 'rgba(150, 200, 255, 0.9)';
    ctx.shadowBlur = 20 * this.scale;
    ctx.shadowOffsetY = -3 * this.scale;
    var fg = ctx.createLinearGradient(0, nearY, 0, cam.cy + S);
    fg.addColorStop(0, '#dcebff');
    fg.addColorStop(0.45, '#b9d1ee');
    fg.addColorStop(1, '#8fa9cd');
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.restore();

    /* --- the lit top surface, far rim round to near rim --- */
    ctx.save();
    ctx.beginPath();
    strokeRim(ctx, far, n, true);
    strokeRim(ctx, near, n, false);
    ctx.closePath();
    var tg = ctx.createLinearGradient(0, farY, 0, nearY);
    tg.addColorStop(0, '#c9ddf6');     // far side falls into shade
    tg.addColorStop(0.3, '#eaf3ff');
    tg.addColorStop(0.72, '#ffffff');
    tg.addColorStop(1, '#f4faff');
    ctx.fillStyle = tg;
    ctx.fill();

    // a cool sheen across the far half, so the plane reads as receding
    var sheen = ctx.createLinearGradient(0, farY, 0, (farY + nearY) * 0.5);
    sheen.addColorStop(0, 'rgba(96, 140, 205, 0.4)');
    sheen.addColorStop(1, 'rgba(96, 140, 205, 0)');
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.restore();

    /* --- crisp highlight along the far rim --- */
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(far[0], far[1]);
    strokeRim(ctx, far, n, true);
    ctx.lineWidth = 1.6 * this.scale;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
    ctx.restore();
  };

  /* Flakes, drawn back to front in depth slabs so each slab needs only one
     fill. Slabs below yusiZ go behind her, the rest in front. */
  SnowField.prototype.bucket = function () {
    var s, i;
    for (s = 0; s < SLABS; s++) this.slabs[s].length = 0;
    var R = this.R;
    for (i = 0; i < this.active; i++) {
      var f = this.flakes[i];
      var t = (f.wz + R) / (2 * R);
      s = Math.floor(t * SLABS);
      if (s < 0) s = 0; else if (s >= SLABS) s = SLABS - 1;
      this.slabs[s].push(f);
    }
  };

  SnowField.prototype.slabIndexFor = function (wz) {
    var t = (wz + this.R) / (2 * this.R);
    var s = Math.floor(t * SLABS);
    return s < 0 ? 0 : (s >= SLABS ? SLABS - 1 : s);
  };

  SnowField.prototype.drawSlabs = function (ctx, from, to) {
    var cam = this.cam;
    for (var s = from; s < to; s++) {
      var list = this.slabs[s];
      if (!list.length) continue;

      // depth cue: the back of the globe is dimmer and bluer
      var t = (s + 0.5) / SLABS;
      var fade = 0.4 + 0.6 * t;

      ctx.beginPath();
      var maxAlpha = 0;
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        var p = cam.project(f.wx, f.wy, f.wz);
        var r = f.r * p.s;
        if (r < 0.25) continue;
        ctx.moveTo(p.x + r, p.y);
        ctx.arc(p.x, p.y, r, 0, TAU);
        if (f.alpha > maxAlpha) maxAlpha = f.alpha;
      }
      if (!maxAlpha) continue;

      ctx.globalAlpha = Math.min(1, maxAlpha * fade);
      ctx.fillStyle = t < 0.38 ? '#bed4f0' : (t < 0.7 ? '#e8f1ff' : '#ffffff');
      if (t > 0.78) {
        ctx.shadowColor = 'rgba(205, 228, 255, 0.9)';
        ctx.shadowBlur = 6 * this.scale * t;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  };

  global.SnowField = SnowField;
  global.SnowConfig = {
    COLUMNS: COLUMNS, MAX_FLAKES: MAX_FLAKES, LAYERS: LAYERS,
    SLABS: SLABS, FLOOR: FLOOR
  };
})(window);
