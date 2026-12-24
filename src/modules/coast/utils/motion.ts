import type { CoastScene, CoastSeason } from '@/shared/types';
import type { paintCoast } from '@/modules/coast/utils/landscape';

const { sin, cos, min, PI } = Math;

/** The central reading area is never animated. Each side has its own small wash of ripples. */
export function paintMotion(c: CanvasRenderingContext2D, w: number, h: number, time: number,
  scene: CoastScene, season: CoastSeason, layout: ReturnType<typeof paintCoast>) {
  const { depth, night, u, inset, ink } = layout;
  let seed = 4583;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function oval(x: number, y: number, a: number, b: number, color: string, tilt = 0) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, a, b, tilt, 0, 2 * PI);
    c.fill();
  }
  const strip = min(.21 * w, 360);
  const horizon = h - depth;
  for (const side of [0, 1]) {
    c.save();
    if (side) { c.translate(w, 0); c.scale(-1, 1); }
    c.clearRect(0, 0, strip, h);
    c.beginPath();
    c.rect(0, 0, strip, h);
    c.clip();
    if (scene !== 'zhushan') {
      for (let j = 0; j < 42; j++) {
        const f = rand(), phase = rand() * 2 * PI, wave = sin(time * .71 + phase);
        const x = rand() * strip + 3 * sin(phase + time * .4);
        const y = horizon + 2 + f * (depth - 4) + wave * .55;
        const radius = (1 + rand() * 14) * (1 + wave * .33) * u;
        if ((!side && scene === 'plaza' && f < .76) || (side && scene === 'beach' && f > .28)) continue;
        c.globalAlpha = .27 + .19 * wave;
        oval(x, y, radius, .67, night ? '#accdea' : ink);
      }
    }
    if (side === 0 && (scene === 'beacon' || scene === 'laoshan')) {
      c.globalAlpha = .63;
      c.lineCap = 'round';
      for (let j = 0; j < 3; j++) {
        const x = inset + u * [0, 28, 61][j] + 6 * sin(time * .12);
        const y = horizon - u * (115 + [0, 19, 6][j] + 3 * sin(time * .5 + j));
        const r = [10, 14, 8][j] * u, wing = r * (.28 + .17 * sin(time * 1.8 + j));
        c.beginPath();
        c.moveTo(x - r, y - wing);
        c.quadraticCurveTo(x - r * .32, y - wing - 2, x, y + 1);
        c.quadraticCurveTo(x + r * .34, y - wing, x + r, y - wing - 2);
        c.lineWidth = 1.25;
        c.strokeStyle = night ? '#aec4dc' : ink;
        c.stroke();
      }
    }
    for (let i = 0; i < 5; i++) {
      const phase = rand() * PI * 2, speed = 5 + rand() * 9;
      const f = (rand() + time * speed / h) % 1, r = .7 + rand() * 1.15;
      const x = strip * (.08 + rand() * .68) + 8 * sin(phase + f * 7) + 6 * sin(time * .3 + phase);
      const y = h * (season === 'summer' ? .81 - f * .56 : f * .78 + .035);
      c.globalAlpha = min(.87, f * 6, (1 - f) * 6);
      if (season === 'summer') {
        c.globalAlpha *= .68 + .32 * sin(phase + time * 1.35);
        oval(x, y, 2.25, 2.25, night ? '#ffffa0' : '#9db575');
      } else if (season === 'winter') {
        oval(x, y, r, r, night ? '#def0ff' : '#8dabbf');
      } else {
        const angle = phase + time * .65;
        oval(x, y, r * 2.25, r * (1 + .6 * cos(angle)), season === 'spring' ? '#e692a7' : '#d58236', angle);
      }
    }
    c.restore();
  }
}
