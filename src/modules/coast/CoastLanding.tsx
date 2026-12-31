import { ChevronDown, MapPin, Shuffle } from 'lucide-react';
import type { ReactNode } from 'react';

import type { useCoast } from '@/modules/coast/hooks/useCoast';
import type { CoastPreferences } from '@/shared/types';
import '@/modules/coast/coast.css';

type LandingProps = {
  coast: ReturnType<typeof useCoast>;
  dark: boolean;
  children: ReactNode;
};

/** The chat module uses this landscape only while a new conversation is empty. */
export function CoastLanding({ coast, dark, children }: LandingProps) {
  const { scene, season, scenes, seasons, landscapeUrl, update, preferences, next } = coast;

  return (
    <div className="coast-view" data-night={dark} data-scene={scene} data-season={season}>
      {/* The plain theme surface remains usable while a photo loads or if it fails. */}
      <div
        className="coast-landscape"
        style={{ backgroundImage: `url("${landscapeUrl}")` }}
        aria-hidden="true"
      />
      <div className="coast-content">{children}</div>
      <div className="coast-controls" role="group" aria-label="青岛四季">
        <label title="选择青岛风景">
          <MapPin size={14} /><span>{scenes[scene]}</span><ChevronDown size={12} />
          <select aria-label="选择青岛风景" value={preferences.scene}
            onChange={e => update({ scene: e.target.value as CoastPreferences['scene'], offset: 0 })}>
            <option value="daily">每日换景</option>
            {Object.entries(scenes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label title="选择季节">
          {seasons[season]}季<ChevronDown size={12} />
          <select aria-label="选择季节" value={preferences.season}
            onChange={e => update({ season: e.target.value as CoastPreferences['season'] })}>
            <option value="auto">跟随系统日期</option>
            {Object.entries(seasons).map(([key, name]) => <option key={key} value={key}>{name}季</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={next}
          aria-label="换一景"
          title={preferences.scene === 'daily' ? '换一景' : '换一景（仅当次切换，不改变固定的景点）'}
        >
          <Shuffle size={15} />
        </button>
      </div>
    </div>
  );
}
