// 把所有语言包里的品牌词 CloudCLI 统一替换成 Visual Claude Code
// 只改字符串值，不动键名和结构
const fs = require('node:fs');
const path = require('node:path');

const localesDir = path.join(__dirname, '..', 'src', 'modules', 'i18n', 'locales');
const FROM = /CloudCLI/g;
const TO = 'Visual Claude Code';

function walk(node, counter) {
  if (typeof node === 'string') {
    if (FROM.test(node)) {
      counter.count += 1;
      return node.replace(FROM, TO);
    }
    return node;
  }
  if (Array.isArray(node)) return node.map((x) => walk(x, counter));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = walk(v, counter);
    return out;
  }
  return node;
}

let filesChanged = 0;
let totalHits = 0;

for (const locale of fs.readdirSync(localesDir)) {
  const dir = path.join(localesDir, locale);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    const full = path.join(dir, file);
    const raw = fs.readFileSync(full, 'utf8');
    if (!raw.includes('CloudCLI')) continue;

    const counter = { count: 0 };
    const data = JSON.parse(raw);
    const next = walk(data, counter);
    if (counter.count > 0) {
      fs.writeFileSync(full, JSON.stringify(next, null, 2) + '\n', 'utf8');
      console.log(`${locale}/${file}: ${counter.count} 处`);
      filesChanged += 1;
      totalHits += counter.count;
    }
  }
}

console.log(`\n共修改 ${filesChanged} 个文件，${totalHits} 处文案`);
