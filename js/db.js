/* Kağıt Ajanda Pro — Yerel veri katmanı
 * ─────────────────────────────────────────────────────────────
 * • Birincil depo: IndexedDB (days, monthGoals, meta depoları)
 * • Yedek depo: localStorage (tam durumun JSON aynası)
 * • Şema sürümleme: SCHEMA_VERSION + IndexedDB DB_VERSION
 * • Sunucu yoktur; hiçbir veri cihazdan dışarı çıkmaz.
 */

export const APP_ID = 'kagit-ajanda-pro';
export const DB_NAME = 'kagit-ajanda-pro';
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'kagit-ajanda-pro:state';
export const THEMES = Object.freeze(['ivory', 'dot', 'night']);

const PRIORITIES = new Set(['high', 'medium', 'low']);
const STATUSES = new Set(['todo', 'done', 'postponed', 'cancelled']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_START_MINUTES = 6 * 60;   // 06:00
const DAY_END_MINUTES = 23 * 60 + 59; // 23:59

let dbPromise = null;
let storageInfo = { mode: 'localStorage', updatedAt: null };

/* ── Yardımcılar ───────────────────────────────────────────── */

function makeId(prefix = 'id') {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch (error) { /* Güvenli bağlam yoksa aşağıdaki üretici kullanılır */ }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function isValidDateStr(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function normalizeTime(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(TIME_RE);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (minutes < DAY_START_MINUTES || minutes > DAY_END_MINUTES) return null;
  return value;
}

function toIntOrNull(value, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) return null;
  return number;
}

function normalizeTags(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[,\s]+/)
      : [];
  const seen = new Set();
  const tags = [];
  for (const raw of source) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/^#+/, '').replace(/\s+/g, '-').slice(0, 32);
    if (!tag) continue;
    const key = tag.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 10) break;
  }
  return tags;
}

function text(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').slice(0, maxLength);
}

/* ── Şema ve normalizasyon ─────────────────────────────────── */

export function createEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'ivory' },
    days: {},
    monthGoals: {}
  };
}

/**
 * Eski şema sürümlerini güncel yapıya taşır.
 * v0: schemaVersion alanı olmayan ilk taslak → v1 ile aynı alanlar.
 * Gelecekteki sürümler buraya adım adım eklenir.
 */
function migrateState(raw) {
  let state = raw;
  const version = typeof state.schemaVersion === 'number' ? state.schemaVersion : 0;
  if (version < 1) {
    state = { ...state, schemaVersion: 1 };
  }
  return state;
}

function normalizeGoal(raw, fallbackPrefix) {
  if (!raw || typeof raw !== 'object') return null;
  const label = text(raw.text, 160);
  if (!label.trim()) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId(fallbackPrefix),
    text: label,
    done: Boolean(raw.done)
  };
}

function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const label = text(raw.text, 400);
  if (!label.trim()) return null;
  const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
    ? raw.createdAt
    : new Date().toISOString();
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('task'),
    text: label.trim(),
    priority: PRIORITIES.has(raw.priority) ? raw.priority : 'medium',
    status: STATUSES.has(raw.status) ? raw.status : 'todo',
    time: normalizeTime(raw.time),
    tags: normalizeTags(raw.tags),
    createdAt,
    completedAt: typeof raw.completedAt === 'string' && !Number.isNaN(Date.parse(raw.completedAt))
      ? raw.completedAt
      : null,
    migratedTo: isValidDateStr(raw.migratedTo) ? raw.migratedTo : null,
    migratedFrom: isValidDateStr(raw.migratedFrom) ? raw.migratedFrom : null
  };
}

function normalizeDay(raw, date) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawTop3 = Array.isArray(source.top3) ? source.top3 : [];
  const top3 = [];
  for (let index = 0; index < 3; index += 1) {
    const goal = normalizeGoal(rawTop3[index], 'goal');
    top3.push(goal || { id: makeId('goal'), text: '', done: false });
  }
  const tasks = Array.isArray(source.tasks)
    ? source.tasks.map(normalizeTask).filter(Boolean).slice(0, 500)
    : [];
  return {
    date,
    top3,
    notes: text(source.notes, 20000),
    summary: text(source.summary, 400),
    mood: toIntOrNull(source.mood, 1, 5),
    energy: toIntOrNull(source.energy, 1, 5),
    tasks
  };
}

