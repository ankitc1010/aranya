import { play, type Group, type Hero, type PlayCtx, type Script, type Task, type Vec2, type Vec3 } from '../story/api';
import chase, { THORN_WALLS } from '../world/chase/stage';
import { along, CHASE_MARKS, SHIP_UP, type ChaseMark } from '../world/chase/lane';
import archer from '../foes/archer';
import brute from '../foes/brute';
import spear from '../foes/spear';
import sword from '../foes/sword';

type S = PlayCtx<ChaseMark, typeof CAST>;

const CAST = {
  ship: { model: 'pushpaka', at: 'sky' },
} as const;

/** Ram and Laxman, whichever of them the player leads. */
const brothers = (s: S): { readonly ram: Hero<ChaseMark>; readonly laxman: Hero<ChaseMark> } =>
  s.hero.id === 'rama' ? { ram: s.hero, laxman: s.brother! } : { ram: s.brother!, laxman: s.hero };

/** A ground point lifted `y` above the ground: a camera's eye. */
const up = (p: Vec2, y: number): Vec3 => [p[0], y, p[1]];

/**
 * The Pushpaka keeps ahead of the brothers down the lane, `ahead` metres, as the archive's pursuit did: always out of
 * reach, its fire falling behind it (the world's shipFire). Stops when the beat ends.
 */
function shipAhead(s: S, ahead = 34): void {
  s.fork(function* (): Script {
    for (;;) {
      const z = s.hero.pos()[2] + ahead;
      // Low enough to sit in the top of the running camera's frame.
      yield* s.cast.ship.fly([[along(z)[0], CHASE_HEIGHT, z]], 1.2, { bank: true });
    }
  });
}

/** The ship's height over the lane while they run under it. */
const CHASE_HEIGHT = 9;

/** The ship holds over a place: a fight it waits out. */
function shipHolds(s: S, over: ChaseMark): void {
  s.fork(function* (): Script {
    yield* s.cast.ship.fly([over], 2.5, { bank: true });
  });
}

const passed = (s: S, z: number) => s.hero.pos()[2] > z;

/** Further apart than this, the brother left behind is brought up the lane. */
const APART = 24;

/**
 * Keeps the brothers together down the lane. The brother the AI drives does not leap and can be left behind a log
 * or a wall of thorns; when the two are APART metres apart, the one further back is set down on the lane a few
 * metres behind the other, behind the camera, and runs up into view. A swap then never lands the player far back.
 */
function keepTogether(s: S): void {
  const other = s.brother;
  if (other === null) return;
  s.fork(function* (): Script {
    for (;;) {
      yield* s.wait(0.5);
      const a = s.hero.pos(), b = other.pos();
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) < APART) continue;
      const [back, front] = a[2] < b[2] ? [s.hero, other] : [other, s.hero];
      const z = front.pos()[2] - 7;
      back.place(along(z, 1.5), along(z + 10));
    }
  });
}

/**
 * 'After the Pushpaka' to the next beat's start: done once he crosses the lane there, wherever across its width, so
 * a player running the far side of the gully never has to find a point.
 */
function onward(s: S, mark: ChaseMark): Script {
  return (function* () {
    s.objective({ text: 'After the Pushpaka', at: mark });
    yield* s.until(() => passed(s, s.at(mark)[2] - 1));
    s.objective(null);
  })();
}

/**
 * For test/s4/play.mjs, which steers a thumb through the fights: the living demons' places, each tick, into the probe
 * it defines before the page loads. Without the probe (the game) this does nothing.
 */
let watching: Task | null = null;
function watchFoes(s: S, groups: readonly Group<ChaseMark>[]): void {
  const probe = (globalThis as { __s4probe?: { foes?: readonly Vec3[] } }).__s4probe;
  if (probe === undefined) return;
  watching?.cancel();
  watching = s.fork(function* (): Script {
    for (;;) {
      probe.foes = groups.flatMap((g) => g.members.filter((f) => f.alive()).map((f) => f.pos()));
      if (probe.foes.length === 0) return;
      yield* s.tick();
    }
  });
}

