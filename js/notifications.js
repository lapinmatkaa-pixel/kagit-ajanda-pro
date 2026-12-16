/* Kağıt Ajanda Pro — Hatırlatıcı, geri sayım, konferans ve paylaşım yardımcıları
 * ─────────────────────────────────────────────────────────────
 * Saf hesaplamalar Node testlerinde de çalışır. Tarayıcı API'leri
 * yalnızca çağrıldığında ve varlık kontrolüyle kullanılır.
 */

export const REMINDER_STORAGE_KEY = 'kagit-ajanda-pro:reminders:v1';
export const REMINDER_OPTIONS = Object.freeze([
  { value: null, label: 'Hatırlatıcı kapalı' },
  { value: 0, label: 'Zamanında' },
  { value: 5, label: '5 dakika önce' },
  { value: 10, label: '10 dakika önce' },
  { value: 15, label: '15 dakika önce' },
  { value: 30, label: '30 dakika önce' },
  { value: 60, label: '1 saat önce' }
]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** Hatırlatıcı dakikasını normalize eder (0 = zamanında, null = kapalı). */
export function normalizeReminder(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 1440) return null;
  return number;
}

export function reminderLabel(value) {
  const minutes = normalizeReminder(value);
  if (minutes === null) return 'Hatırlatıcı yok';
  if (minutes === 0) return 'Zamanında';
  if (minutes < 60) return `${minutes} dk önce`;
  if (minutes === 60) return '1 sa önce';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} sa ${rest} dk önce` : `${hours} sa önce`;
}

/** Yerel tarih + saatten Date üretir. */
export function buildEventDate(dateStr, timeStr) {
  if (!DATE_RE.test(String(dateStr || '')) || !TIME_RE.test(String(timeStr || ''))) return null;
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hours, minutes] = timeStr.split(':').map(Number);
  const date = new Date(year, month - 1, day, hours, minutes, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/** Etkinliğin hatırlatıcı zamanını döndürür. */
export function reminderDateFor(task, dateStr) {
  const reminder = normalizeReminder(task && task.reminder);
  if (reminder === null) return null;
  const at = buildEventDate(dateStr, task && task.time);
  if (!at) return null;
  return new Date(at.getTime() - reminder * 60000);
}

/** "1 sa 24 dk sonra" biçiminde canlı geri sayım metni. */
export function formatCountdown(milliseconds) {
  if (!Number.isFinite(milliseconds)) return '';
  if (milliseconds <= 0) {
    if (milliseconds > -60000) return 'Şimdi başlıyor';
    return 'Başladı';
  }
  const totalSeconds = Math.floor(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days} gün ${hours} sa sonra`;
  if (hours > 0) return `${hours} sa ${minutes} dk sonra`;
  if (minutes > 0) return `${minutes} dk ${seconds} sn sonra`;
  return `${seconds} sn sonra`;
}

/** Etkinlik listesinden şu andan sonraki ilk etkinliği bulur. */
export function findNextEvent(events, now = new Date()) {
  const cutoff = now.getTime();
  let best = null;
  for (const event of events || []) {
    if (!event || !event.date || !event.time) continue;
    const at = buildEventDate(event.date, event.time);
    if (!at || at.getTime() < cutoff) continue;
    if (!best || at.getTime() < best.at.getTime()) best = { ...event, at };
  }
  return best;
}

/* ── Hatırlatıcı deposu ve zamanlayıcı ────────────────────── */

export function loadReminderStore(storage) {
  const empty = { fired: {}, snoozed: {} };
  try {
    const target = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!target) return empty;
    const raw = target.getItem(REMINDER_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      fired: parsed.fired && typeof parsed.fired === 'object' ? parsed.fired : {},
      snoozed: parsed.snoozed && typeof parsed.snoozed === 'object' ? parsed.snoozed : {}
    };
  } catch (error) {
    return empty;
  }
}

