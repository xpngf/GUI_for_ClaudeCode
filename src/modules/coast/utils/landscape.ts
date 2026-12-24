import type { CoastScene, CoastSeason } from '@/shared/types';

const { sin, cos, PI, max, min, abs, pow } = Math;
const SKY = {
  spring: ['#e5f0f7', '#faf6f4', '#ffd1c1', '#8593ae', '#496f86', '#9aced8', '#e3f1ef', '#ff9b76'],
  summer: ['#bee7f6', '#f2fbfb', '#ffe5b6', '#66a5ab', '#215772', '#56b7c7', '#c5ebec', '#ffb652'],
  autumn: ['#fae1cb', '#fff6ec', '#ffbd8a', '#bc837d', '#675473', '#bd9ea4', '#ffe1b4', '#ff7544'],
  winter: ['#d4e7f6', '#f4f8fc', '#ffe1ce', '#829dbc', '#365777', '#7fabca', '#ddedf7', '#ffa782'],
};
const DUSK = {
  spring: ['#151939', '#2c3054', '#eea8ac', '#8379a1', '#292b52', '#454778', '#1c274d', '#fff2c9'],
  summer: ['#0a1e3a', '#173852', '#79b6cb', '#417ca4', '#142846', '#196388', '#0c2848', '#fff1c3'],
  autumn: ['#1b193b', '#373052', '#fb946f', '#955e7a', '#2b2749', '#784e6c', '#282143', '#ffe5a4'],
  winter: ['#0d1b39', '#203756', '#b7cfe3', '#4a6e9b', '#172c4c', '#355982', '#152646', '#fff0c3'],
};

