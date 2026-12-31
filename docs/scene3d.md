# TAF-3D

Import the optional `@lowtolerance/taf/3d` subpath to build scenes and render a camera into terminal cells or RGBA pixels. The CPU renderer runs in Node and browsers. It opens no devices, writes no terminal sequences and schedules no timers.

## A moving camera

This shot approaches a lit doorway. The host supplies elapsed time in seconds. A seek, a skipped animation and a reduced-motion still can all use the same function.

```js
import {createScene, createViewport3D, sampleCamera} from '@lowtolerance/taf/3d';

const hall = createScene({ambient: .4, fog: 0x181332, far: 30});
hall.quad([-5,0,18], [5,0,18], [5,0,-1], [-5,0,-1], {
  ansi16: {base: 0, light: 4, ink: 8, pattern: ['────', '    ', '    ']},
  indexed256: {base: 17, light: 60, ink: 103},
  truecolor: {base: 0x161326, light: 0x534773, ink: 0x897caf},
  color: 0x998898, repeat: [4,8],
});
const door = hall.group({z: 6});
door.box(-1.2, 1.5, 0, .4, 3, .4, 0x758bb3);
door.box( 1.2, 1.5, 0, .4, 3, .4, 0x758bb3);
door.box(0, 3, 0, 2.8, .25, .4, {color: 0x79f8db, emissive: 1});
door.light(0, 2, -.5, 0x79f8db, 5, 1.7);

const viewport = createViewport3D({tier: 'ansi16', cols: 80, rows: 25});
const path = [{t: 0, x: -1, y: 1.6, z: 0, yaw: .18}, {t: 3, y: 1.6, z: 4}];
function paint(screen, seconds) {
  const camera = sampleCamera(path, seconds);
  const labels = [{text: 'EXIT', x: 0, y: 3, z: 5.79, color: 11}];
  viewport.render(hall, camera, labels).paint(screen);
}
```

## Geometry and materials

The origin is the default camera position. Looking along +Z, +X is right and +Y is up. Angles are radians. The world unit is arbitrary. Use the same unit for distances, model coordinates, clip planes and light radii.

| Method on a scene or group | Result |
| --- | --- |
| `group({x,y,z,yaw,pitch,roll,scale,visible})` | A nested local space. All fields are optional and mutable. Scale is a positive uniform multiplier. |
| `box(x,y,z,w,h,d,material)` | A centered rectangular solid. Each face uses the full texture. |
| `triangle(a,b,c,material,uv)` | A double-sided triangle with three XYZ tuples. UV defaults to top left, top right, bottom left. |
| `quad(a,b,c,d,material,uv)` | A convex planar surface. Order corners top left, top right, bottom right, bottom left. Either side is visible. |
| `light(x,y,z,color,radius,intensity)` | A colored point light. Defaults to white, radius 4, intensity 1. |

All methods attach the result and return a handle. Set `visible` to hide a mesh, light or entire group. To move a model, put its parts in a group and animate the group's fields. Each transform applies uniform scale, then roll, pitch, yaw and translation. Mesh coordinates are copied at creation. A mesh retains its material object so a caller can change `mesh.material.emissive` or swap a texture between frames.

### Authoring the ANSI layer

Start with `ansi16: {base}`. Use foreground pens 0–15. Backgrounds use 0–7 to leave the DOS blink bit free. Projected geometry supplies depth and UV coordinates directly at the top and bottom of each cell. Solid and half blocks carry silhouettes. A face that fills both halves can also carry an outline or inlay.

| Field | Purpose |
| --- | --- |
| `base`, `shade`, `light` | Main pen and optional darker and brighter lighting bands. Missing bands follow the base pen. An emissive value of 1 locks the base. |
| `edge` | Optional CP437 outline on exposed edges. |
| `glyph` or `pattern` | One printable CP437 character, or equal-width strings tiled in mesh UV coordinates. A space keeps the surface visible. |
| `ink`, `range` | Mark color and maximum depth for inlays. The default pen contrasts with the paper. |

Add `indexed256` with xterm indices and `truecolor` with packed RGB values. Each can replace individual pens or the motif, retaining unspecified details from lower tiers. Truecolor interpolates between lighting bands and adds colored light. A numeric solid still works through a compatibility palette. Include explicit ANSI artwork for textured faces, since cell projection never samples the image or its alpha channel.

### Pixel materials

Use packed `0xRRGGBB` colors for graphics. A numeric material sets only the color. Object materials accept these fields.

- `color` defaults to white and multiplies the sampled texture.
- `texture` contains integer `width` and `height` and a row-major `rgba` byte array starting at the top left. Texels with alpha below 128 leave the depth buffer untouched. Other texels are opaque.
- `repeat` is a pair of tile counts, defaulting to `[1,1]`. Pass optional UV tuples per vertex to select the texture coordinates. UVs wrap and use nearest sampling.
- `emissive` blends from fully lit at 0 to the original unlit color at 1. Distance fog still applies.