/** Ham veriyi güvenli, eksiksiz ve güncel şemalı bir duruma dönüştürür. */
export function normalizeState(raw) {
  const clean = createEmptyState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;

  const migrated = migrateState(raw);
  if (migrated.settings && typeof migrated.settings === 'object' && THEMES.includes(migrated.settings.theme)) {
    clean.settings.theme = migrated.settings.theme;
  }

  const sourceDays = migrated.days && typeof migrated.days === 'object' && !Array.isArray(migrated.days)
    ? migrated.days
    : {};
  for (const date of Object.keys(sourceDays)) {
    if (!isValidDateStr(date)) continue;
    clean.days[date] = normalizeDay(sourceDays[date], date);
  }

  const sourceGoals = migrated.monthGoals && typeof migrated.monthGoals === 'object' && !Array.isArray(migrated.monthGoals)
    ? migrated.monthGoals
    : {};
  for (const month of Object.keys(sourceGoals)) {
    if (!MONTH_RE.test(month) || !Array.isArray(sourceGoals[month])) continue;
    const goals = sourceGoals[month]
      .map((goal) => normalizeGoal(goal, 'mgoal'))
      .filter(Boolean)
      .slice(0, 40);
    if (goals.length > 0) clean.monthGoals[month] = goals;
  }

  return clean;
}

/* ── localStorage yedeği ───────────────────────────────────── */

function writeLocalMirror(record) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch (error) {
    console.warn('localStorage yazılamadı:', error);
    return false;
  }
}

function readLocalMirror() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    console.warn('localStorage okunamadı:', error);
    return null;
  }
}

/* ── IndexedDB ─────────────────────────────────────────────── */

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    let request;
    let settled = false;

    const finish = (value) => {
      if (settled) {
        if (value && typeof value.close === 'function') value.close();
        return;
      }
      settled = true;
      resolve(value);
    };

    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      finish(null);
      return;
    }

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const oldVersion = event.oldVersion || 0;

      // v1 — ilk şema: günler, aylık hedefler ve meta depoları.
      if (oldVersion < 1) {
        if (!db.objectStoreNames.contains('days')) {
          db.createObjectStore('days', { keyPath: 'date' });
        }
        if (!db.objectStoreNames.contains('monthGoals')) {
          db.createObjectStore('monthGoals', { keyPath: 'month' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      }

      // Gelecek sürümler: if (oldVersion < 2) { ... }
    };

    request.onsuccess = () => finish(request.result);
    request.onerror = () => finish(null);
    request.onblocked = () => finish(null);
  });

  return dbPromise;
}

function readFromIdb(db) {
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(['days', 'monthGoals', 'meta'], 'readonly');
    } catch (error) {
      reject(error);
      return;
    }

    const schemaRequest = tx.objectStore('meta').get('schema');
    const settingsRequest = tx.objectStore('meta').get('settings');
    const daysRequest = tx.objectStore('days').getAll();
    const goalsRequest = tx.objectStore('monthGoals').getAll();

    tx.oncomplete = () => {
      const schema = schemaRequest.result;
      if (!schema || typeof schema.version !== 'number') {
        resolve(null);
        return;
      }
      const days = {};
      for (const day of daysRequest.result || []) {
        if (day && isValidDateStr(day.date)) days[day.date] = day;
      }
      const monthGoals = {};
      for (const record of goalsRequest.result || []) {
        if (record && MONTH_RE.test(record.month) && Array.isArray(record.goals)) {
          monthGoals[record.month] = record.goals;
        }
      }
      resolve({
        schemaVersion: schema.version,
        updatedAt: schema.updatedAt || null,
        settings: settingsRequest.result && settingsRequest.result.value ? settingsRequest.result.value : {},
        days,
        monthGoals
      });
    };
    tx.onerror = () => reject(tx.error || new Error('IndexedDB okunamadı.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB okuması iptal edildi.'));
  });
}

function writeToIdb(db, record) {
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(['days', 'monthGoals', 'meta'], 'readwrite');
    } catch (error) {
      reject(error);
      return;
    }

    try {
      const dayStore = tx.objectStore('days');
      dayStore.clear();
      for (const day of Object.values(record.days)) {
        dayStore.put(day);
      }

      const goalStore = tx.objectStore('monthGoals');
      goalStore.clear();
      for (const [month, goals] of Object.entries(record.monthGoals)) {
        if (Array.isArray(goals) && goals.length > 0) {
          goalStore.put({ month, goals });
        }
      }

      const metaStore = tx.objectStore('meta');
      metaStore.put({ key: 'settings', value: record.settings });
      metaStore.put({ key: 'schema', version: SCHEMA_VERSION, updatedAt: record.updatedAt });
    } catch (error) {
      reject(error);
      return;
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB yazılamadı.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB yazması iptal edildi.'));
  });
}

