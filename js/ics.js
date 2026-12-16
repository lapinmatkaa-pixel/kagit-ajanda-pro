/* Kağıt Ajanda Pro — iCalendar (.ics) dışa/içe aktarma
 * ─────────────────────────────────────────────────────────────
 * RFC 5545 uyumlu VCALENDAR/VEVENT üretir ve okur.
 * Google Takvim, Exchange ve Apple Takvim ile uyumlu düz metin tarih
 * değerleri (floating local time) ve VALUE=DATE kullanır.
 */

import { rruleToRecurrence, recurrenceToRRule, normalizeRecurrence } from './recurrence.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function isValidDateStr(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function addDaysStr(value, amount) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day + amount);
}

function dateToIcsDate(value) {
  return String(value).replace(/-/g, '');
}

function localDateTimeIcs(value, time) {
  return `${dateToIcsDate(value)}T${String(time).replace(':', '')}00`;
}

function nextDateIcs(value, amount = 1) {
  const date = addDaysStr(value, amount);
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

function utcStamp(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

function addOneHour(time) {
  if (!TIME_RE.test(String(time || ''))) return '';
  const [hours, minutes] = String(time).split(':').map(Number);
  const total = (hours * 60 + minutes + 60) % (24 * 60);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function unescapeIcsText(value) {
  let out = '';
  const source = String(value ?? '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '\\' && index + 1 < source.length) {
      const next = source[index + 1];
      if (next === 'n' || next === 'N') { out += '\n'; index += 1; continue; }
      if (next === ',' || next === ';' || next === '\\') { out += next; index += 1; continue; }
    }
    out += char;
  }
  return out;
}

function utf8Length(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

/** 75 okteti aşan satırları RFC 5545 gereği katlar. */
export function foldIcsLine(line) {
  const textValue = String(line ?? '');
  const parts = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const char of textValue) {
    const size = utf8Length(char);
    if (current && bytes + size > limit) {
      parts.push(current);
      current = ` ${char}`;
      bytes = 1 + size;
      limit = 75;
    } else {
      current += char;
      bytes += size;
    }
  }
  if (current || parts.length === 0) parts.push(current);
  return parts.join('\r\n');
}

function cleanUid(value) {
  const base = String(value || '').trim().replace(/[\r\n]/g, '').slice(0, 120);
  if (!base) return '';
  return base.includes('@') ? base : `${base}@kagit-ajanda-pro`;
}

/**
 * Etkinlik listesinden .ics metni üretir.
 * events: [{ id, date, time, endTime, allDay, text, description, location, url,
 *            recurrence: { rule, startDate, exdates } | kural, reminder, categories }]
 */
export function buildIcs(events, { calendarName = 'Kağıt Ajanda Pro', now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kagit Ajanda Pro//Kagit Ajanda Pro v2.0.0//TR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`
  ];
  const stamp = utcStamp(now);
  const sorted = [...(events || [])].filter((event) => event && isValidDateStr(event.date)).sort((a, b) => {
    const left = `${a.date} ${a.time || '00:00'}`;
    const right = `${b.date} ${b.time || '00:00'}`;
    return left.localeCompare(right);
  });

  for (const event of sorted) {
    const timed = Boolean(event.time && TIME_RE.test(event.time) && !event.allDay);
    const uid = cleanUid(event.uid || event.id) || `${dateToIcsDate(event.date)}-${Math.random().toString(36).slice(2)}@kagit-ajanda-pro`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    if (timed) {
      lines.push(`DTSTART:${localDateTimeIcs(event.date, event.time)}`);
      const endTime = event.endTime && TIME_RE.test(event.endTime) ? event.endTime : addOneHour(event.time);
      lines.push(`DTEND:${localDateTimeIcs(event.date, endTime)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dateToIcsDate(event.date)}`);
      const endDate = addDaysStr(event.date, 1);
      lines.push(`DTEND;VALUE=DATE:${endDate.getFullYear()}${pad2(endDate.getMonth() + 1)}${pad2(endDate.getDate())}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(event.text || 'Etkinlik')}`);
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    if (event.url) lines.push(`URL:${String(event.url).replace(/[\r\n]/g, '')}`);
    if (Array.isArray(event.categories) && event.categories.length > 0) {
      lines.push(`CATEGORIES:${event.categories.map(escapeIcsText).join(',')}`);
    }

    let rule = null;
    let startDate = event.date;
    let exdates = [];
    if (event.recurrence) {
      if (event.recurrence.rule) {
        rule = normalizeRecurrence(event.recurrence.rule);
        startDate = event.recurrence.startDate || event.date;
        exdates = rule && rule.exdates ? [...rule.exdates] : [];
      } else {
        rule = normalizeRecurrence(event.recurrence);
        exdates = rule && rule.exdates ? [...rule.exdates] : [];
      }
    }
    if (rule) {
      const rrule = recurrenceToRRule(rule, startDate);
      if (rrule) lines.push(`RRULE:${rrule}`);
      for (const exdate of exdates) {
        if (timed) lines.push(`EXDATE:${localDateTimeIcs(exdate, event.time)}`);
        else lines.push(`EXDATE;VALUE=DATE:${dateToIcsDate(exdate)}`);
      }
    }

    const reminder = event.reminder === null || event.reminder === undefined || event.reminder === ''
      ? null
      : Number(event.reminder);
    if (Number.isInteger(reminder) && reminder >= 0 && reminder <= 1440) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(event.text || 'Etkinlik hatırlatıcısı')}`);
      lines.push(reminder === 0 ? 'TRIGGER:PT0M' : `TRIGGER:-PT${reminder}M`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

function unfoldIcs(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const lines = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else if (line !== '') {
      lines.push(line);
    }
  }
  return lines;
}

function parsePropertyLine(line) {
  let inQuotes = false;
  let colon = -1;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') inQuotes = !inQuotes;
    if (char === ':' && !inQuotes) { colon = index; break; }
  }
  if (colon === -1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [rawName, ...rawParams] = head.split(';');
  const params = {};
  for (const rawParam of rawParams) {
    const eq = rawParam.indexOf('=');
    if (eq === -1) continue;
    params[rawParam.slice(0, eq).toUpperCase()] = rawParam.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: rawName.trim().toUpperCase(), params, value };
}

function parseIcsDateValue(value, params = {}) {
  const raw = String(value || '').trim();
  const isDateOnly = params.VALUE === 'DATE' || /^\d{8}$/.test(raw);
  if (isDateOnly) {
    const match = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!match) return null;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    return isValidDateStr(date) ? { date, time: null, allDay: true } : null;
  }
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!match) {
    const fallback = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (!fallback) return null;
    const date = `${fallback[1]}-${fallback[2]}-${fallback[3]}`;
    return isValidDateStr(date) ? { date, time: fallback[4] ? `${fallback[4]}:${fallback[5]}` : null, allDay: !fallback[4] } : null;
  }
  const [, year, month, day, hour, minute, second = '00', zulu] = match;
  const date = `${year}-${month}-${day}`;
  if (!isValidDateStr(date)) return null;
  if (zulu) {
    const utc = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
    if (Number.isNaN(utc.getTime())) return null;
    return {
      date: `${utc.getFullYear()}-${pad2(utc.getMonth() + 1)}-${pad2(utc.getDate())}`,
      time: `${pad2(utc.getHours())}:${pad2(utc.getMinutes())}`,
      allDay: false
    };
  }
  return { date, time: `${hour}:${minute}`, allDay: false };
}

function parseTriggerMinutes(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'PT0M' || raw === 'PT0S') return 0;
  const match = raw.match(/^-?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return null;
  const negative = raw.startsWith('-');
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);
  const total = days * 1440 + hours * 60 + minutes + Math.round(seconds / 60);
  if (!Number.isFinite(total)) return null;
  if (!negative) return 0; // Başlangıçtan sonraki tetikleyiciler hatırlatıcı olarak kullanılmaz
  return Math.min(1440, total);
}

/** .ics metnini etkinlik listesine çevirir. */
export function parseIcs(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Dosya boş veya geçerli bir iCalendar (.ics) dosyası değil.');
  }
  const lines = unfoldIcs(text);
  let sawCalendar = false;
  const events = [];
  let current = null;
  let inAlarm = false;

  const finishEvent = () => {
    if (!current) return;
    const start = current.start;
    if (start && start.date) {
      const recurrence = current.rrule
        ? normalizeRecurrence({ ...current.rrule, exdates: current.exdates })
        : null;
      events.push({
        uid: current.uid || '',
        date: start.date,
        time: start.allDay ? null : start.time,
        endTime: current.end && !start.allDay && current.end.time ? current.end.time : null,
        allDay: Boolean(start.allDay) || !start.time,
        text: (current.summary || 'Etkinlik').trim().slice(0, 400),
        description: (current.description || '').trim().slice(0, 2000),
        location: (current.location || '').trim().slice(0, 300),
        url: (current.url || '').trim().slice(0, 1000),
        categories: current.categories || [],
        recurrence,
        reminder: current.reminder
      });
    }
    current = null;
    inAlarm = false;
  };

  for (const line of lines) {
    const prop = parsePropertyLine(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN' && prop.value.toUpperCase() === 'VCALENDAR') {
      sawCalendar = true;
      continue;
    }
    if (prop.name === 'BEGIN' && prop.value.toUpperCase() === 'VEVENT') {
      if (current) finishEvent();
      current = {
        uid: '', start: null, end: null, summary: '', description: '', location: '',
        url: '', rrule: null, exdates: [], reminder: null, categories: []
      };
      inAlarm = false;
      continue;
    }
    if (prop.name === 'BEGIN' && prop.value.toUpperCase() === 'VALARM') {
      inAlarm = true;
      continue;
    }
    if (prop.name === 'END' && prop.value.toUpperCase() === 'VALARM') {
      inAlarm = false;
      continue;
    }
    if (prop.name === 'END' && prop.value.toUpperCase() === 'VEVENT') {
      finishEvent();
      continue;
    }
    if (!current) continue;

    if (inAlarm) {
      if (prop.name === 'TRIGGER') {
        const minutes = parseTriggerMinutes(prop.value);
        if (minutes !== null) current.reminder = minutes;
      }
      continue;
    }

    if (prop.name === 'UID') current.uid = prop.value.trim();
    else if (prop.name === 'DTSTART') current.start = parseIcsDateValue(prop.value, prop.params);
    else if (prop.name === 'DTEND') current.end = parseIcsDateValue(prop.value, prop.params);
    else if (prop.name === 'SUMMARY') current.summary = unescapeIcsText(prop.value);
    else if (prop.name === 'DESCRIPTION') current.description = unescapeIcsText(prop.value);
    else if (prop.name === 'LOCATION') current.location = unescapeIcsText(prop.value);
    else if (prop.name === 'URL') current.url = prop.value.trim();
    else if (prop.name === 'CATEGORIES') {
      current.categories = prop.value.split(',').map((item) => unescapeIcsText(item).trim()).filter(Boolean);
    } else if (prop.name === 'RRULE') {
      current.rrule = rruleToRecurrence(prop.value, current.start ? current.start.date : '');
    } else if (prop.name === 'EXDATE') {
      for (const part of prop.value.split(',')) {
        const parsed = parseIcsDateValue(part, prop.params);
        if (parsed && parsed.date) current.exdates.push(parsed.date);
      }
    }
  }
  if (current) finishEvent();
  if (!sawCalendar && events.length === 0) {
    throw new Error('Dosya geçerli bir iCalendar (.ics) verisi değil.');
  }
  if (events.length === 0) {
    throw new Error('Bu .ics dosyasında içe aktarılabilir etkinlik bulunamadı.');
  }
  return events;
}
