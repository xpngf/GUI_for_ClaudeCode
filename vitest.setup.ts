import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Auto-cleanup only self-registers when vitest globals are enabled, and they are
// not. Without this, a hook rendered in one test stays mounted — with its timers
// and effects live — for the rest of the file.
afterEach(cleanup);

// 现有前端测试的断言按英文界面写（按钮名 Stop/Cancel、提示文本等），而应用在
// 没有保存语言偏好时默认 zh-CN。在模块加载前把语言偏好镜像种子化为英文，
// 让测试继续验证行为而不是撞上中文文案；需要中文的测试可以自行覆盖。
try {
  localStorage.setItem('user-preferences', JSON.stringify({ userLanguage: 'en' }));
} catch {
  // jsdom 里 localStorage 一定存在；不可用时忽略，只影响默认语言
}

// jsdom ships no `matchMedia`, and components that pick a layout from the
// viewport call it during render. Report the desktop breakpoint, which is the
// layout the sidebar row tests assert on.
if (typeof window.matchMedia !== 'function') {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