`createScene()` uses ambient gain .64, near and far planes .05 and 64, fog color 0x101220 and fog starting halfway to the far plane. Override `ambient` with a scalar or RGB gain triple. `background` defaults to the initial fog color. Set `fogStart` to `far` to disable fog. The shading pass adds distance-attenuated diffuse point lights at visible pixels. Geometry occludes other geometry. Lights do not cast shadows.

## Camera and output

Pass `{x,y,z,yaw,pitch,roll,fov,aspect}` to `render`. All values are optional. Positive yaw turns right and positive pitch looks up. Horizontal `fov` defaults to π/2. `aspect` is the display width divided by display height, defaulting to the internal raster ratio. Adjust it for nonstandard cell proportions.

`sampleCamera(keys,time)` consumes increasing `t` values in any consistent time unit. Each key is a complete camera pose. Missing coordinates and angles default to zero. It clamps outside the path, follows the shorter yaw and roll arcs and eases at each key. Supply `{smooth:false}` as a third argument for linear interpolation. Set a display-specific aspect on the result.

Choose the viewport after negotiating each caller's capabilities with the host. Use the framework's `presentationTier(caps, mode)` for an existing grant. A viewport alone gives no permission to transmit graphics. Keep a separate plain-text description and keyboard controls for callers who need them.

| Tier | Viewport options and result |
| --- | --- |
| `ansi16` | Default. Uses CP437 artwork, 16 foregrounds and eight backgrounds. |
| `indexed256` | Keeps the cell design and adds indexed inks. |
| `truecolor` | Adds continuous light and color to the same cell geometry. |
| `graphics` | Uses `width` and `height`, defaulting to 480 × 270. Returns an RGBA frame and depth buffer. |

Cell viewports take `cols` and `rows`, defaulting to 80 × 25. Projection dimensions are one column by two depth samples per cell. Call `frame.paint(screen,x,y)` to preserve TAF palette indices. For previews read `chars`, `fg` and `bg` at `row * cols + column`. The preview colors are packed RGB. Optional cell labels are centered at a projected XYZ anchor. Use printable ASCII and optional `range`, `color` (0–15) and `background` (0–7). Hidden anchors and partially clipped words are skipped. Earlier entries win when two signs overlap. Use a textured surface for lettering in the graphics tier.

### Cell sprites

Pass an array as the fourth argument to `render(scene,camera,labels,sprites)`. A world sprite uses an XYZ foot position, world height and optional `pivot` fraction above its feet. The viewport picks the closest hand-drawn size by projected row count. Spaces are transparent and each remaining character looks up a pen tuple. Each tuple supplies a glyph, foreground and background, then optional indexed and RGB pairs. For held objects, use `screen: [x,y]` in fractions of the viewport measured from the top left, with the art anchored at bottom center.

```js
const palette = {g: ['█', 11, 0, 221, 17, 0xffd44a, 0x101020]};
const marker = {
  x: 0, y: 0, z: 4, height: 1, range: 12,
  frames: [{rows: ['g'], palette}, {rows: [' g ', 'ggg', ' g '], palette}],
};
viewport.render(hall, {y: 1.5}, [], [marker]).paint(screen);
```

### Pixel output

`createRenderer(width,height)` provides the same pixel output as a graphics viewport. Each call to `render(scene,camera)` returns `{width,height,rgba,depth}`. RGBA bytes are row-major and opaque. `depth` holds camera-space Z per pixel and infinity on the background. Geometry is clipped at near and far planes before perspective division. Rasterization bounds writes to the viewport and interpolates UVs with reciprocal depth. Host code owns [bitmap output and cleanup](bitmap.md).

Allocate one viewport per caller and size. Recreate it when size or tier changes. Frames and their arrays are reused, so copy any bytes you retain before the next render. The raster and each texture are limited to 4,096 per axis and 4,194,304 pixels. Cell viewports also have a 262,144-cell limit. Keep dimensions and scene complexity well below those limits when hosting many callers.

Run `node --test test/3d-scene.test.js test/3d-native.test.js` for geometry, clipping, lighting, depth and camera checks.

## Building scenes

In the workshop, A compares all permitted tiers at 80×18 or larger.
L changes the lighting and P toggles an available web pixel region.
Each caller keeps only the current panes. The editor reuses a projection
until the scene, shot, tier or viewport dimensions change.

- Try the [Studio scene workshop](studio.md#scene-workshop) to move objects, change their appearance and scrub a camera shot.
- [Import OBJ geometry](scene3d-obj.md) from a string with caller-supplied materials.
- [Render a camera move into Cutscene frames](scene3d-sequence.md) for reuse by multiple callers.
