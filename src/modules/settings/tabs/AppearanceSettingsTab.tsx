import { useTranslation } from 'react-i18next';

import { useCoast } from '@/modules/coast';
import { useUiPreferences, useSetUiPreference } from '@/shared/context/UiPreferencesContext';
import { readableForegroundFor } from '@/shared/uiPreferences';
import { useTheme } from '@/shared/context/ThemeContext';
import { useUiMode } from '@/shared/uiMode';
import { cn } from '@/shared/utils';
import type { CoastPreferences, CodeEditorSettingsState, ProjectSortOrder, ThemeMode, UiMode } from '@/shared/types';
import { LanguageSelector } from '@/modules/i18n';
import SettingsCard from '@/modules/settings/SettingsCard';
import SettingsRow from '@/modules/settings/SettingsRow';
import SettingsSection from '@/modules/settings/SettingsSection';
import SettingsToggle from '@/modules/settings/SettingsToggle';

type AppearanceSettingsTabProps = {
  projectSortOrder: ProjectSortOrder;
  onProjectSortOrderChange: (value: ProjectSortOrder) => void;
  codeEditorSettings: CodeEditorSettingsState;
  onCodeEditorWordWrapChange: (value: boolean) => void;
  onCodeEditorShowMinimapChange: (value: boolean) => void;
  onCodeEditorLineNumbersChange: (value: boolean) => void;
  onCodeEditorFontSizeChange: (value: string) => void;
};

