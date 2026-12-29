export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

export interface Camera {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  /** Horizontal field of view in radians. Defaults to pi / 2. */
  fov?: number;
  /** Width / height of the display, after character cell scaling. */
  aspect?: number;
}
export interface CameraKey extends Omit<Camera,'aspect'> { t: number }
export function sampleCamera(keys: readonly CameraKey[], time: number, options?: {smooth?: boolean}): Camera;

export interface Texture3D {
  width: number;
  height: number;
  rgba: Uint8ClampedArray | Uint8Array;
}
/** Ink values are ANSI indices, xterm indices or packed RGB, by tier. */
export interface CellMaterial {
  base: number;
  shade?: number;
  light?: number;
  edge?: number;
  ink?: number;
  /** One printable CP437 mark, or a rectangular motif in UV space. */
  glyph?: string;
  pattern?: readonly string[];
  range?: number;
}
export interface Material {
  ansi16?: CellMaterial;
  indexed256?: Partial<CellMaterial>;
  truecolor?: Partial<CellMaterial>;
  color?: number;
  texture?: Texture3D;
  repeat?: Vec2;
  /** 0 receives lighting, 1 keeps the original color. Graphics receive distance fog. */
  emissive?: number;
}
export interface Mesh3D {
  readonly kind: 'mesh';
  visible: boolean;
  material: Material;
}
export interface Light3D {
  readonly kind: 'light';
  visible: boolean;
  x: number;
  y: number;
  z: number;
  color: number;
  radius: number;
  intensity: number;
}
export interface Transform3D {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  visible: boolean;
}
export interface Group3D extends Transform3D {
  readonly kind: 'group';
  readonly children: readonly (Mesh3D | Group3D | Light3D)[];
  group(options?: Partial<Transform3D>): Group3D;
  light(x:number, y:number, z:number, color?:number, radius?:number, intensity?:number): Light3D;
  triangle(a:Vec3, b:Vec3, c:Vec3, material?:number | Material, uv?:readonly [Vec2,Vec2,Vec2]): Mesh3D;
  quad(a:Vec3, b:Vec3, c:Vec3, d:Vec3, material?:number | Material,
    uv?:readonly [Vec2,Vec2,Vec2,Vec2]): Mesh3D;
  box(x:number, y:number, z:number, w:number, h:number, d:number, material?:number | Material): Mesh3D;
}
export interface SceneOptions {
  fog?: number;
  background?: number;
  near?: number;
  far?: number;
  fogStart?: number;
  ambient?: number | Vec3;
}
export interface Scene extends Group3D, Required<SceneOptions> {}
export function createScene(options?: SceneOptions): Scene;

export interface Frame3D {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  /** Camera-space z in world units. Infinity where the background is visible. */
  readonly depth: Float32Array;
}
export interface Renderer {
  readonly width: number;
  readonly height: number;
  /** Reuses the same frame buffers on every call. */
  render(scene: Scene, camera?: Camera): Frame3D;
}
export function createRenderer(width:number, height:number): Renderer;
