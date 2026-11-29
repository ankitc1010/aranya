import { play, type Vec2 } from '../story/api';
import laxman from '../heroes/laxman';
import sword from '../foes/sword';
import spear from '../foes/spear';
import archer from '../foes/archer';
import { trainingTarget } from '../mechanics/training-target';
import { panchavati } from '../world/panchavati/world';
import { MARKS, REKHA_RADIUS, ring } from '../world/panchavati/layout';

/**
 * Chapter 1 on Laxman's path. The morning at the leaf hut, Ram gone after the deer; Laxman keeps his arm in at the
 * plantains and the practice posts (the combo, the lunge, the guard and the parry, the Rekha), drives off the scouts
 * who come for the hut while Sita stands at the door, hears the cry in Ram's voice, and draws the line round the hut
 * before he goes. He meets Ram on the trail.
 */
const LINE = ring(MARKS.hut, REKHA_RADIUS, 8, 0.75);
const POSTS: readonly Vec2[] = [[-29.5, -39.5], [-26.8, -42.5]];
const face = (from: Vec2, to: Vec2) => Math.atan2(to[0] - from[0], to[1] - from[1]);

export default play({
  title: 'Panchavati',
  summary: 'Laxman kept the hut until the cry came, and drew a line of fire round it before he went.',
  for: 'laxman',
  world: panchavati({
    heroes: [laxman],
    at: 'yard',
    face: 'door',
    mechanics: [
      trainingTarget({ at: POSTS[0]!, yaw: face(POSTS[0]!, MARKS.yard), health: 160 }),
      // The sparring post swings on a beat: the parry's lesson.
      trainingTarget({ at: POSTS[1]!, yaw: face(POSTS[1]!, MARKS.yard), health: 220, spar: { every: 2.6, damage: 8 } }),
    ],
  }),
  light: 'morning',
  music: 'forest',
  marks: {
    ...MARKS,
    deerHide: [-21.5, -18.2],
    deerOff: [-17, -14.5],
    ramStand: [-33.4, -30.4],
    practice: [-31, -37.8],
    postA: POSTS[0]!,
    postB: POSTS[1]!,
    treelineA: [-22.5, -27.5],
    treelineB: [-27.5, -20.5],
    treelineC: [-20.5, -22.5],
    west0: [-49.5, -27],
    west1: [-50.5, -31.5],
    west2: [-47.5, -24.5],
    line0: LINE[0]!, line1: LINE[1]!, line2: LINE[2]!, line3: LINE[3]!, line4: LINE[4]!, line5: LINE[5]!, line6: LINE[6]!, line7: LINE[7]!,
    meet: [-19, -16.5],
    ramRun: [-9.5, -8.5],
  },
  cast: {
    sita: { model: 'sita', at: 'door', face: 'yard' },
    // Ram and the deer are here only for the morning, and Ram again when the brothers meet.
    ram: { model: 'rama', at: 'ramStand', face: 'hut', hidden: true },
    deer: { model: 'deer', at: 'deerHide', face: 'yard', hidden: true },
  },
  roster: [sword, spear, archer],
  locked: ['fire', 'aim', 'dodge', 'special1', 'special2'],
  beats: [
    {
      name: 'morning',
      start: { hero: 'laxmanStand', face: 'yard', cast: { sita: { at: 'door', face: 'yard' }, ram: { at: 'ramStand', face: 'hut', hidden: false }, deer: { at: 'deerHide', hidden: false } } },
      *run(s) {
        const { sita, ram, deer } = s.cast;
        yield* s.scene(function* () {
          s.sound('birds');
          s.sound('river', { volume: 0.5 });
          s.camera.wide('godavari', { heading: 60, distance: 30, height: 14 });
          s.camera.dolly({ eye: [-31, 2.6, -27.5], at: [-39.5, 1.7, -36.5] }, 6.5);
          yield* s.caption('Panchavati, by the Godavari'); // new line
          yield* s.camera.settled();
          ram.face(s.hero);
          ram.lookAt(s.hero);
          s.hero.face(ram);
          s.hero.lookAt(ram);
          s.camera.twoShot(ram, s.hero, { side: -1, seconds: 1.4 });
          yield* s.say('rama.calm', 'You built this hut well, Laxman. While you are with me, our father has not left us.');
          s.camera.closeUp(s.hero, { side: 30, seconds: 0.8 });
          yield* s.say('laxman.calm', 'Say what you want done, brother, and it is done.');
          yield* s.wait(0.6);
          sita.lookAt('ashoka');
          s.camera.closeUp(sita, { side: -35, seconds: 1 });
          yield* s.say('sita.calm', 'The ashoka by the path is in flower. I will gather some.');
          s.camera.track(sita, { offset: [-1.8, 1.7, 3.4], seconds: 1 });
          yield* sita.walkTo('sitaAshoka', { face: 'ashoka' });
          s.camera.overShoulder(sita, 'edge', { side: -1, seconds: 1.6 });
          yield* deer.walkTo('edge', { face: 'yard' });
          s.camera.closeUp(deer, { side: 25, distance: 3.2, seconds: 0.6 });
          yield* deer.act('alert');
          s.sound('gold');
          s.fx('gold', deer, { size: 0.8, seconds: 2 });
          for (const who of [sita, ram, s.hero]) {
            who.face(deer);
            who.lookAt(deer);
          }
          yield* s.wait(0.6);
          s.camera.closeUp(sita, { side: 30, seconds: 0.5 });
          yield* s.say('sita.delight', 'Look, by the trees. A deer, and all of it gold.');
          yield* sita.act('point', { hold: true });
          s.camera.overShoulder(sita, deer, { side: 1, seconds: 1.2 });
          yield* s.say('sita.delight', 'Silver on its flanks, and horns like cut gems. I have never seen its like.');
          s.camera.twoShot(sita, ram, { side: -1, seconds: 1.2 });
          yield* s.say('sita.delight', 'Bring it to me. I would keep it here, by our door.');
          yield* s.say('sita.delight', 'And when our years in the forest are done, it shall come home with us to Ayodhya.');
          s.camera.track(s.hero, { offset: [1.5, 1.6, 3.2], seconds: 0.8 });
          yield* s.hero.walkTo('laxmanWarn', { face: deer });
          s.camera.closeUp(s.hero, { side: -25, seconds: 0.6 });
          yield* s.say('laxman.alert', 'No deer is made of gold, brother. This is a rakshasa’s craft.');
          yield* s.say('laxman.alert', 'Maricha takes such shapes. Kings who came here to hunt have died of it.');
          s.fork(function* () {
            yield* sita.act('idle');
          });
          s.camera.closeUp(sita, { side: 35, seconds: 0.6 });
          yield* s.say('sita.plea', 'It is a deer, Laxman. See how gently it stands.');
          s.camera.closeUp(deer, { side: -20, distance: 4, seconds: 1 });
          yield* deer.act('look_l');
          s.camera.closeUp(ram, { side: 25, seconds: 0.8 });
          yield* s.say('rama.calm', 'Then I will learn which. Stay with Sita, Laxman. Do not leave her.');
          yield* s.say('rama.resolve', 'If it is Maricha, he has killed enough, and it ends today.');
          ram.face(s.hero);
          ram.lookAt(s.hero);
          s.hero.face(ram);
          s.hero.lookAt(ram);
          s.camera.overShoulder(s.hero, ram, { side: 1, seconds: 1 });
          yield* s.say('rama.calm', 'All that we came to this forest to do rests on her safety.');
          yield* s.say('rama.calm', 'Old Jatayu roosts near by. He was our father’s friend, and he watches over this place.');
          s.camera.overShoulder(ram, s.hero, { side: -1, seconds: 1 });
          yield* s.say('laxman.calm', 'Go, then. She is safe with me.');
          ram.face(deer);
          ram.lookAt(deer);
          yield* s.wait(0.8);
          // The camera stays with the two who stay, as Ram runs after the deer into the trees.
          s.camera.twoShot(s.hero, sita, { side: 1, seconds: 2.5 });
          s.hero.face('edge');
          const leaving = s.fork(function* () {
            yield* deer.act('leap');
            yield* s.all([deer.runTo('deerOff'), ram.runTo('deerOff')]);
          });
          yield* s.wait(2.5);
          sita.face(s.hero);
          sita.lookAt(s.hero);
          yield* s.say('sita.delight', 'He will bring it, Laxman. You will see.');
          s.hero.lookAt(sita);
          yield* s.say('laxman.calm', 'I hope I am wrong, sister.');
          yield* s.race({ gone: s.until(() => !ram.near('yard', 14)), late: s.wait(4) });
          leaving.cancel();
          deer.show(false);
          ram.show(false);
          yield* sita.walkTo('door', { face: 'yard' });
          yield* s.wait(0.6);
        });
        s.hero.lookAt(null);
      },
    },

    {
      name: 'practice',
      start: { hero: 'yard', face: 'practice', cast: { sita: { at: 'door', face: 'yard' }, ram: { at: 'deerOff', hidden: true }, deer: { at: 'deerOff', hidden: true } } },
      *run(s, { tutorial }) {
        s.bark('laxman.calm', 'Ram is gone after the deer. I will keep my arm in while I keep the door.');
        // The posts fall in either order: count them down rather than wait on a particular one.
        let cut = 0;
        s.fork(function* () {
          for (;;) {
            yield* s.next('kill');
            cut += 1;
          }
        });
        yield* tutorial.teach('move', 'Walk out into the yard');
        s.objective({ text: 'Cut the plantain trunks', at: 'practice' });
        yield* s.reach('practice', 'Cut the plantain trunks', { within: 3 });
        yield* tutorial.teach('fire', 'Strike, and strike again: four blows make the full combo', { times: 4 }); // new line
        s.objective({ text: 'Cut down the practice post', at: 'postA' }); // new line
        yield* tutorial.teach('special1', 'Lunge at the post from a stride away'); // new line
        yield* s.until(() => cut >= 1);
        s.objective({ text: 'The post swings back: parry it', at: 'postB' }); // new line
        yield* tutorial.teach('aim', 'Raise your guard just as the post swings, to parry'); // new line
        yield* s.race({ parried: s.next('parry'), tries: s.wait(25) });
        yield* tutorial.teach('dodge', 'Step clear of the swing'); // new line
        yield* s.until(() => cut >= 2);
        s.objective(null);
        yield* tutorial.teach('special2', 'Draw the Rekha: a ring no demon crosses'); // new line
        yield* s.reach('porch', 'Go back to the door');
      },
    },

    {
      name: 'scouts',
      start: { hero: 'porch', face: 'edge', cast: { sita: { at: 'door', face: 'yard' } } },
      *run(s) {
        const { sita } = s.cast;
        sita.face('edge');
        s.bark('sita.fear', 'Laxman, in the trees!');
        yield* s.scene(function* () {
          s.camera.overShoulder(s.hero, 'edge', { side: 1, seconds: 0.6 });
          s.sound('leaves');
          yield* s.wait(1.2);
          s.camera.closeUp(sita, { side: 20, seconds: 0.4 });
          yield* sita.act('afraid');
        });
        const scouts = s.foes([
          { category: spear, at: 'treelineA', face: 'hut' },
          { category: sword, at: 'treelineB', face: 'hut' },
          { category: spear, at: 'treelineC', face: 'hut', role: 'flank' },
        ]);
        // Sita stays at the door while he fights: a demon that stands at it for two seconds has reached her.
        const keepDoor = (group: typeof scouts) =>
          s.fork(function* () {
            let at = 0;
            for (;;) {
              at = group.members.some((f) => f.alive() && f.near('door', 1.8)) ? at + 1 : 0;
              if (at > 120) s.fail('A rakshasa reached Sita'); // new line
              yield* s.tick();
            }
          });
        s.objective({ text: 'Drive off the rakshasa scouts', targets: scouts });
        keepDoor(scouts);
        yield* scouts.defeated();

        const more = s.foes([
          { category: sword, at: 'west0', face: 'hut' },
          { category: spear, at: 'west1', face: 'hut' },
          { category: archer, at: 'west2', face: 'hut' },
        ]);
        s.objective({ text: 'More of them, from the west', targets: more });
        keepDoor(more);
        yield* more.defeated();
        s.objective(null);
        yield* s.reach('porch', 'Go back to the door');
      },
    },

    {
      name: 'the cry',
      start: { hero: 'porch', face: 'door', cast: { sita: { at: 'door', face: 'yard' } } },
      *run(s) {
        const { sita } = s.cast;
        yield* s.scene(function* () {
          s.music(null, { fade: 2 });
          s.hero.face(sita);
          s.hero.lookAt(sita);
          sita.face(s.hero);
          sita.lookAt(s.hero);
          s.camera.twoShot(s.hero, sita, { side: 1 });
          yield* s.wait(1.2);
          yield* s.say('laxman.calm', 'They are driven off, sister. Since Ram broke Khara’s host, the rakshasas watch this hut.');
          s.camera.closeUp(sita, { side: -30, seconds: 0.8 });
          sita.lookAt('edge');
          yield* s.say('sita.calm', 'Ram has been gone a long while.');
          s.camera.closeUp(s.hero, { side: 30, seconds: 0.8 });
          yield* s.say('laxman.calm', 'The deer was quick. He will not come back without it.');
          yield* s.wait(1.5);
          // The forest the voice comes out of, and back to the two at the door.
          s.camera.wide('edge', { heading: 50, distance: 18, height: 7, seconds: 3 });
          s.hero.face('edge');
          sita.face('edge');
          s.hero.lookAt('edge');
          s.sound('bird_cry');
          yield* s.wait(1.5);
          yield* s.say('maricha.cry', 'Ha Sita! Ha Lakshmana!', { voice: 'rama' });
          yield* s.wait(1.5);
          s.camera.closeUp(sita, { side: 20, seconds: 1.2 });
          yield* sita.act('afraid');
          sita.face(s.hero);
          sita.lookAt(s.hero);
          s.hero.face(sita);
          s.hero.lookAt(sita);
          yield* s.say('sita.plea', 'That is your brother’s voice. Go to him!');
          s.camera.overShoulder(sita, s.hero, { side: 1, seconds: 0.8 });
          yield* s.say('laxman.calm', 'No one in the three worlds can harm Ram. It is a trick.');
          yield* s.say('laxman.calm', 'Rakshasas can take any voice. This one means to draw me from your side.');
          yield* s.say('laxman.calm', 'He left you in my keeping, sister. I will not leave you alone here.');
          s.camera.overShoulder(s.hero, sita, { side: -1, seconds: 0.8 });
          yield* s.say('sita.plea', 'Then you would stand here while he dies? Go!');
          s.camera.closeUp(sita, { side: 35, distance: 1.4, seconds: 0.6 });
          yield* s.say('sita.fear', 'You are no brother to him. You wait for his death, and you call it duty.');
          sita.lookAt('godavari');
          yield* s.say('sita.plea', 'If he is lost, I will walk into the Godavari. I will not live a day without him.');
          yield* s.wait(1);
          s.camera.closeUp(s.hero, { side: -20, distance: 1.5, seconds: 1.2 });
          s.hero.lookAt(null);
          yield* s.say('laxman.grief', 'You are sacred to me, sister. I cannot answer such words.');
          s.camera.closeUp(s.hero, { side: 10, distance: 1.2, seconds: 0.4 });
          yield* s.say('laxman.anger', 'I go. But first, a line no rakshasa may cross.');
        });
      },
    },

    {
      name: 'the line',
      start: { hero: 'line0', face: 'line1', cast: { sita: { at: 'door', face: 'yard' } } },
      *run(s) {
        s.music('maya', { fade: 2 });
        const points = ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'line7', 'line0'] as const;
        for (const p of points) {
          yield* s.reach(p, 'Walk a circle round the hut to draw the line', { within: 2.4 });
          s.fx('embers', p, { size: 1, seconds: 30 });
          s.sound('spark');
        }
      },
    },

    {
      name: 'the rekha',
      start: { hero: 'line0', face: 'hut', cast: { sita: { at: 'door', face: 'yard' } } },
      *run(s) {
        const { sita } = s.cast;
        yield* s.scene(function* () {
          // Low by his blade: he kneels, sets the sword's point to the ground and draws, and as he raises it the line
          // he walked takes fire all the way round the hut.
          s.hero.face('hut');
          s.camera.track(s.hero, { offset: [1.5, 0.45, 1.9], fov: 46 });
          yield* s.wait(0.6);
          yield* s.hero.act('rekha', { speed: 0.55, hold: true });
          s.sound('flame_up');
          s.fx('sparks', s.hero, { size: 1.4, seconds: 1.2 });
          s.fx('rekha', 'hut', { size: 7.5, seconds: 60 });
          s.camera.shake(0.25, 0.6);
          yield* s.wait(0.9);
          // From over the river bank, the whole ring alight round the hut.
          s.camera.wide('hut', { heading: 45, distance: 16, height: 11, seconds: 2.5 });
          yield* s.wait(2.5);
          s.camera.dolly({ eye: [-49, 4, -46], at: [-39, 1, -36] }, 4);
          yield* s.hero.act('idle');
          s.hero.face(sita);
          s.hero.lookAt(sita);
          sita.face(s.hero);
          sita.lookAt(s.hero);
          yield* s.wait(1.5);
          s.camera.twoShot(s.hero, sita, { side: 1, distance: 9, seconds: 1.2 });
          yield* s.say('laxman.alert', 'Do not step past it, sister. Not for anyone.');
          yield* s.say('laxman.calm', 'May the gods of this forest keep you, until I see you again at Ram’s side.');
          s.hero.face('edge');
          s.hero.lookAt('edge');
          s.camera.overShoulder(s.hero, 'edge', { side: 1, seconds: 1 });
          yield* s.wait(0.8);
          yield* s.say('laxman.alert', 'The birds have gone silent. I do not like these signs.');
        });
        s.hero.lookAt(null);
        yield* s.reach('meet', 'Go to find Ram', { within: 4 });
      },
    },

    {
      name: 'the brothers',
      start: { hero: 'meet', face: 'bend', cast: { ram: { at: 'ramRun', face: 'meet' } } },
      *run(s) {
        const { ram } = s.cast;
        yield* s.scene(function* () {
          ram.place('ramRun', s.hero);
          ram.show(true);
          s.camera.overShoulder(s.hero, ram, { side: 1 });
          yield* ram.runTo(s.hero, { within: 1.8, face: s.hero });
          s.hero.face(ram);
          s.hero.lookAt(ram);
          ram.lookAt(s.hero);
          s.camera.twoShot(s.hero, ram, { side: 1, seconds: 0.8 });
          yield* s.wait(0.4);
          yield* s.say('rama.concern', 'Laxman! Why are you here? Where is Sita?');
          s.camera.closeUp(s.hero, { side: 25 });
          yield* s.say('laxman.alert', 'You are not hurt. Then the voice was a lie.');
          s.camera.closeUp(ram, { side: -25 });
          yield* s.say('rama.concern', 'It was Maricha who cried out, in my voice, as he died.');
          s.camera.overShoulder(ram, s.hero, { side: -1, seconds: 0.8 });
          yield* s.say('laxman.grief', 'She heard it, brother, and she would not let me stay. She said things I could not stand and hear.');
          s.camera.overShoulder(s.hero, ram, { side: 1, seconds: 0.8 });
          yield* s.say('rama.concern', 'You knew no rakshasa could harm me. You should not have left her.');
          s.camera.closeUp(s.hero, { side: -30 });
          yield* s.say('laxman.calm', 'I drew a line of fire round the hut, and told her not to cross it.');
          s.camera.twoShot(s.hero, ram, { side: -1, seconds: 1 });
          ram.face('hut');
          yield* s.say('rama.grief', 'I am not glad of this, Laxman. My heart misgives me. Run!');
          s.camera.track(ram, { offset: [0, 2, -5], seconds: 0.6 });
          yield* s.all([ram.runTo('edge'), s.hero.runTo('bend')]);
        });
      },
    },
  ],
});

