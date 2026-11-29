import { exit, screen } from '../story/api';

export default screen({
  title: 'Aranya',
  *run(s) {
    s.music('title', { fade: 1.5 });
    yield* s.film('lamp');
    for (;;) {
      const pick = yield* s.menu({
        title: 'Aranya',
        backdrop: { kind: 'film', film: 'lamp' },
        items: [
          { label: 'New game', value: 'new' }, // new line
          { label: 'Continue', value: 'continue', enabled: s.run.saved !== null },
          { label: 'Chapter select', value: 'chapters', enabled: s.run.reached.length > 0 }, // new line
          { label: 'Settings', value: 'settings' }, // new line
        ],
      });
      if (pick === 'new') return exit.newGame();
      if (pick === 'continue') return exit.resume();
      if (pick === 'settings') {
        yield* s.settings();
        continue;
      }
      const chapters = s.run.reached;
      const first = chapters[0];
      if (first === undefined) continue;
      const lead = s.run.saved?.lead ?? 'rama';
      const chosen = yield* s.menu({
        title: 'Chapter select', // new line
        backdrop: { kind: 'film', film: 'lamp' },
        items: [
          ...chapters.map((c) => ({ label: c.for === null ? c.title : `${c.title}, ${c.for === 'rama' ? 'Ram' : 'Laxman'}`, value: c.id as string | null })),
          { label: 'Back', value: null }, // new line
        ],
      });
      if (chosen === null) continue;
      const c = chapters.find((x) => x.id === chosen)!;
      return exit.chapter(c.id, c.for ?? lead);
    }
  },
});
