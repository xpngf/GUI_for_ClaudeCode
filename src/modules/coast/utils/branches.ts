import type { CoastSeason } from '@/shared/types';

const { sin, cos, PI, min, max } = Math;
const LEAVES = {
  spring: ['#81a973', '#4f8563', '#96b588'],
  summer: ['#2c7b65', '#62ac78', '#9bbb61'],
  autumn: ['#e98a35', '#f2b831', '#c54d2c'],
  winter: ['#204e55', '#3f7370', '#5e9083'],
};

/** Grow from the trunk to each offshoot. A stable seed keeps opening buds in place. */
export function paintBranches(c: CanvasRenderingContext2D, w: number, h: number, season: CoastSeason, progress: number) {
  c.clearRect(0, 0, w, h);
  const scale = min(w / 1590, h / 930, .86);
  let seed = 3265;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const winter = season === 'winter', spring = season === 'spring';
  const ease = (v: number) => {
    const t = min(1, max(0, v));
    return t * t * (3 - 2 * t);
  };
  function oval(x: number, y: number, r: number, b: number, color: string) {
    c.beginPath();
    c.ellipse(x, y, r, b, 0, 0, 2 * PI);
    c.fillStyle = color;
    c.fill();
  }
  function leaf(color: string) {
    c.beginPath();
    c.moveTo(0, 0);
    if (season === 'autumn') {
      c.lineTo(10, -4);
      c.quadraticCurveTo(20, -20, 25, -9);
      c.lineTo(23, -8);
      c.quadraticCurveTo(28, -7, 25, -2);
      c.lineTo(19, 0);
      c.bezierCurveTo(33, 3, 22, 17, 12, 7);
    } else {
      c.bezierCurveTo(3, -8, 16, -9, 29, 0);
      c.bezierCurveTo(19, 1, 13, 13, 0, 0);
    }
    c.closePath();
    c.fillStyle = color;
    c.fill();
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(season === 'autumn' ? 18 : 23, 0);
    c.lineWidth = .75;
    c.strokeStyle = '#fbf4bb9a';
    c.stroke();
  }
  function bloom(kind: number) {
    for (let i = 0; i < 5; i++) {
      c.rotate(2 * PI / 5);
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(-12, -7, -6, -19, 0, -13);
      c.bezierCurveTo(6, -19, 12, -7, 0, 0);
      c.fillStyle = ['#f795aa', '#ffe7e5', '#fcb7c8'][kind];
      c.fill();
      oval(0, -3, 1.7, 3, '#d94b7975');
      oval(0, -4, .9, .9, '#ffedac');
    }
    oval(0, 0, 1.6, 1.6, '#cb5e68');
  }
  function twig(x: number, y: number, angle: number, length: number, bend: number, level: number, start: number) {
    const count = level === 0 ? 20 : 9;
    const duration = level === 0 ? .48 : level === 1 ? .24 : .12;
    const grown = (progress - start) / duration;
    for (let i = 1; i <= count; i++) {
      const t = i / count, a = angle + t * bend + .095 * sin(i * .91);
      const dx = cos(a) * length / count, dy = sin(a) * length / count;
      const frac = min(1, max(0, grown * count - i + 1));
      const width = (1 - .86 * t) * [10, 4, 1.8][level];
      if (frac > 0) {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + dx * frac, y + dy * frac);
        c.strokeStyle = winter ? '#48545c' : '#744f44';
        c.lineWidth = width;
        c.stroke();
        if (winter && level < 2 && cos(a) > .44) {
          c.beginPath();
          c.moveTo(x, y - width * .5);
          c.lineTo(x + dx * frac, y + dy * frac - width * .5);
          c.strokeStyle = '#f1f9ff';
          c.lineWidth = width * .58;
          c.stroke();
        }
      }
      x += dx;
      y += dy;
      const at = start + t * duration;
      if (level < 2 && (level ? i === 6 : i % 3 === 0)) {
        const side = i % 2 === 0 ? -1 : 1;
        twig(x, y, a + side * (.57 + rand() * .58), (level ? 28 : 77) * (.75 + rand() * .6),
          (rand() - .32) * 1.15, level + 1, at);
      }
      if (level && (i === count || i % 3 === 0)) {
        const kind = Math.floor(rand() * 3);
        const turn = a + (i % 2 ? 1 : -1) * (.55 + rand() * .83);
        const size = (.52 + rand() * .58) * ease((progress - at) / .15);
        if (size <= 0) continue;
        c.save();
        c.translate(x, y);
        c.rotate(turn);
        c.scale(size, size);
        if (spring && (kind !== 0 || i === count)) bloom(kind);
        else {
          leaf(LEAVES[season][kind]);
          if (winter && i === count) {
            oval(0, 3, 4, 4, '#c03c31');
            oval(6, -2, 3.6, 3.6, '#f16843');
            oval(5, -3, 1.4, 1.4, '#fee4be');
          }
        }
        c.restore();
      }
    }
  }
  c.save();
  c.scale(scale, scale);
  c.lineCap = 'round';
  twig(-12, 13, .58, 274, -.74, 0, 0);
  twig(-32, 19, 1.03, 147, -.29, 0, .03);
  c.restore();
  c.save();
  c.translate(w, 0);
  c.scale(-scale * .59, scale * .59);
  twig(-42, -30, 1.22, 208, -.62, 0, .04);
  c.restore();
}
