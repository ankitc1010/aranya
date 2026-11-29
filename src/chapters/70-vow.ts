import { play, type Hero, type PlayCtx } from '../story/api';
import hut, { VOW_MARKS, type VowMark } from '../world/vow/stage';
import { WEATHER } from '../world/vow/rain';

type S = PlayCtx<VowMark, Record<never, never>>;

const brothers = (s: S): { readonly ram: Hero<VowMark>; readonly laxman: Hero<VowMark> } =>
  s.hero.id === 'rama' ? { ram: s.hero, laxman: s.brother! } : { ram: s.brother!, laxman: s.hero };

const [HX, HZ] = VOW_MARKS.hut;

export default play({
  title: 'The vow',
  summary: 'At the empty hut in the rain, Ram vowed to find Ravana and bring Sita home.',
  brothers: true,
  world: hut,
  light: 'dusk',
  music: 'lament',
  marks: VOW_MARKS,
  beats: [
    {
      name: 'the vow',
      start: { hero: 'path', face: 'hut', brother: 'pathB' },
      *run(s) {
        const { ram, laxman } = brothers(s);
        WEATHER.rain = 0.25;
        s.swap(false);
        // At dusk they come back up the path to the hut, and the rain comes on.
        yield* s.scene(function* () {
          s.sound('rain');
          s.camera.wide('hut', { heading: 0, distance: 16, height: 6 });
          s.camera.dolly({ eye: [HX - 4, 2.2, HZ + 3], at: [VOW_MARKS.stand[0], 1.3, VOW_MARKS.stand[1]], fov: 42 }, 6);
          s.light('rain', 5);
          WEATHER.rain = 1;
          yield* s.all([ram.walkTo('stand', { face: 'hut' }), laxman.walkTo('beside', { face: 'hut' })]);
        });
        yield* s.film('vow', { captions: { c7: 'They came back to the hut in the rain. The fire she had kept was cold.' } });
        yield* s.scene(function* () {
          ram.place('stand', 'hut');
          laxman.place('beside', 'hut');
          s.camera.pan('hut', 'stand', 5, { zoom: [1.1, 1] });
          yield* ram.act('kneel', { hold: true });
          yield* s.wait(3);
          s.camera.closeUp(ram, { side: 25, distance: 1.6, seconds: 1.2 });
          yield* s.say('rama.grief', 'The hut stands, and she is not in it.');
          s.camera.dolly({ eye: [HX + 1.2, 0.8, HZ + 4.2], at: [HX, 0.3, VOW_MARKS.firepit[1]], fov: 38 }, 4);
          yield* s.say('rama.grief', 'Without her, heaven itself would be an empty house.');
          s.camera.overShoulder(laxman, ram, { side: 1, seconds: 1 });
          yield* s.say('rama.grief', 'Go home to Ayodhya, Laxman. Tell Bharata the kingdom is his to keep.');
          yield* s.wait(0.8);
          yield* laxman.walkTo(ram, { within: 1.2, face: ram });
          s.camera.closeUp(laxman, { side: -25, distance: 1.6, seconds: 0.01 });
          yield* s.say('laxman.calm', 'I will not go, and you will not stay here. Put grief away, brother. Stand up.');
          yield* s.say('laxman.calm', 'She was taken in the hour called Vinda. Jatayu said it. What is taken then is found again.');
          yield* s.wait(1.2);
          // He stands, and turns from the hut to the south.
          s.camera.twoShot(ram, laxman, { side: -1, distance: 4.2, height: 1.3, seconds: 1.5 });
          yield* ram.act('get_up');
          ram.face('south');
          laxman.face('south');
          yield* ram.act('idle');
          yield* s.wait(0.8);
          s.music('pursuit', { fade: 4 });
          s.camera.dolly({ eye: [VOW_MARKS.stand[0] + 0.6, 0.7, VOW_MARKS.stand[1] + 2.2], at: [VOW_MARKS.stand[0], 1.8, VOW_MARKS.stand[1]], fov: 40 }, 6);
          yield* s.say('rama.resolve', 'Hear me, earth and sky and every river between here and the sea.');
          yield* s.say('rama.resolve', 'I will find Ravana, wherever he hides her, and I will bring Sita home.');
          s.camera.closeUp(laxman, { side: 30, distance: 1.7, seconds: 1 });
          yield* s.say('laxman.calm', 'And I beside you, brother, to the sea and past it.');
          // The two of them from behind, the path south before them in the rain.
          s.camera.cut({ eye: [VOW_MARKS.stand[0] + 1, 2.2, VOW_MARKS.stand[1] - 5], at: [VOW_MARKS.south[0], 1.5, VOW_MARKS.south[1] + 6], fov: 48 });
          s.camera.dolly({ eye: [VOW_MARKS.stand[0] + 1, 5, VOW_MARKS.stand[1] - 9], at: [VOW_MARKS.south[0], 1, VOW_MARKS.south[1] + 10], fov: 52 }, 6);
          yield* s.all([ram.walkTo('south'), laxman.walkTo([VOW_MARKS.south[0] + 1.6, VOW_MARKS.south[1] - 0.6])]);
          yield* s.wait(1);
        });
        s.music(null, { fade: 3 });
        yield* s.card({
          title: 'Aranya',
          lines: ['The forest chapter ends here.', 'The search goes south.'],
          backdrop: { kind: 'film', film: 'passed' },
        });
      },
    },
  ],
});
