import { parseCharacter, type Character } from '../sim/character';
import type { ActorId } from '../sim/combat/actor';
import type { WorldFrame } from '../sim/combat/world';
import { createPose, sampleClip } from '../sim/pose';
import { placeProps, sampleGround } from '../sim/stage';
import stage from '../stages/01-clearing';
import { createRenderer, type Renderer } from './renderer';

/**
 * Dev-only harness: the clearing and the hero without the game. The hero stands at the spawn and turns slowly, with a
 * camera close behind and a little above him. `?still=<radians>` freezes the turn for screenshots, `?game` sizes the
 * canvas to the game's centre 60%, `?manual` leaves the drawing to the caller, `?clip=<name>&t=<seconds>` poses him
 * from a clip (rest pose without), `?face=<expression>` sets his face, and `?proof` hands the page to proof.ts.
 * Reads public/chars/rama.glb and rama.json, which belong to the seam worker and are never committed here.
 */
async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const [glb, sidecar] = await Promise.all([fetch('chars/rama.glb').then((r) => r.arrayBuffer()), fetch('chars/rama.json').then((r) => r.json() as Promise<unknown>)]);
  if (params.has('proof')) {
    await (await import('./proof')).proofPage(canvas, glb, sidecar);
    return;
  }
  const parsed = await parseCharacter(glb, sidecar, stage.hero.clips);
  if (!parsed.ok) throw new Error(`rama does not load: ${JSON.stringify(parsed.errors)}`);
  const character: Character = parsed.value;
  if (params.has('game')) Object.assign(canvas.style, { width: '60vw', margin: '0 auto' });

  const ground = sampleGround(stage);
  const placements = placeProps(stage, ground);
  const renderer: Renderer = await createRenderer(canvas, stage, { ground, placements }, { glb, character });

  const resize = () => renderer.resize(canvas.clientWidth, canvas.clientHeight);
  window.addEventListener('resize', resize);
  resize();

  const [sx, sz] = stage.spawn.at;
  const at: [number, number, number] = [sx, ground.heights[Math.floor(ground.res / 2) * ground.res + Math.floor(ground.res / 2)]!, sz];
  const pose = createPose(character.rig.names.length);
  const clip = (character.clips as Record<string, Character['clips'][keyof Character['clips']] | undefined>)[params.get('clip') ?? ''];
  if (clip) sampleClip(clip, Number(params.get('t') ?? 0), pose);
  else {
    pose.rot.set(character.rig.rest.rot);
    pose.pos.set(character.rig.rest.pos);
    pose.scl.set(character.rig.rest.scl);
  }
  const face = params.get('face') ?? 'neutral';
  const frame = (yaw: number): WorldFrame => {
    const height = 1.82;
    const pivot = [at[0], at[1] + 0.82 * height, at[2]] as const;
    const pitch = -0.17, arm = 3.1;
    const dir = [0, Math.sin(pitch), Math.cos(pitch)] as const;
    const hero = 1 as ActorId;
    return {
      tick: 0,
      hero,
      actors: [{ id: hero, faction: 'ayodhya', file: 'rama', pos: at, yaw, pose, face, move: 'loco', upper: null, health: 100 }],
      projectiles: [],
      camera: {
        eye: [pivot[0] - dir[0] * arm, pivot[1] - dir[1] * arm, pivot[2] - dir[2] * arm],
        target: [pivot[0], pivot[1] + 0.35, pivot[2]],
        fovY: 0.96,
      },
      focus: { scale: 1, meter: 0, mode: 'real' },
      props: new Map(),
      cues: [],
      events: [],
      hud: {
        health: 100, maxHealth: 100, meter: 0, lastStand: null, ready: {},
        label: { fire: 'quickDraw', dodge: 'roll', jump: 'jump', crouch: 'crouch' },
        reticle: { aiming: false, target: null, zone: null },
      },
    };
  };

  const still = params.get('still');
  const spin = () => (still === null ? performance.now() / 4000 : Number(still));
  const draw = (): void => {
    const f = frame(spin());
    renderer.draw({ prev: f, cur: f }, 1, []);
  };
  const w = window as unknown as Record<string, unknown>;
  w.__look = { draw, stats: () => renderer.stats(), frame, renderer, placements };
  w.__ready = true;
  if (params.has('manual')) return;
  const loop = (): void => {
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

main().catch((e: unknown) => {
  document.body.append(String(e instanceof Error ? e.stack : e));
  throw e;
});
