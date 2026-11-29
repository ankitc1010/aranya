import { play, type Hero, type PlayCtx, type Script, type Vec2, type Vec3 } from '../story/api';
import clearing, { JATAYU_MARKS, PYRE, type JatayuMark } from '../world/jatayu/stage';
import { WEATHER } from '../world/vow/rain';

const CAST = {
  jatayu: { model: 'jatayu', at: 'jatayu', face: 'wing' },
} as const;

type S = PlayCtx<JatayuMark, typeof CAST>;

/** He lies where he fell (or on the pyre), breathing, from a tick after the beat begins. */
function lie(s: S, on: Vec2 = JATAYU_MARKS.jatayu, height = 0): Script {
  return (function* () {
    yield* s.tick();
    // The runtime stands a walking actor on the ground and lifts his model by its floor: the film's lying Jatayu
    // has his floor FLOOR metres below him, so he is set down that far, held there as fliers are, in his lying loop.
    s.cast.jatayu.place(on, 'wing');
    yield* s.cast.jatayu.fly([[on[0], height + FLOOR, on[1]]], 0.1, { clip: 'lying', bank: false });
  })();
}

const brothers = (s: S): { readonly ram: Hero<JatayuMark>; readonly laxman: Hero<JatayuMark> } =>
  s.hero.id === 'rama' ? { ram: s.hero, laxman: s.brother! } : { ram: s.brother!, laxman: s.hero };

const [JX, JZ] = JATAYU_MARKS.jatayu;
/** public/assets/cast/jatayu.json's floorM. */
const FLOOR = -1.2;
/** The top of the stacked wood, where he is laid. */
const PYRE_TOP = 1.05;
/** His head, about a metre off the ground at the north end of him, where close shots look. */
const HEAD: Vec3 = [JX - 0.4, 0.6, JZ - 0.8];