export function saveReminderStore(store, storage) {
  try {
    const target = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!target) return false;
    target.setItem(REMINDER_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch (error) {
    return false;
  }
}

export function reminderKey(event) {
  if (!event) return '';
  return `${event.date || ''}|${event.key || event.id || ''}`;
}

/**
 * Zamanı gelen hatırlatıcıları döndürür ve depoyu günceller.
 * events: [{ key, id, date, time, title, reminder, ... }]
 */
export function processDueReminders(events, now = new Date(), store = { fired: {}, snoozed: {} }) {
  const next = {
    fired: { ...(store.fired || {}) },
    snoozed: { ...(store.snoozed || {}) }
  };
  const due = [];
  const nowMs = now.getTime();
  const staleLimit = nowMs - 30 * 86400000;

  for (const [key, iso] of Object.entries(next.fired)) {
    const time = Date.parse(iso);
    if (Number.isNaN(time) || time < staleLimit) delete next.fired[key];
  }
  for (const [key, iso] of Object.entries(next.snoozed)) {
    const time = Date.parse(iso);
    if (Number.isNaN(time) || time < staleLimit) delete next.snoozed[key];
  }

  for (const event of events || []) {
    if (!event) continue;
    const key = reminderKey(event);
    if (!key) continue;
    const reminder = normalizeReminder(event.reminder);
    if (reminder === null) continue;
    const at = reminderDateFor(event, event.date);
    if (!at) continue;
    const dueMs = at.getTime();
    if (dueMs > nowMs) continue;
    if (nowMs - dueMs > 24 * 3600000) continue;
    if (next.fired[key]) continue;
    const snoozeIso = next.snoozed[key];
    if (snoozeIso) {
      const snoozeAt = Date.parse(snoozeIso);
      if (!Number.isNaN(snoozeAt) && snoozeAt > nowMs) continue;
      delete next.snoozed[key];
    }
    next.fired[key] = new Date(nowMs).toISOString();
    due.push({ ...event, key, reminder });
  }

  return { store: next, due };
}

/** Bir hatırlatıcıyı verilen dakika kadar erteler. */
export function snoozeReminder(store, key, minutes, now = new Date()) {
  const next = {
    fired: { ...((store && store.fired) || {}) },
    snoozed: { ...((store && store.snoozed) || {}) }
  };
  delete next.fired[key];
  const until = new Date(now.getTime() + Math.max(1, Number(minutes) || 10) * 60000);
  next.snoozed[key] = until.toISOString();
  return next;
}

export function clearReminder(store, key) {
  const next = {
    fired: { ...((store && store.fired) || {}) },
    snoozed: { ...((store && store.snoozed) || {}) }
  };
  delete next.fired[key];
  delete next.snoozed[key];
  return next;
}

/* ── Web Notification API ─────────────────────────────────── */

export function notificationSupported() {
  return typeof window !== 'undefined' && typeof window.Notification === 'function';
}

export function notificationPermission() {
  if (!notificationSupported()) return 'unsupported';
  try {
    return window.Notification.permission || 'default';
  } catch (error) {
    return 'unsupported';
  }
}

export async function requestNotificationPermission() {
  if (!notificationSupported()) return 'unsupported';
  try {
    if (window.Notification.permission === 'granted') return 'granted';
    if (window.Notification.permission === 'denied') return 'denied';
    if (typeof window.Notification.requestPermission === 'function') {
      return await window.Notification.requestPermission();
    }
    return window.Notification.permission || 'default';
  } catch (error) {
    return 'denied';
  }
}

export function showNativeNotification(title, options = {}) {
  if (!notificationSupported() || window.Notification.permission !== 'granted') return null;
  try {
    const notification = new window.Notification(title, {
      body: options.body || '',
      tag: options.tag || undefined,
      icon: options.icon || undefined,
      silent: Boolean(options.silent)
    });
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch (error) { /* yoksay */ }
    };
    return notification;
  } catch (error) {
    return null;
  }
}

/* ── Konferans çağrısı, PIN ve toplantı bağlantısı ────────── */

export function buildTelUri(phone, pin) {
  if (!phone) return '';
  const raw = String(phone).trim();
  const leadingPlus = raw.startsWith('+') ? '+' : '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '';
  const cleanPin = pin ? String(pin).replace(/\D/g, '') : '';
  return `tel:${leadingPlus}${digits}${cleanPin ? `,,${cleanPin}#` : ''}`;
}

