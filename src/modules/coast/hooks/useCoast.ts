import { useEffect, useState, useSyncExternalStore } from 'react';

import type { CoastPreferences, CoastScene, CoastSeason } from '@/shared/types';

const SCENES: Record<CoastScene, string> = {
  plaza: '五四广场',
  beach: '第三海水浴场 · 城市夜景',
  laoshan: '崂山山海',
  zhushan: '珠山杜鹃',
  beacon: '小青岛灯塔',
};
const SEASONS: Record<CoastSeason, string> = {
  spring: '春', summer: '夏', autumn: '秋', winter: '冬',
};
const STORAGE_KEY = 'visual-claude.coast.v1';
const EVENT = 'coast:changed';
const DAY_MS = 86400000;
let fallback = '';
let storageUnavailable = false;

// These display settings belong to this device, just like its clock and time zone.
function snapshot() {
  try {
    if (!storageUnavailable) return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch { storageUnavailable = true; }
  return fallback;
}

function subscribe(changed: () => void) {
  window.addEventListener('storage', changed);
  window.addEventListener(EVENT, changed);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener(EVENT, changed);
  };
}

function decode(raw: string): CoastPreferences {
  let data: Partial<CoastPreferences> = {};
  try { data = JSON.parse(raw || '{}') ?? {}; } catch { /* Ignore invalid local preferences. */ }
  return {
    enabled: data.enabled !== false,
    hemisphere: data.hemisphere === 'south' || data.hemisphere === 'north' ? data.hemisphere : 'auto',
    scene: data.scene && Object.prototype.hasOwnProperty.call(SCENES, data.scene) ? data.scene : 'daily',
    season: data.season && Object.prototype.hasOwnProperty.call(SEASONS, data.season) ? data.season : 'auto',
    offset: Number.isSafeInteger(data.offset) ? Number(data.offset) % Object.keys(SCENES).length : 0,
  };
}

function update(patch: Partial<CoastPreferences>) {
  fallback = JSON.stringify({ ...decode(snapshot()), ...patch });
  try { localStorage.setItem(STORAGE_KEY, fallback); } catch { storageUnavailable = true; }
  window.dispatchEvent(new Event(EVENT));
}

// IANA zones identify civil time, not latitude. For ambiguous zones the manual
// setting wins. Only use a southern default for known southern zones.
function isSouthern(zone: string) {
  return /^(Australia|Antarctica)\//.test(zone)
    || /^Pacific\/(Auckland|Chatham|Fiji|Apia|Tongatapu|Pago_Pago|Tahiti|Marquesas|Gambier|Guadalcanal|Port_Moresby|Bougainville|Noumea|Norfolk|Efate|Funafuti|Enderbury|Kanton|Fakaofo|Niue|Nauru|Easter|Pitcairn|Rarotonga|Wallis)$/.test(zone)
    || /^America\/(Argentina\/.*|Buenos_Aires|Catamarca|Cordoba|Jujuy|Mendoza|Santiago|Punta_Arenas|Coyhaique|Montevideo|Lima|La_Paz|Asuncion|Sao_Paulo|Bahia|Belem|Fortaleza|Recife|Maceio|Araguaina|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Rio_Branco|Santarem|Eirunepe|Noronha|Guayaquil)$/.test(zone)
    || /^Africa\/(Johannesburg|Maputo|Windhoek|Harare|Gaborone|Lusaka|Luanda|Blantyre|Kigali|Bujumbura|Dar_es_Salaam|Nairobi|Kinshasa|Brazzaville|Lubumbashi|Maseru|Mbabane)$/.test(zone)
    || /^(Indian\/(Mauritius|Reunion|Antananarivo|Comoro|Mayotte|Mahe|Kerguelen|Chagos|Cocos|Christmas)|Atlantic\/(Stanley|South_Georgia|St_Helena)|Asia\/(Jakarta|Jayapura|Makassar|Dili))$/.test(zone);
}

export function resolveCoast(now: Date, zone: string, raw: string) {
  const preferences = decode(raw);
  const south = preferences.hemisphere === 'auto' ? isSouthern(zone) : preferences.hemisphere === 'south';
  const seasons = Object.keys(SEASONS) as CoastSeason[];
  const scenes = Object.keys(SCENES) as CoastScene[];
  const month = now.getMonth();
  const season = preferences.season === 'auto'
    ? seasons[(Math.floor((month + 1) / 3) + (south ? 2 : 0) + 3) % 4]
    : preferences.season;
  // Map the local calendar date to a day number independent of DST and UTC offsets.
  const day = Date.UTC(now.getFullYear(), month, now.getDate()) / DAY_MS;
  const index = preferences.scene === 'daily'
    ? ((day + preferences.offset) % scenes.length + scenes.length) % scenes.length
    : scenes.indexOf(preferences.scene);
  return {
    preferences, scene: scenes[index], season, south, scenes: SCENES, seasons: SEASONS, update,
    next: () => update(preferences.scene === 'daily'
      ? { offset: (preferences.offset + 1) % scenes.length }
      : { scene: scenes[(index + 1) % scenes.length] }),
  };
}

export function useCoast() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '');
  // The clock can change while the page stays mounted, including after sleep.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const date = new Date();
      setNow(date);
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
      timer = window.setTimeout(refresh, Math.min(60000, midnight.getTime() - date.getTime() + 50));
    }
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return resolveCoast(now, Intl.DateTimeFormat().resolvedOptions().timeZone, raw);
}