export default play({
  title: 'Jatayu',
  summary: 'They found Jatayu with his wing cut, who told them she was taken south, and they lit his pyre.',
  brothers: true,
  world: clearing,
  light: 'red-sky',
  music: 'lament',
  marks: JATAYU_MARKS,
  cast: CAST,
  beats: [
    {
      name: 'the search',
      start: { hero: 'start', face: 'broken' },
      *run(s) {
        PYRE.state = 'none';
        WEATHER.rain = 0;
        yield* lie(s);
        const { ram, laxman } = brothers(s);
        yield* s.scene(function* () {
          s.sound('crickets');
          // High over the burnt ground first, the trail of broken trees running away south; then down to the brothers.
          s.camera.wide('broken', { heading: 0, distance: 22, height: 14 });
          s.camera.dolly({ eye: [JATAYU_MARKS.start[0] + 3, 2.4, JATAYU_MARKS.start[1] - 4], at: [JATAYU_MARKS.broken[0], 1, JATAYU_MARKS.broken[1]] }, 4.5);
          yield* s.wait(2.6);
          yield* s.all([ram.walkTo([JATAYU_MARKS.start[0] - 0.8, JATAYU_MARKS.start[1] + 2.5]), laxman.walkTo([JATAYU_MARKS.start[0] + 1, JATAYU_MARKS.start[1] + 2])]);
          laxman.lookAt(ram);
          // Low and close, under the crowns.
          s.camera.twoShot(laxman, ram, { side: 1, distance: 2.6, height: 0.3, seconds: 1.2 });
          yield* s.say('laxman.calm', 'Do not give way to grief, brother. We search while there is light.');
          ram.lookAt('broken');
          yield* s.wait(0.6);
        });
        s.bark(s.hero.id === 'rama' ? 'laxman.alert' : 'rama.concern', 'Broken trees. Feathers. Something fought here.', { seconds: 4 });
        yield* s.reach('wing', 'Follow the broken trees and the feathers', { within: 4.5 });
      },
    },

    {
      name: 'jatayu',
      start: { hero: 'wing', face: 'jatayu' },
      *run(s) {
        PYRE.state = 'none';
        WEATHER.rain = 0;
        const { ram, laxman } = brothers(s);
        const { jatayu } = s.cast;
        yield* lie(s);
        yield* s.scene(function* () {
          // Something huge in the ash ahead, its wing spread on the ground. Ram comes on with the bow up.
          s.camera.cut({ eye: [JX + 5, 1.2, JZ + 5], at: [JATAYU_MARKS.wing[0], 1.2, JATAYU_MARKS.wing[1]], fov: 38 });
          s.music(null, { fade: 1 });
          s.sound('wings');
          yield* s.all([ram.walkTo('near', { face: 'jatayu' }), laxman.walkTo('nearL', { face: 'jatayu' })]);
          s.camera.overShoulder(ram, jatayu, { side: 1, seconds: 1.2 });
          yield* ram.act('bow_draw');
          yield* ram.act('bow_aim', { hold: true });
          yield* s.say('rama.resolve', 'A rakshasa in a vulture’s shape, with blood on him. If he has fed on her, he dies here.');
          // His head comes up off the ground.
          s.camera.dolly({ eye: [JX - 4.2, 1.2, JZ - 4.6], at: HEAD, fov: 36 }, 2.2);
          yield* s.say('jatayu.speak', 'Do not kill me, child. Ravana has done it already.');
          s.camera.closeUp(ram, { side: 20, distance: 1.5, seconds: 0.01 });
          yield* ram.act('idle');
          ram.lookAt(HEAD);
          yield* s.say('rama.grief', 'Jatayu! It is Jatayu, Laxman.');
          s.music('lament', { fade: 2 });
        });
        s.objective({ text: 'Kneel beside Jatayu', at: 'kneel' });
        yield* s.reach('kneel', 'Kneel beside Jatayu', { within: 3.2 });
        s.objective(null);
        yield* s.scene(function* () {
          const kneeler = s.hero;
          const other = s.brother!;
          s.camera.cut({ eye: [JX + 3.2, 1.3, JZ + 4.6], at: [JX, 0.6, JZ], fov: 42 });
          yield* s.all([kneeler.walkTo('kneel', { face: HEAD }), other.walkTo('beside', { face: HEAD })]);
          kneeler.lookAt(HEAD);
          other.lookAt(HEAD);
          yield* kneeler.act('kneel', { hold: true });
          yield* s.wait(0.6);
          s.camera.closeUp(jatayu, { side: 25, distance: 5, seconds: 1.5 });
          yield* s.say('jatayu.speak', 'Ravana took her. I flew at him, and he cut my wing. South, child of Raghu. South.');
          yield* s.film('jatayu', {
            // The second comes up over the shot's last second: her hand, and the watchers on the hill.
            captions: { c6: ['The old king of the vultures fought Ravana in the air.', 'Sita let her ornaments fall, for whoever might carry word to Ram.'] },
          });
          s.camera.twoShot(kneeler, jatayu, { side: -1, distance: 4, height: 0.5, seconds: 0.01 });
          yield* s.wait(0.8);
          yield* s.say('rama.grief', 'Where has he taken her, Jatayu? Where does he live?');
          s.camera.dolly({ eye: [JX - 3.4, 0.9, JZ - 3.6], at: HEAD, fov: 32 }, 6);
          yield* s.say('jatayu.dying', 'He took her in the hour called Vinda. What is taken in that hour comes back to its owner. He did not know it.');
          yield* s.say('jatayu.dying', 'He is the son of Vishravas… brother to Kubera…');
          s.light('dusk', 8);
          yield* s.say('jatayu.dying', 'My eyes fail. I see trees of gold.');
          yield* s.say('jatayu.dying', 'Tell Dasharatha’s son… I held him as long as I could.');
          // He dies: the last of his feathers lift on the wind.
          s.fx('feathers', 'jatayu', { size: 3 });
          s.sound('wings');
          s.camera.wide('jatayu', { heading: 200, distance: 9, height: 6, seconds: 3 });
          yield* s.wait(2.5);
          s.camera.closeUp(ram, { side: 30, distance: 1.6, seconds: 1.2 });
          yield* s.say('rama.grief', 'He was my father’s friend. He gave his life for her.');
          yield* s.say('rama.grief', 'Even among the birds, Laxman, there are those who keep faith and give shelter.');
          s.camera.twoShot(ram, laxman, { side: 1, distance: 2.8, height: 0.4, seconds: 1.5 });
          yield* s.say('rama.grief', 'He is to me as our father was. Bring wood. We will give him his fire.');
          yield* kneeler.act('idle');
          yield* s.wait(0.6);
        });
      },
    },

    {
      name: 'the pyre',
      start: { hero: 'kneel', face: 'pyre', brother: 'beside' },
      *run(s) {
        WEATHER.rain = 0;
        // He lies on the pyre now; they built it while the light went.
        PYRE.state = 'built';
        yield* lie(s, JATAYU_MARKS.pyre, PYRE_TOP);
        s.light('dusk', 2);
        s.objective({ text: 'Light the pyre', at: 'byPyre' });
        yield* s.reach('byPyre', 'Light the pyre', { within: 3.5 });
        s.objective(null);
        const { ram, laxman } = brothers(s);
        yield* s.scene(function* () {
          const [px, pz] = JATAYU_MARKS.pyre;
          s.camera.cut({ eye: [px - 3, 1.4, pz + 4.5], at: [px, 0.9, pz], fov: 40 });
          yield* s.all([ram.walkTo('byPyre', { face: 'pyre' }), laxman.walkTo([JATAYU_MARKS.byPyre[0] - 2.2, JATAYU_MARKS.byPyre[1] + 0.6], { face: 'pyre' })]);
          // The fire takes.
          PYRE.state = 'lit';
          PYRE.litAt = -1;
          s.fx('flash', 'pyre', { size: 4 });
          s.fx('embers', 'pyre', { size: 6, seconds: 12 });
          s.sound('flame_up');
          s.camera.shake(0.06, 0.5);
          s.camera.pan('byPyre', 'pyre', 4, { zoom: [1.05, 0.92] });
          yield* s.wait(4);
          s.camera.closeUp(ram, { side: -30, distance: 1.7, seconds: 1 });
          yield* s.say('rama.grief', 'Go, king of birds, to the worlds of those who give their lives for another.');
          s.camera.orbit('pyre', { radius: 6, height: 2.4, from: 160, to: 230, seconds: 9, fov: 44 });
          yield* s.say('rama.grief', 'To the worlds of those who keep the fire, and of those who do not turn back in battle.');
          // The rain comes on, over the fire.
          s.light('rain', 6);
          WEATHER.rain = 0.5;
          s.sound('rain');
          yield* s.wait(1.5);
          s.camera.twoShot(laxman, ram, { side: 1, distance: 2.8, height: 0.4, seconds: 1.5 });
          laxman.lookAt(ram);
          yield* s.say('laxman.grief', 'The Godavari is near, brother. Let us give him water, as sons do.');
          WEATHER.rain = 1;
          s.camera.wide('pyre', { heading: 20, distance: 14, height: 7, seconds: 4 });
          yield* s.wait(2);
        });
      },
    },
  ],
});
