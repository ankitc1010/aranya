import { screen } from '../story/api';

export default screen({
  title: 'Prologue',
  *run(s) {
    s.music(null, { fade: 1 });
    yield* s.film('prologue', {
      captions: {
        a3: 'Ayodhya, on the Sarayu. Its eldest prince was Ram.',
        a4: 'In Mithila he lifted Shiva’s bow, and it broke in his hands.',
        a5: 'Sita, daughter of Janaka, chose him.',
        b1: 'On the eve of his crowning, Queen Kaikeyi asked the king for two old boons.',
        b2: 'Bharata would rule. Ram would live fourteen years in the forest. Sita and Laxman went with him.',
        b3: 'Thirteen years they walked the forests of the south.',
        b4: ['At Panchavati, by the Godavari, they built a hut of leaves.', 'There Ram broke the rakshasa host of Khara, and word of it went south to Lanka.'],
      },
    });
  },
});
