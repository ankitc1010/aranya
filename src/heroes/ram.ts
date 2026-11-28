import { defineHero } from '../sim/hero';

/**
 * Ram. Until C1 delivers, public/chars/rama.glb and rama.json are the placeholder, baked by tools/placeholder to the
 * sidecar shape C1's bake writes (C1 names Ram `rama`). Swapping Ram in is copying C1's two files over them; this
 * file does not change.
 *
 * A tap of A draws and looses. A dash cuts the draw anywhere and the release once the arrow has gone.
 */
export default defineHero({
  file: 'rama',
  clips: {
    bow_draw: { need: 'required' },
    bow_release: { need: 'required' },
  },
  dash: { distance: 4.2, duration: 0.3, iframes: [0.02, 0.22], cooldown: 0.12 },
  attack: [
    // The arm comes up over the draw's third of a second, so the body takes a tenth to blend into it, not a dash's twentieth.
    { clip: 'bow_draw', blend: 0.1, active: null, dashCancel: [0, 'end'], moveCancel: 'end', next: { on: 'auto' } },
    {
      clip: 'bow_release',
      active: { event: 'release' },
      reach: { kind: 'ray', range: 30 },
      dashCancel: [{ event: 'release' }, 'end'],
      moveCancel: { event: 'release', plus: 0.15 },
    },
  ],
});
