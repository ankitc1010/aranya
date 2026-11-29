import { play } from './api';
import clearing from '../stages/02-panchavati';
import sword from '../foes/sword';
import archer from '../foes/archer';

/**
 * The seam's example: one beat that uses each family of verbs once. It is not in the flow (src/chapters is); chapter
 * files copy its shape. Marks are metres on the world's ground, and the cast are story actors on film models.
 */
export default play({
  title: 'Example',
  world: clearing,
  light: 'morning',
  music: 'forest',
  marks: {
    hut: [0, -20],
    door: [0, -18],
    yard: [2, -14],
    edge: [3, 0],
    glade: [1, 16],
  },
  cast: {
    sita: { model: 'sita', at: 'door', face: 'yard' },
    deer: { model: 'deer', at: 'edge', face: 'yard' },
  },
  roster: [sword, archer],
  brothers: true,
  locked: ['fire'],
  beats: [
    {
      name: 'morning',
      start: { hero: 'yard', face: 'edge' },
      *run(s, { tutorial, guide }) {
        const { sita, deer } = s.cast;
        yield* s.scene(function* () {
          s.camera.wide('hut', { heading: 20, distance: 14, height: 6 });
          deer.act('graze', { loop: true });
          yield* s.caption('Panchavati, by the Godavari'); // new line
          s.camera.dolly({ eye: [-3, 1.7, -11], at: sita }, 3);
          yield* sita.walkTo([-1.2, -13], { face: deer });
          sita.lookAt(deer);
          s.camera.closeUp(sita, { side: 25 });
          yield* s.say('sita.delight', 'Look, by the trees. A deer, and all of it gold.');
          if (s.brother) {
            // No shot ordered: the director's coverage cuts to the speaker.
            yield* s.say('laxman.alert', 'No deer is made of gold, brother. This is a rakshasa’s craft.');
            yield* s.say('rama.calm', 'Then I will learn which. Stay with Sita, Laxman. Do not leave her.');
          }
          s.camera.overShoulder(s.hero, deer, { side: 1 });
          yield* sita.act('point', { hold: true });
          yield* deer.act('alert');
          s.camera.twoShot(s.hero, sita, { seconds: 1.2 });
          yield* s.say('rama.calm', 'Then I will learn which. Stay with Sita, Laxman. Do not leave her.');
          s.camera.orbit(s.hero, { radius: 4, height: 1.6, from: 200, to: 250, seconds: 3 });
          yield* s.wait(3);
          s.camera.track(deer, { offset: [2, 1.6, -4] });
          yield* deer.runTo('glade');
        });
        yield* tutorial.teach('move', 'Walk out after the deer');
        const pack = s.foes([{ category: sword, at: 'edge' }, { category: archer, at: [6, 4] }]);
        s.objective({ text: 'Clear the rakshasas', targets: pack }); // new line
        yield* tutorial.teach('fire', 'Loose an arrow'); // new line
        yield* pack.defeated();
        s.objective(null);
        yield* guide.lead(deer, ['glade'], { text: 'Follow the golden deer', stop: 'glade' });
      },
    },
  ],
});