function looksLikeDate(value) {
  const compact = value.replace(/\s+/g, '');
  return /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(compact);
}

function cleanPhoneCandidate(value) {
  return String(value || '').trim().replace(/[.,;]+$/, '');
}

/** Etkinlik metni, konum ve notundan telefon+PIN ve toplantı bağlantısı çıkarır. */
export function parseConferenceInfo({ text = '', location = '', note = '' } = {}) {
  const combined = [location, note, text].filter(Boolean).join('\n');
  if (!combined.trim()) return null;

  let url = '';
  const urlMatch = combined.match(/https?:\/\/[^\s<>"']+/i);
  if (urlMatch) {
    url = urlMatch[0].replace(/[).,;]+$/, '');
  }

  const withoutUrls = combined.replace(/https?:\/\/[^\s<>"']+/gi, ' ');
  let phone = '';
  const labeledPhone = withoutUrls.match(/(?:tel(?:efon)?|phone|mobil|gsm|call|ara)\s*[:.]?\s*(\+?[\d(][\d\s().-]{5,18}\d)/i);
  const candidates = [];
  if (labeledPhone) candidates.push(labeledPhone[1]);
  const generic = withoutUrls.match(/(?:\+|00)?\d[\d\s().-]{6,18}\d/g) || [];
  candidates.push(...generic);
  for (const candidate of candidates) {
    const cleaned = cleanPhoneCandidate(candidate);
    if (!cleaned || looksLikeDate(cleaned)) continue;
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    if (digits.length < 10 && !cleaned.trim().startsWith('+')) continue;
    phone = cleaned;
    break;
  }

  let pin = '';
  const pinMatch = withoutUrls.match(/(?:PIN|kod(?:u)?|code|erişim\s*kodu|erisim\s*kodu|access\s*code|şifre|sifre)\s*[:#=-]?\s*(\d{3,8})/i);
  if (pinMatch) pin = pinMatch[1];

  if (!url && !phone) return null;
  const telUri = phone ? buildTelUri(phone, pin) : '';
  let copyLabel = '';
  let copyValue = '';
  if (pin) {
    copyLabel = 'PIN Kopyala';
    copyValue = pin;
  } else if (url) {
    copyLabel = 'Bağlantıyı Kopyala';
    copyValue = url;
  } else if (phone) {
    copyLabel = 'Numarayı Kopyala';
    copyValue = phone;
  }
  return { url, phone, pin, telUri, copyLabel, copyValue };
}

/** Paylaşım için etkinlik/görev metni üretir. */
export function buildSharePayload(task, dateLabel = '') {
  const title = task && task.text ? String(task.text) : 'Ajanda kaydı';
  const lines = [];
  if (dateLabel) lines.push(`Tarih: ${dateLabel}`);
  if (task && task.time) lines.push(`Saat: ${task.time}`);
  if (task && task.location) lines.push(`Konum: ${task.location}`);
  if (task && task.note) lines.push(`Not: ${task.note}`);
  const conference = parseConferenceInfo(task || {});
  if (conference && conference.url) lines.push(`Bağlantı: ${conference.url}`);
  if (conference && conference.phone) {
    lines.push(`Telefon: ${conference.phone}${conference.pin ? ` (PIN: ${conference.pin})` : ''}`);
  }
  return {
    title: 'Kağıt Ajanda Pro',
    text: [title, ...lines].join('\n'),
    url: conference && conference.url ? conference.url : ''
  };
}

/** Panoya kopyalar; Clipboard API yoksa eski yöntemi dener. */
export async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (error) { /* yedek yönteme düş */ }
  try {
    if (typeof document === 'undefined') return false;
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand && document.execCommand('copy');
    area.remove();
    return Boolean(copied);
  } catch (error) {
    return false;
  }
}

export function formatTimeValue(minutes) {
  const value = Math.max(0, Math.min(1439, Number(minutes) || 0));
  return `${pad2(Math.floor(value / 60))}:${pad2(value % 60)}`;
}
