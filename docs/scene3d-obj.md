# Import a Wavefront OBJ prop

`importOBJ(parent, source, options)` creates a [TAF-3D](scene3d.md) group from an OBJ string. It attaches the entire model to an existing scene or group after validating every record. A failed import leaves the parent unchanged.

```js
import {createScene, importOBJ} from '@lowtolerance/taf/3d';

const scene = createScene();
const source = [
  'o Display',
  'v -1 1 0', 'v 1 1 0', 'v 1 -1 0', 'v -1 -1 0',
  'vt 0 1', 'vt 1 1', 'vt 1 0', 'vt 0 0',
  'usemtl Glass',
  'f 1/1 2/2 3/3 4/4'
].join('\n');
const display = importOBJ(scene, source, {
  materials: {Glass: {color: 0x44cfcb, emissive: .7}},
  material: 0x888888
});
display.z = 5;
display.yaw = .35;
```

## Exporting from Blender

Use Y up, apply the desired transforms and triangulate the mesh before exporting. Disable vertex colors and export UVs for textured surfaces. Convex planar quads work too. The importer keeps XYZ positions and winding as supplied. Rotate, scale or translate the returned group to position the prop.

- `v` takes three coordinates, `vt` takes two and `vn` takes three. OBJ texture coordinates use the bottom left as their origin. Set `flipV: false` for textures already using the top left.
- Faces support `v`, `v/vt`, `v//vn` and `v/vt/vn` references. Use one format per face. Positive indices start at one. Negative indices count backward from the latest definition in each list.
- Normals are validated. The renderer uses flat geometric normals. Object, group and smoothing records are flattened into a single group.
- Supply known material names as own properties of `materials`. The fallback `material` defaults to white for unnamed or unmapped faces. Material objects are shared, so animating an object's color affects all faces that use it. Textures must already be loaded by the caller.
- The parser ignores `mtllib` paths and performs no I/O. It rejects unsupported commands, zero or missing indices, degenerate geometry, concave faces and polygons with more than four vertices.

## Limits per import

| Input | Maximum |
| --- | ---: |
| JavaScript string length | 1,048,576 |
| Lines, including empty lines | 65,536 |
| Characters per line | 4,096 |
| Positions, UVs and normals | 16,384 each |
| Faces | 8,192 |
| Absolute coordinate value | 1,000,000 |

Import assets when building a scene. Reuse the group across frames. Run `node --test test/3d-obj.test.js` for import, UV sampling, bounds and failure cases.
