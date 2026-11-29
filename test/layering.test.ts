import { describe, expect, it } from 'vitest';
import { all, SIM } from './fixtures/imports';

describe('layering', () => {
  it('the simulation never imports three, the renderer or the shell', () => {
    const bad = all.filter((i) => SIM.test(i.from) && (i.target === 'three' || i.target.startsWith('three/') || /^(render|shell)\//.test(i.target)));
    expect(bad.map((i) => `${i.from} imports ${i.spec}: the sim runs headless in Node; pass data through Game.frames instead`)).toEqual([]);
  });

  it('only sim/physics.ts imports Rapier', () => {
    const bad = all.filter((i) => i.target.startsWith('@dimforge/') && i.from !== 'sim/physics.ts');
    expect(bad.map((i) => `${i.from} imports ${i.spec}: ask sim/physics.ts through its Ground, Sweep or Physics ports`)).toEqual([]);
  });

  it('only src/render imports three', () => {
    const bad = all.filter((i) => (i.target === 'three' || i.target.startsWith('three/')) && !i.from.startsWith('render/'));
    expect(bad.map((i) => `${i.from} imports ${i.spec}: three.js lives in src/render only, so the engine stays replaceable`)).toEqual([]);
  });

  it('only sim/character.ts reads the glb or the sidecar wire shape', () => {
    const bad = all.filter((i) => i.target === 'sim/glb' && i.from !== 'sim/character.ts');
    expect(bad.map((i) => `${i.from} imports ${i.spec}: parseCharacter is the seam's one door; read Character instead`)).toEqual([]);
  });

  it('outside sim/anim, only the animator is imported for values', () => {
    const bad = all.filter((i) => i.target.startsWith('sim/anim/') && !i.from.startsWith('sim/anim/') && !i.typeOnly && i.target !== 'sim/anim/animator');
    expect(bad.map((i) => `${i.from} imports ${i.spec}: use createAnimator, or import type for the shapes`)).toEqual([]);
  });

  it('the rules above see real imports', () => {
    expect(all.length).toBeGreaterThan(20);
    expect(all.some((i) => i.target === 'sim/anim/animator')).toBe(true);
  });
});
