/**
 * Soft device/browser fingerprint for offline session binding (Teacher & Student only).
 * Note: Client fingerprints discourage casual cookie/IndexedDB copying across devices,
 * while cryptographic integrity online is enforced by the server-signed HS256 JWT.
 */

export interface DeviceFingerprintInfo {
  fpHash: string;
  deviceName: string;
  summary: string;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function parseBrowserAndOs(ua: string): { browser: string; os: string } {
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Perangkat';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return { browser, os };
}

function getOrCreateInstallId(): string {
  if (typeof window === 'undefined') return 'ssr';
  const key = 'nola_device_install_id';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(12);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    const created = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return 'ephemeral';
  }
}

export async function getDeviceFingerprint(): Promise<DeviceFingerprintInfo> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { fpHash: '', deviceName: 'Server', summary: '' };
  }

  const ua = navigator.userAgent || '';
  const { browser, os } = parseBrowserAndOs(ua);
  const deviceName = `${browser} · ${os}`;
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();

  const nav = navigator as Navigator & { deviceMemory?: number };
  const signals = [
    ua,
    navigator.platform || '',
    navigator.language || '',
    tz,
    `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}x${window.screen?.colorDepth ?? 0}`,
    String(navigator.hardwareConcurrency ?? ''),
    String(nav.deviceMemory ?? ''),
    String(navigator.maxTouchPoints ?? 0),
    getOrCreateInstallId(),
  ];
  const raw = signals.join('|');
  const summary = `${deviceName} (${window.screen?.width ?? 0}×${window.screen?.height ?? 0}, ${tz || 'UTC'})`;

  let fpHash = '';
  try {
    if (window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      fpHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
  } catch {
    fpHash = '';
  }

  if (!fpHash) {
    fpHash = `${fnv1aHex(raw)}${fnv1aHex(raw + ':2')}${fnv1aHex(raw + ':3')}${fnv1aHex(raw + ':4')}`;
  }

  return { fpHash, deviceName, summary };
}
