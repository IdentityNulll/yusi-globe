# Yusi's Snow Globe

An interactive snow globe you can shake with the mouse or by physically shaking
your phone, starring **Yusi** — a cartoon cat from my desktop-pet app.

Open `index.html` directly from the filesystem. No server, no build step, no
dependencies.

## What's in it

- **A perspective sphere.** A small camera (`js/camera.js`) projects a world
  space centred on the globe, tilted 13° so you look slightly down into it.
  The world radius is derived so the sphere's silhouette lands exactly on the
  glass. Canvas 2D only — no WebGL.
- **Volumetric snowfall.** ~250 flakes with real `(x, y, z)` positions inside
  the sphere, in three parallax depth bands. They scale and brighten as they
  come forward, dim and shrink going back, and pass behind and in front of
  Yusi. Drawn in 14 depth slabs so each slab costs one `fill()`.
- **Snow that piles up.** A 160-column `Float32Array` heightmap. Landing flakes
  add depth; every frame a mass-conserving downhill diffusion lets snow slide
  toward lower ground, so drifts and slopes form instead of spikes. The bed is
  that ridge swept through z and clipped to the sphere, which is why the snow
  surface reads as an ellipse you look down onto. Depth is capped, so it never
  fills completely.
- **Shake.** Drag the globe, press **Shake**, or shake your phone
  (`devicemotion`; iOS permission is requested on your first tap, never on
  load). Settled snow drains out of the heightmap and relaunches as airborne
  flakes, turbulence kicks in, and the whole globe wobbles on a spring. Yusi
  switches to her wide-eyed `snow` pose and gets partly buried.
- **Yusi.** She stands on the snow surface, so she rises as it piles up. She
  picks her own poses, occasionally wanders and presses paw prints into the
  snow that fade over a minute, and hops if you click her. Frame timings come
  from the original pet's `pet.json`, so her idle poses breathe rather than
  twitch.
- **Glass.** Radial specular highlight, inner shadow for thickness, rim light,
  a masked `backdrop-filter` refraction ring, an environment streak, and a
  caustic pool on the pedestal.

## Controls

**Shake** · **Reset snow** · a snowfall-intensity slider · and a toggle between
the Christmas and everyday sprite sets.

## Layout

```
index.html
css/style.css
js/camera.js    perspective projection
js/sprites.js   loads the SVG poses, bakes each frame to an offscreen canvas
js/snow.js      flakes, the heightmap, the 3D snow bed
js/yusi.js      pose state machine, paw prints
js/main.js      canvas sizing, render loop, input, controls
assets/christmas/  santa hat + scarf poses (SVG)
assets/plain/      the same poses undressed
```

The everyday set has no `snow`, `deer`, `gift` or `treat` poses — those are
Christmas-only — so in everyday mode the hard-shake reaction falls back to
`surprised`.

## Art

Sprite art is from my own Yusi desktop-pet project and is reused here freely.
Each pose is an SVG, baked once into a 384px offscreen canvas at load, so the
render loop only ever blits canvas to canvas.
