import { play } from '../story/api';
import ram from '../heroes/ram';
import { panchavati } from '../world/panchavati/world';
import { MARKS } from '../world/panchavati/layout';

/**
 * The abduction, on both paths: the film, framed in the game. Before it, Sita alone at the door inside the burning
 * line, the forest gone quiet and a mendicant's bell coming up the trail. After it, the yard empty, her ashoka
 * flowers spilled where the ground was torn, and the Pushpaka going south over the trees.
 */
export default play({
  title: 'The abduction',
  summary: 'A mendicant came to the door of the hut, and Sita stepped across the line.', // new line
  world: panchavati({ heroes: [ram], at: 'clearing', face: 'hut' }),
  light: 'morning',
  marks: {
    ...MARKS,
    away: [44, 40],
    sitaAshoka: [-32.4, -34.6],
    bell: [-27.5, -25],
    sky0: [-38, -34],
    sky1: [-20, -60],
    sky2: [0, -120],
    flowers: [-36.4, -33.6],
  },
  cast: {
    sita: { model: 'sita', at: 'door', face: 'yard' },
    pushpaka: { model: 'pushpaka', at: 'sky0', hidden: true },
  },
  beats: [
    {
      name: 'alone',
      start: { hero: 'away', face: 'clearing', cast: { sita: { at: 'door', face: 'yard' } } },
      *run(s) {
        const { sita, pushpaka } = s.cast;
        s.hero.show(false);
        yield* s.scene(function* () {
          s.music(null);
          s.fx('rekha', 'hut', { size: 7.5, seconds: 40 });
          // The line burns low round the hut, and Sita waits inside it.
          s.camera.wide('hut', { heading: 210, distance: 18, height: 9 });
          s.camera.orbit('hut', { radius: 15, height: 6, from: 200, to: 245, seconds: 7 });
          yield* s.caption('The hut stood alone inside the line.'); // new line
          yield* s.wait(1);
          s.camera.closeUp(sita, { side: 25, distance: 2.2, seconds: 1.2 });
          sita.lookAt('edge');
          yield* s.wait(1.6);
          // The birds stop. Out of the trees comes a bell, as a mendicant's does.
          s.sound('wind');
          s.camera.overShoulder(sita, 'bell', { side: 1, seconds: 2 });
          yield* s.wait(1.2);
          s.sound('temple_bell');
          s.fx('smoke', 'bell', { size: 1.6, seconds: 4 });
          yield* s.wait(1.4);
          s.sound('temple_bell', { volume: 0.8 });
          s.camera.closeUp(sita, { side: -20, distance: 1.6, seconds: 1 });
          yield* sita.act('lookup');
          yield* s.wait(1);
        });

        s.music('maya');
        // On Laxman's path the player has just drawn the line, so the film's shot of it is left out.
        yield* s.film('abduction', {
          from: s.lead === 'laxman' ? 'c4' : 'c3',
          captions: {
            c3: 'Laxman drew a line of fire round the hut, and went to find his brother.',
            c4: ['A mendicant came to the door, and his shadow had ten heads.', 'Sita saw only a guest, and a guest must be fed. She stepped across the line.'],
            c5: ['Ravana tore the ground loose, line and all, and rose with her into the sky.', 'She called to the trees and to the Godavari: tell Ram that Ravana has taken me.'],
          },
        });

        yield* s.scene(function* () {
          // The yard after: no one at the door, the flowers she gathered spilled on the ground, and the Pushpaka going south.
          sita.show(false);
          s.music('lament', { fade: 3 });
          s.camera.cut({ eye: [-35.5, 1.1, -31.5], at: 'door' });
          s.fx('dust', 'flowers', { size: 2, seconds: 3 });
          s.sound('wind');
          yield* s.wait(2.5);
          s.camera.dolly({ eye: [-34, 0.8, -30.5], at: [-28, 14, -52] }, 4);
          pushpaka.show(true);
          s.fork(function* () {
            yield* pushpaka.fly([[-38, 26, -34], [-20, 34, -60], [0, 42, -120]], 9, { bank: true });
          });
          yield* s.wait(4.5);
          yield* s.caption('South, over the trees, toward the sea.'); // new line
          yield* s.wait(2);
        });
      },
    },
  ],
});
