/* yusi.js — the cat: where she stands in the globe, which pose she's
   holding, and her paw prints in the snow. She lives at world z = 0, so
   the back half of the snowfall passes behind her and the front half
   in front. */
(function (global) {
  'use strict';

  var IDLE_POSES = ['sit', 'lie', 'curious', 'blep', 'wink', 'deadpan', 'stretch'];

  /* Playback speed per pose. These are the timings from the original Yusi
     app's pet.json — the idle poses are deliberately slow (half a frame a
     second for a lie-down) so she breathes rather than twitches. Only the
     gait poses run fast. */
  var POSE_FPS = {
    idle: 1, sit: 0.7, lie: 0.45, curious: 0.8, blep: 1.4, wink: 1,
    deadpan: 0.55, stretch: 1.6, walk: 6, love: 3, click: 1, snow: 0.6,
    surprised: 1, grin: 1, dance: 4, wave: 5, sleep: 1, wake: 0.8
  };

  var SPRITE_FRACTION = 0.74;  // sprite box height as a fraction of R
  var FOOT = 0.87;             // where in the sprite box her feet sit
  var SETTLE = 0.012;          // how far she presses into the snow, x R
  var PRINT_LIFETIME = 60;     // seconds
  var WALK_SPEED = 30;         // px/s at the reference radius
  var REF_R = 206;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr, not) {
    var v;
    do { v = arr[Math.floor(Math.random() * arr.length)]; }
    while (arr.length > 1 && v === not);
    return v;
  }

  function Yusi(field) {
    this.field = field;
    this.cam = field.cam;
    this.wx = 0;
    this.fz = 0.34;   // depth as a fraction of the sphere's half-depth there
    this.wz = 0;
    this.mode = 'idle';
    this.pose = 'sit';
    this.frame = 0;
    this.frameTimer = 0;
    this.poseTimer = rand(5, 10);
    this.facing = 1;
    this.hop = 0;
    this.hopV = 0;
    this.sink = 0;
    this.targetX = null;
    this.printCooldown = 0;
    this.prints = [];
    this.shaken = false;
  }

  Yusi.prototype.scale = function () { return this.field.R / REF_R; };

  /* Her depth is a fraction of how deep the sphere is at her feet, so she
     always stays inside the glass however high the snow gets. */
  Yusi.prototype.groundY = function () {
    return this.field.surfaceAt(this.wx) + this.field.R * SETTLE + this.sink - this.hop;
  };

  Yusi.prototype.syncDepth = function () {
    this.wz = this.fz * this.cam.zExtent(this.wx, this.groundY());
    return this.wz;
  };

  /* Her on-screen box, after projection. */
  Yusi.prototype.bounds = function () {
    var p = this.cam.project(this.wx, this.groundY(), this.syncDepth());
    var size = this.field.R * SPRITE_FRACTION * p.s;
    return { x: p.x - size / 2, y: p.y - size * FOOT, w: size, h: size };
  };

  Yusi.prototype.hit = function (px, py) {
    var b = this.bounds();
    var inset = b.w * 0.16;      // ignore the transparent margin around the art
    return px >= b.x + inset && px <= b.x + b.w - inset &&
           py >= b.y + inset && py <= b.y + b.h;
  };

  Yusi.prototype.setPose = function (pose, holdFor) {
    if (this.pose !== pose) { this.frame = 0; this.frameTimer = 0; }
    this.pose = pose;
    this.poseTimer = holdFor;
  };

  Yusi.prototype.onClick = function () {
    this.mode = 'react';
    this.setPose(Math.random() < 0.6 ? 'love' : 'click', 1.8);
    this.hopV = 260 * this.scale();
  };

  Yusi.prototype.startWalk = function () {
    var R = this.field.R;
    var target = rand(-0.38, 0.38) * R;
    if (Math.abs(target - this.wx) < R * 0.12) {
      target = this.wx + (Math.random() < 0.5 ? -1 : 1) * R * 0.22;
    }
    this.targetX = Math.max(-R * 0.45, Math.min(R * 0.45, target));
    this.facing = this.targetX > this.wx ? 1 : -1;
    this.mode = 'walk';
    this.setPose('walk', 12);
  };

  Yusi.prototype.pickIdle = function () {
    this.mode = 'idle';
    this.targetX = null;
    this.setPose(pick(IDLE_POSES, this.pose), rand(5, 10));
  };

  Yusi.prototype.update = function (step, shakeEnergy) {
    var sc = this.scale();
    var field = this.field;
    this.syncDepth();

    /* --- a hard shake takes over everything --- */
    if (shakeEnergy > 0.45) this.shaken = true;
    if (this.shaken) {
      if (this.pose !== 'snow') this.setPose('snow', 99);
      this.mode = 'shake';
      this.sink += (field.R * 0.11 - this.sink) * Math.min(1, step * 4);
      if (shakeEnergy < 0.15) {
        this.shaken = false;
        this.pickIdle();
      }
    } else {
      this.sink += (0 - this.sink) * Math.min(1, step * 3);
    }

    /* --- hop --- */
    if (this.hop > 0 || this.hopV > 0) {
      this.hop += this.hopV * step;
      this.hopV -= 1200 * sc * step;
      if (this.hop <= 0) { this.hop = 0; this.hopV = 0; }
    }

    /* --- behaviour timers --- */
    if (this.mode !== 'shake') {
      this.poseTimer -= step;

      if (this.mode === 'walk' && this.targetX !== null) {
        var dir = this.targetX > this.wx ? 1 : -1;
        var dist = Math.abs(this.targetX - this.wx);
        var move = WALK_SPEED * sc * step;
        if (move >= dist || this.poseTimer <= 0) {
          this.wx = this.targetX;
          this.pickIdle();
        } else {
          this.wx += dir * move;
          this.facing = dir;
          field.dent(this.wx, 54 * sc * step, field.R * 0.05);
          this.printCooldown -= move;
          if (this.printCooldown <= 0) {
            this.printCooldown = 19 * sc;
            this.prints.push({
              wx: this.wx + rand(-3, 3) * sc,
              fz: this.fz + rand(-0.05, 0.05),
              depth: field.height[field.colAt(this.wx)],
              age: 0
            });
            if (this.prints.length > 90) this.prints.shift();
          }
        }
      } else if (this.poseTimer <= 0) {
        if (this.mode === 'react') this.pickIdle();
        else if (Math.random() < 0.12) this.startWalk();
        else this.pickIdle();
      }
    }

    /* --- frame cycling --- */
    var fps = POSE_FPS[this.pose] || 2;
    this.frameTimer += step;
    if (this.frameTimer >= 1 / fps) {
      this.frameTimer -= 1 / fps;
      this.frame++;
    }

    /* --- paw prints age and get buried --- */
    for (var i = this.prints.length - 1; i >= 0; i--) {
      var p = this.prints[i];
      p.age += step;
      var covered = field.height[field.colAt(p.wx)] > p.depth + 6 * sc;
      if (p.age > PRINT_LIFETIME || covered) this.prints.splice(i, 1);
    }
  };

  Yusi.prototype.drawPrints = function (ctx) {
    var field = this.field, cam = this.cam, sc = this.scale();
    if (!this.prints.length) return;
    ctx.save();
    for (var i = 0; i < this.prints.length; i++) {
      var p = this.prints[i];
      var a = (1 - p.age / PRINT_LIFETIME) * 0.4;
      if (a <= 0) continue;
      var sy = field.surfaceAt(p.wx);
      var proj = cam.project(p.wx, sy, p.fz * cam.zExtent(p.wx, sy));
      var px = proj.x, py = proj.y, s = proj.s;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#7d9cc4';
      ctx.beginPath();
      ctx.ellipse(px - 2.6 * sc * s, py + 1.0 * sc * s, 3.1 * sc * s, 1.5 * sc * s, 0, 0, Math.PI * 2);
      ctx.ellipse(px + 2.6 * sc * s, py + 2.2 * sc * s, 3.1 * sc * s, 1.5 * sc * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Yusi.prototype.draw = function (ctx, setName) {
    var frame = global.Sprites.getFrame(setName, this.pose, this.frame);
    if (!frame) return;

    var field = this.field, cam = this.cam;
    var b = this.bounds();

    /* contact shadow on the snow, so she is standing on it and not above it */
    var foot = cam.project(this.wx, field.surfaceAt(this.wx), this.wz);
    var lift = Math.min(1, this.hop / (field.R * 0.12));
    var sw = b.w * (0.30 - lift * 0.08);
    var sh = sw * 0.3;
    var sg = ctx.createRadialGradient(foot.x, foot.y, 0, foot.x, foot.y, sw);
    sg.addColorStop(0, 'rgba(78, 110, 158, ' + (0.42 - lift * 0.22).toFixed(3) + ')');
    sg.addColorStop(0.6, 'rgba(96, 130, 180, 0.14)');
    sg.addColorStop(1, 'rgba(110, 145, 195, 0)');
    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.scale(1, sh / sw);
    ctx.translate(-foot.x, -foot.y);
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(foot.x, foot.y, sw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    /* Clip to everything above the snow line at her own depth, so she reads
       as standing in the snow — and partly buried when she sinks. */
    ctx.beginPath();
    ctx.rect(cam.cx - cam.screenR - 10, cam.cy - cam.screenR - 10,
             cam.screenR * 2 + 20, cam.screenR * 2 + 20);
    field.traceMidRidgeInto(ctx, this.fz);
    ctx.clip('evenodd');

    ctx.shadowColor = 'rgba(10, 25, 55, 0.45)';
    ctx.shadowBlur = 12 * this.scale();
    ctx.shadowOffsetY = 4 * this.scale();

    if (this.facing < 0) {
      ctx.translate(b.x + b.w / 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(frame, -b.w / 2, b.y, b.w, b.h);
    } else {
      ctx.drawImage(frame, b.x, b.y, b.w, b.h);
    }
    ctx.restore();
  };

  global.Yusi = Yusi;
  global.YusiConfig = { IDLE_POSES: IDLE_POSES, POSE_FPS: POSE_FPS };
})(window);
