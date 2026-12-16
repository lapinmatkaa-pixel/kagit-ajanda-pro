/* Kağıt Ajanda Pro — Esnek yineleme motoru
 * ─────────────────────────────────────────────────────────────
 * Günlük, haftalık (seçili günler), aylık ve yıllık tekrarları
 * saf tarih hesaplarıyla üretir. Tarayıcı ve Node ortamında çalışır.
 */

export const RECURRENCE_FREQUENCIES = Object.freeze(['daily', 'weekly', 'monthly', 'yearly']);

export const WEEKDAY_LABELS_TR = Object.freeze({
  1: 'Pzt', 2: 'Sal', 3: 'Çar', 4: 'Per', 5: 'Cum', 6: 'Cmt', 7: 'Paz'
});

const WEEKDAY_RRULE = Object.freeze({
  1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA', 7: 'SU'
});
const RRULE_WEEKDAY = Object.freeze({ MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 });
const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function isValidDateStr(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function parseDate(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return { year, month, day };
}

function toDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function fromParts(year, month, day) {
  return toDateStr(new Date(year, month - 1, day));
}

function dayNumber(value) {
  const { year, month, day } = parseDate(value);
  return Math.round(Date.UTC(year, month - 1, day) / 86400000);
}

function dayDiff(from, to) {
  return dayNumber(to) - dayNumber(from);
}

function weekdayIndex(value) {
  const { year, month, day } = parseDate(value);
  const jsDay = new Date(year, month - 1, day).getDay(); // 0 = Pazar
  return ((jsDay + 6) % 7) + 1; // 1 = Pazartesi ... 7 = Pazar
}

function startOfWeekStr(value) {
  const { year, month, day } = parseDate(value);
  const date = new Date(year, month - 1, day);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return toDateStr(date);
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function clampMonthDay(year, month, desiredDay) {
  return Math.min(desiredDay, daysInMonth(year, month));
}

function addDaysStr(value, amount) {
  const { year, month, day } = parseDate(value);
  return toDateStr(new Date(year, month - 1, day + amount));
}

/** Ham kuralı güvenli, eksiksiz ve tekilleştirilmiş biçime dönüştürür. */
export function normalizeRecurrence(raw) {
  if (!raw) return null;
  let source = raw;
  if (typeof source === 'string') source = { freq: source };
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const freq = typeof source.freq === 'string' ? source.freq.toLowerCase() : '';
  if (!RECURRENCE_FREQUENCIES.includes(freq)) return null;

  const rawInterval = Number(source.interval);
  const interval = Number.isInteger(rawInterval) && rawInterval >= 1 && rawInterval <= 99 ? rawInterval : 1;

  let weekdays = [];
  if (freq === 'weekly') {
    const list = Array.isArray(source.weekdays) ? source.weekdays : [];
    const seen = new Set();
    for (const rawDay of list) {
      const number = Number(rawDay);
      if (Number.isInteger(number) && number >= 1 && number <= 7 && !seen.has(number)) {
        seen.add(number);
        weekdays.push(number);
      }
    }
    weekdays.sort((a, b) => a - b);
  }

  const until = isValidDateStr(source.until) ? source.until : null;
  const rawCount = Number(source.count);
  const count = Number.isInteger(rawCount) && rawCount >= 1 && rawCount <= 999 ? rawCount : null;

  const rawExdates = Array.isArray(source.exdates) ? source.exdates : [];
  const exdates = [...new Set(rawExdates.filter(isValidDateStr))].sort().slice(0, 500);

  return { freq, interval, weekdays, until, count, exdates };
}

function baseMatches(rule, startDate, targetDate) {
  if (!isValidDateStr(startDate) || !isValidDateStr(targetDate)) return false;
  if (targetDate < startDate) return false;
  if (rule.until && targetDate > rule.until) return false;
  if (rule.exdates.includes(targetDate)) return false;

  const start = parseDate(startDate);
  const target = parseDate(targetDate);
  const diff = dayDiff(startDate, targetDate);

  if (rule.freq === 'daily') {
    return diff % rule.interval === 0;
  }

  if (rule.freq === 'weekly') {
    const selected = rule.weekdays.length > 0 ? rule.weekdays : [weekdayIndex(startDate)];
    if (!selected.includes(weekdayIndex(targetDate))) return false;
    const startWeek = startOfWeekStr(startDate);
    const targetWeek = startOfWeekStr(targetDate);
    const weeks = Math.floor(dayDiff(startWeek, targetWeek) / 7);
    return weeks >= 0 && weeks % rule.interval === 0;
  }

  if (rule.freq === 'monthly') {
    const months = (target.year - start.year) * 12 + (target.month - start.month);
    if (months < 0 || months % rule.interval !== 0) return false;
    return target.day === clampMonthDay(target.year, target.month, start.day);
  }

  if (rule.freq === 'yearly') {
    const years = target.year - start.year;
    if (years < 0 || years % rule.interval !== 0) return false;
    if (target.month !== start.month) return false;
    return target.day === clampMonthDay(target.year, start.month, start.day);
  }

  return false;
}

/** Kuralın verilen tarihte bir tekrar üretip üretmediğini döndürür. */
export function matchesRecurrence(rawRule, startDate, targetDate) {
  const rule = normalizeRecurrence(rawRule);
  if (!rule) return false;
  if (!baseMatches(rule, startDate, targetDate)) return false;
  if (rule.count == null) return true;

  // COUNT, başlangıçtan itibaren gerçekleşen tekrarları sayar.
  let occurrences = 0;
  let cursor = startDate;
  let guard = 0;
  const targetNumber = dayNumber(targetDate);
  while (dayNumber(cursor) <= targetNumber && guard < 60000) {
    if (baseMatches(rule, startDate, cursor)) {
      occurrences += 1;
      if (cursor === targetDate) return occurrences <= rule.count;
      if (occurrences >= rule.count) return false;
    }
    cursor = addDaysStr(cursor, 1);
    guard += 1;
  }
  return false;
}

/** Verilen aralıktaki tüm tekrar tarihlerini sıralı döndürür. */
export function occurrencesInRange(rawRule, startDate, rangeStart, rangeEnd) {
  const rule = normalizeRecurrence(rawRule);
  if (!rule || !isValidDateStr(startDate) || !isValidDateStr(rangeStart) || !isValidDateStr(rangeEnd)) return [];
  let cursor = startDate > rangeStart ? startDate : rangeStart;
  const end = rule.until && rule.until < rangeEnd ? rule.until : rangeEnd;
  if (cursor > end) return [];
  const result = [];
  let guard = 0;
  while (cursor <= end && guard < 20000) {
    if (matchesRecurrence(rule, startDate, cursor)) result.push(cursor);
    cursor = addDaysStr(cursor, 1);
    guard += 1;
  }
  return result;
}

/** İnsan okunur Türkçe tekrar özeti. */
export function recurrenceSummary(rawRule, startDate = '') {
  const rule = normalizeRecurrence(rawRule);
  if (!rule) return '';
  const interval = rule.interval;
  let base = '';
  if (rule.freq === 'daily') {
    base = interval === 1 ? 'Her gün' : `Her ${interval} günde bir`;
  } else if (rule.freq === 'weekly') {
    const selected = rule.weekdays.length > 0
      ? rule.weekdays
      : (isValidDateStr(startDate) ? [weekdayIndex(startDate)] : []);
    const days = selected.map((day) => WEEKDAY_LABELS_TR[day]).join(', ');
    base = interval === 1 ? 'Her hafta' : `Her ${interval} haftada bir`;
    if (days) base += ` (${days})`;
  } else if (rule.freq === 'monthly') {
    const day = isValidDateStr(startDate) ? parseDate(startDate).day : null;
    base = interval === 1 ? 'Her ay' : `Her ${interval} ayda bir`;
    if (day) base += ` ayın ${day}. günü`;
  } else if (rule.freq === 'yearly') {
    const start = isValidDateStr(startDate) ? parseDate(startDate) : null;
    base = interval === 1 ? 'Her yıl' : `Her ${interval} yılda bir`;
    if (start) base += ` ${start.day} ${MONTHS_TR[start.month - 1]}`;
  }
  if (rule.count != null) base += ` · ${rule.count} kez`;
  else if (rule.until) base += ` · ${rule.until} tarihine kadar`;
  return base;
}

/** RRULE (RFC 5545) metnine dönüştürür. */
export function recurrenceToRRule(rawRule, startDate = '') {
  const rule = normalizeRecurrence(rawRule);
  if (!rule) return '';
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'weekly') {
    const selected = rule.weekdays.length > 0
      ? rule.weekdays
      : (isValidDateStr(startDate) ? [weekdayIndex(startDate)] : []);
    if (selected.length > 0) parts.push(`BYDAY=${selected.map((day) => WEEKDAY_RRULE[day]).join(',')}`);
  }
  if (rule.count != null) parts.push(`COUNT=${rule.count}`);
  else if (rule.until) parts.push(`UNTIL=${rule.until.replace(/-/g, '')}`);
  return parts.join(';');
}

/** Basit RRULE değerini normalize edilmiş kurala çevirir. */
export function rruleToRecurrence(rruleValue, startDate = '') {
  if (typeof rruleValue !== 'string' || !rruleValue.trim()) return null;
  const parts = {};
  for (const segment of rruleValue.trim().replace(/^RRULE:/i, '').split(';')) {
    const [rawKey, rawValue] = segment.split('=');
    if (!rawKey || rawValue === undefined) continue;
    parts[rawKey.trim().toUpperCase()] = rawValue.trim();
  }
  const freq = (parts.FREQ || '').toLowerCase();
  if (!RECURRENCE_FREQUENCIES.includes(freq)) return null;
  const interval = parts.INTERVAL ? Number(parts.INTERVAL) : 1;
  const weekdays = [];
  if (freq === 'weekly') {
    if (parts.BYDAY) {
      for (const token of parts.BYDAY.split(',')) {
        const day = RRULE_WEEKDAY[token.trim().slice(-2).toUpperCase()];
        if (day && !weekdays.includes(day)) weekdays.push(day);
      }
    }
    if (weekdays.length === 0 && isValidDateStr(startDate)) weekdays.push(weekdayIndex(startDate));
  }
  let until = null;
  if (parts.UNTIL) {
    const match = parts.UNTIL.match(/^(\d{4})(\d{2})(\d{2})/);
    if (match) until = `${match[1]}-${match[2]}-${match[3]}`;
  }
  const count = parts.COUNT ? Number(parts.COUNT) : null;
  return normalizeRecurrence({ freq, interval, weekdays, until, count });
}
