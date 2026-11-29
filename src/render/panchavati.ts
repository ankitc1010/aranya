import * as THREE from 'three';
import type { WorldFrame } from '../sim/combat/world';

/**
 * Divya Drishti's true sight in Panchavati. Maricha's shades wear his gold; with Drishti open, each living one shows
 * what stands inside the gilt: a smoke-dark rakshasa shape with burning eyes, over the gold figure, and a red ring on
 * the ground under it. It fades in as Drishti opens and out as it closes.
 */
const MODELS: ReadonlySet<string> = new Set(['shade', 'maricha']);
const FADE = 6;
const HEIGHT = 2.5;

function smokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  // A tall body of smoke, darkest at the chest, frayed at the edges.
  for (let i = 0; i < 26; i += 1) {
    const x = 64 + Math.sin(i * 2.4) * 22, y = 60 + i * 7.5, r = 34 - Math.abs(i - 9) * 0.9;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(26, 8, 40, 0.75)');
    grad.addColorStop(1, 'rgba(26, 8, 40, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 256);
  }
  // Horns of smoke, and the eyes.
  for (const side of [-1, 1]) {
    g.strokeStyle = 'rgba(30, 6, 36, 0.7)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(64 + side * 12, 44);
    g.quadraticCurveTo(64 + side * 30, 26, 64 + side * 24, 6);
    g.stroke();
    const eye = g.createRadialGradient(64 + side * 9, 52, 0, 64 + side * 9, 52, 9);
    eye.addColorStop(0, 'rgba(255, 230, 160, 1)');
    eye.addColorStop(0.35, 'rgba(255, 60, 30, 1)');
    eye.addColorStop(1, 'rgba(255, 30, 20, 0)');
    g.fillStyle = eye;
    g.fillRect(64 + side * 9 - 10, 42, 20, 20);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createTrueSight(scene: THREE.Scene): { draw(prev: WorldFrame, cur: WorldFrame, alpha: number, dt: number): void } {
  const body = new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, depthWrite: false, opacity: 0 });
  const ring = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const ringGeometry = new THREE.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2);
  const shown = new Map<number, { sprite: THREE.Sprite; ring: THREE.Mesh }>();
  let level = 0;
  return {
    draw(prev, cur, alpha, dt) {
      const want = cur.focus.mode === 'focus' ? 1 : 0;
      level += Math.max(-dt * FADE, Math.min(dt * FADE, want - level));
      body.opacity = level * 0.9;
      ring.opacity = level * 0.8;
      const alive = new Set<number>();
      if (level > 0.01) {
        for (const a of cur.actors) {
          if (!MODELS.has(a.file) || a.health <= 0) continue;
          alive.add(a.id);
          const was = prev.actors.find((p) => p.id === a.id) ?? a;
          let s = shown.get(a.id);
          if (!s) {
            s = { sprite: new THREE.Sprite(body), ring: new THREE.Mesh(ringGeometry, ring) };
            s.sprite.scale.set(HEIGHT * 0.5, HEIGHT, 1);
            s.sprite.renderOrder = 2;
            scene.add(s.sprite, s.ring);
            shown.set(a.id, s);
          }
          const x = was.pos[0] + (a.pos[0] - was.pos[0]) * alpha, y = was.pos[1] + (a.pos[1] - was.pos[1]) * alpha, z = was.pos[2] + (a.pos[2] - was.pos[2]) * alpha;
          // The scene does not update world matrices on its own (renderer.ts), so each mover updates its own.
          s.sprite.position.set(x, y + HEIGHT * 0.5, z);
          s.sprite.updateMatrixWorld();
          s.ring.position.set(x, y + 0.04, z);
          s.ring.updateMatrixWorld();
        }
      }
      for (const [id, s] of shown) {
        if (alive.has(id)) continue;
        scene.remove(s.sprite, s.ring);
        shown.delete(id);
      }
    },
  };
}
