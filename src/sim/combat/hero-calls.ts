/**
 * The owner's open calls from DESIGN_COMBAT's "Open questions", each one line. The coordinator gave these defaults on
 * 2026-11-29; changing a call is changing its line here, and the systems that read it follow.
 *
 *   focus       Divya Drishti: a tap toggles it (`toggle`), or it runs while held (`hold`).       time.ts, hero brain
 *   upperFast   In slow motion Ram's upper track runs at twice the world's rate (true) or at it.  time.ts FOCUS
 *   dive        The shoot-dodge brings its own short slow: free, paid from the meter, or none.    time.ts
 *   cover       Cover is entered by pushing the stick into a wall, by Crouch, or automatically.   hero brain
 *   assistDrop  Aim assist lifts its pull to allow for arrow drop (true), or drop stays skill.    hero brain
 *   lastStand   Available each time health reaches zero (`every`) or once per checkpoint, from
 *               a meter of at least `minMeter`.                                                   world
 */
export const OWNER_CALLS = {
  focus: 'toggle' as 'toggle' | 'hold',
  upperFast: true as boolean,
  dive: 'free' as 'free' | 'meter' | 'none',
  cover: 'push' as 'push' | 'crouch' | 'auto',
  assistDrop: false as boolean,
  lastStand: { every: true as boolean, minMeter: 0 },
} as const;
