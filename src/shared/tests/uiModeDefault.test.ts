import { describe, expect, it } from 'vitest';

import { DEFAULT_UI_MODE, normalize_ui_mode, read_ui_mode } from '@/shared/uiMode';

describe('uiMode defaults', () => {
  it('opens in the sidebar-free simple mode when no preference is stored', () => {
    expect(DEFAULT_UI_MODE).toBe('simple');
    expect(normalize_ui_mode(undefined)).toBe('simple');
    expect(read_ui_mode()).toBe('simple');
  });

  it('keeps valid explicit modes', () => {
    expect(normalize_ui_mode('normal')).toBe('normal');
    expect(normalize_ui_mode('professional')).toBe('professional');
    expect(normalize_ui_mode('unknown')).toBe('simple');
  });
});
