import { defineHero } from '../sim/hero';

/**
 * Ram. Until C1 delivers, public/chars/ram.glb and ram.json are the placeholder, baked to the same seam with its
 * clips renamed to these names (source and licence in public/chars/CREDITS.md). Swapping Ram in is replacing
 * those two files; this one does not change.
 *
 * A tap of A draws and looses. A dash cuts the draw anywhere and the release once the arrow has gone.
 */
export default defineHero({
  file: 'ram',
  clips: {
    bow_draw: { need: 'required' },
    bow_release: { need: 'required' },
  },
  dash: { distance: 4.2, duration: 0.3, iframes: [0.02, 0.22], cooldown: 0.12 },
  attack: [
    { clip: 'bow_draw', active: null, dashCancel: [0, 'end'], moveCancel: 'end', next: { on: 'auto' } },
    {
      clip: 'bow_release',
      active: { event: 'release' },
      reach: { kind: 'ray', range: 30 },
      dashCancel: [{ event: 'release' }, 'end'],
      moveCancel: { event: 'release', plus: 0.15 },
    },
  ],
});
