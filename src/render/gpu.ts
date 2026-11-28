/**
 * GPU memory the browser will not report, counted from what we uploaded: geometry buffers, instance buffers, textures
 * with their mips, the shadow map and the framebuffer. Written against shapes, not three's classes, so it runs in Node.
 */

interface ArrayLike_ {
  readonly array: { readonly byteLength: number };
}

interface AttributeLike {
  readonly data?: ArrayLike_;
  readonly array?: { readonly byteLength: number };
  readonly count?: number;
}

export interface GeometryLike {
  readonly index: ArrayLike_ | null;
  readonly attributes: Readonly<Record<string, AttributeLike>>;
  readonly morphAttributes: Readonly<Record<string, readonly AttributeLike[]>>;
}

export interface TextureLike {
  readonly image: unknown;
  readonly generateMipmaps: boolean;
  readonly isDepthTexture?: boolean;
  readonly isCompressedTexture?: boolean;
}

export interface ObjectLike {
  readonly geometry?: GeometryLike;
  readonly material?: unknown;
  readonly instanceMatrix?: ArrayLike_;
  readonly instanceColor?: ArrayLike_ | null;
  readonly skeleton?: { readonly boneTexture: TextureLike | null };
}

/** Bytes of a `w` by `h` image at `bytesPerTexel`, with every mip down to 1x1 when `mips`. */
export function textureBytes(w: number, h: number, bytesPerTexel: number, mips: boolean): number {
  let total = 0;
  for (;;) {
    total += w * h * bytesPerTexel;
    if (!mips || (w === 1 && h === 1)) return total;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
}

/** The shadow map's depth texture, 4 bytes a texel. */
export function shadowMapBytes(size: number): number {
  return size * size * 4;
}

/**
 * The drawing buffer: `samples` colour and depth/stencil samples at 4 bytes each, plus the 4-byte resolved colour a
 * multisampled buffer needs. Size is in device pixels.
 */
export function framebufferBytes(widthPx: number, heightPx: number, samples: number): number {
  const px = widthPx * heightPx;
  return px * (8 * samples + (samples > 1 ? 4 : 0));
}

interface ImageLike {
  readonly width: number;
  readonly height: number;
  readonly data?: { readonly byteLength: number } | null;
}

function bytesOfTexture(t: TextureLike): number {
  if (!t.image) return 0;
  const { width, height, data } = t.image as ImageLike;
  if (t.isDepthTexture) return width * height * 4;
  if (data && !t.generateMipmaps) return data.byteLength;
  const bpp = data ? Math.round(data.byteLength / (width * height)) : 4;
  return textureBytes(width, height, bpp, t.generateMipmaps);
}

function isTexture(v: unknown): v is TextureLike {
  return typeof v === 'object' && v !== null && (v as { isTexture?: boolean }).isTexture === true;
}

export interface GpuCount {
  readonly geometry: number;
  readonly textures: number;
}

/**
 * Walks `objects` once each: every distinct buffer and every distinct texture is counted one time however many
 * meshes share it. `extraTextures` are ones a material holds only in a shader uniform. Morph targets are not vertex
 * buffers in WebGL 2: see `morphTextureBytes`.
 */
export function countGpu(objects: Iterable<ObjectLike>, extraTextures: Iterable<TextureLike> = []): GpuCount {
  const buffers = new Set<unknown>();
  const textures = new Set<TextureLike>(extraTextures);
  let geometry = 0;
  const add = (b: ArrayLike_ | undefined | null): void => {
    if (!b || buffers.has(b.array)) return;
    buffers.add(b.array);
    geometry += b.array.byteLength;
  };
  const attr = (a: AttributeLike): void => add(a.data ?? (a.array ? (a as ArrayLike_) : null));
  for (const o of objects) {
    const g = o.geometry;
    if (g) {
      add(g.index);
      for (const a of Object.values(g.attributes)) attr(a);
    }
    add(o.instanceMatrix);
    add(o.instanceColor);
    if (o.skeleton?.boneTexture) textures.add(o.skeleton.boneTexture);
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      for (const v of Object.values(m as Record<string, unknown>)) if (isTexture(v)) textures.add(v);
    }
  }
  let t = 0;
  for (const tex of textures) t += bytesOfTexture(tex);
  return { geometry, textures: t };
}

/**
 * The float texture three packs a geometry's morph targets into (WebGLMorphtargets): one RGBA32F texel per vertex for
 * each morphed attribute (position, then normal, then colour), wrapped at the device's largest texture side, one layer
 * per target.
 */
export function morphTextureBytes(g: GeometryLike, maxTextureSize: number): number {
  const m = g.morphAttributes;
  const targets = Math.max(m.position?.length ?? 0, m.normal?.length ?? 0, m.color?.length ?? 0);
  if (targets === 0) return 0;
  const perVertex = m.color?.length ? 3 : m.normal?.length ? 2 : 1;
  const texels = (g.attributes.position?.count ?? 0) * perVertex;
  const width = Math.min(texels, maxTextureSize);
  return width * Math.ceil(texels / maxTextureSize) * 16 * targets;
}

/**
 * One skinned character's own GPU bytes: the distinct buffers and textures of its meshes (body, ink hull, extras), the
 * bone texture they share, and its geometry's morph texture. `textures` are the ones its shader holds in uniforms.
 */
export function characterBytes(objects: Iterable<ObjectLike>, textures: Iterable<TextureLike>, geometry: GeometryLike, maxTextureSize: number): number {
  const c = countGpu(objects, textures);
  return c.geometry + c.textures + morphTextureBytes(geometry, maxTextureSize);
}
