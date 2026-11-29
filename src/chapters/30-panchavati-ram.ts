import { play, type Vec2 } from '../story/api';
import ram from '../heroes/ram';
import shade from '../foes/shade';
import maricha from '../foes/maricha';
import sword from '../foes/sword';
import spear from '../foes/spear';
import archer from '../foes/archer';
import { panchavati } from '../world/panchavati/world';
import { MARKS, ring } from '../world/panchavati/layout';

/**
 * Chapter 1 on Ram's path. The morning at the leaf hut, the hunt for the golden deer down the trail (a fallen tree,
 * the brook, the bamboo), the shades at the brook, the rakshasas in the bamboo, the ring of illusions in the glade that
 * Divya Drishti breaks, and Maricha revealed in the clearing and fought. His dying cry is Ram's voice; Ram runs back
 * and meets Laxman on the trail.
 */
const GLADE_RING = ring(MARKS.glade, 7, 3, 0.5);
/** Where Maricha fell, for his cry in the next beat; a fresh start there puts him in the clearing. */
let fell: Vec2 | null = null;
const MIRAGE = ring(MARKS.glade, 9.5, 5, 0.1);

export default play({
  title: 'Panchavati',
  summary: 'Ram followed the golden deer into the forest, and the deer cried out in his voice.',
  for: 'rama',
  world: panchavati({ heroes: [ram], at: 'yard', face: 'edge' }),
  light: 'morning',
  music: 'forest',
  marks: {
    ...MARKS,
    deerHide: [-21.5, -18.2],
    logOne: [-24.5, -21.5],
    brookLand: [-4.6, -3.8],
    shadeRise: [-3.5, -7.5],
    deerBank: [-8.2, -7.6],
    deerAcross: [3.5, 2.2],
    ambushA: [10.5, 12.5],
    ambushB: [15.5, 6.5],
    ambushC: [7, 10],
    deerGlade: [26.5, 22.5],
    mirage0: MIRAGE[0]!, mirage1: MIRAGE[1]!, mirage2: MIRAGE[2]!, mirage3: MIRAGE[3]!, mirage4: MIRAGE[4]!,
    ramStep: [36.2, 32.6],
    deerClearing: [41, 38.2],
    meet: [11.8, 8.9],
    laxmanRun: [-1, 0.6],
  },
  cast: {
    sita: { model: 'sita', at: 'door', face: 'yard' },
    laxman: { model: 'laxman', at: 'laxmanStand', face: 'yard' },
    deer: { model: 'deer', at: 'deerHide', face: 'yard' },
    maricha: { model: 'maricha', at: 'deerClearing', face: 'ramStep', hidden: true },
    mirage0: { model: 'shade', at: 'mirage0', face: 'glade', hidden: true },
    mirage1: { model: 'shade', at: 'mirage1', face: 'glade', hidden: true },
    mirage2: { model: 'shade', at: 'mirage2', face: 'glade', hidden: true },
    mirage3: { model: 'shade', at: 'mirage3', face: 'glade', hidden: true },
    mirage4: { model: 'shade', at: 'mirage4', face: 'glade', hidden: true },
  },
  roster: [shade, maricha, sword, spear, archer],
  locked: ['jump', 'dodge', 'fire', 'aim', 'focus'],
  beats: [
    {
      name: 'morning',
      start: { hero: 'yard', face: 'laxmanStand', cast: { sita: { at: 'door', face: 'yard' }, laxman: { at: 'laxmanStand', face: 'yard' }, deer: 'deerHide' } },
      *run(s, { tutorial, guide }) {
        const { sita, laxman, deer } = s.cast;
        yield* s.scene(function* () {
          s.sound('birds');
          s.sound('river', { volume: 0.5 });
          // Dawn on the Godavari: high over the water, coming down to the hut as the light finds it.
          s.camera.wide('godavari', { heading: 60, distance: 30, height: 14 });
          s.camera.dolly({ eye: [-31, 2.6, -27.5], at: [-39.5, 1.7, -36.5] }, 6.5);
          yield* s.caption('Panchavati, by the Godavari'); // new line
          yield* s.camera.settled();
          s.hero.face(laxman);
          laxman.face(s.hero);
          s.hero.lookAt(laxman);
          s.camera.twoShot(s.hero, laxman, { side: 1, seconds: 1.4 });
          yield* s.say('rama.calm', 'You built this hut well, Laxman. While you are with me, our father has not left us.');
          s.camera.closeUp(laxman, { side: 30, seconds: 0.8 });
          laxman.lookAt(s.hero);
          yield* s.say('laxman.calm', 'Say what you want done, brother, and it is done.');
          yield* s.wait(0.6);
          sita.lookAt('ashoka');
          s.camera.closeUp(sita, { side: -35, seconds: 1 });
          yield* s.say('sita.calm', 'The ashoka by the path is in flower. I will gather some.');
          // Sita goes out to the ashoka, and the deer steps out of the trees beyond it.
          s.camera.track(sita, { offset: [-1.8, 1.7, 3.4], seconds: 1 });
          yield* sita.walkTo('sitaAshoka', { face: 'ashoka' });
          sita.lookAt('ashoka');
          s.camera.overShoulder(sita, 'edge', { side: -1, seconds: 1.6 });
          yield* deer.walkTo('edge', { face: 'yard' });
          s.camera.dolly({ eye: [-29.6, 1.25, -26.3], at: [-27, 1.05, -24] }, 0.8);
          yield* deer.act('alert');
          s.sound('gold');
          s.fx('gold', deer, { size: 0.8, seconds: 2 });
          sita.face(deer);
          sita.lookAt(deer);
          s.hero.face(deer);
          s.hero.lookAt(deer);
          laxman.lookAt(deer);
          yield* s.wait(0.6);
          s.camera.closeUp(sita, { side: 30, seconds: 0.5 });
          yield* s.say('sita.delight', 'Look, by the trees. A deer, and all of it gold.');
          yield* sita.act('point', { hold: true });
          s.camera.overShoulder(sita, deer, { side: 1, seconds: 1.2 });
          yield* s.say('sita.delight', 'Silver on its flanks, and horns like cut gems. I have never seen its like.');
          s.camera.twoShot(sita, s.hero, { side: -1, seconds: 1.2 });
          yield* s.say('sita.delight', 'Bring it to me. I would keep it here, by our door.');
          yield* s.say('sita.delight', 'And when our years in the forest are done, it shall come home with us to Ayodhya.');
          // Laxman comes forward, between them and the deer.
          s.camera.track(laxman, { offset: [1.5, 1.6, 3.2], seconds: 0.8 });
          yield* laxman.walkTo('laxmanWarn', { face: deer });
          laxman.lookAt(deer);
          s.camera.closeUp(laxman, { side: -25, seconds: 0.6 });
          yield* s.say('laxman.alert', 'No deer is made of gold, brother. This is a rakshasa’s craft.');
          yield* s.say('laxman.alert', 'Maricha takes such shapes. Kings who came here to hunt have died of it.');
          s.fork(function* () {
            yield* sita.act('idle');
          });
          s.camera.closeUp(sita, { side: 35, seconds: 0.6 });
          yield* s.say('sita.plea', 'It is a deer, Laxman. See how gently it stands.');
          s.camera.closeUp(deer, { side: -20, distance: 4, seconds: 1 });
          yield* deer.act('look_l');
          s.camera.closeUp(s.hero, { side: 25, seconds: 0.8 });
          yield* s.say('rama.calm', 'Then I will learn which. Stay with Sita, Laxman. Do not leave her.');
          yield* s.say('rama.resolve', 'If it is Maricha, he has killed enough, and it ends today.');
          s.hero.face(laxman);
          s.hero.lookAt(laxman);
          laxman.face(s.hero);
          laxman.lookAt(s.hero);
          s.camera.overShoulder(laxman, s.hero, { side: 1, seconds: 1 });
          yield* s.say('rama.calm', 'All that we came to this forest to do rests on her safety.');
          yield* s.say('rama.calm', 'Old Jatayu roosts near by. He was our father’s friend, and he watches over this place.');
          s.camera.overShoulder(s.hero, laxman, { side: -1, seconds: 1 });
          yield* s.say('laxman.calm', 'Go, then. She is safe with me.');
          s.hero.face(deer);
          s.hero.lookAt(deer);
          // The deer bounds back into the trees, and Ram turns after it.
          s.camera.overShoulder(s.hero, deer, { side: 1, seconds: 0.8 });
          yield* deer.act('leap');
          yield* deer.runTo('deerHide');
          yield* s.wait(0.6);
        });
        s.hero.lookAt(null);
        yield* tutorial.teach('move', 'Walk out after the deer');
        yield* s.all([
          guide.lead(deer, ['bend', 'brookNear'], { text: 'Follow the golden deer', stop: 'brookNear', run: true }),
          (function* () {
            yield* s.until(() => s.hero.near('logOne', 7));
            yield* tutorial.teach('jump', 'Run at the fallen tree and leap it'); // new line
          })(),
        ]);
      },
    },

    {
      name: 'the brook',
      start: { hero: 'brookNear', face: 'brook', cast: { deer: 'brook' } },
      *run(s, { tutorial, guide }) {
        const { deer } = s.cast;
        yield* s.scene(function* () {
          // The deer clears the brook in one bound and turns on the far bank to look back at him.
          deer.place('deerBank', 'brookFar');
          s.camera.overShoulder(s.hero, deer, { side: 1 });
          yield* s.wait(0.4);
          s.fork(function* () {
            yield* deer.act('leap');
          });
          s.sound('splash');
          s.fx('dust', 'brook', { size: 1.2, seconds: 1.2 });
          yield* deer.runTo('deerAcross', { run: true, face: s.hero });
          s.camera.closeUp(deer, { side: 15, distance: 4, seconds: 0.8 });
          yield* deer.act('look_r');
          yield* s.wait(0.5);
        });
        s.bark('maricha.cry', 'Raghava…');
        yield* s.reach('brookLand', 'Leap the brook'); // new line
        deer.show(false);
        yield* s.scene(function* () {
          // The water stirs where the deer crossed, and a gold shape climbs out of it.
          s.camera.overShoulder(s.hero, 'shadeRise', { side: 1, seconds: 0.6 });
          s.fx('gold', 'shadeRise', { size: 1.4, seconds: 1.5 });
          s.sound('splash');
          s.camera.shake(0.2, 0.6);
          yield* s.wait(1.4);
        });
        const first = s.spawn(shade, 'shadeRise', { face: s.hero });
        s.objective({ text: 'A shade rises from the brook', targets: [first] });
        yield* tutorial.teach('dodge', 'Roll as the shade lunges'); // new line
        yield* tutorial.teach('fire', 'Loose an arrow at the shade'); // new line
        yield* first.defeated();

        const pack = s.foes([
          { category: shade, at: 'brookFar' },
          { category: shade, at: 'deerAcross', role: 'flank' },
          { category: shade, at: [-9.5, -2.5] },
        ]);
        s.objective({ text: 'Clear the shades', targets: pack });
        yield* tutorial.teach('aim', 'Hold Aim to draw; your arrow follows the shade'); // new line
        yield* pack.defeated();
        s.objective(null);
        s.bark('rama.concern', 'Near, then far, then gone. It is leading me on.');
        deer.place('deerAcross', 'thicket');
        deer.show(true);
        yield* guide.lead(deer, ['thicket', 'bamboo'], { text: 'Follow the deer deeper in', stop: 'thicket', run: true });
      },
    },

    {
      name: 'the bamboo',
      start: { hero: 'thicket', face: 'bamboo', cast: { deer: 'bamboo' } },
      *run(s, { guide }) {
        const { deer } = s.cast;
        deer.place('bamboo', 'gladeEdge');
        // The culms close in, and the rakshasas who keep Maricha's road come out of them.
        yield* s.scene(function* () {
          s.sound('leaves');
          s.camera.track(s.hero, { offset: [1.2, 1.8, -3.4], seconds: 0.6 });
          yield* s.wait(0.8);
          s.camera.cut({ eye: [13, 1.4, 13.5], at: 'ambushA' });
          s.sound('roar');
          yield* s.wait(1.2);
        });
        const ambush = s.foes([
          { category: sword, at: 'ambushA', face: s.hero },
          { category: spear, at: 'ambushB', face: s.hero, role: 'flank' },
          { category: archer, at: [19, 13], face: s.hero },
          { category: shade, at: 'ambushC', face: s.hero },
        ]);
        s.objective({ text: 'Rakshasas in the bamboo', targets: ambush }); // new line
        yield* ambush.defeated();
        s.objective(null);
        yield* guide.lead(deer, ['gladeEdge'], { text: 'Follow the deer deeper in', stop: 'gladeEdge', run: true });
      },
    },

    {
      name: 'illusions',
      start: { hero: 'gladeEdge', face: 'glade', cast: { deer: 'deerGlade' } },
      *run(s, { tutorial, guide }) {
        const { deer } = s.cast;
        const mirage = [s.cast.mirage0, s.cast.mirage1, s.cast.mirage2, s.cast.mirage3, s.cast.mirage4];
        s.music('maya', { fade: 2 });
        yield* s.scene(function* () {
          // The deer stands in the glade's heart and its gold runs off it into many shapes.
          deer.place('deerGlade', s.hero);
          s.camera.wide('glade', { heading: 40, distance: 14, height: 6 });
          s.camera.orbit('glade', { radius: 11, height: 3.5, from: 220, to: 300, seconds: 5 });
          yield* deer.act('alert');
          s.sound('gold');
          s.fx('gold', deer, { size: 2.5, seconds: 2 });
          for (const m of mirage) {
            m.show(true);
            s.fx('gold', m, { size: 1.2, seconds: 1 });
          }
          deer.show(false);
          yield* s.wait(1.8);
          s.camera.closeUp(s.hero, { side: 20, seconds: 0.8 });
          yield* s.wait(1);
        });
        s.bark('maricha.cry', 'Raghava, Raghava…', { seconds: 3 });
        const circling = s.fork(function* () {
          for (let lap = 0; ; lap += 1) {
            yield* s.all(mirage.map((m, i) => m.runTo(MIRAGE[(i + lap + 1) % MIRAGE.length]!, { face: s.hero })));
          }
        });
        // Two close in at once; the third comes out of the stones a little after.
        const ring = s.foes(GLADE_RING.slice(0, 2).map((at) => ({ category: shade, at, face: s.hero })));
        s.objective({ text: 'Break the ring of shades', targets: ring });
        const late = s.fork(function* () {
          yield* s.wait(6);
          const third = s.spawn(shade, GLADE_RING[2]!, { face: s.hero, role: 'flank' });
          s.fx('gold', third.pos(), { size: 1.4, seconds: 1 });
          s.objective({ text: 'Break the ring of shades', targets: [...ring.members, third] });
          yield* third.defeated();
        });
        yield* tutorial.teach('focus', 'Open Divya Drishti to see which shades are true'); // new line
        circling.cancel();
        for (const m of mirage) {
          s.fx('gold', m, { size: 1, seconds: 0.8 });
          m.show(false);
        }
        s.sound('ring');
        s.bark('rama.resolve', 'Gold over nothing. Only these are flesh.'); // new line
        yield* ring.defeated();
        yield* late.join();
        s.objective(null);
        deer.place('gladeFar', 'clearing');
        deer.show(true);
        yield* guide.lead(deer, ['clearingEdge', 'deerClearing'], { text: 'The deer flees to the clearing', stop: 'clearingEdge', run: true });
      },
    },

    {
      name: 'reveal',
      start: { hero: 'clearingEdge', face: 'clearing', cast: { deer: 'deerClearing' } },
      *run(s) {
        const { deer, maricha: demon } = s.cast;
        s.music(null, { fade: 1.5 });
        yield* s.scene(function* () {
          // Ram steps out from under the trees; the deer waits in the clearing, as if it had always meant to stop here.
          deer.place('deerClearing', s.hero);
          s.camera.track(s.hero, { offset: [-1.2, 1.7, -3.6] });
          yield* s.hero.walkTo('ramStep', { face: deer });
          s.camera.overShoulder(s.hero, deer, { side: 1, seconds: 1 });
          yield* deer.act('alert');
          yield* s.wait(1);
          s.camera.closeUp(s.hero, { side: 25, seconds: 0.8 });
          yield* s.say('rama.concern', 'It has led me a long way from the hut.');
          yield* s.say('rama.resolve', 'No more. Deer or rakshasa, this ends here.');
          // He draws; the arrow takes the deer, and the gold burns off what stands up.
          s.camera.overShoulder(s.hero, deer, { side: 1, seconds: 0.5 });
          yield* s.hero.act('bow_draw');
          yield* s.hero.act('bow_release');
          s.sound('hit');
          s.camera.closeUp(deer, { side: 30, distance: 3.6 });
          yield* deer.act('struck');
          s.fx('gold', deer, { size: 3, seconds: 2.5 });
          s.sound('gold');
          s.camera.shake(0.3, 0.8);
          deer.show(false);
          demon.place('deerClearing', s.hero);
          demon.show(true);
          s.camera.closeUp(demon, { side: 20, distance: 3.2 });
          yield* demon.act('reveal');
          s.music('pursuit');
          s.camera.overShoulder(s.hero, demon, { side: -1, seconds: 1.2 });
          yield* s.say('maricha.cry', 'You came far for a deer, son of Dasharatha. Come, then, and take it.'); // new line
          yield* s.wait(0.4);
        });
        demon.show(false);
        const boss = s.spawn(maricha, 'deerClearing', { face: s.hero });
        s.objective({ text: 'Maricha', targets: [boss] }); // new line
        // His phases: at two thirds his maya splits two shades off him; at a third the clearing fills with them, and
        // the music turns to the maya's.
        yield* s.race({ down: boss.defeated(), hurt: s.until(() => boss.health() < 0.66) });
        if (boss.alive()) {
          s.fx('gold', boss.pos(), { size: 2.5, seconds: 1.5 });
          s.sound('gold');
          s.shake(0.25, 0.5);
          s.bark('maricha.cry', 'Raghava…');
          const split = s.foes([{ category: shade, at: 'clearingFar', role: 'flank' }, { category: shade, at: [36, 40] }]);
          for (const f of split.members) s.fx('gold', f.pos(), { size: 1.4, seconds: 1.2 });
          yield* s.race({ down: boss.defeated(), hurt: s.until(() => boss.health() < 0.33) });
        }
        if (boss.alive()) {
          s.music('maya', { fade: 1 });
          s.fx('smoke', 'clearing', { size: 7, seconds: 10 });
          s.fx('gold', boss.pos(), { size: 3.5, seconds: 2 });
          s.sound('roar');
          s.shake(0.45, 0.9);
          s.bark('maricha.cry', 'Raghava, Raghava…', { seconds: 3 });
          const rest = s.foes([{ category: shade, at: [44, 33] }, { category: shade, at: [37, 42.5], role: 'flank' }, { category: shade, at: [46, 40] }]);
          for (const f of rest.members) s.fx('gold', f.pos(), { size: 1.4, seconds: 1.2 });
          yield* boss.defeated();
        }
        s.music(null, { fade: 2 });
        s.objective(null);
        fell = [boss.pos()[0], boss.pos()[2]];
        // The body lies until the encounter clears it; his last cry is the next beat's, where he fell.
        s.fx('gold', boss.pos(), { size: 2.5, seconds: 2 });
        yield* s.wait(4.4);
      },
    },

    {
      name: 'his cry',
      start: { hero: 'ramStep', face: 'deerClearing' },
      *run(s) {
        const { maricha: demon } = s.cast;
        const at: Vec2 = fell ?? [41, 38.2];
        yield* s.scene(function* () {
          // He drags himself up where he fell, and with the last of his breath cries out in Ram's voice, for the hut to hear.
          s.music(null);
          demon.place(at, s.hero);
          demon.show(true);
          s.hero.face(demon);
          s.hero.lookAt(demon);
          s.camera.cut({ eye: [at[0] - 5.5, 0.6, at[1] - 4], at: [at[0], 1.4, at[1]], fov: 44 });
          s.fx('gold', demon, { size: 1.2, seconds: 3 });
          s.sound('breath');
          yield* demon.act('cry', { loop: true });
          yield* s.wait(1.2);
          s.camera.closeUp(demon, { side: 10, distance: 1.6, seconds: 1.5, ease: 'out' });
          yield* s.camera.settled();
          yield* s.say('maricha.cry', 'Ha Sita! Ha Lakshmana!', { voice: 'rama' });
          // The cry goes out over the trees, toward the hut.
          s.sound('bird_cry');
          s.fx('feathers', [at[0] - 6, 6, at[1] - 6], { size: 2, seconds: 3 });
          s.camera.wide('clearing', { heading: 225, distance: 26, height: 16 });
          s.camera.dolly({ eye: [20, 24, 18], at: [-38, 2, -36] }, 4.5, { ease: 'inOut' });
          yield* s.wait(3.2);
          s.camera.closeUp(demon, { side: -30, distance: 2.6 });
          yield* demon.act('fall', { hold: true });
          s.sound('wind');
          s.fx('gold', demon, { size: 2.2, seconds: 3 });
          yield* s.wait(1.5);
          s.camera.closeUp(s.hero, { side: 30, seconds: 1 });
          yield* s.say('rama.concern', 'Maricha. And he cried out with my voice.');
          yield* s.say('rama.concern', 'It is as Laxman said. He saw it, and I would not hear him.');
          s.hero.face('hut');
          s.hero.lookAt('hut');
          s.camera.overShoulder(s.hero, 'bamboo', { side: -1, seconds: 1.5 });
          yield* s.say('rama.grief', 'Laxman will hear it. Sita will hear it.');
          s.camera.closeUp(s.hero, { side: -20, distance: 1.2, seconds: 2 });
          yield* s.say('rama.grief', 'She will send him to me. And then she is alone.');
          yield* s.wait(0.6);
        });
        s.hero.lookAt(null);
      },
    },

    {
      name: 'the run back',
      start: { hero: 'clearingEdge', face: 'bamboo', cast: { laxman: 'laxmanRun' } },
      *run(s) {
        const { laxman } = s.cast;
        s.music('pursuit');
        laxman.place('laxmanRun', 'meet');
        laxman.show(true);
        s.bark('rama.concern', 'A jackal howls behind me. Let her be safe.');
        yield* s.reach('meet', 'Run back to the hut', { within: 4 });
        yield* s.scene(function* () {
          // Laxman comes up the trail at a run; they meet among the bamboo.
          s.camera.overShoulder(s.hero, laxman, { side: 1 });
          yield* laxman.runTo(s.hero, { within: 1.8, face: s.hero });
          s.hero.face(laxman);
          s.hero.lookAt(laxman);
          laxman.lookAt(s.hero);
          s.camera.twoShot(s.hero, laxman, { side: 1, seconds: 0.8 });
          yield* s.wait(0.4);
          yield* s.say('rama.concern', 'Laxman! Why are you here? Where is Sita?');
          s.camera.closeUp(laxman, { side: 25 });
          yield* s.say('laxman.alert', 'You are not hurt. Then the voice was a lie.');
          s.camera.closeUp(s.hero, { side: -25 });
          yield* s.say('rama.concern', 'It was Maricha who cried out, in my voice, as he died.');
          s.camera.overShoulder(s.hero, laxman, { side: -1, seconds: 0.8 });
          yield* s.say('laxman.grief', 'She heard it, brother, and she would not let me stay. She said things I could not stand and hear.');
          s.camera.overShoulder(laxman, s.hero, { side: 1, seconds: 0.8 });
          yield* s.say('rama.concern', 'You knew no rakshasa could harm me. You should not have left her.');
          s.camera.closeUp(laxman, { side: -30 });
          yield* s.say('laxman.calm', 'I drew a line of fire round the hut, and told her not to cross it.');
          s.camera.twoShot(s.hero, laxman, { side: -1, seconds: 1 });
          s.hero.face('hut');
          yield* s.say('rama.grief', 'I am not glad of this, Laxman. My heart misgives me. Run!');
          s.camera.track(s.hero, { offset: [0, 2, -5], seconds: 0.6 });
          yield* s.all([s.hero.runTo('thicket'), laxman.runTo('brookFar')]);
        });
      },
    },
  ],
});
