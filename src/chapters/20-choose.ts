import { exit, screen } from '../story/api';

export default screen({
  title: 'Choose',
  *run(s) {
    s.music('title', { fade: 1 });
    const lead = yield* s.menu({
      title: 'Who walks out of the hut this morning?',
      backdrop: { kind: 'portraits', ids: ['choose.rama', 'choose.laxman'] },
      items: [
        { label: 'Ram', value: 'rama' as const, blurb: 'The bow. Strikes from afar; draw the great bow to pierce a line of foes.', portrait: 'choose.rama' },
        { label: 'Laxman', value: 'laxman' as const, blurb: 'The sword, and a bow at need. Close in, follow the slash through, spin the blade.', portrait: 'choose.laxman' },
      ],
    });
    return exit.next({ lead });
  },
});
