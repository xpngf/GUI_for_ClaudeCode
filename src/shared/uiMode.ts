import { useSyncExternalStore } from 'react';

import { readUserPreference, subscribeToUserPreferences, writeUserPreference } from '@/shared/userSettings';
import type { SettingsMainTab, UiMode } from '@/shared/types';

/**
 * 界面模式。
 *
 * 三种模式只决定哪些入口和面板可见，不改变权限模式、模型或推理强度等行为。
 * 设置页里全局切换，偏好保存在 auth.db，换浏览器或换设备会跟着走。
 *
 * - 简洁：单页对话，只留问候、最近会话和输入框，适合只想聊天的人。
 * - 正常：侧栏加聊天，不显示权限、强度、文件、Git 等高级入口。
 * - 专业：全部界面，包括终端、浏览器、任务、插件。
 *
 * 默认用简洁模式：一打开就是无侧栏的「今天，从哪里开始？」单页，
 * 需要侧栏、文件、终端等入口时再在设置里切到正常或专业。
 */
export const DEFAULT_UI_MODE: UiMode = 'simple';

const UI_MODE_VALUES: UiMode[] = ['simple', 'normal', 'professional'];

export function normalize_ui_mode(value: unknown): UiMode {
  return UI_MODE_VALUES.includes(value as UiMode) ? (value as UiMode) : DEFAULT_UI_MODE;
}

export function read_ui_mode(): UiMode {
  return normalize_ui_mode(readUserPreference('uiMode', DEFAULT_UI_MODE));
}

export function write_ui_mode(mode: UiMode): void {
  writeUserPreference('uiMode', normalize_ui_mode(mode));
}

/** 当前界面模式，任何一处修改都会通知所有订阅者重新渲染。 */
export function useUiMode(): { ui_mode: UiMode; set_ui_mode: (mode: UiMode) => void } {
  const ui_mode = useSyncExternalStore(
    subscribeToUserPreferences,
    read_ui_mode,
    () => DEFAULT_UI_MODE,
  );
  return { ui_mode, set_ui_mode: write_ui_mode };
}

/**
 * 设置页在当前模式下允许出现的标签。
 * 返回 null 表示不限制（专业模式）。
 * 简洁与正常都只保留外观和关于，区别在界面上：简洁是单页，正常是侧栏加聊天。
 */
export function visible_settings_tabs(mode: UiMode): SettingsMainTab[] | null {
  if (mode === 'simple' || mode === 'normal') {
    return ['appearance', 'about'];
  }
  return null;
}