/** Render the static panorama once per size, scene, theme or season. */
export function paintCoast(c: CanvasRenderingContext2D, w: number, h: number,
  scene: CoastScene, season: CoastSeason, dark: boolean) {
  const city = scene === 'beach', night = city || dark;
  const upland = scene === 'zhushan', snowy = season === 'winter';
  const [top, middle, edge, mist, ink, sea, shore, sun] = (night ? DUSK : SKY)[season];
  const horizon = h * (city ? 0.77 : 0.76), depth = h - horizon;
  const u = min(w / 940, h / 550, 1.7);
  const inset = min(w * .095, 133);
  let seed = 9871;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  type Point = [number, number];
  type Paint = string | CanvasGradient;
  function poly(points: Point[], color: Paint, stroke = 0) {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    if (stroke) { c.strokeStyle = color; c.lineWidth = stroke; c.stroke(); }
    else { c.closePath(); c.fillStyle = color; c.fill(); }
  }
  function oval(x: number, y: number, a: number, b: number, color: Paint, tilt = 0) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, a, b, tilt, 0, 2 * PI);
    c.fill();
  }
  function box(x: number, y: number, width: number, height: number, color: Paint) {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  }
  function glow(x: number, y: number, size: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, size);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    box(x - size, y - size, 2 * size, 2 * size, g);
  }
  function wash(y: number, end: number, colors: [number, string][]) {
    const gradient = c.createLinearGradient(0, y, 0, end);
    for (const [offset, color] of colors) gradient.addColorStop(offset, color);
    box(0, y, w, end - y, gradient);
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // Only the city needs a hint of dusk, fading out above the rooftops.
  if (city) wash(horizon * .32, horizon, [[0, top + '00'], [.7, middle + '88'], [1, edge]]);
  function ridge(layer: number, base: number, high: number, color: string) {
    const pts: Point[] = [], caps: Point[] = [];
    let noise = 0;
    for (let x = 0; x <= w + 2; x += 2) {
      const f = x / w, phase = layer * 3.5;
      const rough = .08 * sin(f * 41 + phase) + .03 * sin(f * 107 - phase) + .015 * cos(f * 231);
      let rise = .19 + .51 * pow(abs(f - .5) * 2, 1.5) + .14 * sin(f * 15 + phase) + rough;
      if (scene === 'laoshan') {
        const peaks = max(0, 1 - abs(f - (.86 - layer * .055)) * 4.3);
        rise += .55 * peaks + (.04 * sin(f * 86) + .08 * sin(f * 26)) * peaks;
      }
      noise = noise * .78 + (rand() - .5) * 2 * u;
      const y = base - rise * high + noise;
      pts.push([x, y]);
      caps.push([x, y + max(0, (rise - .48) * (13 + 6 * sin(x / 8) + 5 * rand())) * u]);
    }
    poly([...pts, [w + 2, h], [-1, h]], color);
    if (snowy && !upland) poly([...pts, ...caps.reverse()], night ? '#bacdea62' : '#ffffffb9');
    if (layer > 1 && !city) {
      for (const [x, y] of pts) {
        if (rand() < .28) continue;
        const size = (1.5 + rand() * 6) * u;
        poly([[x - size * .4, y + 2], [x, y - size], [x + .4 * size, y + 2]], color);
      }
    }
  }
  const hillHeight = h * (scene === 'laoshan' ? .34 : upland ? .41 : city ? .11 : .18);
  for (let j = 0; j < 4; j++) {
    ridge(j, horizon + (j - 2) * hillHeight * .12, hillHeight * (1 - .13 * j),
      [mist + '58', mist + '9b', mist, ink + 'c7'][j]);
    if (j < 3 && (upland || scene === 'laoshan')) {
      wash(horizon - hillHeight * .61, upland ? h : horizon, [[0, edge + '00'], [1, edge + '99']]);
    }
  }
  const reflections: [number, number, string][] = [];
  if (city || scene === 'plaza') {
    const neon = ['#ffb98d', '#ffe6a1', '#82edff', '#fd80b8', '#8facff'];
    for (let row = 0; row < 2; row++) {
      for (let x = -4; x < w;) {
        const f = x / w, width = (10 + rand() * (row ? 24 : 14)) * u;
        const cluster = .3 + .53 * pow(abs(2 * f - 1), .72) + .24 * sin(f * 20 + 1.7);
        const height = (16 + max(0, cluster) * (34 + rand() * 121) * (row ? 1 : .8)) * u * (city ? 1 : .63);
        const y = horizon - height;
        const light = neon[Math.floor(rand() * neon.length)];
        const paint = night ? (row ? '#142345' : '#393d69') : (row ? '#7793a7' : '#a0afbe');
        const cut = rand() > .68 ? width * .33 : 0;
        poly([[x, horizon], [x, y + cut], [x + width, y], [x + width, horizon]], paint);
        box(x + width * .65, y + cut * .4, width * .35, height - cut * .4, '#a1e1ff32');
        if (height > 85 * u) {
          box(x + width * .5, y + cut - 13 * u, u, 13 * u, paint);
          if (night) oval(x + width * .5, y + cut - 13 * u, u, u, '#ff897c');
        }
        for (let yy = y + cut + 4 * u; yy < horizon - 4 * u; yy += 4 * u) {
          for (let xx = x + 2 * u; xx < x + width - 2 * u; xx += 4 * u) {
            if (rand() < .47) box(xx, yy, 1.8 * u, 1.2 * u, night ? light + 'bd' : '#eff8fba9');
          }
        }
        if (night) {
          poly([[x + 1, horizon - 2], [x + 1, y + cut], [x + width, y]], light + 'd8', u * 1.4);
          if (rand() > .56) {
            for (let j = 1; j < 4; j++) box(x + width * j / 5, y + cut + 3, u, height - cut - 3, light + 'a5');
          }
          glow(x + width / 2, y + cut, 14 * u, light + '4b');
          if (row) reflections.push([x + width / 2, width, light]);
        }
        x += width + (row ? 2 + rand() * 8 : 1) * u;
      }
    }
    box(0, horizon - 6 * u, w, 8 * u, ink);
    for (let i = 0; i < w; i += 8 * u) {
      oval(i, horizon - u * 3, u * 1.7, u, night ? '#ffdfa1' : '#d9e5e8');
      if (night) glow(i, horizon - 3 * u, 8 * u, '#ffc58a8c');
    }
  }
  if (!upland) {
    wash(horizon, h, [[0, sea], [.5, city ? '#27376a' : sea], [1, shore]]);

    for (const [x, width, light] of reflections) {
      const length = depth * (.31 + rand() * .67);
      for (let j = 0; j < 52; j++) {
        const f = rand();
        oval(x + (rand() - .5) * width * (1 + f), horizon + length * f,
          u * (1 + rand() * 8), u * (.35 + rand() * .74), light + (f > .56 ? '45' : '9d'));
      }
    }
    for (let j = 0; j < 430; j++) {
      oval(rand() * w, horizon + rand() * depth, (1 + rand() * 24) * u, .2 + rand() * .56,
        j % 3 ? ink + '26' : night ? '#a7d5ff4a' : '#ffffffa3');
    }
  }
  if (scene === 'beacon') {
    for (let row = 0; row < 3; row++) {
      for (let x = -4; x < w * (.265 - .04 * row);) {
        const width = (8 + rand() * 16) * u;
        const y = horizon - ((1 - x / (.28 * w)) * (32 - row * 12) + 6 + 10 * rand()) * u;
        box(x, y, width, horizon - y, night ? '#43506a' : '#fff4df');
        box(x, y, width * .28, horizon - y, '#34486a46');
        poly([[x - 1, y], [x + .22 * width, y - .26 * width], [x + .77 * width, y - .26 * width],
          [x + width + 1, y]], snowy ? '#ffffff' : night ? '#8d5262' : '#d57254');
        for (let j = 1; j <= 3; j++) box(x + width * j / 5, y + 3 * u, 1.7 * u, 3 * u, night ? sun : ink);
        x += width + rand() * u * 3;
      }
    }
    c.save();
    c.translate(w - inset, horizon + 5 * u);
    c.scale(u, u);
    poly([[-113, 17], [-62, 8], [-38, 0], [3, -9], [42, -3], [70, 8], [158, 22]], ink);
    box(-49, -16, 41, 19, '#fff1de');
    poly([[-53, -16], [-37, -28], [-24, -28], [-3, -16]], '#b85240');
    box(-39, -9, 5, 11, ink);
    box(-26, -11, 6, 7, night ? sun : ink);
    poly([[-15, 4], [-8, -65], [8, -65], [15, 4]], '#fff9e9');
    poly([[4, 4], [1, -65], [8, -65], [15, 4]], '#46719854');
    box(-10, -49, 20, 11, '#c65840');
    box(-2, -26, 4, 8, ink);
    box(-3, -12, 6, 14, ink);
    box(-13, -68, 26, 5, ink);
    box(-8, -81, 16, 13, ink);
    box(-6, -79, 12, 10, '#ffdda2');
    box(-.8, -97, 1.6, 29, ink);
    poly([[-12, -81], [0, -91], [12, -81]], '#c64c3c');
    if (night) glow(0, -74, 21, '#ffd585cf');
    c.restore();
  }
  if (scene === 'plaza') {
    c.save();
    c.translate(inset, horizon + depth * .43);
    c.scale(u, u);
    poly([[-360, 80], [-360, -25], [-75, -16], [69, -16], [112, -6], [80, 1], [168, 9], [53, 22], [-40, 36]], night ? '#434360' : '#d7bda3');
    poly([[-255, -5], [117, 10], [83, 15], [-266, 4]], night ? '#202440' : '#b0927e');
    for (let i = 0; i < 3; i++) box(-50 - 7 * i, -10 + i * 4, 103 + 15 * i, 4, night ? '#887474' : '#f9e2ca');
    // Asymmetrical curling steel rings of 五月的风.
    for (const [x, y, r, tilt] of [
      [0, -18, 32, -.08], [-4, -35, 46, .12], [-6, -55, 60, .21], [3, -76, 72, .14],
      [14, -100, 67, -.05], [16, -122, 52, -.24], [8, -140, 38, -.35], [-6, -153, 24, -.34],
    ]) {
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      oval(0, 0, r, r * .26, '#a12027');
      const red = c.createLinearGradient(-r, 0, r, 0);
      red.addColorStop(0, '#d42a27');
      red.addColorStop(.42, '#ff533e');
      red.addColorStop(1, '#b81924');
      c.beginPath();
      c.moveTo(-r, 0);
      c.bezierCurveTo(-r, 12, r, 4, r, -3);
      c.bezierCurveTo(r - 1, 21, -r + 5, 30, -r, 0);
      c.fillStyle = red;
      c.fill();
      c.restore();
    }
    c.beginPath();
    c.moveTo(-25, -148);
    c.quadraticCurveTo(-38, -166, 5, -192);
    c.quadraticCurveTo(-13, -170, 13, -158);
    c.fillStyle = '#ec372f';
    c.fill();
    c.restore();
  }
  if (city) {
    for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.moveTo(w, horizon + depth * (.24 + .04 * j));
      c.bezierCurveTo(w * .79, horizon + depth * .37, w * .79, h - depth * (.23 - j * .04), w * .23, h + u * j * 6);
      c.lineTo(w, h + 1);
      c.closePath();
      c.fillStyle = ['#dbefff9c', '#4c637f', '#e2edfa83', '#392f50'][j];
      c.fill();
    }
  }
  if (scene === 'laoshan') {
    c.save();
    c.translate(w - inset, horizon);
    c.scale(u, u);
    poly([[-205, 23], [-166, 10], [-147, -19], [-109, -23], [-78, -65], [-53, -56], [-30, -78],
      [7, -68], [56, -93], [91, -82], [155, -128], [270, -70], [270, 32]], ink);
    for (let i = 0; i < 33; i++) {
      const x = (rand() - .5) * 285, y = -rand() * 29 - x * .29 - 27, r = 7 + rand() * 32;
      poly([[x - r, y + r], [x - .4 * r, y], [x, y - .13 * r], [x + .6 * r, y + r]], mist + 'aa');
      poly([[x - r, y + r], [x - .4 * r, y], [x, y - .13 * r], [x - .25 * r, y + .6 * r]], '#ffefcc5a');
    }
    box(-27, -91, 51, 25, '#c36242');
    for (let x = -22; x < 23; x += 10) box(x, -88, 6, 20, '#592e29');
    for (let i = 0; i < 2; i++) {
      const y = -92 - i * 16, r = 41 - 10 * i;
      box(-17, y, 34, 6, '#dc7752');
      poly([[-r, y - 9], [-r * .73, y - 6], [0, y - 22], [r * .73, y - 6], [r, y - 9],
        [r - 8, y], [-r + 8, y]], '#213a41');
      poly([[-r, y - 9], [-r * .73, y - 6], [0, y - 22], [r * .73, y - 6], [r, y - 9]], snowy ? '#e7f2fd' : '#92aa9d', 2);
    }
    box(-1, -139, 2, 12, ink);
    for (let i = 0; i < 11; i++) {
      const x = 35 + rand() * 122, y = -54 - x * .38;
      poly([[x, y], [x - 4, y - 30], [x + 9, y - 45]], '#233e43', 3);
      for (let j = 0; j < 4; j++) oval(x + 9 - 5 * j, y - 46 + 7 * j, 15 + j * 2, 5, night ? '#122e36' : '#1e5b55', -.16);
    }
    c.restore();
  }
  if (upland) {
    ridge(2, .96 * h, .37 * h, night ? '#243747' : '#517a6a');
    ridge(3, 1.03 * h, .29 * h, night ? '#1d2d3e' : '#335e54');
    for (let i = 0; i < w * .44; i++) {
      const x = rand() * w, f = x / w, y = h - h * (.035 + .26 * pow(abs(f - .48) * 2, 2)) * rand();
      const r = (.8 + rand() * 4) * u;
      oval(x, y, 1.8 * r, r, ['#b73965', '#eb6381', '#fe979a', '#f5c3b3'][i % 4], rand() * 2);
    }
    for (let j = 0; j < 28; j++) {
      const f = j / 27, x = f * w + (rand() - .5) * 35 * u;
      const y = h - h * (.04 + .27 * pow(abs(f - .52) * 2, 2)) * (.45 + .45 * rand());
      c.save();
      c.translate(x, y);
      c.scale(u, u);
      for (let i = 0; i < 13; i++) {
        c.rotate(2.4);
        oval(26, 0, 21, 6, ['#153d3c', '#347557', '#609061'][i % 3]);
      }
      for (let b = 0; b < 5; b++) {
        c.save();
        c.translate((rand() - .5) * 57, (rand() - .5) * 47);
        const r = (6 + rand() * 9);
        for (let p = 0; p < 5; p++) {
          c.rotate(PI * .4);
          oval(r * .74, 0, r, r * .67, ['#cc315d', '#f95671', '#fe7280', '#ff919d', '#ee3d67'][(b + p) % 5]);
          oval(r * .42, 0, r * .6, r * .25, '#b0185345');
        }
        for (let p = 0; p < 7; p++) {
          const a = rand() * 3, len = r * rand();
          poly([[0, 0], [cos(a) * len, sin(a) * len]], '#ffded0', .65);
          oval(cos(a) * len, sin(a) * len, 1, 1, '#ffe199');
        }
        c.restore();
      }
      c.restore();
    }
  }

  // Apply the fade to the pixels themselves, independent of CSS mask support.
  c.save();
  c.globalCompositeOperation = 'destination-in';
  const fade = c.createLinearGradient(0, 0, w, 0);
  const edgeWidth = min(.255, 365 / w);
  for (const [fraction, opacity] of [[0, 1], [.32, .9], [.55, .6], [.82, .14], [1, 0]]) {
    const color = 'rgba(0,0,0,' + opacity + ')';
    fade.addColorStop(edgeWidth * fraction, color);
    fade.addColorStop(1 - edgeWidth * fraction, color);
  }
  box(0, 0, w, h, fade);
  const vertical = c.createLinearGradient(0, 0, 0, h);
  vertical.addColorStop(.22, 'transparent');
  vertical.addColorStop(.66, '#000c');
  vertical.addColorStop(.86, '#000');
  vertical.addColorStop(1, '#0006');
  box(0, 0, w, h, vertical);
  c.restore();
  return { depth, ink, night, u, inset };
}