/** Rendered by Settings for the "appearance" tab, covering theme, project sorting and code editor preferences. */
export default function AppearanceSettingsTab({
  projectSortOrder,
  onProjectSortOrderChange,
  codeEditorSettings,
  onCodeEditorWordWrapChange,
  onCodeEditorShowMinimapChange,
  onCodeEditorLineNumbersChange,
  onCodeEditorFontSizeChange,
}: AppearanceSettingsTabProps) {
  const { t } = useTranslation('settings');
  const { themeMode, setThemeMode } = useTheme();
  const coast = useCoast();
  const preferences = useUiPreferences();
  const setPreference = useSetUiPreference();
  const { ui_mode, set_ui_mode } = useUiMode();

  const ui_mode_options: Array<{ value: UiMode; label: string; description: string }> = [
    { value: 'simple', label: '简洁', description: '单页对话，只留问候、最近会话和输入框' },
    { value: 'normal', label: '正常', description: '侧栏加聊天，不显示高级入口' },
    { value: 'professional', label: '专业', description: '全部入口，含终端、文件、Git 与插件' },
  ];

  return (
    <div className="space-y-8">
      <SettingsSection
        title="界面模式"
        description="只决定界面上显示哪些入口，不改变权限模式、模型与推理强度。"
      >
        <SettingsCard>
          <div className="grid gap-2 p-3 sm:grid-cols-3">
            {ui_mode_options.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => set_ui_mode(option.value)}
                aria-pressed={ui_mode === option.value}
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-left transition-colors',
                  ui_mode === option.value
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background/40 text-muted-foreground hover:border-foreground/20 hover:text-foreground',
                )}
              >
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{option.description}</span>
              </button>
            ))}
          </div>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="青岛四季">
        <SettingsCard>
          <SettingsRow label="新会话风景" description="仅在新会话显示。四季风景由 AI 生成，保存在本机。">
            <SettingsToggle ariaLabel="新会话风景" checked={coast.preferences.enabled}
              onChange={enabled => coast.update({ enabled })} />
          </SettingsRow>
          {coast.preferences.enabled && (
            <>
              <figure className="relative mx-4 overflow-hidden rounded-lg bg-background">
                <div
                  className="coast-preview h-36 bg-cover bg-center"
                  style={{ backgroundImage: `url("${coast.landscapeUrl}")` }}
                  aria-hidden="true"
                />
                <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-8 text-sm font-medium text-white">
                  {coast.scenes[coast.scene]} · {coast.seasons[coast.season]}季
                </figcaption>
              </figure>
              <SettingsRow label="背景风景" description="每日换景按本地日期轮换，也可以固定一处。">
                <select aria-label="背景风景" className="w-36 rounded-lg border border-input bg-card p-2 text-sm"
                  value={coast.preferences.scene}
                  onChange={e => coast.update({ scene: e.target.value as CoastPreferences['scene'], offset: 0 })}>
                  <option value="daily">每日换景</option>
                  {Object.entries(coast.scenes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select>
              </SettingsRow>
              <SettingsRow label="季节模式">
                <select aria-label="季节模式" className="w-36 rounded-lg border border-input bg-card p-2 text-sm"
                  value={coast.preferences.season}
                  onChange={e => coast.update({ season: e.target.value as CoastPreferences['season'] })}>
                  <option value="auto">自动跟随</option>
                  {Object.entries(coast.seasons).map(([key, name]) => <option key={key} value={key}>{name}季</option>)}
                </select>
              </SettingsRow>
              {coast.preferences.season === 'auto' && (
                <SettingsRow label="所在半球" description="根据系统时区估计，无法判断时按北半球显示。">
                  <select aria-label="所在半球" className="w-36 rounded-lg border border-input bg-card p-2 text-sm"
                    value={coast.preferences.hemisphere}
                    onChange={e => coast.update({ hemisphere: e.target.value as CoastPreferences['hemisphere'] })}>
                    <option value="auto">自动 · {coast.south ? '南' : '北'}半球</option>
                    <option value="north">北半球</option>
                    <option value="south">南半球</option>
                  </select>
                </SettingsRow>
              )}
            </>
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('appearanceSettings.theme.label')}>
        <SettingsCard>
          <SettingsRow
            label={t('appearanceSettings.theme.label')}
            description={t('appearanceSettings.theme.description')}
          >
            <select
              value={themeMode}
              onChange={(event) => setThemeMode(event.target.value as ThemeMode)}
              aria-label={t('appearanceSettings.theme.label')}
              className="w-full touch-manipulation rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus:border-primary focus:ring-1 focus:ring-primary sm:w-36"
            >
              <option value="light">{t('appearanceSettings.theme.light')}</option>
              <option value="dark">{t('appearanceSettings.theme.dark')}</option>
              <option value="system">{t('appearanceSettings.theme.system')}</option>
            </select>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      {/* 全局界面字号：调整根字号，代码编辑器字号保持独立 */}
      <SettingsSection
        title="界面字号"
        description="作用于侧栏、输入框、代码块与弹窗；代码编辑器使用上面独立的编辑器字号。"
      >
        <SettingsCard>
          <SettingsRow label="界面缩放" description="预览立即生效，重启后保持；可随时恢复默认。">
            <div className="flex items-center gap-2">
              <select
                aria-label="界面缩放"
                value={preferences.uiScale}
                onChange={(event) => setPreference('uiScale', Number(event.target.value))}
                className="w-28 rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
              >
                {[90, 100, 110, 125].map((scale) => (
                  <option key={scale} value={scale}>{scale}%</option>
                ))}
              </select>
              {preferences.uiScale !== 100 && (
                <button
                  type="button"
                  onClick={() => setPreference('uiScale', 100)}
                  className="rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  恢复默认
                </button>
              )}
            </div>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      {/* 自定义底色：浅色/深色各自独立，自动派生可读前景色 */}
      <SettingsSection
        title="背景颜色"
        description="浅色与深色主题可分别设置底色；文字与卡片颜色会自动匹配以保证可读性，留空则使用主题默认。"
      >
        <SettingsCard divided>
          <SettingsRow label="浅色主题底色" description="仅在浅色主题下生效。">
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="浅色主题底色"
                value={preferences.lightBackground || '#f6f4ef'}
                onChange={(event) => setPreference('lightBackground', event.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-input bg-card"
              />
              {preferences.lightBackground && (
                <button
                  type="button"
                  onClick={() => setPreference('lightBackground', '')}
                  className="rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  恢复默认
                </button>
              )}
            </div>
          </SettingsRow>
          <SettingsRow label="深色主题底色" description="仅在深色主题下生效。">
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="深色主题底色"
                value={preferences.darkBackground || '#141414'}
                onChange={(event) => setPreference('darkBackground', event.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-input bg-card"
              />
              {preferences.darkBackground && (
                <button
                  type="button"
                  onClick={() => setPreference('darkBackground', '')}
                  className="rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  恢复默认
                </button>
              )}
            </div>
          </SettingsRow>
          {(preferences.lightBackground || preferences.darkBackground) && (
            <SettingsRow label="预览" description="底色与自动匹配的前景色示例。">
              <div className="flex items-center gap-2">
                {preferences.lightBackground && (
                  <span
                    className="rounded-md px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: preferences.lightBackground,
                      color: readableForegroundFor(preferences.lightBackground),
                    }}
                  >
                    浅色示例
                  </span>
                )}
                {preferences.darkBackground && (
                  <span
                    className="rounded-md px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: preferences.darkBackground,
                      color: readableForegroundFor(preferences.darkBackground),
                    }}
                  >
                    深色示例
                  </span>
                )}
              </div>
            </SettingsRow>
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('mainTabs.appearance')}>
        <SettingsCard>
          <LanguageSelector />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('appearanceSettings.projectSorting.label')}>
        <SettingsCard>
          <SettingsRow
            label={t('appearanceSettings.projectSorting.label')}
            description={t('appearanceSettings.projectSorting.description')}
          >
            <select
              value={projectSortOrder}
              onChange={(event) => onProjectSortOrderChange(event.target.value as ProjectSortOrder)}
              className="w-full touch-manipulation rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus:border-primary focus:ring-1 focus:ring-primary sm:w-36"
            >
              <option value="name">{t('appearanceSettings.projectSorting.alphabetical')}</option>
              <option value="date">{t('appearanceSettings.projectSorting.recentActivity')}</option>
            </select>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('appearanceSettings.keepProjectsExpanded.section', { defaultValue: 'Sidebar' })}>
        <SettingsCard>
          <SettingsRow
            label={t('appearanceSettings.keepProjectsExpanded.label', { defaultValue: 'Keep projects expanded' })}
            description={t('appearanceSettings.keepProjectsExpanded.description', { defaultValue: 'Open several projects together and remember them after reloading.' })}
          >
            <SettingsToggle
              checked={preferences.keepProjectsExpanded}
              onChange={(value) => setPreference('keepProjectsExpanded', value)}
              ariaLabel={t('appearanceSettings.keepProjectsExpanded.label', { defaultValue: 'Keep projects expanded' })}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('appearanceSettings.codeEditor.title')}>
        <SettingsCard divided>
          <SettingsRow
            label={t('appearanceSettings.codeEditor.wordWrap.label')}
            description={t('appearanceSettings.codeEditor.wordWrap.description')}
          >
            <SettingsToggle
              checked={codeEditorSettings.wordWrap}
              onChange={onCodeEditorWordWrapChange}
              ariaLabel={t('appearanceSettings.codeEditor.wordWrap.label')}
            />
          </SettingsRow>

          <SettingsRow
            label={t('appearanceSettings.codeEditor.showMinimap.label')}
            description={t('appearanceSettings.codeEditor.showMinimap.description')}
          >
            <SettingsToggle
              checked={codeEditorSettings.showMinimap}
              onChange={onCodeEditorShowMinimapChange}
              ariaLabel={t('appearanceSettings.codeEditor.showMinimap.label')}
            />
          </SettingsRow>

          <SettingsRow
            label={t('appearanceSettings.codeEditor.lineNumbers.label')}
            description={t('appearanceSettings.codeEditor.lineNumbers.description')}
          >
            <SettingsToggle
              checked={codeEditorSettings.lineNumbers}
              onChange={onCodeEditorLineNumbersChange}
              ariaLabel={t('appearanceSettings.codeEditor.lineNumbers.label')}
            />
          </SettingsRow>

          <SettingsRow
            label={t('appearanceSettings.codeEditor.fontSize.label')}
            description={t('appearanceSettings.codeEditor.fontSize.description')}
          >
            <select
              value={codeEditorSettings.fontSize}
              onChange={(event) => onCodeEditorFontSizeChange(event.target.value)}
              className="w-full touch-manipulation rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus:border-primary focus:ring-1 focus:ring-primary sm:w-28"
            >
              <option value="10">10px</option>
              <option value="11">11px</option>
              <option value="12">12px</option>
              <option value="13">13px</option>
              <option value="14">14px</option>
              <option value="15">15px</option>
              <option value="16">16px</option>
              <option value="18">18px</option>
              <option value="20">20px</option>
            </select>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </div>
  );
}
