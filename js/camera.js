/* camera.js — a tiny perspective camera so the globe reads as a real sphere
   instead of a flat disc. World space has its origin at the sphere centre,
   +x right, +y down, +z toward the viewer. */
(function (global) {
  'use strict';

  function Camera() {
    this.cx = 0; this.cy = 0;     // screen centre
    this.screenR = 1;             // on-screen radius of the glass
    this.R = 1;                   // sphere radius in world units
    this.D = 1;                   // eye distance from the sphere centre
    this.sinP = 0; this.cosP = 1; // camera pitch (looking slightly down)
    this._o = { x: 0, y: 0, s: 1 };
  }

  /* k = eye distance expressed in sphere radii. Smaller k = stronger
     perspective. The world radius is derived so the sphere's silhouette
     lands exactly on screenR. */
  Camera.prototype.configure = function (cx, cy, screenR, pitchDeg, k) {
    var P = pitchDeg * Math.PI / 180;
    this.cx = cx; this.cy = cy; this.screenR = screenR;
    this.sinP = Math.sin(P);
    this.cosP = Math.cos(P);
    this.R = screenR * Math.sqrt(k * k - 1) / k;
    this.D = this.R * k;
  };

  /* Returns a SHARED object — read x / y / s immediately, never store it. */
  Camera.prototype.project = function (wx, wy, wz) {
    var ry = wy * this.cosP + wz * this.sinP;
    var rz = wz * this.cosP - wy * this.sinP;
    var s = this.D / (this.D - rz);
    var o = this._o;
    o.x = this.cx + wx * s;
    o.y = this.cy + ry * s;
    o.s = s;
    return o;
  };

  /* Half-depth of the sphere at a given (x, y) slice — how far the snow
     surface reaches toward and away from the viewer at that point. */
  Camera.prototype.zExtent = function (wx, wy) {
    var v = this.R * this.R - wx * wx - wy * wy;
    return v > 0 ? Math.sqrt(v) : 0;
  };

  global.Camera = Camera;
})(window);
