// 一次性脚本：把所有语言包 sidebar.json 里的 app.title 改成 Visual Claude Code
// 只改这一个键，其余字段原样保留，缩进保持 2 空格
const fs = require('node:fs');
const path = require('node:path');

const NEW_TITLE = 'Visual Claude Code';
const localesDir = path.join(__dirname, '..', 'src', 'modules', 'i18n', 'locales');

let changed = 0;
for (const locale of fs.readdirSync(localesDir)) {
  const file = path.join(localesDir, locale, 'sidebar.json');
  if (!fs.existsSync(file)) continue;

  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data.app) {
    console.log(`skip ${locale}: 没有 app 字段`);
    continue;
  }
  const before = data.app.title;
  data.app.title = NEW_TITLE;
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`${locale}: ${before} -> ${NEW_TITLE}`);
  changed += 1;
}
console.log(`\n共修改 ${changed} 个语言包`);