/* ── Genel API ─────────────────────────────────────────────── */

/** Kayıtlı durumu yükler. IndexedDB boşsa localStorage aynasına, o da yoksa null'a döner. */
export async function loadState() {
  const db = await openDb();
  if (db) {
    try {
      const record = await readFromIdb(db);
      if (record) {
        storageInfo = { mode: 'indexeddb+localStorage', updatedAt: record.updatedAt };
        return normalizeState(record);
      }
    } catch (error) {
      console.warn('IndexedDB okunamadı, localStorage yedeği denenecek:', error);
    }
  }

  const mirrored = readLocalMirror();
  if (mirrored) {
    const clean = normalizeState(mirrored);
    storageInfo = { mode: 'localStorage', updatedAt: mirrored.updatedAt || null };
    return clean;
  }
  return null;
}

/**
 * Durumu hem IndexedDB'ye hem localStorage aynasına yazar.
 * IndexedDB kullanılamazsa yalnızca localStorage ile devam eder.
 */
export async function saveState(state) {
  const clean = normalizeState(state);
  const updatedAt = new Date().toISOString();
  const record = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt,
    settings: clean.settings,
    days: clean.days,
    monthGoals: clean.monthGoals
  };

  const mirrorOk = writeLocalMirror(record);
  const db = await openDb();

  if (!db) {
    if (!mirrorOk) throw new Error('Veriler bu tarayıcıya kaydedilemedi.');
    storageInfo = { mode: 'localStorage', updatedAt };
    return { mode: storageInfo.mode, updatedAt };
  }

  try {
    await writeToIdb(db, record);
    storageInfo = { mode: mirrorOk ? 'indexeddb+localStorage' : 'indexeddb', updatedAt };
  } catch (error) {
    console.warn('IndexedDB yazılamadı, localStorage yedeği kullanılıyor:', error);
    if (!mirrorOk) throw new Error('Veriler bu tarayıcıya kaydedilemedi.');
    storageInfo = { mode: 'localStorage', updatedAt };
  }
  return { mode: storageInfo.mode, updatedAt };
}

export function getStorageInfo() {
  return {
    ...storageInfo,
    schemaVersion: SCHEMA_VERSION,
    dbVersion: DB_VERSION,
    appId: APP_ID,
    dbName: DB_NAME
  };
}

/** Tam JSON yedeği için sürümlü zarf üretir. */
export function buildBackup(state) {
  const clean = normalizeState(state);
  return {
    app: APP_ID,
    name: 'Kağıt Ajanda Pro',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      settings: clean.settings,
      days: clean.days,
      monthGoals: clean.monthGoals
    }
  };
}

/** JSON yedek metnini doğrular ve içe aktarılabilir duruma dönüştürür. Hata durumunda Türkçe Error fırlatır. */
export function parseBackup(jsonText) {
  let payload;
  try {
    payload = JSON.parse(jsonText);
  } catch (error) {
    throw new Error('Dosya geçerli bir JSON değil.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Yedek dosyası tanınamadı.');
  }

  const version = typeof payload.schemaVersion === 'number' ? payload.schemaVersion : 1;
  if (version > SCHEMA_VERSION) {
    throw new Error(`Bu yedek daha yeni bir sürümle (şema v${version}) oluşturulmuş. Lütfen uygulamayı güncelle.`);
  }

  const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : payload;

  if (!data || typeof data !== 'object' || (!data.days && !data.monthGoals)) {
    throw new Error('Bu dosya bir Kağıt Ajanda yedeği gibi görünmüyor.');
  }
  if (data.days !== undefined && (typeof data.days !== 'object' || data.days === null || Array.isArray(data.days))) {
    throw new Error('Yedekteki gün kayıtları geçersiz.');
  }
  if (data.monthGoals !== undefined
    && (typeof data.monthGoals !== 'object' || data.monthGoals === null || Array.isArray(data.monthGoals))) {
    throw new Error('Yedekteki aylık hedefler geçersiz.');
  }

  return normalizeState({ ...data, schemaVersion: version });
}
