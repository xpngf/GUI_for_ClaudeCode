import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, MapPin, Shuffle } from 'lucide-react';

import type { CoastPreferences, CoastSeason } from '@/shared/types';
import type { useCoast } from '@/modules/coast/hooks/useCoast';
import { paintCoast } from '@/modules/coast/utils/landscape';
import { paintMotion } from '@/modules/coast/utils/motion';
import { paintBranches } from '@/modules/coast/utils/branches';
import '@/modules/coast/coast.css';

const GROWTH_KEY = 'visual-claude.coast.last-season';
const GROWTH_MS = 5600;
let lastInMemory: CoastSeason | undefined;

function growthStart(season: CoastSeason) {
  const now = performance.now();
  let previous = lastInMemory as string | undefined;
  try {
    previous = localStorage.getItem(GROWTH_KEY) ?? previous;
    localStorage.setItem(GROWTH_KEY, season);
  } catch { /* Ephemeral sessions remember the last season in memory. */ }
  lastInMemory = season;
  return previous === season ? now - GROWTH_MS : now;
}

type LandingProps = {
  coast: ReturnType<typeof useCoast>;
  dark: boolean;
  children: ReactNode;
};

/** Used by chat's new-session landing page to frame its controls with a local landscape. */
export function CoastLanding({ coast, dark, children }: LandingProps) {
  const { scene, season, scenes, seasons, update, preferences, next } = coast;
  const view = useRef<HTMLDivElement>(null);
  // Keep the original start time across palette and scene changes.
  const growth = useRef<{ season: CoastSeason; at: number } | null>(null);
  useLayoutEffect(() => {
    const root = view.current;
    if (!root || !window.ResizeObserver) return;
    const [land, plants, air] = Array.from(root.querySelectorAll('canvas'));
    const sky = land.getContext('2d'), flora = plants.getContext('2d'), motion = air.getContext('2d');
    if (!sky || !flora || !motion) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = -Infinity, w = 0, h = 0, visible = true, settled = false;
    let layout: ReturnType<typeof paintCoast>;
    function tick(now: number) {
      if (!visible || document.hidden || !w || !h || !motion || !flora) return;
      if (!growth.current || growth.current.season !== season) {
        growth.current = { season, at: growthStart(season) };
      }
      if (now - last >= 1000 / 24 || reduce.matches) {
        last = now;
        if (!settled) {
          const progress = reduce.matches ? 1 : Math.min(1, Math.max(0, (now - growth.current.at) / GROWTH_MS));
          paintBranches(flora, w, h, season, progress);
          settled = progress >= 1;
          if (reduce.matches) growth.current.at = now - GROWTH_MS;
        }
        paintMotion(motion, w, h, reduce.matches ? 0 : now / 1000, scene, season, layout);
      }
      if (!reduce.matches) frame = requestAnimationFrame(tick);
    }
    function resume() {
      cancelAnimationFrame(frame);
      last = -Infinity;
      tick(performance.now());
    }
    function resize() {
      if (!root || !sky || !motion || !flora) return;
      w = root.clientWidth;
      h = root.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4000000 / (w * h)));
      const strip = Math.min(h * .59, w * .37, 440);
      for (const context of [sky, flora, motion]) {
        context.canvas.width = Math.ceil(w * dpr);
        context.canvas.height = Math.ceil((context === sky ? strip : h) * dpr);
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      layout = paintCoast(sky, w, strip, scene, season, dark);
      settled = false;
      resume();
    }
    const sizes = new ResizeObserver(resize);
    sizes.observe(root);
    const visibility = window.IntersectionObserver && new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      resume();
    });
    visibility?.observe(root);
    reduce.addEventListener('change', resume);
    document.addEventListener('visibilitychange', resume);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      visibility?.disconnect();
      reduce.removeEventListener('change', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [scene, season, dark]);

  return (
    <div ref={view} className="coast-view" data-night={dark} data-scene={scene} data-season={season}>
      <canvas aria-hidden="true" key={scene + season} className="coast-panorama" />
      <canvas aria-hidden="true" className="coast-branches" />
      <canvas aria-hidden="true" className="coast-air" />
      <div className="coast-content">{children}</div>
      <div className="coast-controls">
        <label title="选择季节">
          {seasons[season]}<ChevronDown size={12} />
          <select aria-label="选择季节" value={preferences.season}
            onChange={e => update({ season: e.target.value as CoastPreferences['season'] })}>
            <option value="auto">跟随系统日期</option>
            {Object.entries(seasons).map(([key, name]) => <option key={key} value={key}>{name}季</option>)}
          </select>
        </label>
        <label title="选择青岛风景">
          <MapPin size={13} /><span>{scenes[scene]}</span><ChevronDown size={12} />
          <select aria-label="选择青岛风景" value={preferences.scene}
            onChange={e => update({ scene: e.target.value as CoastPreferences['scene'], offset: 0 })}>
            <option value="daily">每日换景</option>
            {Object.entries(scenes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <button type="button" onClick={next} aria-label="换一景" title="换一景"><Shuffle size={14} /></button>
      </div>
    </div>
  );
}
