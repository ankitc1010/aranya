import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCharacter, type Character } from '../../src/sim/character';
import ram from '../../src/heroes/ram';

/** Ram's shipped file, public/chars/rama.*, parsed as the game parses it. RAM_FROM=assets judges the bake's own copy before it ships. */
export async function loadRam(): Promise<Character> {
  const dir = join(import.meta.dirname, '..', '..', process.env.RAM_FROM === 'assets' ? 'assets' : 'public', 'chars');
  const b = readFileSync(join(dir, 'rama.glb'));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(join(dir, 'rama.json'), 'utf8')), ram.clips);
  if (!r.ok) throw new Error(`rama does not load: ${JSON.stringify(r.errors)}`);
  return r.value;
}
