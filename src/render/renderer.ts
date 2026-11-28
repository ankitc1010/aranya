import type { Character } from '../sim/character';
import type { Frame } from '../sim/game';
import type { Cue } from '../sim/mechanic';
import type { Heightfield, Placement, PropKind, StageDef } from '../sim/stage';

/**
 * The only three.js in the game, with toon.ts. It draws what the simulation produced and decides nothing: the pose,
 * the camera and every prop's pose arrive in `Frame`s. Skinning is the one animation feature it uses, which is why
 * the engine bakeoff can replace this folder without touching src/sim.
 *
 * The hero: GLTFLoader parses the same .glb bytes the simulation read. Its skeleton's bones are the skin's joints in
 * skin order, the order `Joint` indexes; at load it checks the names match `character.rig.names` one by one and
 * refuses to start if they do not.
 */
export interface Renderer {
  /** Draws between the last two ticks; `alpha` is where the wall clock sits between them. */
  draw(frames: { readonly prev: Frame; readonly cur: Frame }, alpha: number, cues: readonly Cue[]): void;
  /** The game view's size in CSS px. The canvas renders at min(devicePixelRatio, 2). */
  resize(width: number, height: number): void;
  stats(): RenderStats;
}

export interface RenderStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Textures (with mips) plus geometry buffers we uploaded, in bytes: the browser does not report GPU memory. */
  readonly gpuBytes: number;
}

interface PropArt {
  readonly url: string;
  readonly ink: boolean;
  /** Instances beyond this distance are not drawn (grass) or swap to a card (trees). */
  readonly far: number;
}

/** Every prop kind's art, CC0, sources in public/props/CREDITS.md. A new PropKind fails the build here until it has art. */
export const PROP_ART = {
  tree: { url: 'props/tree.glb', ink: true, far: 90 },
  rock: { url: 'props/rock.glb', ink: true, far: 90 },
  bush: { url: 'props/bush.glb', ink: true, far: 45 },
  grass: { url: 'props/grass.glb', ink: false, far: 28 },
  post: { url: 'props/post.glb', ink: true, far: 90 },
} as const satisfies Record<PropKind, PropArt>;

export async function createRenderer(
  canvas: HTMLCanvasElement,
  stage: StageDef,
  world: { readonly ground: Heightfield; readonly placements: readonly Placement[] },
  hero: { readonly glb: ArrayBuffer; readonly character: Character },
): Promise<Renderer> {
  // draw(prev, cur, alpha):
  //   hero root: lerp pos, shortest-arc lerp yaw
  //   pose: per joint nlerp(prev.rot, cur.rot, alpha) into bones[i].quaternion; hips position lerp
  //   camera: lerp eye and target, then lookAt; a shake cue adds a decaying render-only offset
  //   props: one InstancedMesh per kind; mechanics' poses overwrite their instances' matrices
  throw new Error('not implemented');
}
