import { createSignal } from 'solid-js';
import upload from './generated/upload.json';

export const REBOOT_MODES = ['off', 'park', 'disengaged'] as const;
const storageKey = 'cw-web-preferences-v1';
const defaults = {
  autoUpdate: false,
  reboot: 'off' as typeof REBOOT_MODES[number],
  volume: 1,
  uploadUrl: upload.web_upload_url,
};
type Preferences = typeof defaults;

export function normalizeUploadUrl(input: string): string | null {
  const value = input.trim();
  if (!value) return defaults.uploadUrl;
  try {
    const parsed = new URL(value);
    if (!/^https?:\/\//i.test(value) || parsed.username || parsed.password || /[?#]/.test(value)) return null;
    return parsed.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function normalize(raw: Partial<Preferences>): Preferences {
  const next = { ...defaults };
  for (const key of Object.keys(next) as (keyof Preferences)[]) {
    const value = raw[key];
    if (typeof next[key] === 'boolean' && typeof value === 'boolean') Object.assign(next, { [key]: value });
  }
  if (raw.reboot && REBOOT_MODES.includes(raw.reboot)) next.reboot = raw.reboot;
  if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) {
    next.volume = Math.round(Math.max(0, Math.min(1, raw.volume)) * 100) / 100;
  }
  if (typeof raw.uploadUrl === 'string') next.uploadUrl = normalizeUploadUrl(raw.uploadUrl) ?? defaults.uploadUrl;
  return next;
}

function load(): Preferences {
  try {
    return normalize(JSON.parse(localStorage.getItem(storageKey) ?? '{}'));
  } catch {
    return defaults;
  }
}

const [preferences, setPreferences] = createSignal(load());
export { preferences };

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  const next = normalize({ ...preferences(), [key]: value });
  setPreferences(next);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Session-only when storage is unavailable.
  }
}

export const uploadUrl = () => preferences().uploadUrl;
export function uploadAvailable(): boolean {
  // Reserved .invalid names model receiver failures without any network request.
  return !/(^|\.)invalid\.?$/i.test(new URL(uploadUrl()).hostname);
}
