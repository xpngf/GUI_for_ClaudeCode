// 用无头 Chrome 把 SVG 渲染成各尺寸 PNG，替换原版蓝色图标
// 依赖 claude-gui/tools 下安装的 puppeteer-core
const fs = require('node:fs');
const path = require('node:path');

const puppeteer = require(path.join(
  'D:', 'Desktop', '学习', 'claude项目专用', 'claude-gui', 'tools', 'node_modules', 'puppeteer-core'
));

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const logoRounded = fs.readFileSync(path.join(PUBLIC, 'logo.svg'), 'utf8');
const favSquare = fs.readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8');

const jobs = [
  { file: 'logo-32.png', size: 32, svg: logoRounded },
  { file: 'logo-64.png', size: 64, svg: logoRounded },
  { file: 'logo-128.png', size: 128, svg: logoRounded },
  { file: 'logo-256.png', size: 256, svg: logoRounded },
  { file: 'logo-512.png', size: 512, svg: logoRounded },
  { file: 'favicon.png', size: 32, svg: favSquare },
];

// PWA 图标：按文件名里的尺寸生成
const iconsDir = path.join(PUBLIC, 'icons');
if (fs.existsSync(iconsDir)) {
  for (const f of fs.readdirSync(iconsDir)) {
    const m = /^icon-(\d+)x\d+\.png$/.exec(f);
    if (m) jobs.push({ file: `icons/${f}`, size: Number(m[1]), svg: favSquare });
  }
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu'],
  });

  for (const job of jobs) {
    const page = await browser.newPage();
    await page.setViewport({ width: job.size, height: job.size, deviceScaleFactor: 1 });
    const html = `<html><body style="margin:0;padding:0;overflow:hidden">${job.svg.replace(
      /<svg\s/,
      `<svg style="display:block;width:${job.size}px;height:${job.size}px" `
    )}</body></html>`;
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({
      path: path.join(PUBLIC, job.file),
      clip: { x: 0, y: 0, width: job.size, height: job.size },
    });
    await page.close();
    console.log(`生成 ${job.file}  ${job.size}x${job.size}`);
  }

  await browser.close();
  console.log(`\n共生成 ${jobs.length} 个图标`);
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