export default play({
  title: 'The chase',
  summary: 'They ran south under a red sky after the Pushpaka, through fire, thorns and ambush, and lost it over the ridge.',
  brothers: true,
  world: chase,
  light: 'red-sky',
  music: 'pursuit',
  marks: CHASE_MARKS,
  cast: CAST,
  roster: [sword, archer, spear, brute],
  beats: [
    {
      name: 'the empty hut',
      start: { hero: 'yard', face: 'hut', brother: 'meet', cast: { ship: 'sky' } },
      *run(s) {
        const { ram, laxman } = brothers(s);
        const { ship } = s.cast;
        s.music(null, { fade: 0.5 });
        yield* s.scene(function* () {
          s.sound('wind');
          // They come back up the lane at a run, into the yard, and stop.
          ram.place(along(-80, -0.8), 'hut');
          laxman.place(along(-79, 1.4), 'hut');
          s.camera.wide('hut', { heading: 0, distance: 18, height: 8 });
          s.camera.dolly({ eye: up(along(-82, 3.5), 2.2), at: [CHASE_MARKS.hut[0], 1.6, CHASE_MARKS.hut[1]] }, 4.5);
          yield* s.all([ram.runTo('yard', { face: 'hut' }), laxman.runTo('meet', { face: 'hut' })]);
          s.hero.lookAt('door');
          s.camera.closeUp(s.hero, { side: 28, distance: 1.6, seconds: 0.8 });
          yield* s.say(`${s.hero.id}.grief`, 'Sita? Sita!');
          // The empty doorway, over his shoulder; he walks toward it, and the camera finds what lies in the dust.
          s.camera.overShoulder(ram, 'door', { side: 1, seconds: 1.2 });
          yield* ram.walkTo('door', { within: 3.2 });
          s.camera.cut({ eye: [CHASE_MARKS.seat[0] + 2.2, 1.1, CHASE_MARKS.seat[1] + 2.4], at: [CHASE_MARKS.seat[0], 0.2, CHASE_MARKS.seat[1]] });
          yield* s.wait(1.2);
          s.camera.dolly({ eye: [CHASE_MARKS.flowers[0] - 1.8, 0.9, CHASE_MARKS.flowers[1] + 2.2], at: [CHASE_MARKS.flowers[0], 0.1, CHASE_MARKS.flowers[1]] }, 5);
          ram.lookAt('seat');
          yield* s.say('rama.grief', 'Her seat is thrown down. The flowers she gathered lie in the dust.');
          // To the trees that stood over the yard: low, looking up past him into their branches.
          ram.face([CHASE_MARKS.hut[0] - 8, CHASE_MARKS.hut[1] - 3]);
          ram.lookAt([CHASE_MARKS.hut[0] - 8, 5, CHASE_MARKS.hut[1] - 3]);
          s.camera.orbit(ram, { radius: 3.2, height: 0.6, from: 120, to: 175, seconds: 6, fov: 50 });
          yield* s.say('rama.grief', 'Ashoka, kadamba, you stood here and saw. Tell me where she has gone!');
          yield* s.wait(0.6);
          // Laxman at the line he drew, broken.
          s.camera.closeUp(laxman, { side: -30, distance: 1.8, seconds: 1 });
          laxman.lookAt([CHASE_MARKS.hut[0], 0, CHASE_MARKS.hut[1] + 4.6]);
          yield* laxman.act('kneel', { hold: true });
          yield* s.say('laxman.grief', 'I should not have left her, brother.');
          s.camera.dolly({ eye: [CHASE_MARKS.hut[0] + 1.5, 0.5, CHASE_MARKS.hut[1] + 6.5], at: [CHASE_MARKS.hut[0], 0, CHASE_MARKS.hut[1] + 4.6], fov: 45 }, 2.5);
          s.fx('rekha', [CHASE_MARKS.hut[0], CHASE_MARKS.hut[1] + 4.6], { size: 1, seconds: 2 });
          yield* s.say(s.hero.id === 'rama' ? 'laxman.grief' : 'rama.concern', 'The line is broken, and the ground with it. Look, south, in the sky!');
          // South, over the burning trees: the ship, and her voice from it.
          yield* laxman.act('idle');
          ram.face('look');
          laxman.face('look');
          ram.lookAt(ship);
          laxman.lookAt(ship);
          s.camera.cut({ eye: up(along(-91, -2.6), 1.4), at: ram, fov: 40 });
          s.camera.dolly({ eye: up(along(-90, -2), 1.5), at: ship, fov: 32 }, 3);
          s.sound('rumble');
          yield* ship.fly([[CHASE_MARKS.sky[0], SHIP_UP + 4, CHASE_MARKS.sky[2]], [along(-70)[0], SHIP_UP + 2, -70]], 3.2, { bank: true });
          s.camera.closeUp(ship, { side: 160, distance: 14, seconds: 0.01, fov: 28 });
          yield* s.say('sita.fear', 'Ha Rama! Ha Lakshmana!');
          yield* s.wait(0.5);
          // Ram, the bow in his hand, and the music comes in.
          s.camera.closeUp(ram, { side: 20, distance: 1.4, seconds: 0.01 });
          s.music('pursuit', { fade: 0.3 });
          s.camera.shake(0.08, 0.4);
          s.fork(function* () {
            yield* ram.act('bow_draw');
          });
          yield* s.say('rama.resolve', 'Ravana. Run, Laxman!');
          s.camera.track(s.hero, { offset: [0.9, 2, -4.2], seconds: 0.8 });
          yield* s.wait(0.6);
        });
      },
    },

    {
      name: 'fire and trees',
      start: { hero: 'yard', face: 'look', brother: 'meet', cast: { ship: 'overBrake' } },
      *run(s) {
        keepTogether(s);
        shipAhead(s);
        s.fork(function* () {
          yield* s.wait(1.2);
          s.bark('laxman.alert', 'Fire falls from the ship, brother. Keep moving!');
        });
        yield* onward(s, 'brake');
      },
    },

    {
      name: 'thorns',
      start: { hero: 'brake', face: 'overBrake', cast: { ship: 'overBrake' } },
      *run(s) {
        keepTogether(s);
        shipAhead(s);
        const [first, second] = THORN_WALLS;
        yield* s.until(() => passed(s, first!.z - 9));
        s.objective({ text: 'Cut through the thorns', at: 'thornsA' });
        yield* s.until(() => passed(s, first!.z + 2));
        s.objective(null);
        s.bark('rama.concern', 'Something fell from the ship. It shines in the grass.');
        yield* s.until(() => passed(s, second!.z - 9));
        s.objective({ text: 'Cut through the thorns', at: 'thornsB' });
        yield* s.until(() => passed(s, second!.z + 2));
        s.objective(null);
        yield* onward(s, 'hollow');
      },
    },

    {
      name: 'ambush',
      start: { hero: 'hollow', face: 'overHollow', cast: { ship: 'overHollow' } },
      *run(s) {
        keepTogether(s);
        // The ship hangs over the fight; the squad was set here to hold them.
        shipHolds(s, 'overAmbush');
        s.bark('rama.resolve', 'They were set here to hold us. Through them, Laxman!');
        // Three bands, each coming on as the one before thins: the front, men round both flanks, the rear guard.
        const front = s.foes([
          { category: sword, at: along(-3, -5) }, { category: sword, at: along(-1, 6), role: 'flank' },
          { category: spear, at: along(2) }, { category: archer, at: along(5, -9) }, { category: archer, at: along(6, 8) },
        ]);
        watchFoes(s, [front]);
        s.objective({ text: 'Fight through the ambush', targets: front });
        yield* s.until(() => front.alive() <= 2);
        const flank = s.foes([{ category: sword, at: along(-15, -7), role: 'flank' }, { category: sword, at: along(-14, 7), role: 'flank' }, { category: brute, at: along(5) }]);
        watchFoes(s, [front, flank]);
        s.objective({ text: 'Fight through the ambush', targets: [...front.members, ...flank.members] });
        yield* s.until(() => flank.alive() <= 1);
        const rear = s.foes([{ category: spear, at: along(6, -4) }, { category: spear, at: along(6.5, 4) }, { category: archer, at: along(9, 0) }, { category: brute, at: along(7) }]);
        watchFoes(s, [front, flank, rear]);
        s.objective({ text: 'Fight through the ambush', targets: [...front.members, ...flank.members, ...rear.members] });
        yield* s.all([front.defeated(), flank.defeated(), rear.defeated()]);
        s.objective(null);
        yield* onward(s, 'bank');
      },
    },

    {
      name: 'the river',
      start: { hero: 'bank', face: 'overFord', cast: { ship: 'overFord' } },
      *run(s) {
        keepTogether(s);
        shipAhead(s, 26);
        s.fork(function* () {
          yield* s.wait(0.8);
          s.bark('rama.grief', 'Godavari! You saw her carried over you. Speak!');
          yield* s.wait(4.5);
          s.bark('laxman.grief', 'The river fears him, brother. It will not answer.');
        });
        yield* s.until(() => passed(s, CHASE_MARKS.farBank[1] - 4.5));
        const guard = s.foes([
          { category: sword, at: along(CHASE_MARKS.farBank[1] + 4, 2.4) },
          { category: spear, at: along(CHASE_MARKS.farBank[1] + 5, -3) },
        ]);
        watchFoes(s, [guard]);
        s.objective({ text: 'They hold the far bank', targets: guard });
        yield* guard.defeated();
        s.objective(null);
        yield* onward(s, 'rise');
      },
    },

    {
      name: 'the last run',
      start: { hero: 'rise', face: 'overRise', cast: { ship: 'overRise' } },
      *run(s) {
        keepTogether(s);
        shipAhead(s);
        const wall = THORN_WALLS[2]!;
        const bowmen = s.foes([
          { category: archer, at: along(63, -3.4) },
          { category: archer, at: along(64, 3) },
        ]);
        watchFoes(s, [bowmen]);
        yield* s.until(() => passed(s, wall.z - 9));
        s.objective({ text: 'Cut through the thorns', at: 'thornsC' });
        yield* s.until(() => passed(s, wall.z + 2));
        s.objective({ text: 'Bowmen behind the thorns', targets: bowmen });
        yield* bowmen.defeated();
        s.objective('After the Pushpaka');
        yield* s.until(() => passed(s, 66));
        const last = s.foes([
          { category: brute, at: 'lastFoes' },
          { category: sword, at: along(75, -4) },
        ]);
        watchFoes(s, [last]);
        s.objective({ text: 'The last of them bar the way', targets: last });
        yield* last.defeated();
        s.objective(null);
        yield* onward(s, 'ridgeFoot');
      },
    },

    {
      name: 'the ridge',
      start: { hero: 'ridgeFoot', face: 'overRidge', cast: { ship: 'overRidge' } },
      *run(s) {
        const { ram, laxman } = brothers(s);
        const { ship } = s.cast;
        yield* s.scene(function* () {
          // Up onto the ridge at a run, to its edge, as the ship clears it.
          s.camera.track(s.hero, { offset: [1.2, 2.2, -4.5] });
          yield* s.all([ram.runTo('ridgeL', { face: 'beyond' }), laxman.runTo('ridgeR', { face: 'beyond' })]);
          // Wide, from below the edge: the two of them small against the sky, the ship going away over the plain.
          s.camera.cut({ eye: [CHASE_MARKS.ridge[0] - 9, 5, CHASE_MARKS.ridge[1] - 11], at: [CHASE_MARKS.ridge[0] + 4, 6, CHASE_MARKS.ridge[1] + 30], fov: 50 });
          ram.lookAt(ship);
          laxman.lookAt(ship);
          s.sound('wind');
          s.fork(function* () {
            yield* s.wait(2.2);
            s.camera.overShoulder(ram, ship, { side: 1, seconds: 3 });
          });
          yield* ship.fly(['overRidge', [CHASE_MARKS.beyond[0] - 3, 26, 150], 'beyond'], 7, { bank: true });
          ship.show(false);
          s.music(null, { fade: 2 });
          // The sky where the ship was, empty, before anyone speaks.
          s.camera.dolly({ eye: [CHASE_MARKS.ridge[0], 3.2, CHASE_MARKS.ridge[1] - 1], at: [CHASE_MARKS.ridge[0] + 3, 14, CHASE_MARKS.ridge[1] + 60], fov: 55 }, 2.5);
          yield* s.wait(2);
          s.camera.closeUp(laxman, { side: 30, distance: 1.7, seconds: 1.2 });
          yield* s.say('laxman.grief', 'Gone. Over the ridge, and faster than any bird.');
          yield* s.wait(0.6);
          s.music('lament', { fade: 3 });
          ram.lookAt(null);
          laxman.lookAt(ram);
          s.camera.twoShot(ram, laxman, { side: -1, distance: 4, height: 1.4, seconds: 1.5 });
          yield* s.say('rama.grief', 'She let these fall for us to find: Sita’s anklet, Sita’s armlet, Sita’s earring.');
          s.camera.closeUp(laxman, { side: -25, distance: 1.5, seconds: 0.01 });
          yield* s.say('laxman.grief', 'The anklet I know. I bowed at her feet each morning.');
          s.camera.closeUp(ram, { side: 35, distance: 2, seconds: 0.01 });
          ram.face('beyond');
          yield* s.say('rama.grief', 'I was gentle, and I wished the world well. The gods have taken it for weakness.');
          s.camera.dolly({ eye: [CHASE_MARKS.ridgeL[0] + 0.8, 0.9, CHASE_MARKS.ridgeL[1] + 1.4], at: [CHASE_MARKS.ridgeL[0], 1.9, CHASE_MARKS.ridgeL[1]], fov: 38 }, 3);
          yield* ram.act('bow_aim', { hold: true });
          s.camera.shake(0.05, 0.6);
          yield* s.say('rama.resolve', 'If they do not give her back, I will leave them no world to rule.');
          // Laxman steps in to him.
          yield* laxman.walkTo(ram, { within: 1.1, face: ram });
          s.camera.overShoulder(ram, laxman, { side: -1, seconds: 0.8 });
          yield* s.say('laxman.calm', 'This is not you, brother. The moon keeps its light and the earth its patience. Keep yours.');
          s.camera.overShoulder(laxman, ram, { side: 1, seconds: 0.01 });
          yield* s.say('laxman.calm', 'One has wronged you. Do not burn the worlds for the fault of one. Find him.');
          yield* ram.act('idle');
          ram.lookAt(laxman);
          yield* s.wait(1);
          ram.face('beyond');
          ram.lookAt('beyond');
          s.camera.dolly({ eye: [CHASE_MARKS.ridge[0], 2.4, CHASE_MARKS.ridge[1] - 6], at: [CHASE_MARKS.ridge[0], 2, CHASE_MARKS.ridge[1] + 40], fov: 45 }, 5);
          yield* s.say('rama.resolve', 'South. He carries her south. Then south we go.');
          yield* s.wait(1.2);
        });
      },
    },
  ],
});

