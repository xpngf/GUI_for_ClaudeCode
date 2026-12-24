import { readUserPreference } from '@/shared/userSettings';

/**
 * The boolean UI preferences and their reducer, kept separate from the provider
 * so the state transitions are unit-testable without rendering anything.
 *
 * The values are stored in `auth.db` through the preference store, so a toggle
 * made on one device is in effect on the next.
 */

/** 全局界面字号档位（百分比）；代码编辑器保持独立字号。 */
export const UI_SCALE_OPTIONS = [90, 100, 110, 125] as const;
export type UiScale = (typeof UI_SCALE_OPTIONS)[number];
export const DEFAULT_UI_SCALE: UiScale = 100;

/** 自定义底色的校验正则：只接受 #rrggbb，空字符串表示恢复主题默认。 */
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Toggles the user controls from Quick Settings and the Settings dialog. */
export type UiPreferences = {
  showRawParameters: boolean;
  showThinking: boolean;
  sendByCtrlEnter: boolean;
  sidebarVisible: boolean;
  keepProjectsExpanded: boolean;
  voiceEnabled: boolean;
  /** 全局界面字号缩放百分比。 */
  uiScale: UiScale;
  /** 浅色主题自定义底色，空字符串表示使用主题默认。 */
  lightBackground: string;
  /** 深色主题自定义底色，空字符串表示使用主题默认。 */
  darkBackground: string;
};

export type UiPreferenceKey = keyof UiPreferences;
export type UiPreferenceValue = boolean | number | string;

export type UiPreferencesAction =
  | { type: 'set'; key: UiPreferenceKey; value: unknown }
  | { type: 'set_many'; value?: Partial<Record<UiPreferenceKey, unknown>> };

const DEFAULTS: UiPreferences = {
  showRawParameters: false,
  showThinking: true,
  sendByCtrlEnter: false,
  sidebarVisible: true,
  keepProjectsExpanded: false,
  voiceEnabled: false,
  uiScale: DEFAULT_UI_SCALE,
  lightBackground: '',
  darkBackground: '',
};

const PREFERENCE_KEYS = Object.keys(DEFAULTS) as UiPreferenceKey[];
/** Prevents an unknown key from being written into the blob. */
const VALID_KEYS = new Set<UiPreferenceKey>(PREFERENCE_KEYS);

/** Values were historically stored as both real booleans and the strings. */
const parseBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    if (value === 'true') return true;
    if (value === 'false') return false;
  }

  return fallback;
};

const parseUiScale = (value: unknown, fallback: UiScale): UiScale => {
  const numeric = typeof value === 'number' ? value : Number(value);
  return (UI_SCALE_OPTIONS as readonly number[]).includes(numeric)
    ? numeric as UiScale
    : fallback;
};

const parseHexColor = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim();
  if (!normalized) return '';
  return HEX_COLOR_PATTERN.test(normalized) ? normalized.toLowerCase() : fallback;
};

const parseValue = <K extends UiPreferenceKey>(key: K, value: unknown, fallback: UiPreferences[K]): UiPreferences[K] => {
  if (key === 'uiScale') {
    return parseUiScale(value, fallback as UiScale) as UiPreferences[K];
  }
  if (key === 'lightBackground' || key === 'darkBackground') {
    return parseHexColor(value, fallback as string) as UiPreferences[K];
  }
  return parseBoolean(value, fallback as boolean) as UiPreferences[K];
};

/**
 * Reads the stored preferences, filling in a default for anything the user has
 * never toggled. Synchronous, because the sidebar's visibility and the composer's
 * send-key are needed on the very first render.
 */
export const readStoredUiPreferences = (): UiPreferences => {
  const stored = readUserPreference<Record<string, unknown>>('uiPreferences', {});

  const result: UiPreferences = { ...DEFAULTS };
  for (const key of PREFERENCE_KEYS) {
    (result as Record<string, unknown>)[key] = parseValue(key, stored[key], DEFAULTS[key]);
  }
  return result;
};

export function uiPreferencesReducer(
  state: UiPreferences,
  action: UiPreferencesAction,
): UiPreferences {
  switch (action.type) {
    case 'set': {
      const { key, value } = action;
      if (!VALID_KEYS.has(key)) {
        return state;
      }

      const nextValue = parseValue(key, value, state[key]);
      // Returning the same object keeps consumers from re-rendering on a no-op.
      return state[key] === nextValue ? state : { ...state, [key]: nextValue };
    }
    case 'set_many': {
      const updates = action.value || {};
      let changed = false;
      const nextState = { ...state };

      for (const key of PREFERENCE_KEYS) {
        if (!(key in updates)) continue;

        const nextValue = parseValue(key, updates[key], state[key]);
        if ((nextState as Record<string, unknown>)[key] !== nextValue) {
          (nextState as Record<string, unknown>)[key] = nextValue;
          changed = true;
        }
      }

      return changed ? nextState : state;
    }
    default:
      return state;
  }
}

// ─── 自定义底色的颜色工具（可单测） ──────────────────────────────────────────

/** #rrggbb -> "H S% L%"（供 Tailwind 的 hsl(var(--background)) 使用）；非法输入返回 null。 */
export function hexToHslTriplet(hex: string): string | null {
  if (!HEX_COLOR_PATTERN.test(hex)) return null;
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  const round = (value: number) => Math.round(value * 1000) / 10;
  return `${round(h * 360)} ${round(s * 100)}% ${round(l * 100)}%`;
}

/** 自定义底色属于深色还是浅色（按相对亮度判断）。 */
export function isDarkBackgroundColor(hex: string): boolean {
  if (!HEX_COLOR_PATTERN.test(hex)) return false;
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance < 0.4;
}

/** 文字与底色的对比度（WCAG），用于提示可读性风险。 */
export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const luminance = (hex: string) => {
    if (!HEX_COLOR_PATTERN.test(hex)) return 0;
    const channel = (start: number) => {
      const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const a = luminance(foregroundHex);
  const b = luminance(backgroundHex);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 根据自定义底色返回可读的前景色（浅/深二选一），保证对比度不低于 4.5。
 */
export function readableForegroundFor(backgroundHex: string): string {
  const light = '#f5f5f5';
  const dark = '#111111';
  return contrastRatio(light, backgroundHex) >= contrastRatio(dark, backgroundHex) ? light : dark;
}
