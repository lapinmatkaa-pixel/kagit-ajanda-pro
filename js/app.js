/* Kağıt Ajanda Pro — Uygulama mantığı (Vanilla ES6+ modül)
 * Görünümler: Günlük sayfa, haftalık bakış (3/5/7/14 gün), aylık takvim, yıllık ısı haritası
 * Özellikler: hızlı görev, Top 3, ruh hali/enerji, notlar, arama,
 *              katmanlar, doğum günleri, esnek yineleme, hatırlatıcılar,
 *              konferans araması, iCalendar (.ics) ve paylaşım,
 *              yedekleme, yazdırma/PDF, tema sistemi, PWA kaydı.
 */
import {
  THEMES,
  WEEK_SPANS,
  TASK_LAYERS,
  createEmptyState,
  loadState,
  saveState,
  getStorageInfo,
  buildBackup,
  parseBackup,
  SCHEMA_VERSION
} from './db.js';
import {
  DEFAULT_LOCATION,
  OFFLINE_CACHE_LABEL,
  describeWeather,
  weatherIcon,
  searchCity,
  getBrowserLocation,
  loadSavedLocation,
  saveLocation,
  getCachedWeather,
  loadForecast,
  dayForecast,
  locationLabel
} from './weather.js';
import {
  ALMANAC_COUNTRY_META,
  ALMANAC_CATEGORY_META,
  getAlmanacForDate
} from './almanac.js';
import {
  matchesRecurrence,
  normalizeRecurrence,
  recurrenceSummary
} from './recurrence.js';
import {
  REMINDER_OPTIONS,
  normalizeReminder,
  reminderLabel,
  buildEventDate,
  reminderDateFor,
  formatCountdown,
  findNextEvent,
  loadReminderStore,
  saveReminderStore,
  processDueReminders,
  snoozeReminder,
  reminderKey,
  notificationPermission,
  requestNotificationPermission,
  showNativeNotification,
  parseConferenceInfo,
  buildSharePayload,
  copyText
} from './notifications.js';
import { buildIcs, parseIcs } from './ics.js';

/* ── Sabitler ──────────────────────────────────────────────── */

const HOURS = Array.from({ length: 18 }, (_, index) => index + 6); // 06:00 – 23:00
const PRIORITY_KEYS = ['high', 'medium', 'low'];
const STATUS_KEYS = ['todo', 'done', 'postponed', 'cancelled'];
const PRIORITIES = {
  high: { label: 'Yüksek' },
  medium: { label: 'Orta' },
  low: { label: 'Düşük' }
};
const STATUSES = {
  todo: { label: 'Açık', mark: '•' },
  done: { label: 'Tamamlandı', mark: '×' },
  postponed: { label: 'Ertelendi', mark: '›' },
  cancelled: { label: 'İptal edildi', mark: '–' }
};
const MOODS = [
  { value: 1, emoji: '😞', label: 'Zor' },
  { value: 2, emoji: '😕', label: 'Düşük' },
  { value: 3, emoji: '😐', label: 'Dengeli' },
  { value: 4, emoji: '🙂', label: 'İyi' },
  { value: 5, emoji: '🤩', label: 'Harika' }
];
const THEME_META = {
  ivory: { label: 'Klasik Defter', color: '#1b2c25' },
  dot: { label: 'Dot-Grid', color: '#21363d' },
  night: { label: 'Gece Mürekkebi', color: '#0e1319' }
};
const WEEKDAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const WEEKDAYS_LONG = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const TOP3_PLACEHOLDERS = ['Günün en önemli işi…', 'İkinci önceliğin…', 'Üçüncü önceliğin…'];
const LAYER_META = {
  personal: { label: 'Kişisel' },
  work: { label: 'İş' },
  family: { label: 'Aile' },
  birthday: { label: 'Doğum Günleri' },
  holiday: { label: 'Tatiller (FI/TR)' }
};
const LAYER_ORDER = ['personal', 'work', 'family', 'birthday', 'holiday'];
const RECURRENCE_FREQ_LABELS = {
  daily: 'Her gün',
  weekly: 'Her hafta',
  monthly: 'Her ay',
  yearly: 'Her yıl'
};
const reducedMotion = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : { matches: false };

/* ── DOM referansları ──────────────────────────────────────── */

const els = {
  loader: document.getElementById('loader'),
  app: document.getElementById('app'),
  brandDate: document.getElementById('brand-date'),
  viewDay: document.getElementById('view-day'),
  viewWeek: document.getElementById('view-week'),
  viewMonth: document.getElementById('view-month'),
  viewYear: document.getElementById('view-year'),
  bookPage: document.getElementById('book-page'),
  modalRoot: document.getElementById('modal-root'),
  toastRegion: document.getElementById('toast-region'),
  importFile: document.getElementById('import-file'),
  importIcsFile: document.getElementById('import-ics-file'),
  printRoot: document.getElementById('print-root'),
  saveStatus: document.getElementById('save-status'),
  statusDot: document.getElementById('status-dot'),
  storageStatus: document.getElementById('storage-status'),
  themeBtnLabel: document.getElementById('theme-btn-label'),
  themeSwatch: document.querySelector('#btn-theme .theme-swatch'),
  themeMeta: document.querySelector('meta[name="theme-color"]'),
  navButtons: Array.from(document.querySelectorAll('[data-nav]'))
};

/* ── Uygulama durumu ───────────────────────────────────────── */

let state = createEmptyState();
let currentView = 'day';
let selectedDate = ''; // init() içinde bugünün tarihiyle doldurulur
let pendingFocus = null;
let modalState = null;
let saveTimer = null;
let saveRequestId = 0;
let dragState = null;
let lastSavedAt = null;
let quickPeekDate = '';
let lastPeek = { date: '', at: 0 };
let swipeState = null;
let reminderStore = { fired: {}, snoozed: {} };
let activeReminders = [];

/* Hava durumu durumu: konum, tahmin ve önbellek kaynağı */
const weather = {
  location: null,
  forecast: null,
  fetchedAt: null,
  source: null, // 'network' | 'cache'
  loading: false,
  loadingGps: false,
  pickerOpen: false,
  error: '',
  requestId: 0
};
let weatherSearchId = 0;

/* ── Temel yardımcılar ─────────────────────────────────────── */

const pad2 = (value) => String(value).padStart(2, '0');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

function makeId(prefix = 'id') {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch (error) { /* Güvenli bağlam yoksa aşağıdaki üretici kullanılır */ }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/* ── Tarih yardımcıları (yerel saat dilimine göre) ─────────── */

function toDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function todayStr() {
  return toDateStr(new Date());
}

function parseDateStr(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function addDays(value, amount) {
  const date = parseDateStr(value);
  date.setDate(date.getDate() + amount);
  return toDateStr(date);
}

function addMonths(value, amount) {
  const date = parseDateStr(value);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + amount);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return toDateStr(date);
}

function startOfWeek(value) {
  const date = parseDateStr(value);
  const offset = (date.getDay() + 6) % 7; // Pazartesi = 0
  date.setDate(date.getDate() - offset);
  return toDateStr(date);
}

function addYears(value, amount) {
  const date = parseDateStr(value);
  const day = date.getDate();
  const month = date.getMonth();
  date.setDate(1);
  date.setFullYear(date.getFullYear() + amount);
  date.setMonth(month);
  const lastDay = new Date(date.getFullYear(), month + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return toDateStr(date);
}

function monthKeyOf(value) {
  return value.slice(0, 7);
}

function weekSpan() {
  const value = Number(state.settings.weekSpan);
  return WEEK_SPANS.includes(value) ? value : 7;
}

function calendarMode() {
  return state.settings.calendarMode === 'bar' ? 'bar' : 'text';
}

function formatTime(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function weekdayLong(value) {
  return WEEKDAYS_LONG[parseDateStr(value).getDay()];
}

function formatFullDate(value) {
  const date = parseDateStr(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatLongWithDay(value) {
  return `${formatFullDate(value)}, ${weekdayLong(value)}`;
}

function formatShortDate(value) {
  const date = parseDateStr(value);
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

function formatMonthYear(value) {
  const date = parseDateStr(value);
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatDateRange(startValue, count = 7) {
  if (count <= 1) return formatFullDate(startValue);
  const start = parseDateStr(startValue);
  const end = parseDateStr(addDays(startValue, count - 1));
  if (start.getFullYear() !== end.getFullYear()) {
    return `${start.getDate()} ${MONTHS[start.getMonth()]} ${start.getFullYear()} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `${start.getDate()} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
}

function formatWeekRange(startValue) {
  return formatDateRange(startValue, 7);
}

function formatDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  } catch (error) {
    return `${formatFullDate(toDateStr(date))} ${formatTime(date)}`;
  }
}

function storageModeLabel(mode) {
  if (mode === 'indexeddb+localStorage') return 'IndexedDB + localStorage';
  if (mode === 'indexeddb') return 'IndexedDB';
  return 'localStorage yedeği';
}

/* ── Gün verisi erişimi ────────────────────────────────────── */

function createBlankDay(date) {
  return {
    date,
    top3: [0, 1, 2].map(() => ({ id: makeId('goal'), text: '', done: false })),
    notes: '',
    summary: '',
    mood: null,
    energy: null,
    tasks: []
  };
}

/** Kayıtlı günü döndürür; yoksa yalnızca okuma için geçici boş gün üretir (state'e yazmaz). */
function getDay(date) {
  return state.days[date] || createBlankDay(date);
}

/** Günü state'e ekler (yoksa) ve döndürür. */
function ensureDay(date) {
  if (!state.days[date]) state.days[date] = createBlankDay(date);
  return state.days[date];
}

/* ── Katmanlar, yineleme ve doğum günleri ─────────────────── */

function isLayerVisible(layerKey) {
  return !state.settings.layers || state.settings.layers[layerKey] !== false;
}

function layerLabel(layerKey) {
  return LAYER_META[layerKey] ? LAYER_META[layerKey].label : LAYER_META.personal.label;
}

function taskLayer(task) {
  return TASK_LAYERS.includes(task && task.layer) ? task.layer : 'personal';
}

function allRecurringMasters() {
  const masters = [];
  for (const [originDate, day] of Object.entries(state.days)) {
    if (!day || !Array.isArray(day.tasks)) continue;
    for (const task of day.tasks) {
      if (task && task.recurrence) masters.push({ task, originDate });
    }
  }
  return masters;
}

/** Başka günlerdeki ana görevlerden bu tarihe düşen sanal tekrarları üretir. */
function virtualOccurrencesForDate(date, masters = null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const list = [];
  const existingOriginIds = new Set((state.days[date]?.tasks || [])
    .map((task) => task.recurrenceOriginId)
    .filter(Boolean));
  for (const { task: master, originDate } of (masters || allRecurringMasters())) {
    if (originDate === date) continue;
    if (existingOriginIds.has(master.id)) continue;
    if (!matchesRecurrence(master.recurrence, originDate, date)) continue;
    list.push({
      ...master,
      id: `${master.id}~~${date}`,
      virtual: true,
      recurrenceOriginId: master.id,
      recurrenceOriginDate: originDate,
      status: 'todo',
      completedAt: null,
      migratedFrom: null,
      migratedTo: null
    });
  }
  return list;
}

/** Gerçek görevler + tekrar sanal kopyaları. */
function getTasksForDate(date, masters = null) {
  const actual = state.days[date] && Array.isArray(state.days[date].tasks) ? state.days[date].tasks : [];
  const virtual = virtualOccurrencesForDate(date, masters);
  return [...actual, ...virtual];
}

/** Görünür katmanlardaki görevler (istatistik ve şablonlar için). */
function getVisibleTasksForDate(date, masters = null) {
  return getTasksForDate(date, masters).filter((task) => isLayerVisible(taskLayer(task)));
}

function taskLookup(date, taskId) {
  const actual = state.days[date]?.tasks.find((task) => task.id === taskId);
  if (actual) return actual;
  return virtualOccurrencesForDate(date).find((task) => task.id === taskId) || null;
}

/** Sanal tekrarı o güne gerçek kopya olarak yazar. */
function materializeRecurringOccurrence(date, taskId) {
  const actual = state.days[date]?.tasks.find((task) => task.id === taskId);
  if (actual) return actual;
  const virtual = virtualOccurrencesForDate(date).find((task) => task.id === taskId);
  if (!virtual) return null;
  const day = ensureDay(date);
  const already = day.tasks.find((task) => task.recurrenceOriginId === virtual.recurrenceOriginId && task.recurrenceOriginDate === date);
  if (already) return already;
  const copy = {
    ...virtual,
    id: makeId('task'),
    virtual: false,
    date,
    recurrence: null,
    status: 'todo',
    completedAt: null,
    createdAt: new Date().toISOString()
  };
  delete copy.virtual;
  day.tasks.push(copy);
  return copy;
}

function excludeRecurringDate(task, date) {
  if (!task || !task.recurrenceOriginId || !task.recurrenceOriginDate) return;
  const master = state.days[task.recurrenceOriginDate]?.tasks.find((candidate) => candidate.id === task.recurrenceOriginId);
  if (!master || !master.recurrence) return;
  master.recurrence = normalizeRecurrence({
    ...master.recurrence,
    exdates: [...(master.recurrence.exdates || []), date]
  });
}

function birthdayDateInYear(birthday, year) {
  if (!birthday || !birthday.birthDate) return '';
  const [birthYear, month, day] = birthday.birthDate.split('-').map(Number);
  if (year < birthYear) return '';
  const lastDay = new Date(year, month, 0).getDate();
  const safeDay = Math.min(day, lastDay);
  return `${year}-${pad2(month)}-${pad2(safeDay)}`;
}

function birthdaysForDate(date, { ignoreLayer = false } = {}) {
  if (!ignoreLayer && !isLayerVisible('birthday')) return [];
  const year = parseDateStr(date).getFullYear();
  const matched = [];
  for (const birthday of state.birthdays || []) {
    if (birthdayDateInYear(birthday, year) !== date) continue;
    const birthYear = Number(birthday.birthDate.slice(0, 4));
    const age = Math.max(0, year - birthYear);
    matched.push({
      ...birthday,
      age,
      ageLabel: age === 0 ? 'Bugün doğdu' : `${age} yaşına giriyor`
    });
  }
  return matched;
}

function hasBirthdayOn(date) {
  return birthdaysForDate(date).length > 0;
}

function dayHasContent(day) {
  if (!day) return false;
  return day.tasks.length > 0
    || day.top3.some((goal) => goal.text.trim() !== '')
    || day.notes.trim() !== ''
    || day.summary.trim() !== ''
    || day.mood != null
    || day.energy != null;
}

/** İçeriği boş kalan gün kaydını temizler. */
function cleanupDay(date) {
  const day = state.days[date];
  if (day && !dayHasContent(day)) delete state.days[date];
}

function taskSort(a, b) {
  const timeA = a.time || '99:99';
  const timeB = b.time || '99:99';
  if (timeA !== timeB) return timeA.localeCompare(timeB);
  return String(a.createdAt).localeCompare(String(b.createdAt));
}

function sortTasks(tasks) {
  return [...tasks].sort(taskSort);
}

function getDayStats(day, dateOverride = '') {
  const date = dateOverride || (day && day.date) || '';
  const tasks = date ? getVisibleTasksForDate(date) : ((day && day.tasks) || []);
  let done = 0;
  let todo = 0;
  let postponed = 0;
  let cancelled = 0;
  for (const task of tasks) {
    if (task.status === 'done') done += 1;
    else if (task.status === 'todo') todo += 1;
    else if (task.status === 'postponed') postponed += 1;
    else if (task.status === 'cancelled') cancelled += 1;
  }
  const total = done + todo + postponed;
  return {
    done, todo, postponed, cancelled, total,
    pct: total > 0 ? Math.round((done / total) * 100) : 0
  };
}

function moodFor(value) {
  return MOODS.find((mood) => mood.value === value) || null;
}

/** Günlük özet cümlesini görev, hedef ve ruh hali verisinden üretir. */
function summarySentence(day) {
  const stats = getDayStats(day, day.date);
  const dayTasks = getVisibleTasksForDate(day.date);
  let taskLine = '';

  if (dayTasks.length === 0) {
    taskLine = 'Bugün için henüz görev yok. Küçük bir adımla başla.';
  } else if (stats.total === 0) {
    taskLine = 'Bugünkü görevlerin tümü iptal edildi. Yarın yeni bir sayfa açılır.';
  } else if (stats.done === stats.total) {
    taskLine = `Harika! Bugünkü ${stats.total} görevin tamamı bitti.`;
  } else {
    const parts = [`${stats.done} görevi tamamladın`];
    if (stats.todo > 0) parts.push(`${stats.todo} görev seni bekliyor`);
    if (stats.postponed > 0) parts.push(`${stats.postponed} görev ertelendi`);
    taskLine = `${parts.join(', ')}.`;
  }

  const filledGoals = day.top3.filter((goal) => goal.text.trim() !== '');
  const doneGoals = filledGoals.filter((goal) => goal.done);
  let focusLine = '';
  if (filledGoals.length > 0) {
    focusLine = doneGoals.length === filledGoals.length
      ? ' Top 3 hedeflerinin hepsi tamam.'
      : ` Top 3 hedeflerinden ${doneGoals.length}/${filledGoals.length} tamamlandı.`;
  }

  let moodLine = '';
  if (day.mood != null || day.energy != null) {
    const bits = [];
    const mood = moodFor(day.mood);
    if (mood) bits.push(`ruh halin “${mood.label}”`);
    if (day.energy != null) bits.push(`enerjin ${day.energy}/5`);
    if (bits.length > 0) moodLine = ` Bugün ${bits.join(', ')}.`;
  }

  return `${taskLine}${focusLine}${moodLine}`;
}

/* ── Kayıt ve durum çubuğu ─────────────────────────────────── */

function setSaveStatus(textValue, tone = 'saved') {
  if (els.saveStatus) els.saveStatus.textContent = textValue;
  if (els.statusDot) {
    els.statusDot.classList.toggle('is-saving', tone === 'saving');
    els.statusDot.classList.toggle('is-error', tone === 'error');
  }
}

function updateFooterStorage(mode) {
  if (els.storageStatus) {
    els.storageStatus.textContent = `Yerel kayıt: ${storageModeLabel(mode || getStorageInfo().mode)}`;
  }
}

async function flushSave(id = saveRequestId) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    const result = await saveState(state);
    if (id !== saveRequestId) return;
    lastSavedAt = result.updatedAt ? new Date(result.updatedAt) : new Date();
    setSaveStatus(`Kaydedildi · ${formatTime(lastSavedAt)}`, 'saved');
    updateFooterStorage(result.mode);
  } catch (error) {
    console.error('Kayıt hatası:', error);
    if (id === saveRequestId) setSaveStatus('Kaydedilemedi', 'error');
    showToast(error && error.message ? error.message : 'Veriler kaydedilemedi.', 'error');
  }
}

/** Değişiklikleri gecikmeli (yazarken) veya hemen kaydeder. */
function persist(delay = 0) {
  const id = ++saveRequestId;
  if (saveTimer) clearTimeout(saveTimer);
  setSaveStatus('Kaydediliyor…', 'saving');
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushSave(id);
  }, Math.max(0, delay));
}

/** Yapısal değişiklikten sonra görünümü tazeler, kaydeder ve istenirse bildirim gösterir. */
function commit(message = '', type = 'success') {
  paint();
  persist(0);
  if (message) showToast(message, type);
}

/* ── Tema ──────────────────────────────────────────────────── */

function applyTheme(themeValue, { persistChange = true, notify = false } = {}) {
  const theme = THEMES.includes(themeValue) ? themeValue : 'ivory';
  document.documentElement.dataset.theme = theme;
  const meta = THEME_META[theme];
  if (els.themeMeta) els.themeMeta.setAttribute('content', meta.color);
  if (els.themeBtnLabel) els.themeBtnLabel.textContent = meta.label;
  if (els.themeSwatch) els.themeSwatch.dataset.theme = theme;
  if (state.settings.theme !== theme) state.settings.theme = theme;
  if (persistChange) persist(0);
  if (notify) showToast(`Tema: ${meta.label}`, 'success');
}

/* ── Bildirimler (toast) ───────────────────────────────────── */

function showToast(message, type = 'success') {
  if (!els.toastRegion) return;
  while (els.toastRegion.children.length >= 3) {
    els.toastRegion.firstElementChild.remove();
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const glyph = document.createElement('span');
  glyph.className = 'toast-icon';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = type === 'error' ? '!' : type === 'info' ? 'i' : '✓';

  const label = document.createElement('span');
  label.className = 'toast-text';
  label.textContent = message;
  toast.append(glyph, label);
  els.toastRegion.appendChild(toast);

  const remove = () => {
    if (!toast.isConnected) return;
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 240);
  };
  const timer = setTimeout(remove, type === 'error' ? 4600 : 2800);
  toast.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}

/* ── Modal altyapısı ───────────────────────────────────────── */

function openModal({ overline = '', title = '', body = '', footer = '', size = 'md', className = '', onClose = null }) {
  if (modalState) closeModal({ restoreFocus: false });
  const lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  modalState = { lastFocus, onClose };

  els.modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-panel modal-${size}${className ? ` ${className}` : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">
        <header class="modal-head">
          <div class="modal-heading">
            ${overline ? `<p class="overline">${escapeHtml(overline)}</p>` : ''}
            <h2 id="modal-title">${escapeHtml(title)}</h2>
          </div>
          <button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="Pencereyi kapat" title="Kapat (Esc)">${icon('x')}</button>
        </header>
        <div class="modal-body">${body}</div>
        ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
      </div>
    </div>`;

  els.modalRoot.hidden = false;
  document.body.classList.add('modal-open');

  const panel = els.modalRoot.querySelector('.modal-panel');
  const autofocus = els.modalRoot.querySelector('[data-autofocus]');
  requestAnimationFrame(() => {
    if (autofocus && typeof autofocus.focus === 'function') {
      autofocus.focus({ preventScroll: true });
      if (autofocus.tagName === 'INPUT' && autofocus.type === 'text' && typeof autofocus.setSelectionRange === 'function') {
        const end = autofocus.value.length;
        autofocus.setSelectionRange(end, end);
      }
    } else if (panel) {
      panel.focus({ preventScroll: true });
    }
  });
  return panel;
}

function closeModal({ restoreFocus = true } = {}) {
  if (!modalState) {
    if (!els.modalRoot.hidden) {
      els.modalRoot.hidden = true;
      els.modalRoot.innerHTML = '';
      document.body.classList.remove('modal-open');
    }
    return;
  }
  const { lastFocus, onClose } = modalState;
  modalState = null;
  els.modalRoot.hidden = true;
  els.modalRoot.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (typeof onClose === 'function') {
    try { onClose(); } catch (error) { console.error(error); }
  }
  if (restoreFocus && lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === 'function') {
    try { lastFocus.focus({ preventScroll: true }); } catch (error) { /* yoksay */ }
  }
}

/** Onay penceresi açar; kullanıcı onaylarsa true, vazgeçerse false döner. */
function confirmAction({ overline = 'Onay', title, message, confirmLabel = 'Onayla', cancelLabel = 'Vazgeç', danger = true }) {
  return new Promise((resolve) => {
    const panel = openModal({
      overline,
      title,
      size: 'sm',
      className: 'confirm-modal',
      body: `<p class="confirm-message">${escapeHtml(message)}</p>`,
      footer: `<div class="modal-foot-left"></div><div class="modal-foot-right">
        <button class="btn btn-soft" type="button" data-confirm-cancel>${escapeHtml(cancelLabel)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm-ok>${escapeHtml(confirmLabel)}</button>
      </div>`,
      onClose: () => resolve(false)
    });
    const okBtn = panel.querySelector('[data-confirm-ok]');
    const cancelBtn = panel.querySelector('[data-confirm-cancel]');
    if (okBtn) okBtn.addEventListener('click', () => { resolve(true); closeModal(); });
    if (cancelBtn) cancelBtn.addEventListener('click', () => { resolve(false); closeModal(); });
  });
}

/* ── Etiket ve hızlı ekleme ayrıştırıcı ────────────────────── */

function uniqueTags(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,\s]+/);
  const seen = new Set();
  const tags = [];
  for (const raw of list) {
    const tag = String(raw).trim().replace(/^#+/, '').replace(/\s+/g, '-').slice(0, 32);
    if (!tag) continue;
    const key = tag.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 10) break;
  }
  return tags;
}

/**
 * Hızlı ekleme metnini çözer:
 *   "09:30 Diş hekimi #sağlık !yüksek" → { text, time, priority, tags }
 */
function parseQuickAdd(rawValue) {
  let rest = String(rawValue ?? '').trim();
  if (!rest) return null;

  let time = null;
  const timeMatch = rest.match(/^(\d{1,2})[:.](\d{2})(?=\s|$)/);
  if (timeMatch) {
    const hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    if (hours >= 6 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      time = `${pad2(hours)}:${pad2(minutes)}`;
      rest = rest.slice(timeMatch[0].length);
    }
  }

  let priority = 'medium';
  const takePriority = (regex, value) => {
    rest = rest.replace(regex, () => { priority = value; return ' '; });
  };
  takePriority(/(?:^|\s)!(?:yüksek|yuksek|high|1)(?=\s|$)/giu, 'high');
  takePriority(/(?:^|\s)!(?:orta|medium|normal|2)(?=\s|$)/giu, 'medium');
  takePriority(/(?:^|\s)!(?:düşük|dusuk|low|3)(?=\s|$)/giu, 'low');

  let layer = 'personal';
  rest = rest.replace(/(?:^|\s)@(kişisel|kisisel|iş|is|aile)(?=\s|$)/giu, (match, rawLayer) => {
    const key = rawLayer.toLocaleLowerCase('tr-TR');
    if (key === 'iş' || key === 'is') layer = 'work';
    else if (key === 'aile') layer = 'family';
    else layer = 'personal';
    return ' ';
  });

  const tags = [];
  rest = rest.replace(/(?:^|\s)#([\p{L}\p{N}_-]+)/giu, (match, tag) => {
    tags.push(tag);
    return ' ';
  });

  const cleanText = rest.replace(/\s+/g, ' ').trim();
  if (!cleanText) return null;
  return { text: cleanText, time, priority, tags: uniqueTags(tags), layer };
}

/* ── Görev işlemleri ───────────────────────────────────────── */

function findTask(date, taskId) {
  const day = state.days[date];
  if (!day) return null;
  return day.tasks.find((task) => task.id === taskId) || null;
}

function addTask(date, {
  text: rawText,
  time = null,
  priority = 'medium',
  tags = [],
  status = 'todo',
  layer = 'personal',
  location = '',
  note = '',
  recurrence = null,
  reminder = null,
  recurrenceOriginId = null,
  recurrenceOriginDate = null
}) {
  const cleanText = String(rawText ?? '').trim();
  if (!cleanText) return null;
  const day = ensureDay(date);
  const now = new Date().toISOString();
  const task = {
    id: makeId('task'),
    text: cleanText.slice(0, 400),
    priority: PRIORITIES[priority] ? priority : 'medium',
    status: STATUSES[status] ? status : 'todo',
    time: time || null,
    tags: uniqueTags(tags),
    layer: TASK_LAYERS.includes(layer) ? layer : 'personal',
    location: String(location ?? '').trim().slice(0, 300),
    note: String(note ?? '').slice(0, 2000),
    recurrence: normalizeRecurrence(recurrence),
    recurrenceOriginId: recurrenceOriginId || null,
    recurrenceOriginDate: recurrenceOriginDate || null,
    reminder: normalizeReminder(reminder),
    createdAt: now,
    completedAt: status === 'done' ? now : null,
    migratedTo: null,
    migratedFrom: null
  };
  day.tasks.push(task);
  return task;
}

/** Ertelenen görevin hedef gündeki bekleyen kopyalarını kaldırır (geri alma için). */
function removePendingMigratedCopies(task) {
  if (!task.migratedTo) return false;
  const targetDate = task.migratedTo;
  task.migratedTo = null;
  const targetDay = state.days[targetDate];
  if (!targetDay) return false;
  const before = targetDay.tasks.length;
  targetDay.tasks = targetDay.tasks.filter((candidate) => !(candidate.migratedFrom === task.id && candidate.status === 'todo'));
  const removed = targetDay.tasks.length !== before;
  if (removed) cleanupDay(targetDate);
  return removed;
}

function reopenTask(task) {
  if (task.status === 'postponed') removePendingMigratedCopies(task);
  task.status = 'todo';
  task.completedAt = null;
  task.migratedTo = null;
}

function toggleTaskDone(date, taskId) {
  const task = findTask(date, taskId) || materializeRecurringOccurrence(date, taskId);
  if (!task) return;
  if (task.status === 'todo') {
    task.status = 'done';
    task.completedAt = new Date().toISOString();
    commit('Görev tamamlandı. ×', 'success');
    return;
  }
  const wasPostponed = task.status === 'postponed';
  reopenTask(task);
  commit(wasPostponed ? 'Görev geri alındı.' : 'Görev yeniden açıldı.', 'success');
}

function restoreTask(date, taskId) {
  const task = findTask(date, taskId) || materializeRecurringOccurrence(date, taskId);
  if (!task || task.status === 'todo') return;
  reopenTask(task);
  commit('Görev geri alındı.', 'success');
}

function cancelTask(date, taskId) {
  const task = findTask(date, taskId) || materializeRecurringOccurrence(date, taskId);
  if (!task) return;
  if (task.status !== 'todo') {
    showToast('Yalnızca açık görevler iptal edilebilir.', 'info');
    return;
  }
  task.status = 'cancelled';
  task.completedAt = null;
  commit('Görev iptal edildi. –', 'info');
}

/** Açık bir görevi hedef güne taşır: kaynakta '›' (ertelendi), hedefte yeni açık görev oluşturur. */
function migrateTask(fromDate, taskId, toDate) {
  if (!toDate || toDate === fromDate) return null;
  let sourceDay = state.days[fromDate];
  let task = sourceDay ? sourceDay.tasks.find((candidate) => candidate.id === taskId) : null;
  if (!task) {
    task = materializeRecurringOccurrence(fromDate, taskId);
    sourceDay = state.days[fromDate];
  }
  if (!task || task.status !== 'todo') return null;

  task.status = 'postponed';
  task.migratedTo = toDate;
  task.completedAt = null;

  const targetDay = ensureDay(toDate);
  const copy = {
    id: makeId('task'),
    text: task.text,
    priority: task.priority,
    status: 'todo',
    time: task.time,
    tags: [...task.tags],
    layer: taskLayer(task),
    location: task.location || '',
    note: task.note || '',
    recurrence: null,
    recurrenceOriginId: null,
    recurrenceOriginDate: null,
    reminder: task.reminder,
    createdAt: new Date().toISOString(),
    completedAt: null,
    migratedTo: null,
    migratedFrom: task.id
  };
  targetDay.tasks.push(copy);
  return copy;
}

function carryTask(fromDate, taskId, toDate = addDays(fromDate, 1)) {
  const task = findTask(fromDate, taskId) || materializeRecurringOccurrence(fromDate, taskId);
  if (!task) return false;
  if (task.status !== 'todo') {
    showToast('Yalnızca açık görevler aktarılabilir.', 'info');
    return false;
  }
  if (!toDate || toDate === fromDate) return false;
  const copy = migrateTask(fromDate, taskId, toDate);
  if (!copy) return false;
  commit(`Görev ${formatShortDate(toDate)} tarihine aktarıldı.`, 'success');
  return true;
}

function carryAllPending(fromDate) {
  const day = state.days[fromDate];
  if (!day) return;
  const pending = getVisibleTasksForDate(fromDate).filter((task) => task.status === 'todo');
  if (pending.length === 0) {
    showToast('Aktarılacak açık görev yok.', 'info');
    return;
  }
  const toDate = addDays(fromDate, 1);
  let count = 0;
  for (const task of pending) {
    if (migrateTask(fromDate, task.id, toDate)) count += 1;
  }
  if (count === 0) return;
  commit(`${count} görev ${formatShortDate(toDate)} tarihine aktarıldı.`, 'success');
}

function deleteTask(date, taskId) {
  const day = state.days[date];
  if (!day) return;
  const target = day.tasks.find((task) => task.id === taskId);
  if (!target) return;
  day.tasks = day.tasks.filter((task) => task.id !== taskId);
  excludeRecurringDate(target, date);
  cleanupDay(date);
  closeModal();
  commit('Görev silindi.', 'info');
}

/* ── Top 3, ruh hali ve enerji ─────────────────────────────── */

function toggleTopGoal(index) {
  const day = state.days[selectedDate];
  if (!day) {
    showToast('Önce hedefi yaz.', 'info');
    return;
  }
  const goal = day.top3[index];
  if (!goal) return;
  if (!goal.text.trim()) {
    showToast('Önce hedefi yaz.', 'info');
    return;
  }
  goal.done = !goal.done;
  commit(goal.done ? 'Hedef tamamlandı.' : 'Hedef yeniden açıldı.', 'success');
}

function setMood(value) {
  if (!MOODS.some((mood) => mood.value === value)) return;
  const day = ensureDay(selectedDate);
  day.mood = day.mood === value ? null : value;
  commit();
}

function setEnergy(value) {
  if (!Number.isInteger(value) || value < 1 || value > 5) return;
  const day = ensureDay(selectedDate);
  day.energy = day.energy === value ? null : value;
  commit();
}

/* ── Aylık odak hedefleri ──────────────────────────────────── */

function ensureMonthGoals(month) {
  if (!Array.isArray(state.monthGoals[month])) state.monthGoals[month] = [];
  return state.monthGoals[month];
}

function addMonthGoal(month, rawText) {
  const label = String(rawText ?? '').trim();
  if (!label) return null;
  const goal = { id: makeId('mgoal'), text: label.slice(0, 160), done: false };
  ensureMonthGoals(month).push(goal);
  return goal;
}

function toggleMonthGoal(month, goalId) {
  const goal = (state.monthGoals[month] || []).find((candidate) => candidate.id === goalId);
  if (!goal) return;
  goal.done = !goal.done;
  commit();
}

function deleteMonthGoal(month, goalId) {
  const list = state.monthGoals[month];
  if (!Array.isArray(list)) return;
  state.monthGoals[month] = list.filter((goal) => goal.id !== goalId);
  if (state.monthGoals[month].length === 0) delete state.monthGoals[month];
  commit('Odak hedefi silindi.', 'info');
}

/* ── Görünüm boyama ────────────────────────────────────────── */

function paint({ animate = false } = {}) {
  closeQuickPeek({ silent: true });
  const today = todayStr();
  if (els.brandDate) els.brandDate.textContent = `Bugün: ${formatLongWithDay(today)}`;

  const themeMeta = THEME_META[state.settings.theme] || THEME_META.ivory;
  if (els.themeBtnLabel) els.themeBtnLabel.textContent = themeMeta.label;
  if (els.themeSwatch) els.themeSwatch.dataset.theme = state.settings.theme;

  for (const button of els.navButtons) {
    const active = button.dataset.nav === currentView;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  const views = { day: els.viewDay, week: els.viewWeek, month: els.viewMonth, year: els.viewYear };
  for (const [name, element] of Object.entries(views)) {
    if (!element) continue;
    const active = name === currentView;
    element.hidden = !active;
    element.classList.toggle('is-active', active);
    if (!active) continue;

    const previousScroll = name === 'week' ? (element.querySelector('.week-board')?.scrollLeft || 0) : 0;
    if (name === 'day') element.innerHTML = dayTemplate();
    else if (name === 'week') element.innerHTML = weekTemplate();
    else if (name === 'month') element.innerHTML = monthTemplate();
    else element.innerHTML = yearTemplate();

    if (name === 'week' && previousScroll > 0) {
      const board = element.querySelector('.week-board');
      if (board) board.scrollLeft = previousScroll;
    }
    if (animate && !reducedMotion.matches) {
      element.classList.remove('view-enter');
      void element.offsetWidth;
      element.classList.add('view-enter');
    }
  }

  tickCountdowns();
  if (pendingFocus) {
    const focusId = pendingFocus;
    pendingFocus = null;
    const target = document.querySelector(`[data-focus-id="${focusId}"]`);
    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
      if (typeof target.setSelectionRange === 'function') {
        try {
          const end = target.value.length;
          target.setSelectionRange(end, end);
        } catch (error) { /* sayısal inputlarda gerekmez */ }
      }
    }
  }
}

function switchView(view) {
  if (!['day', 'week', 'month', 'year'].includes(view)) return;
  currentView = view;
  paint({ animate: true });
  window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

/* ── Ortak parçalar ────────────────────────────────────────── */

function dateJumpTemplate(value) {
  return `<label class="date-jump" title="Tarihe git">
    ${icon('calendar')}
    <span class="sr-only">Tarihe git</span>
    <input class="date-jump-input" type="date" data-date-jump value="${value}" aria-label="Tarihe git">
  </label>`;
}

/* ── Katman favori çubuğu ──────────────────────────────────── */

function layerBarTemplate() {
  const chips = LAYER_ORDER.map((key) => {
    const visible = isLayerVisible(key);
    const label = LAYER_META[key].label;
    return `<button class="layer-chip layer-chip-${key}${visible ? '' : ' is-off'}" type="button" data-action="toggle-layer" data-layer="${key}" aria-pressed="${visible}" title="${visible ? 'Gizle' : 'Göster'}: ${escapeHtml(label)}">
      <i class="layer-dot layer-dot-${key}" aria-hidden="true"></i><span>${escapeHtml(label)}</span>
    </button>`;
  }).join('');
  return `<div class="layer-bar" role="group" aria-label="Takvim katmanları ve favoriler">
    <span class="layer-bar-title">${icon('layers')} Katmanlar</span>
    <div class="layer-chips">${chips}</div>
    <button class="layer-bday-btn" type="button" data-action="open-birthday-modal" title="Doğum günü ekle veya yönet">${icon('cake')}<span>Doğum Günü</span></button>
  </div>`;
}

/* ── Geri sayım ve hatırlatıcı şablonları ─────────────────── */

function notificationButtonLabel() {
  const permission = notificationPermission();
  if (permission === 'granted') return 'Bildirimler açık';
  if (permission === 'denied') return 'Bildirim engelli';
  if (permission === 'unsupported') return 'Bildirim desteklenmiyor';
  return 'Bildirimleri Aç';
}

function notificationButtonTemplate() {
  const permission = notificationPermission();
  const label = notificationButtonLabel();
  return `<button class="btn btn-soft btn-sm countdown-notify${permission === 'granted' ? ' is-granted' : ''}" type="button" data-action="request-notifications" title="Tarayıcı bildirim izni">${icon('bell')} ${escapeHtml(label)}</button>`;
}

function upcomingEvent(now = new Date()) {
  const masters = allRecurringMasters();
  const today = toDateStr(now);
  for (let offset = 0; offset <= 120; offset += 1) {
    const date = addDays(today, offset);
    const tasks = getTasksForDate(date, masters)
      .filter((task) => task.time && task.status === 'todo' && buildEventDate(date, task.time));
    tasks.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    for (const task of tasks) {
      const at = buildEventDate(date, task.time);
      if (offset === 0 && at.getTime() < now.getTime()) continue;
      return {
        key: `${date}|${task.id}`,
        id: task.id,
        date,
        time: task.time,
        title: task.text,
        reminder: task.reminder,
        task,
        at
      };
    }
  }
  return null;
}

function countdownBarTemplate() {
  const now = new Date();
  const event = upcomingEvent(now);
  const notifyBtn = notificationButtonTemplate();
  if (!event) {
    return `<section class="countdown-bar is-empty" data-countdown-bar aria-label="Yaklaşan etkinlik geri sayımı">
      <div class="countdown-main">
        <span class="countdown-icon" aria-hidden="true">${icon('clock')}</span>
        <div class="countdown-text"><p class="overline">Sıradaki Etkinlik</p><p class="countdown-title"><strong>Yaklaşan etkinlik yok</strong><span class="countdown-when">Saatli bir görev eklediğinde burada geri sayılır.</span></p></div>
      </div>
      <div class="countdown-side">${notifyBtn}</div>
    </section>`;
  }
  const ms = event.at.getTime() - now.getTime();
  const dateText = event.date === todayStr() ? 'Bugün' : formatShortDate(event.date);
  const reminderText = event.reminder !== null && event.reminder !== undefined ? ` · ${reminderLabel(event.reminder)}` : '';
  return `<section class="countdown-bar" data-countdown-bar data-event-date="${event.date}" data-event-time="${event.time}" aria-label="Yaklaşan etkinlik geri sayımı">
    <div class="countdown-main">
      <span class="countdown-icon" aria-hidden="true">${icon('clock')}</span>
      <div class="countdown-text">
        <p class="overline">Sıradaki Etkinlik</p>
        <p class="countdown-title"><strong>${escapeHtml(event.title)}</strong><span class="countdown-when">${escapeHtml(dateText)} · ${event.time}${reminderText}</span></p>
      </div>
    </div>
    <div class="countdown-side">
      <span class="countdown-value${ms >= 0 && ms < 600000 ? ' is-soon' : ''}" data-countdown data-date="${event.date}" data-time="${event.time}">${escapeHtml(formatCountdown(ms))}</span>
      ${notifyBtn}
    </div>
  </section>`;
}

function reminderAlertTemplate() {
  if (activeReminders.length === 0) return '';
  return activeReminders.map((item) => `<div class="reminder-alert" role="alert" data-reminder-key="${escapeHtml(item.key)}">
    <div class="reminder-alert-main">
      <span class="reminder-alert-icon" aria-hidden="true">${icon('bell')}</span>
      <div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(formatShortDate(item.date))} · ${escapeHtml(item.time)} · Hatırlatıcı zamanı</span></div>
    </div>
    <div class="reminder-alert-actions">
      <button class="btn btn-soft btn-sm" type="button" data-action="snooze-reminder" data-key="${escapeHtml(item.key)}" data-minutes="10">10 dk ertele</button>
      <button class="btn btn-soft btn-sm" type="button" data-action="snooze-reminder" data-key="${escapeHtml(item.key)}" data-minutes="60">1 saat ertele</button>
      <button class="btn btn-ink btn-sm" type="button" data-action="dismiss-reminder" data-key="${escapeHtml(item.key)}">Kapat</button>
    </div>
  </div>`).join('');
}

function refreshReminderSlot() {
  const slot = document.querySelector('[data-reminder-slot]');
  if (slot) slot.innerHTML = reminderAlertTemplate();
}

function birthdayBannerTemplate(date) {
  const list = birthdaysForDate(date);
  if (list.length === 0) return '';
  return `<section class="sheet-card birthday-banner" data-card="birthdays" aria-label="Doğum günleri">
    <div class="birthday-head">
      <span class="birthday-icon" aria-hidden="true">${icon('cake')}</span>
      <div class="birthday-body">
        <p class="overline">Doğum Günü</p>
        ${list.map((item) => `<p class="birthday-line"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.ageLabel)}</span></p>`).join('')}
        ${list.filter((item) => item.note).map((item) => `<p class="birthday-note">${escapeHtml(item.note)}</p>`).join('')}
      </div>
    </div>
  </section>`;
}

function weekBirthdayTemplate(date) {
  const list = birthdaysForDate(date);
  if (list.length === 0) return '';
  return `<div class="week-birthdays">${list.map((item) => `<span class="week-bday-tag" title="${escapeHtml(`${item.name} · ${item.ageLabel}`)}">${icon('cake')} <span>${escapeHtml(item.name)} ${item.age}</span></span>`).join('')}</div>`;
}

function taskMetaHtml(task) {
  const chips = [];
  const layer = taskLayer(task);
  chips.push(`<span class="meta-chip layer-tag layer-tag-${layer}"><i class="layer-dot layer-dot-${layer}" aria-hidden="true"></i>${escapeHtml(layerLabel(layer))}</span>`);
  if (task.priority === 'high') chips.push('<span class="meta-chip prio-chip prio-chip-high">Yüksek</span>');
  else if (task.priority === 'low') chips.push('<span class="meta-chip prio-chip prio-chip-low">Düşük</span>');

  for (const tag of task.tags) {
    chips.push(`<span class="meta-chip tag-chip">#${escapeHtml(tag)}</span>`);
  }
  if (task.status === 'postponed') {
    chips.push(`<span class="meta-chip status-chip">${task.migratedTo ? `Ertelendi → ${formatShortDate(task.migratedTo)}` : 'Ertelendi'}</span>`);
  }
  if (task.status === 'cancelled') {
    chips.push('<span class="meta-chip status-chip">İptal edildi</span>');
  }
  if (task.status === 'todo' && task.migratedFrom) {
    chips.push('<span class="meta-chip carry-chip">Aktarıldı</span>');
  }
  return chips.length > 0 ? `<div class="task-meta">${chips.join('')}</div>` : '';
}

function taskExtrasHtml(task, date) {
  const conf = parseConferenceInfo(task);
  const extras = [];
  const recurrenceText = task.recurrence
    ? recurrenceSummary(task.recurrence, task.recurrenceOriginDate || date)
    : '';
  if (task.location) {
    extras.push(`<span class="task-extra task-place">${icon('pin')} <span>${escapeHtml(task.location)}</span></span>`);
  }
  if (recurrenceText) {
    extras.push(`<span class="task-extra task-rec">${icon('repeat')} <span>${escapeHtml(recurrenceText)}</span></span>`);
  }
  if (task.reminder !== null && task.reminder !== undefined) {
    extras.push(`<span class="task-extra task-rem">${icon('bell')} <span>${escapeHtml(reminderLabel(task.reminder))}</span></span>`);
  }
  if (conf) {
    if (conf.url) {
      extras.push(`<a class="task-extra task-conf-link" href="${escapeHtml(conf.url)}" target="_blank" rel="noopener noreferrer">${icon('video')} <span>Katıl</span></a>`);
    }
    if (conf.telUri && conf.phone) {
      extras.push(`<a class="task-extra task-conf-call" href="${escapeHtml(conf.telUri)}" title="${escapeHtml(conf.telUri)}">${icon('phone')} <span>Ara${conf.pin ? ` · PIN ${escapeHtml(conf.pin)}` : ''}</span></a>`);
    }
    if (conf.copyValue) {
      extras.push(`<button class="task-extra task-conf-copy" type="button" data-action="copy-text" data-copy="${escapeHtml(conf.copyValue)}" data-copy-label="${escapeHtml(conf.copyLabel || 'Kopyala')}" title="${escapeHtml(conf.copyLabel || 'Kopyala')}">${icon('copy')} <span>${escapeHtml(conf.copyLabel || 'Kopyala')}</span></button>`);
    }
  }
  extras.push(`<button class="task-extra task-share-btn" type="button" data-action="share-task" data-date="${date}" data-task-id="${escapeHtml(task.id)}" title="Etkinliği paylaş" aria-label="${escapeHtml(task.text)} görevini paylaş">${icon('share')} <span>Paylaş</span></button>`);
  return `<div class="task-extras">${extras.join('')}</div>`;
}

/* ── Günlük sayfa: görev kartı ─────────────────────────────── */

function taskCardTemplate(task, date) {
  const status = STATUSES[task.status] || STATUSES.todo;
  const nextDate = addDays(date, 1);
  const taskId = escapeHtml(task.id);
  const safeText = escapeHtml(task.text);
  const markLabel = task.status === 'todo'
    ? 'Tamamlandı olarak işaretle'
    : task.status === 'done' ? 'Görevi yeniden aç' : 'Görevi geri al ve yeniden aç';
  const markTitle = task.status === 'todo' ? 'Tamamla (×)' : 'Geri al';

  return `<article class="task-card state-${task.status} prio-${task.priority} layer-${taskLayer(task)}${task.virtual ? ' is-recurring-instance' : ''}" data-task-id="${taskId}" data-date="${date}">
    <button class="bujo-mark" type="button" data-action="toggle-task" data-date="${date}" data-task-id="${taskId}" aria-label="${safeText} — ${markLabel}" title="${markTitle}">${status.mark}</button>
    <div class="task-main">
      <button class="task-text" type="button" data-action="edit-task" data-date="${date}" data-task-id="${taskId}" title="Düzenlemek için tıkla">${safeText}</button>
      ${taskMetaHtml(task)}
      ${taskExtrasHtml(task, date)}
    </div>
    <div class="task-quick">
      ${task.status === 'todo' ? `<button class="task-icon-btn task-carry" type="button" data-action="carry-task" data-date="${date}" data-task-id="${taskId}" data-to="${nextDate}" title="Yarına aktar (${formatShortDate(nextDate)})" aria-label="${safeText} görevini ${formatShortDate(nextDate)} tarihine aktar">${icon('arrow-right')}</button>
      <button class="task-icon-btn task-cancel" type="button" data-action="cancel-task" data-date="${date}" data-task-id="${taskId}" title="İptal et (–)" aria-label="${safeText} görevini iptal et">–</button>` : ''}
      ${task.status === 'postponed' || task.status === 'cancelled' ? `<button class="task-icon-btn task-restore" type="button" data-action="restore-task" data-date="${date}" data-task-id="${taskId}" title="Geri al" aria-label="${safeText} görevini geri al">${icon('undo')}</button>` : ''}
      <button class="task-icon-btn task-edit" type="button" data-action="edit-task" data-date="${date}" data-task-id="${taskId}" title="Düzenle" aria-label="${safeText} görevini düzenle">${icon('edit')}</button>
    </div>
  </article>`;
}

/* ── Günlük sayfa: yan kartlar ─────────────────────────────── */

function top3CardTemplate(day) {
  const doneCount = day.top3.filter((goal) => goal.done && goal.text.trim() !== '').length;
  const items = day.top3.map((goal, index) => `
    <li class="top3-item${goal.done ? ' is-done' : ''}">
      <button class="goal-check" type="button" role="checkbox" aria-checked="${goal.done}" data-action="toggle-goal" data-index="${index}" aria-label="${index + 1}. hedefi ${goal.done ? 'yeniden aç' : 'tamamlandı olarak işaretle'}" title="${goal.done ? 'Geri al' : 'Tamamlandı olarak işaretle'}">${goal.done ? icon('check') : ''}</button>
      <span class="goal-num" aria-hidden="true">${pad2(index + 1)}</span>
      <input class="goal-input" type="text" value="${escapeHtml(goal.text)}" data-goal-input data-index="${index}" placeholder="${TOP3_PLACEHOLDERS[index]}" maxlength="160" aria-label="${index + 1}. hedef" autocomplete="off">
    </li>`).join('');

  return `<section class="sheet-card top3-card" data-card="top3">
    <div class="card-head">
      <div><p class="overline">Odak</p><h3>Günün Top 3’ü</h3></div>
      <span class="progress-pill" aria-label="${doneCount} hedef tamamlandı">${doneCount}<span>/3</span></span>
    </div>
    <ol class="top3-list">${items}</ol>
    <p class="card-footnote">${icon('sparkles')} Günün en önemli üç işine odaklan.</p>
  </section>`;
}

function moodCardTemplate(day) {
  const selected = moodFor(day.mood);
  const moods = MOODS.map((mood) => `
    <button class="mood-btn${day.mood === mood.value ? ' is-active' : ''}" type="button" data-action="set-mood" data-value="${mood.value}" aria-pressed="${day.mood === mood.value}" aria-label="Ruh hali: ${mood.label}" title="${mood.label}">
      <span class="mood-emoji" aria-hidden="true">${mood.emoji}</span>
      <span class="mood-name">${mood.label}</span>
    </button>`).join('');
  const pips = [1, 2, 3, 4, 5].map((level) => `
    <button class="energy-pip${day.energy != null && level <= day.energy ? ' is-on' : ''}" type="button" data-action="set-energy" data-value="${level}" aria-pressed="${day.energy === level}" aria-label="Enerji seviyesi ${level}, 5 üzerinden" title="${level}/5"><span></span></button>`).join('');

  return `<section class="sheet-card mood-card" data-card="mood">
    <div class="card-head">
      <div><p class="overline">İyi Oluş</p><h3>Ruh Hali & Enerji</h3></div>
      ${selected ? `<span class="mood-current"><span aria-hidden="true">${selected.emoji}</span> ${selected.label}</span>` : ''}
    </div>
    <div class="mood-row" role="group" aria-label="Ruh hali seç">${moods}</div>
    <div class="energy-row">
      <div class="energy-head"><span class="energy-title">Enerji</span><span class="energy-value">${day.energy != null ? `${day.energy}/5` : 'Seçilmedi'}</span></div>
      <div class="energy-pips" role="group" aria-label="Enerji seviyesi seç">${pips}</div>
    </div>
  </section>`;
}

function summaryCardTemplate(day) {
  const stats = getDayStats(day, day.date);
  return `<section class="sheet-card summary-card" data-card="summary">
    <div class="card-head"><div><p class="overline">Günlük Özet</p><h3>Günün Bilançosu</h3></div></div>
    <div class="summary-top">
      <div class="progress-ring" style="--pct:${stats.pct}" role="img" aria-label="Görev tamamlama oranı yüzde ${stats.pct}"><span>${stats.pct}<small>%</small></span></div>
      <div class="summary-counts">
        <div class="summary-count"><strong>${stats.done}</strong><span>Tamamlanan</span></div>
        <div class="summary-count"><strong>${stats.todo}</strong><span>Bekleyen</span></div>
        <div class="summary-count"><strong>${stats.postponed}</strong><span>Ertelenen</span></div>
        <div class="summary-count"><strong>${stats.cancelled}</strong><span>İptal</span></div>
      </div>
    </div>
    <p class="summary-text">${escapeHtml(summarySentence(day))}</p>
    <label class="sr-only" for="day-summary-input">Günün kısa özeti</label>
    <input class="summary-input" id="day-summary-input" type="text" maxlength="400" placeholder="Günü tek cümleyle özetle…" value="${escapeHtml(day.summary)}" data-summary-input autocomplete="off">
  </section>`;
}

function notesCardTemplate(day) {
  return `<section class="sheet-card notes-card" data-card="notes">
    <div class="card-head">
      <div><p class="overline">Serbest Alan</p><h3>Günün Notları</h3></div>
      <span class="soft-chip notes-chip">${icon('edit')} Otomatik kayıt</span>
    </div>
    <label class="sr-only" for="day-notes-input">Günlük notlar</label>
    <textarea class="notes-area" id="day-notes-input" data-notes-input placeholder="Aklından geçenler, fikirler, küçük hatırlatmalar…" spellcheck="true">${escapeHtml(day.notes)}</textarea>
    <p class="card-footnote">Yazdıkların bu cihazda otomatik olarak saklanır.</p>
  </section>`;
}

/* ── Günlük sayfa: saatlik plan ────────────────────────────── */

function unscheduledTemplate(day, date) {
  const tasks = sortTasks(getVisibleTasksForDate(date).filter((task) => !task.time));
  return `<div class="unscheduled${tasks.length === 0 ? ' is-empty' : ''}">
    <div class="unscheduled-head">
      <div class="unscheduled-title"><span class="unsched-mark" aria-hidden="true">•</span><span>Saatsiz görevler</span><span class="count-badge">${tasks.length}</span></div>
      <button class="mini-link" type="button" data-action="add-at" data-date="${date}" data-time="">${icon('plus')} Ekle</button>
    </div>
    ${tasks.length > 0
      ? `<div class="unscheduled-list">${tasks.map((task) => taskCardTemplate(task, date)).join('')}</div>`
      : '<p class="empty-hint">Saati olmayan görevler burada toplanır. Saatlik bir bloğa eklemek için ilgili satırdaki “+ Ekle”yi kullan.</p>'}
  </div>`;
}

function timelineTemplate(day, date, isToday) {
  const now = new Date();
  const currentHour = now.getHours();
  const dayTasks = getVisibleTasksForDate(date);
  const rows = HOURS.map((hour) => {
    const time = `${pad2(hour)}:00`;
    const tasks = sortTasks(dayTasks.filter((task) => task.time && Number(task.time.slice(0, 2)) === hour));
    const isNow = isToday && currentHour === hour;
    return `<div class="time-row${tasks.length > 0 ? ' has-tasks' : ''}${isNow ? ' is-now' : ''}" data-hour="${time}">
      <div class="time-label" aria-hidden="true">${time}</div>
      <div class="time-rail" aria-hidden="true"><span class="time-dot"></span></div>
      <div class="time-slot">
        ${tasks.map((task) => taskCardTemplate(task, date)).join('')}
        <button class="slot-add" type="button" data-action="add-at" data-date="${date}" data-time="${time}" title="${time} için görev ekle" aria-label="${time} için görev ekle">${icon('plus')}<span class="slot-add-label">Ekle</span></button>
      </div>
    </div>`;
  }).join('');

  return `<div class="timeline" role="list" aria-label="06:00 – 23:00 saatlik plan">${rows}</div>`;
}

/* ── Günlük sayfa şablonu ──────────────────────────────────── */

function dayTemplate() {
  const date = selectedDate;
  const today = todayStr();
  const isToday = date === today;
  const day = getDay(date);
  const now = new Date();

  return `<div class="view-inner day-view">
    ${layerBarTemplate()}
    <div class="view-toolbar day-toolbar">
      <div class="date-nav">
        <button class="icon-btn nav-arrow" type="button" data-action="prev-day" aria-label="Önceki gün" title="Önceki gün">${icon('chevron-left')}</button>
        <div class="date-heading">
          <p class="overline">Günlük Sayfa</p>
          <h2 class="date-title">${formatFullDate(date)}</h2>
          <p class="date-sub">${weekdayLong(date)}${isToday ? ' · Bugün' : ''}</p>
        </div>
        <button class="icon-btn nav-arrow" type="button" data-action="next-day" aria-label="Sonraki gün" title="Sonraki gün">${icon('chevron-right')}</button>
        <button class="btn btn-soft btn-today" type="button" data-action="go-today">Bugün</button>
      </div>
      <div class="toolbar-actions">
        ${dateJumpTemplate(date)}
        <button class="btn btn-primary" type="button" data-action="new-task" data-date="${date}">${icon('plus')} <span>Görev Ekle</span></button>
      </div>
    </div>

    <div class="alm-slot" data-wx-strip>${almanacWeatherStripTemplate(date)}</div>

    <div class="day-live-row">
      ${countdownBarTemplate()}
      <div class="reminder-slot" data-reminder-slot>${reminderAlertTemplate()}</div>
    </div>

    ${birthdayBannerTemplate(date)}

    <form class="quick-add" id="day-quick-form" data-date="${date}" autocomplete="off">
      <span class="quick-mark" aria-hidden="true">•</span>
      <label class="sr-only" for="day-quick-input">Hızlı görev ekle</label>
      <input class="quick-input" id="day-quick-input" data-focus-id="day-quick-input" name="text" type="text" maxlength="400" placeholder="Hızlı görev ekle…  ör. 09:30 Diş hekimi #sağlık !yüksek" autocomplete="off" enterkeyhint="done">
      <button class="btn btn-ink quick-submit" type="submit">${icon('plus')}<span>Ekle</span></button>
    </form>
    <p class="quick-hint">İpucu: Başa saat (<b>09:30</b>), sona etiket (<b>#sağlık</b>) ve öncelik (<b>!yüksek</b>, <b>!orta</b>, <b>!düşük</b>) yazabilirsin.</p>

    <div class="day-grid">
      <section class="sheet-card timeline-card" aria-label="Saatlik plan">
        <header class="section-head">
          <div><p class="overline">Günün Akışı</p><h3>Saatlik Plan</h3></div>
          <div class="section-head-meta">
            <span class="soft-chip">${icon('clock')} 06:00 – 23:00</span>
            ${isToday ? `<span class="now-chip">Şu an ${formatTime(now)}</span>` : ''}
          </div>
        </header>
        <div class="wx-hourly-slot" data-wx-hourly>${dayHourlyStripTemplate(date)}</div>
        ${unscheduledTemplate(day, date)}
        ${timelineTemplate(day, date, isToday)}
      </section>

      <aside class="day-side" aria-label="Günün hedefleri, ruh hali, özeti ve notları">
        ${top3CardTemplate(day)}
        ${moodCardTemplate(day)}
        ${summaryCardTemplate(day)}
        ${notesCardTemplate(day)}
      </aside>
    </div>
  </div>`;
}

/* ── Haftalık bakış ────────────────────────────────────────── */

function weekTaskTemplate(task, date) {
  const status = STATUSES[task.status] || STATUSES.todo;
  const taskId = escapeHtml(task.id);
  const safeText = escapeHtml(task.text);
  const nextDate = addDays(date, 1);
  const tagTitle = task.tags.length > 0 ? ` • #${task.tags.join(' #')}` : '';
  const fullTitle = `${task.text}${tagTitle} — düzenlemek için tıkla`;

  return `<div class="week-task state-${task.status} prio-${task.priority} layer-${taskLayer(task)}${task.virtual ? ' is-recurring-instance' : ''}" data-action="edit-task" data-date="${date}" data-task-id="${taskId}" data-week-task${task.status === 'todo' ? ' draggable="true"' : ''} tabindex="0" role="button" title="${escapeHtml(fullTitle)}" aria-label="${safeText}, ${status.label}">
    <span class="week-bullet" aria-hidden="true">${status.mark}</span>
    <span class="week-task-text">${task.time ? `<span class="week-task-time">${task.time}</span> ` : ''}${safeText}</span>
    ${task.status === 'todo' ? `<button class="week-carry-btn" type="button" data-action="carry-task" data-date="${date}" data-task-id="${taskId}" data-to="${nextDate}" title="Ertesi güne aktar (${formatShortDate(nextDate)})" aria-label="${safeText} görevini ${formatShortDate(nextDate)} tarihine aktar">${icon('arrow-right')}</button>` : ''}
  </div>`;
}

function weekCardTemplate(date, today, masters = null) {
  const day = getDay(date);
  const isToday = date === today;
  const isSelected = date === selectedDate;
  const stats = getDayStats(day, date);
  const mood = moodFor(day.mood);
  const tasks = sortTasks(getVisibleTasksForDate(date, masters));
  const goals = day.top3.filter((goal) => goal.text.trim() !== '');
  const pending = tasks.filter((task) => task.status === 'todo').length;
  const hasNotes = day.notes.trim() !== '';
  const parsed = parseDateStr(date);
  const weekday = WEEKDAYS_SHORT[(parsed.getDay() + 6) % 7];
  const almanacEntries = isLayerVisible('holiday') ? getAlmanacForDate(date) : [];

  const goalMarkup = goals.length > 0
    ? `<ul class="week-goal-list">${goals.map((goal) => `
        <li class="week-goal${goal.done ? ' is-done' : ''}"><span class="week-goal-mark" aria-hidden="true">${goal.done ? '×' : '•'}</span><span class="week-goal-text" title="${escapeHtml(goal.text)}">${escapeHtml(goal.text)}</span></li>`).join('')}</ul>`
    : '<p class="week-empty">Hedef belirlenmedi</p>';

  const taskMarkup = tasks.length > 0
    ? `<div class="week-task-list">${tasks.map((task) => weekTaskTemplate(task, date)).join('')}</div>`
    : '<p class="week-empty">Henüz görev yok.</p>';

  return `<article class="week-card${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}" role="listitem" data-date="${date}" data-drop-date="${date}" aria-label="${formatLongWithDay(date)}">
    <header class="week-card-head">
      <div class="week-card-head-top">
        <div class="week-card-date">
          <span class="week-dayname">${weekday}</span>
          <button class="week-daynum" type="button" data-action="open-day" data-date="${date}" title="Gün sayfasını aç" aria-label="${formatLongWithDay(date)} gününü aç">${parsed.getDate()}</button>
          <span class="week-monthname">${MONTHS_SHORT[parsed.getMonth()]}</span>
        </div>
        <div class="week-card-flags">
          ${isToday ? '<span class="today-badge">Bugün</span>' : ''}
          ${mood ? `<span class="week-mood" title="Ruh hali: ${mood.label}" aria-label="Ruh hali: ${mood.label}"><span aria-hidden="true">${mood.emoji}</span></span>` : ''}
        </div>
      </div>
      <div class="week-wx" data-wx-week="${date}">${weekWeatherTemplate(date)}</div>
      ${almanacEntries.length > 0 ? `<div class="week-almanac">${almanacEntries.map(weekAlmanacTagTemplate).join('')}</div>` : ''}
      ${weekBirthdayTemplate(date)}
    </header>

    <div class="week-progress-row">
      <span class="week-stat">${stats.total > 0 ? `${stats.done}/${stats.total} görev` : 'Görev yok'}</span>
      ${stats.total > 0 ? `<span class="week-bar" aria-hidden="true"><span style="width:${stats.pct}%"></span></span>` : ''}
      ${day.energy != null ? `<span class="week-energy" title="Enerji: ${day.energy}/5">Enerji ${day.energy}/5</span>` : ''}
    </div>

    <div class="week-section week-goals">
      <p class="week-section-title">Top 3</p>
      ${goalMarkup}
    </div>

    <div class="week-section week-tasks">
      <p class="week-section-title">Görevler ${tasks.length > 0 ? `<span>${tasks.length}</span>` : ''}</p>
      ${taskMarkup}
    </div>

    ${hasNotes ? `<button class="week-note-flag" type="button" data-action="open-day" data-date="${date}" title="Gün notunu aç">${icon('edit')} Not var</button>` : ''}

    <footer class="week-card-foot">
      <form class="week-quick-form" data-week-add data-date="${date}" autocomplete="off">
        <label class="sr-only" for="week-add-${date}">${formatLongWithDay(date)} için hızlı görev ekle</label>
        <input id="week-add-${date}" data-focus-id="week-add-${date}" name="text" type="text" maxlength="400" placeholder="+ Görev ekle…" autocomplete="off" enterkeyhint="done">
      </form>
      ${pending > 0 ? `<button class="week-carry-all" type="button" data-action="carry-all" data-date="${date}" title="Açık görevleri ertesi güne aktar">${icon('arrow-right')} Tümünü aktar (${pending})</button>` : ''}
    </footer>
  </article>`;
}

function weekTemplate() {
  const span = weekSpan();
  const viewStart = span < 7 ? selectedDate : startOfWeek(selectedDate);
  const today = todayStr();
  const masters = allRecurringMasters();
  const days = Array.from({ length: span }, (_, index) => addDays(viewStart, index));
  let done = 0;
  let total = 0;
  for (const date of days) {
    const stats = getDayStats(getDay(date), date);
    done += stats.done;
    total += stats.total;
  }

  const cards = days.map((date) => weekCardTemplate(date, today, masters)).join('');
  const spanButtons = WEEK_SPANS.map((value) => `<button class="seg-btn${value === span ? ' is-active' : ''}" type="button" data-action="set-week-span" data-span="${value}" aria-pressed="${value === span}">${value} Gün</button>`).join('');
  const cols = span === 14 ? 7 : span;

  return `<div class="view-inner week-view">
    ${layerBarTemplate()}
    <div class="view-toolbar week-toolbar">
      <div class="date-nav">
        <button class="icon-btn nav-arrow" type="button" data-action="prev-week" aria-label="Önceki ${span} gün" title="Önceki ${span} gün">${icon('chevron-left')}</button>
        <div class="date-heading">
          <p class="overline">Haftalık Bakış</p>
          <h2 class="date-title">${formatDateRange(viewStart, span)}</h2>
          <p class="date-sub">${span === 7 ? 'Pazartesi – Pazar' : `${span} günlük görünüm`} · ${span} gün tek bakışta</p>
        </div>
        <button class="icon-btn nav-arrow" type="button" data-action="next-week" aria-label="Sonraki ${span} gün" title="Sonraki ${span} gün">${icon('chevron-right')}</button>
        <button class="btn btn-soft btn-today" type="button" data-action="go-this-week">Bu Hafta</button>
      </div>
      <div class="toolbar-actions">
        ${dateJumpTemplate(selectedDate)}
        <button class="btn btn-primary" type="button" data-action="new-task" data-date="${selectedDate}">${icon('plus')} <span>Görev Ekle</span></button>
      </div>
    </div>

    <div class="view-options-row">
      <div class="segmented week-span-control" role="group" aria-label="Görüntülenecek gün sayısı">${spanButtons}</div>
      <span class="view-options-hint">${icon('columns')} ${span} gün yatayda</span>
    </div>

    <div class="week-topline">
      <p class="week-hint">${icon('sparkles')} Bir görevi başka bir güne sürükleyebilir veya okla ertesi güne aktarabilirsin.</p>
      <span class="soft-chip week-progress">${icon('check')} Bu dönemde ${done}/${total} görev tamamlandı</span>
    </div>

    <div class="week-board${span === 14 ? ' is-span-14' : ''}" style="--week-cols:${cols}" role="list" aria-label="Seçili dönemin günleri">${cards}</div>
  </div>`;
}

/* ── Aylık takvim ve hedefler ──────────────────────────────── */

function getMonthStats(monthKey) {
  let done = 0;
  let todo = 0;
  let postponed = 0;
  let cancelled = 0;
  let activeDays = 0;
  for (const [date, day] of Object.entries(state.days)) {
    if (!date.startsWith(monthKey)) continue;
    const stats = getDayStats(day, date);
    done += stats.done;
    todo += stats.todo;
    postponed += stats.postponed;
    cancelled += stats.cancelled;
    if (dayHasContent(day) || stats.total > 0 || hasBirthdayOn(date)) activeDays += 1;
  }
  const total = done + todo + postponed;
  const goals = state.monthGoals[monthKey] || [];
  const goalsDone = goals.filter((goal) => goal.done).length;
  return {
    done, todo, postponed, cancelled, total, activeDays,
    goalsTotal: goals.length,
    goalsDone,
    pct: total > 0 ? Math.round((done / total) * 100) : 0
  };
}

function calendarCellTemplate(date, isOutside, today, masters = null) {
  const day = getDay(date);
  const stats = getDayStats(day, date);
  const mood = moodFor(day.mood);
  const goals = day.top3.filter((goal) => goal.text.trim() !== '');
  const hasNotes = day.notes.trim() !== '';
  const birthdays = birthdaysForDate(date);
  const hasContent = dayHasContent(day) || stats.total > 0 || birthdays.length > 0;
  const isToday = date === today;
  const isSelected = date === selectedDate;
  const parsed = parseDateStr(date);
  const almanacEntries = isLayerVisible('holiday') ? getAlmanacForDate(date) : [];
  const hasFI = almanacEntries.some((entry) => entry.country === 'FI');
  const hasTR = almanacEntries.some((entry) => entry.country === 'TR');
  const mode = calendarMode();
  const tasks = getVisibleTasksForDate(date, masters);

  const markers = [];
  if (hasFI) markers.push('<span class="marker marker-alm-fi" title="Finlandiya özel günü"></span>');
  if (hasTR) markers.push('<span class="marker marker-alm-tr" title="Türkiye özel günü"></span>');
  if (stats.done > 0) markers.push(`<span class="marker marker-done" title="${stats.done} tamamlanan görev"></span>`);
  if (stats.todo > 0) markers.push(`<span class="marker marker-todo" title="${stats.todo} açık görev"></span>`);
  if (stats.postponed > 0) markers.push(`<span class="marker marker-postponed" title="${stats.postponed} ertelenen görev"></span>`);
  if (stats.cancelled > 0) markers.push(`<span class="marker marker-cancelled" title="${stats.cancelled} iptal edilen görev"></span>`);
  if (hasNotes) markers.push('<span class="marker marker-note" title="Gün notu var"></span>');
  if (birthdays.length > 0) markers.push(`<span class="marker marker-bday" title="${escapeHtml(birthdays.map((item) => `${item.name}: ${item.ageLabel}`).join(', '))}"></span>`);

  const ariaParts = [formatLongWithDay(date)];
  if (almanacEntries.length > 0) {
    ariaParts.push(almanacEntries.map((entry) => {
      const countryLabel = ALMANAC_COUNTRY_META[entry.country] ? ALMANAC_COUNTRY_META[entry.country].label : entry.country;
      return `${countryLabel}: ${entry.title}`;
    }).join(', '));
  }
  if (stats.total > 0) ariaParts.push(`${stats.total} görevden ${stats.done} tanesi tamamlandı`);
  if (birthdays.length > 0) ariaParts.push(birthdays.map((item) => `${item.name} doğum günü, ${item.ageLabel}`).join(', '));
  if (mood) ariaParts.push(`Ruh hali: ${mood.label}`);
  if (goals.length > 0) ariaParts.push(`${goals.length} Top 3 hedefi`);
  if (hasNotes) ariaParts.push('Not var');

  const firstGoal = goals[0];
  const extraGoalBadge = goals.length > 0 && stats.total === 0 && !hasNotes
    ? `<span class="cal-goal-count">◎ ${goals.length}</span>`
    : '';

  const barHeight = (task) => {
    const base = task.priority === 'high' ? 86 : task.priority === 'low' ? 42 : 64;
    return Math.min(100, base + (task.time ? 14 : 0));
  };
  const barContent = mode === 'bar'
    ? `<span class="cal-bars" aria-hidden="true">${tasks.slice(0, 9).map((task) => `<span class="cal-bar cal-bar-${task.status} layer-${taskLayer(task)}" style="height:${barHeight(task)}%" title="${escapeHtml(task.text)}"></span>`).join('') || '<span class="cal-bars-empty"></span>'}</span>
       ${stats.total > 0 ? `<span class="cal-count">${stats.total}</span>` : ''}`
    : `${firstGoal ? `<span class="cal-goal">${firstGoal.done ? '×' : '•'} ${escapeHtml(firstGoal.text)}</span>` : ''}
       ${stats.total > 0 ? `<span class="cal-count">${stats.done}/${stats.total} görev</span>` : ''}`;

  return `<button class="cal-cell${isOutside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${hasContent ? ' has-content' : ''}" type="button" data-action="peek-day" data-date="${date}" aria-haspopup="dialog" aria-label="${escapeHtml(ariaParts.join('. '))}" aria-pressed="${isSelected}">
    <span class="cal-top">
      <span class="cal-num">${parsed.getDate()}</span>
      <span class="cal-top-icons">
        ${birthdays.length > 0 ? `<span class="cal-bday" title="${escapeHtml(birthdays.map((item) => `${item.name} · ${item.ageLabel}`).join(', '))}" aria-hidden="true">${icon('cake','cal-bday-ico')}</span>` : ''}
        ${mood ? `<span class="cal-mood" title="Ruh hali: ${mood.label}" aria-hidden="true">${mood.emoji}</span>` : ''}
      </span>
    </span>
    <span class="cal-wx" data-wx-cal="${date}" title="${escapeHtml(calendarWeatherTitle(date))}">${calendarWeatherTemplate(date)}</span>
    <span class="cal-content mode-${mode}">${barContent}</span>
    <span class="cal-markers" aria-hidden="true">${markers.join('')}${extraGoalBadge}</span>
  </button>`;
}

function selectedDayCardTemplate(date, today) {
  const day = getDay(date);
  const stats = getDayStats(day, date);
  const mood = moodFor(day.mood);
  const goals = day.top3.filter((goal) => goal.text.trim() !== '');
  const tasks = sortTasks(getVisibleTasksForDate(date));
  const birthdays = birthdaysForDate(date);

  return `<section class="sheet-card selected-day-card" data-card="selected-day">
    <div class="card-head">
      <div>
        <p class="overline">Seçili Gün</p>
        <h3>${formatFullDate(date)}</h3>
        <p class="selected-weekday">${weekdayLong(date)}${date === today ? ' · Bugün' : ''}</p>
      </div>
      ${stats.total > 0 ? `<span class="progress-pill" aria-label="${stats.done} / ${stats.total} görev tamamlandı">${stats.done}<span>/${stats.total}</span></span>` : ''}
    </div>
    <div class="mini-stat-row">
      <div class="mini-stat"><strong>${stats.total > 0 ? `${stats.done}/${stats.total}` : '—'}</strong><span>Görev</span></div>
      <div class="mini-stat"><strong>${mood ? `<span aria-hidden="true">${mood.emoji}</span> ${mood.label}` : '—'}</strong><span>Ruh hali</span></div>
      <div class="mini-stat"><strong>${day.energy != null ? `${day.energy}/5` : '—'}</strong><span>Enerji</span></div>
    </div>
    ${birthdays.length > 0 ? `<div class="selected-bdays">${birthdays.map((item) => `<span class="selected-bday">${icon('cake')} <b>${escapeHtml(item.name)}</b> · ${escapeHtml(item.ageLabel)}</span>`).join('')}</div>` : ''}
    ${goals.length > 0
      ? `<ul class="selected-goal-list">${goals.map((goal) => `<li class="${goal.done ? 'is-done' : ''}"><span class="mini-mark" aria-hidden="true">${goal.done ? '×' : '•'}</span><span>${escapeHtml(goal.text)}</span></li>`).join('')}</ul>`
      : '<p class="empty-hint">Bu gün için henüz Top 3 hedefi yok.</p>'}
    ${tasks.length > 0
      ? `<ul class="selected-task-list">${tasks.slice(0, 5).map((task) => `<li class="selected-task state-${task.status}"><span class="mini-mark" aria-hidden="true">${STATUSES[task.status].mark}</span><span class="selected-task-text">${task.time ? `<em>${task.time}</em> ` : ''}${escapeHtml(task.text)}</span></li>`).join('')}${tasks.length > 5 ? `<li class="selected-more">+ ${tasks.length - 5} görev daha</li>` : ''}</ul>`
      : ''}
    <button class="btn btn-primary btn-block" type="button" data-action="open-day" data-date="${date}">Gün Sayfasını Aç ${icon('arrow-right')}</button>
  </section>`;
}

function monthlyGoalsCardTemplate(monthKey, goals) {
  const total = goals.length;
  const done = goals.filter((goal) => goal.done).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return `<section class="sheet-card monthly-goals-card" data-card="month-goals">
    <div class="card-head">
      <div><p class="overline">Bu Ayın Odağı</p><h3>Aylık Hedefler</h3></div>
      <span class="progress-pill" aria-label="${done} / ${total} hedef tamamlandı">${done}<span>/${total}</span></span>
    </div>
    <div class="goal-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Aylık hedef ilerlemesi"><span style="width:${pct}%"></span></div>
    ${total > 0
      ? `<ul class="month-goal-list">${goals.map((goal) => `
          <li class="month-goal${goal.done ? ' is-done' : ''}">
            <button class="goal-check" type="button" role="checkbox" aria-checked="${goal.done}" data-action="toggle-month-goal" data-month="${monthKey}" data-id="${escapeHtml(goal.id)}" aria-label="${escapeHtml(goal.text)} hedefini ${goal.done ? 'yeniden aç' : 'tamamlandı olarak işaretle'}" title="${goal.done ? 'Geri al' : 'Tamamlandı olarak işaretle'}">${goal.done ? icon('check') : ''}</button>
            <span class="month-goal-text">${escapeHtml(goal.text)}</span>
            <button class="goal-del" type="button" data-action="delete-month-goal" data-month="${monthKey}" data-id="${escapeHtml(goal.id)}" title="Hedefi sil" aria-label="${escapeHtml(goal.text)} hedefini sil">${icon('x')}</button>
          </li>`).join('')}</ul>`
      : '<p class="empty-hint">Bu ay için 2–3 odak hedefi belirle. Ay boyunca neye odaklanmak istiyorsun?</p>'}
    <form class="month-goal-form" id="month-goal-form" data-month="${monthKey}" autocomplete="off">
      <label class="sr-only" for="month-goal-input">Yeni aylık odak hedefi</label>
      <input id="month-goal-input" data-focus-id="month-goal-input" name="text" type="text" maxlength="160" placeholder="Yeni odak hedefi ekle…" autocomplete="off" enterkeyhint="done">
      <button class="btn btn-ink btn-sm" type="submit">${icon('plus')} Ekle</button>
    </form>
    <p class="card-footnote">${total > 0 ? `${done} hedef tamamlandı, ${total - done} hedef seni bekliyor.` : 'Hedefler yalnızca bu ay için geçerlidir.'}</p>
  </section>`;
}

function monthTemplate() {
  const today = todayStr();
  const anchor = parseDateStr(selectedDate);
  const year = anchor.getFullYear();
  const monthIndex = anchor.getMonth();
  const monthKey = `${year}-${pad2(monthIndex + 1)}`;
  const monthLabel = `${MONTHS[monthIndex]} ${year}`;

  const firstDay = new Date(year, monthIndex, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const masters = allRecurringMasters();
  const cells = Array.from({ length: 42 }, (_, index) => {
    const cellDate = new Date(year, monthIndex, 1 - offset + index);
    const cellStr = toDateStr(cellDate);
    return calendarCellTemplate(cellStr, cellStr.slice(0, 7) !== monthKey, today, masters);
  }).join('');

  const stats = getMonthStats(monthKey);
  const goals = state.monthGoals[monthKey] || [];
  const mode = calendarMode();

  return `<div class="view-inner month-view">
    ${layerBarTemplate()}
    <div class="view-toolbar month-toolbar">
      <div class="date-nav">
        <button class="icon-btn nav-arrow" type="button" data-action="prev-month" aria-label="Önceki ay" title="Önceki ay">${icon('chevron-left')}</button>
        <div class="date-heading">
          <p class="overline">Aylık Takvim</p>
          <h2 class="date-title">${monthLabel}</h2>
          <p class="date-sub">${stats.activeDays} aktif gün · ${stats.total} planlanan görev</p>
        </div>
        <button class="icon-btn nav-arrow" type="button" data-action="next-month" aria-label="Sonraki ay" title="Sonraki ay">${icon('chevron-right')}</button>
        <button class="btn btn-soft btn-today" type="button" data-action="go-this-month">Bu Ay</button>
      </div>
      <div class="toolbar-actions">
        ${dateJumpTemplate(selectedDate)}
        <button class="btn btn-primary" type="button" data-action="new-task" data-date="${selectedDate}">${icon('plus')} <span>Görev Ekle</span></button>
      </div>
    </div>

    <div class="view-options-row">
      <div class="segmented calendar-mode-toggle" role="group" aria-label="Aylık görünüm modu">
        <button class="seg-btn${mode === 'text' ? ' is-active' : ''}" type="button" data-action="set-calendar-mode" data-mode="text" aria-pressed="${mode === 'text'}">${icon('book')} Metin</button>
        <button class="seg-btn${mode === 'bar' ? ' is-active' : ''}" type="button" data-action="set-calendar-mode" data-mode="bar" aria-pressed="${mode === 'bar'}">${icon('bar-chart')} Çubuk</button>
      </div>
      <span class="view-options-hint">${icon('calendar')} Tek dokunuş: hızlı önizleme · çift dokunuş: günü aç</span>
    </div>

    <div class="stat-strip" aria-label="Ay özeti">
      <div class="stat-card"><span class="stat-icon">${icon('clock')}</span><div><span class="stat-label">Planlanan görev</span><strong class="stat-value">${stats.total}</strong></div></div>
      <div class="stat-card"><span class="stat-icon stat-icon-done">${icon('check')}</span><div><span class="stat-label">Tamamlanan</span><strong class="stat-value">${stats.done}</strong></div></div>
      <div class="stat-card"><span class="stat-icon stat-icon-focus">${icon('sparkles')}</span><div><span class="stat-label">Odak hedefleri</span><strong class="stat-value">${stats.goalsDone}<small>/${stats.goalsTotal}</small></strong></div></div>
      <div class="stat-card"><span class="stat-icon stat-icon-days">${icon('calendar')}</span><div><span class="stat-label">Aktif gün</span><strong class="stat-value">${stats.activeDays}</strong></div></div>
    </div>

    <div class="month-grid-layout">
      <section class="sheet-card calendar-card" aria-label="${monthLabel} takvimi">
        <div class="calendar-head">
          <div><p class="overline">Ay Takvimi</p><h3>${monthLabel}</h3></div>
          <span class="soft-chip calendar-today-chip">${icon('calendar')} Bugün: ${formatShortDate(today)}</span>
        </div>
        <div class="calendar-weekdays" aria-hidden="true">${WEEKDAYS_SHORT.map((dayName) => `<span>${dayName}</span>`).join('')}</div>
        <div class="calendar-grid mode-${mode}" role="group" aria-label="${monthLabel} günleri">${cells}</div>
        <div class="calendar-legend" aria-label="Takvim işaretleri">
          <span><i class="marker marker-done"></i> Tamamlanan</span>
          <span><i class="marker marker-todo"></i> Açık</span>
          <span><i class="marker marker-postponed"></i> Ertelenen</span>
          <span><i class="marker marker-cancelled"></i> İptal</span>
          <span><i class="marker marker-note"></i> Not</span>
          <span><i class="marker marker-alm-fi"></i> Finlandiya</span>
          <span><i class="marker marker-alm-tr"></i> Türkiye</span>
          <span><i class="marker marker-bday"></i> Doğum günü</span>
          <span><span class="legend-mood" aria-hidden="true">🙂</span> Ruh hali</span>
        </div>
      </section>

      <aside class="month-side" aria-label="Seçili gün ve aylık hedefler">
        ${selectedDayCardTemplate(selectedDate, today)}
        ${monthlyGoalsCardTemplate(monthKey, goals)}
      </aside>
    </div>
  </div>`;
}

/* ── Yıllık görünüm ve ısı haritası ───────────────────────── */

function activityCountForDate(date, masters = null) {
  const tasks = getVisibleTasksForDate(date, masters).filter((task) => task.status !== 'cancelled');
  return tasks.length + birthdaysForDate(date).length;
}

function heatLevelForCount(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  return 3;
}

function yearMonthGridTemplate(year, monthIndex, today, masters) {
  const firstDay = new Date(year, monthIndex, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const totalDays = new Date(year, monthIndex + 1, 0).getDate();
  const cells = [];
  for (let index = 0; index < offset; index += 1) cells.push('<span class="year-pad" aria-hidden="true"></span>');
  let activeDays = 0;
  for (let day = 1; day <= totalDays; day += 1) {
    const dateStr = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
    const tasks = getVisibleTasksForDate(dateStr, masters).filter((task) => task.status !== 'cancelled');
    const birthdays = birthdaysForDate(dateStr);
    const count = tasks.length + birthdays.length;
    const level = heatLevelForCount(count);
    if (count > 0) activeDays += 1;
    const isToday = dateStr === today;
    const isSelected = dateStr === selectedDate;
    const ariaParts = [formatLongWithDay(dateStr)];
    if (tasks.length > 0) ariaParts.push(`${tasks.length} görev`);
    if (birthdays.length > 0) ariaParts.push(`${birthdays.map((item) => `${item.name} doğum günü, ${item.ageLabel}`).join(', ')}`);
    if (count === 0) ariaParts.push('Boş gün');
    const aria = ariaParts.join('. ');
    cells.push(`<button class="year-day heat-${level}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${birthdays.length > 0 ? ' has-bday' : ''}" type="button" data-action="open-day" data-date="${dateStr}" title="${escapeHtml(aria)}" aria-label="${escapeHtml(aria)}">
      <span>${day}</span>${birthdays.length > 0 ? '<i class="year-bday-dot" aria-hidden="true"></i>' : ''}
    </button>`);
  }
  return `<section class="year-month" data-month="${year}-${pad2(monthIndex + 1)}" aria-label="${MONTHS[monthIndex]} ${year}">
    <header class="year-month-head"><h3>${MONTHS[monthIndex]}</h3><span>${activeDays} aktif</span></header>
    <div class="year-weekdays" aria-hidden="true">${WEEKDAYS_SHORT.map((dayName) => `<span>${dayName[0]}</span>`).join('')}</div>
    <div class="year-month-grid">${cells.join('')}</div>
  </section>`;
}

function yearTemplate() {
  const year = parseDateStr(selectedDate).getFullYear();
  const today = todayStr();
  const masters = allRecurringMasters();
  const months = Array.from({ length: 12 }, (_, monthIndex) => yearMonthGridTemplate(year, monthIndex, today, masters)).join('');
  let totalTasks = 0;
  let activeDays = 0;
  let totalDaysInYear = 0;
  for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    totalDaysInYear += daysInMonth;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
      const count = activityCountForDate(dateStr, masters);
      if (count > 0) activeDays += 1;
      totalTasks += getVisibleTasksForDate(dateStr, masters).filter((task) => task.status !== 'cancelled').length;
    }
  }
  const emptyDays = Math.max(0, totalDaysInYear - activeDays);

  return `<div class="view-inner year-view">
    ${layerBarTemplate()}
    <div class="view-toolbar year-toolbar">
      <div class="date-nav">
        <button class="icon-btn nav-arrow" type="button" data-action="prev-year" aria-label="Önceki yıl" title="Önceki yıl">${icon('chevron-left')}</button>
        <div class="date-heading">
          <p class="overline">Yıllık Takvim</p>
          <h2 class="date-title">${year}</h2>
          <p class="date-sub">${activeDays} aktif gün · ${emptyDays} boş gün · ${totalTasks} görev</p>
        </div>
        <button class="icon-btn nav-arrow" type="button" data-action="next-year" aria-label="Sonraki yıl" title="Sonraki yıl">${icon('chevron-right')}</button>
        <button class="btn btn-soft btn-today" type="button" data-action="go-this-year">Bu Yıl</button>
      </div>
      <div class="toolbar-actions">
        ${dateJumpTemplate(selectedDate)}
        <button class="btn btn-primary" type="button" data-action="new-task" data-date="${selectedDate}">${icon('plus')} <span>Görev Ekle</span></button>
      </div>
    </div>

    <div class="year-legend" aria-label="Isı haritası yoğunluk seviyeleri">
      <span class="year-legend-title">Yoğunluk</span>
      <span class="year-legend-item"><i class="year-swatch heat-0"></i> Boş</span>
      <span class="year-legend-item"><i class="year-swatch heat-1"></i> Az (1)</span>
      <span class="year-legend-item"><i class="year-swatch heat-2"></i> Orta (2–3)</span>
      <span class="year-legend-item"><i class="year-swatch heat-3"></i> Yoğun (4+)</span>
      <span class="year-legend-hint">${icon('sparkles')} Boş günleri kolayca bul; bir güne dokununca Günlük Sayfa açılır.</span>
    </div>

    <div class="year-grid" role="group" aria-label="${year} yılı ayları">${months}</div>
  </div>`;
}

/* ── Aylık hızlı önizleme (quick-peek) ───────────────────── */

function closeQuickPeek({ silent = false } = {}) {
  const existing = document.getElementById('quick-peek');
  if (existing) existing.remove();
  if (quickPeekDate) {
    document.querySelectorAll('.cal-cell.is-peeking').forEach((cell) => cell.classList.remove('is-peeking'));
  }
  quickPeekDate = '';
  if (!silent) lastPeek = { date: '', at: 0 };
}

function quickPeekContentTemplate(date) {
  const stats = getDayStats(getDay(date), date);
  const tasks = sortTasks(getVisibleTasksForDate(date));
  const goals = getDay(date).top3.filter((goal) => goal.text.trim() !== '');
  const birthdays = birthdaysForDate(date);
  const entries = isLayerVisible('holiday') ? getAlmanacForDate(date) : [];
  const dayWx = weather.location && weather.forecast ? dayForecast(weather.forecast, date) : null;

  let wxHtml = '<p class="qp-empty">Bu gün için hava bilgisi yok.</p>';
  if (dayWx) {
    const code = dayWx.isToday ? dayWx.currentCode : dayWx.code;
    const info = describeWeather(code);
    const temp = dayWx.isToday && dayWx.currentTemp !== null ? dayWx.currentTemp : dayWx.tMax;
    wxHtml = `<div class="qp-wx">
      <span class="qp-wx-ico" aria-hidden="true">${weatherIcon(code)}</span>
      <div><strong>${roundTemp(temp)} · ${escapeHtml(info.label)}</strong><span>${roundTemp(dayWx.tMin)} / ${roundTemp(dayWx.tMax)} · Yağış ${dayWx.precipProb !== null ? `%${dayWx.precipProb}` : '—'}</span></div>
    </div>`;
  }

  const holidayHtml = entries.length > 0
    ? `<div class="qp-holidays">${entries.map((entry) => `<span class="qp-holiday qp-holiday-${entry.country.toLowerCase()}">${escapeHtml(entry.country)} · ${escapeHtml(entry.title)}</span>`).join('')}</div>`
    : '<p class="qp-empty">Özel gün kaydı yok.</p>';

  const taskHtml = tasks.length > 0
    ? `<ul class="qp-task-list">${tasks.slice(0, 6).map((task) => `<li class="qp-task state-${task.status} layer-${taskLayer(task)}">
        <span class="qp-task-mark" aria-hidden="true">${STATUSES[task.status] ? STATUSES[task.status].mark : '•'}</span>
        <span class="qp-task-text">${task.time ? `<b>${task.time}</b> ` : ''}${escapeHtml(task.text)}</span>
      </li>`).join('')}</ul>${tasks.length > 6 ? `<p class="qp-more">+ ${tasks.length - 6} etkinlik daha</p>` : ''}`
    : '<p class="qp-empty">Bu gün için etkinlik yok.</p>';

  return `<div class="quick-peek-head">
      <div><p class="overline">Hızlı Önizleme</p><h3 id="quick-peek-title">${formatLongWithDay(date)}</h3></div>
      <button class="icon-btn quick-peek-close" type="button" data-action="close-quick-peek" aria-label="Önizlemeyi kapat" title="Kapat">${icon('x')}</button>
    </div>
    <div class="quick-peek-body">
      ${birthdays.length > 0 ? `<div class="qp-birthdays">${birthdays.map((item) => `<span class="qp-birthday">${icon('cake')} <b>${escapeHtml(item.name)}</b> · ${escapeHtml(item.ageLabel)}</span>`).join('')}</div>` : ''}
      <div class="quick-peek-section"><p class="qp-label">Hava Durumu</p>${wxHtml}</div>
      <div class="quick-peek-section"><p class="qp-label">Özel Günler</p>${holidayHtml}</div>
      <div class="quick-peek-section"><p class="qp-label">Etkinlikler <span>${stats.total > 0 ? `${stats.done}/${stats.total}` : tasks.length}</span></p>${goals.length > 0 ? `<div class="qp-goals">${goals.map((goal) => `<span class="qp-goal">${goal.done ? '×' : '•'} ${escapeHtml(goal.text)}</span>`).join('')}</div>` : ''}${taskHtml}</div>
    </div>
    <div class="quick-peek-foot">
      <button class="btn btn-soft btn-sm" type="button" data-action="quick-peek-add" data-date="${date}">${icon('plus')} Görev Ekle</button>
      <button class="btn btn-primary btn-sm" type="button" data-action="open-day" data-date="${date}">Günü Aç ${icon('arrow-right')}</button>
    </div>`;
}

function renderQuickPeek(date, anchorEl = null) {
  closeQuickPeek({ silent: true });
  quickPeekDate = date;
  const root = document.createElement('div');
  root.id = 'quick-peek';
  root.className = 'quick-peek';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'false');
  root.setAttribute('aria-labelledby', 'quick-peek-title');
  root.innerHTML = quickPeekContentTemplate(date);
  document.body.appendChild(root);

  const cell = anchorEl || document.querySelector(`.cal-cell[data-date="${date}"]`);
  if (cell) cell.classList.add('is-peeking');
  requestAnimationFrame(() => {
    if (!root.isConnected) return;
    if (window.innerWidth <= 600) {
      root.style.left = '10px';
      root.style.right = '10px';
      root.style.bottom = '12px';
      root.style.top = 'auto';
      return;
    }
    const rect = cell ? cell.getBoundingClientRect() : null;
    const box = root.getBoundingClientRect();
    if (!rect) return;
    let left = Math.min(Math.max(10, rect.left), Math.max(10, window.innerWidth - box.width - 10));
    let top = rect.bottom + 8;
    if (top + box.height > window.innerHeight - 10) top = Math.max(10, rect.top - box.height - 8);
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
  });
}

function refreshQuickPeek() {
  if (!quickPeekDate) return;
  const root = document.getElementById('quick-peek');
  if (!root || !root.isConnected) return;
  root.innerHTML = quickPeekContentTemplate(quickPeekDate);
}

/* ── Almanak & Hava: günlük şerit, saatlik şerit, haftalık/aylık parçalar ── */

function roundTemp(value) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number)) return '—';
  return `${Math.round(number)}°`;
}

function formatMm(value) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number) || number <= 0) return '0 mm';
  return `${number >= 10 ? Math.round(number) : number.toFixed(1)} mm`;
}

function formatKmh(value) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number)) return '—';
  return `${Math.round(number)} km/s`;
}

function weatherOfflineChip() {
  if (weather.source !== 'cache') return '';
  return `<span class="wx-chip wx-chip-offline" title="İnternet yok: son kayıtlı tahmin gösteriliyor">${icon('clock')} ${OFFLINE_CACHE_LABEL}</span>`;
}

function almanacBadgeTemplate(entry) {
  const country = ALMANAC_COUNTRY_META[entry.country] || { label: entry.country, short: entry.country };
  const category = ALMANAC_CATEGORY_META[entry.category] ? ALMANAC_CATEGORY_META[entry.category].label : entry.category;
  const tip = `${country.label} · ${category} · ${entry.note}`;
  return `<span class="alm-badge alm-badge-${entry.country.toLowerCase()}" title="${escapeHtml(tip)}">
    <span class="alm-cc" aria-hidden="true">${escapeHtml(country.short)}</span>
    <span class="alm-badge-title">${escapeHtml(entry.title)}</span>
    <span class="sr-only">, ${escapeHtml(category)}</span>
  </span>`;
}

function weekAlmanacTagTemplate(entry) {
  const country = ALMANAC_COUNTRY_META[entry.country] || { label: entry.country, short: entry.country };
  const category = ALMANAC_CATEGORY_META[entry.category] ? ALMANAC_CATEGORY_META[entry.category].label : entry.category;
  const tip = `${country.label} · ${category} · ${entry.note}`;
  return `<span class="week-alm-tag week-alm-${entry.country.toLowerCase()}" title="${escapeHtml(tip)}"><b>${escapeHtml(country.short)}</b> <span>${escapeHtml(entry.title)}</span></span>`;
}

function weekWeatherTemplate(date) {
  if (!weather.location || !weather.forecast) return '';
  const dayWx = dayForecast(weather.forecast, date);
  if (!dayWx) return '';
  const info = describeWeather(dayWx.code);
  const tip = `${info.label} · En düşük ${roundTemp(dayWx.tMin)} / En yüksek ${roundTemp(dayWx.tMax)}`;
  return `<span class="week-wx-ico" title="${escapeHtml(tip)}" aria-hidden="true">${weatherIcon(dayWx.code)}</span>
    <span class="week-wx-temp"><b>${roundTemp(dayWx.tMin)}</b><i>${roundTemp(dayWx.tMax)}</i></span>
    <span class="sr-only">${escapeHtml(tip)}</span>`;
}

function calendarWeatherTitle(date) {
  if (!weather.location || !weather.forecast) return '';
  const dayWx = dayForecast(weather.forecast, date);
  if (!dayWx) return '';
  const info = describeWeather(dayWx.code);
  return `${info.label} · En düşük ${roundTemp(dayWx.tMin)} / En yüksek ${roundTemp(dayWx.tMax)}`;
}

function calendarWeatherTemplate(date) {
  if (!weather.location || !weather.forecast) return '';
  const dayWx = dayForecast(weather.forecast, date);
  if (!dayWx) return '';
  return `<span class="cal-wx-ico" aria-hidden="true">${weatherIcon(dayWx.code, 'cal-wx-svg')}</span><span class="cal-wx-temp">${roundTemp(dayWx.tMax)}</span>`;
}

function inlineLocationPickerTemplate() {
  return `<div class="wx-inline-picker" id="wx-inline-picker">
    <form id="wx-search-form" class="wx-search-form" autocomplete="off">
      <label class="sr-only" for="wx-city-input">Şehir ara</label>
      <input id="wx-city-input" name="city" type="text" maxlength="60" placeholder="Şehir ara… ör. Lahti, Helsinki, İstanbul" autocomplete="off" enterkeyhint="search">
      <button class="btn btn-ink btn-sm" type="submit">${icon('search')} Ara</button>
    </form>
    <div class="wx-picker-actions">
      <button class="btn btn-soft btn-sm" type="button" data-action="wx-use-gps"${weather.loadingGps ? ' disabled' : ''}>${icon('pin')} ${weather.loadingGps ? 'Konum alınıyor…' : 'Konumumu Kullan'}</button>
      <button class="btn btn-soft btn-sm" type="button" data-action="wx-use-default">${icon('cloud-sun')} Varsayılan: Lahti</button>
    </div>
    <p class="wx-search-hint">Şehir araması Open-Meteo Geocoding API kullanır. Seçtiğin konum ve son tahmin bu cihazda saklanır; internet olmadan da görünür.</p>
    <div id="wx-search-results" class="wx-search-results" role="status" aria-live="polite"></div>
  </div>`;
}

function almanacWeatherStripTemplate(date) {
  const holidayVisible = isLayerVisible('holiday');
  const entries = holidayVisible ? getAlmanacForDate(date) : [];
  const location = weather.location;
  const forecast = weather.forecast;
  const dayWx = forecast ? dayForecast(forecast, date) : null;
  const dateLabel = `${weekdayLong(date)} · ${formatShortDate(date)}`;

  const badgesHtml = entries.length > 0
    ? entries.map(almanacBadgeTemplate).join('')
    : `<span class="alm-none">${holidayVisible ? 'Bu gün için özel gün kaydı yok.' : 'Tatiller katmanı gizli.'}</span>`;

  let summaryHtml = '';
  if (dayWx) {
    const code = dayWx.isToday ? dayWx.currentCode : dayWx.code;
    const info = describeWeather(code);
    const temp = dayWx.isToday && dayWx.currentTemp !== null ? dayWx.currentTemp : dayWx.tMax;
    const rain = dayWx.precipProb !== null ? `%${dayWx.precipProb}` : '—';
    summaryHtml = `<div class="alm-wx-row">
      <span class="alm-wx-ico" aria-hidden="true">${weatherIcon(code)}</span>
      <span class="alm-wx-text">
        <span class="alm-wx-main"><b>${roundTemp(temp)}</b><em>${escapeHtml(dayWx.isToday ? dayWx.currentLabel : info.label)}</em></span>
        <span class="alm-wx-meta"><span>${roundTemp(dayWx.tMin)} / ${roundTemp(dayWx.tMax)}</span><span>${icon('droplet')} ${rain}</span><span>${icon('wind')} ${formatKmh(dayWx.windMax)}</span></span>
      </span>
    </div>`;
  } else if (forecast && location) {
    summaryHtml = '<p class="alm-wx-note">Bu gün 14 günlük tahmin aralığının dışında.</p>';
  } else if (weather.error && !weather.loading) {
    summaryHtml = `<div class="alm-wx-error"><span>${escapeHtml(weather.error)}</span><button class="btn btn-soft btn-sm" type="button" data-action="wx-refresh">${icon('refresh')} Tekrar Dene</button></div>`;
  } else {
    const place = location ? locationLabel(location, forecast) : 'Lahti';
    summaryHtml = `<p class="alm-wx-note wx-loading-text"><span class="wx-spinner" aria-hidden="true"></span> ${escapeHtml(place)} için 14 günlük tahmin hazırlanıyor…</p>`;
  }

  const cityButton = location
    ? `<button class="alm-city-btn" type="button" data-action="wx-toggle-loc" aria-expanded="${weather.pickerOpen ? 'true' : 'false'}" aria-controls="wx-inline-picker" title="Şehri değiştir veya konumumu kullan">${icon('pin')}<span>${escapeHtml(locationLabel(location, forecast))}</span>${icon(weather.pickerOpen ? 'x' : 'chevron-right', 'icon alm-city-chev')}</button>`
    : '<button class="btn btn-primary btn-sm" type="button" data-action="wx-toggle-loc">' + icon('pin') + ' Konum Seç</button>';

  return `<section class="sheet-card alm-strip${weather.pickerOpen ? ' is-picking' : ''}" data-card="almanac-weather" aria-label="Almanak ve hava durumu">
    <div class="alm-main">
      <div class="alm-almanac">
        <div class="alm-head">
          <span class="alm-mark" aria-hidden="true">${icon('book')}</span>
          <div><p class="overline">Almanak &amp; Hava</p><p class="alm-date">${escapeHtml(dateLabel)}</p></div>
        </div>
        <div class="alm-badges" aria-label="Özel günler">${badgesHtml}</div>
      </div>
      <div class="alm-wx-side">
        <div class="alm-wx-top">
          ${cityButton}
          ${weatherOfflineChip()}
          ${weather.loading ? '<span class="wx-chip">Güncelleniyor…</span>' : ''}
          <button class="wx-icon-btn alm-refresh" type="button" data-action="wx-refresh" title="Hava durumunu yenile" aria-label="Hava durumunu yenile"${weather.loading ? ' disabled' : ''}>${icon('refresh')}</button>
        </div>
        ${summaryHtml}
      </div>
    </div>
    ${weather.pickerOpen ? inlineLocationPickerTemplate() : ''}
  </section>`;
}

function dayHourlyStripTemplate(date) {
  const forecast = weather.forecast;
  const location = weather.location;
  if (!forecast || !location) return '';
  const dayWx = dayForecast(forecast, date);
  if (!dayWx || dayWx.hours.length === 0) return '';
  const sourceNote = weather.source === 'cache' ? ` · ${OFFLINE_CACHE_LABEL}` : '';
  const hoursHtml = dayWx.hours.map((hour) => {
    const info = describeWeather(hour.code);
    const rain = hour.precipProb !== null ? `%${Math.round(hour.precipProb)}` : '—';
    const rainLabel = hour.precipProb !== null ? `, yağış olasılığı yüzde ${Math.round(hour.precipProb)}` : '';
    return `<div class="wx-hr${hour.isNow ? ' is-now' : ''}" role="listitem" aria-label="${hour.isNow ? 'Şimdi' : hour.time}: ${escapeHtml(info.label)}, ${roundTemp(hour.temp)}${rainLabel}">
      <span class="wx-hr-time">${hour.isNow ? 'Şimdi' : hour.time}</span>
      <span class="wx-hr-ico" aria-hidden="true">${weatherIcon(hour.code)}</span>
      <span class="wx-hr-temp">${roundTemp(hour.temp)}</span>
      <span class="wx-hr-rain" title="Yağış olasılığı">${rain}</span>
    </div>`;
  }).join('');
  return `<div class="wx-hourly" aria-label="${escapeHtml(formatLongWithDay(date))} saatlik hava durumu">
    <div class="wx-hourly-head">
      <span class="overline">Günün Saatlik Havası</span>
      <span class="wx-hourly-sub">${escapeHtml(locationLabel(location, forecast))} · ${dayWx.isToday ? 'Şu andan itibaren' : escapeHtml(formatShortDate(date))}${sourceNote}</span>
    </div>
    <div class="wx-hourly-track" role="list">${hoursHtml}</div>
  </div>`;
}

function refreshWeatherUI({ preservePicker = true } = {}) {
  const previousInput = document.getElementById('wx-city-input');
  const previousResults = document.getElementById('wx-search-results');
  const keepQuery = preservePicker && weather.pickerOpen && previousInput ? previousInput.value : '';
  const keepResults = preservePicker && weather.pickerOpen && previousResults ? previousResults.innerHTML : '';

  const strip = document.querySelector('[data-wx-strip]');
  if (strip) strip.innerHTML = almanacWeatherStripTemplate(selectedDate);

  if (keepQuery) {
    const input = document.getElementById('wx-city-input');
    if (input) input.value = keepQuery;
  }
  if (keepResults) {
    const box = document.getElementById('wx-search-results');
    if (box) box.innerHTML = keepResults;
  }

  const hourly = document.querySelector('[data-wx-hourly]');
  if (hourly) hourly.innerHTML = dayHourlyStripTemplate(selectedDate);

  document.querySelectorAll('[data-wx-week]').forEach((element) => {
    element.innerHTML = weekWeatherTemplate(element.dataset.wxWeek);
  });

  document.querySelectorAll('[data-wx-cal]').forEach((element) => {
    const date = element.dataset.wxCal;
    element.innerHTML = calendarWeatherTemplate(date);
    element.title = calendarWeatherTitle(date);
  });

  refreshQuickPeek();
}

async function refreshWeather({ force = false, notify = false } = {}) {
  if (!weather.location) {
    if (notify) showToast('Önce bir konum seç.', 'info');
    return;
  }

  const requestId = ++weather.requestId;
  weather.loading = true;
  weather.error = '';
  refreshWeatherUI();

  try {
    const result = await loadForecast(weather.location, { force });
    if (requestId !== weather.requestId) return;
    weather.forecast = result.forecast;
    weather.fetchedAt = result.fetchedAt;
    weather.source = result.source;
    weather.error = result.source === 'cache'
      ? (result.error || 'Çevrimdışı: son kayıtlı tahmin gösteriliyor.')
      : '';
  } catch (error) {
    if (requestId !== weather.requestId) return;
    weather.error = error && error.message ? error.message : 'Hava durumu alınamadı.';
    if (weather.forecast) weather.source = 'cache';
  } finally {
    if (requestId === weather.requestId) weather.loading = false;
  }
  if (requestId !== weather.requestId) return;
  refreshWeatherUI();

  if (notify) {
    if (weather.error && weather.source === 'cache') showToast('Çevrimdışı: son kayıtlı tahmin gösteriliyor.', 'info');
    else if (weather.error) showToast(weather.error, 'error');
    else showToast('Hava durumu güncellendi.', 'success');
  }
}

function setWeatherLocation(location) {
  let saved;
  try {
    saved = saveLocation(location);
  } catch (error) {
    showToast(error && error.message ? error.message : 'Konum kaydedilemedi.', 'error');
    return;
  }

  weather.requestId += 1;
  weather.location = saved;
  weather.loading = false;
  weather.error = '';
  weather.pickerOpen = false;
  const cached = getCachedWeather(saved);
  weather.forecast = cached ? cached.forecast : null;
  weather.fetchedAt = cached ? cached.savedAt : null;
  weather.source = cached ? 'cache' : null;

  const results = document.getElementById('wx-search-results');
  if (results) results.innerHTML = '';
  const input = document.getElementById('wx-city-input');
  if (input) input.value = '';

  refreshWeatherUI();
  showToast(`Konum: ${locationLabel(saved, weather.forecast)}`, 'success');
  refreshWeather({ force: true, notify: false });
}

async function useGpsLocation() {
  if (weather.loadingGps) return;
  weather.loadingGps = true;
  refreshWeatherUI();
  showToast('Konum alınıyor…', 'info');
  try {
    const coords = await getBrowserLocation();
    weather.loadingGps = false;
    setWeatherLocation({
      name: 'Konumum',
      admin1: '',
      country: '',
      latitude: Math.round(coords.latitude * 10000) / 10000,
      longitude: Math.round(coords.longitude * 10000) / 10000,
      source: 'gps'
    });
  } catch (error) {
    weather.loadingGps = false;
    refreshWeatherUI();
    showToast(error && error.message ? error.message : 'Konum alınamadı.', 'error');
  }
}

function renderWeatherSearchResults(results, query) {
  const box = document.getElementById('wx-search-results');
  if (!box) return;
  if (!results || results.length === 0) {
    box.innerHTML = `<p class="wx-result-msg">“${escapeHtml(query)}” için sonuç bulunamadı. Farklı bir şehir adı dene.</p>`;
    return;
  }
  box.innerHTML = results.map((item) => {
    const detail = [item.admin1, item.country].filter(Boolean).join(', ');
    return `<button class="wx-city-result" type="button" data-action="wx-pick-city" data-name="${escapeHtml(item.name)}" data-admin1="${escapeHtml(item.admin1)}" data-country="${escapeHtml(item.country)}" data-lat="${item.latitude}" data-lon="${item.longitude}">
      <span class="wx-city-main"><strong>${escapeHtml(item.name)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</span>
      <span class="wx-city-coords">${item.latitude.toFixed(2)}, ${item.longitude.toFixed(2)}</span>
    </button>`;
  }).join('');
}

async function submitWeatherSearch(form) {
  const input = form.querySelector('input[name="city"]');
  const box = document.getElementById('wx-search-results');
  if (!input || !box) return;
  const query = input.value.trim();
  if (query.length < 2) {
    box.innerHTML = '<p class="wx-result-msg">Şehir adı en az 2 harf olmalı. Ör. Lahti, İstanbul, Helsinki.</p>';
    input.focus({ preventScroll: true });
    return;
  }
  const searchId = ++weatherSearchId;
  box.innerHTML = '<p class="wx-result-msg">Şehirler aranıyor…</p>';
  try {
    const results = await searchCity(query);
    if (searchId !== weatherSearchId || !box.isConnected) return;
    renderWeatherSearchResults(results, query);
  } catch (error) {
    if (searchId !== weatherSearchId || !box.isConnected) return;
    box.innerHTML = `<p class="wx-result-msg">${escapeHtml(error && error.message ? error.message : 'Şehir araması başarısız oldu.')}</p>`;
  }
}

function printAlmanacListHtml(date) {
  const entries = getAlmanacForDate(date);
  if (entries.length === 0) return '<p class="print-alm-none">Bu gün için özel gün kaydı yok.</p>';
  return `<ul class="print-alm-list">${entries.map((entry) => {
    const country = ALMANAC_COUNTRY_META[entry.country] || { short: entry.country, label: entry.country };
    const category = ALMANAC_CATEGORY_META[entry.category] ? ALMANAC_CATEGORY_META[entry.category].label : entry.category;
    return `<li class="print-alm-item print-alm-${entry.country.toLowerCase()}" title="${escapeHtml(entry.note)}"><b>${escapeHtml(country.short)}</b> <span>${escapeHtml(entry.title)}</span> <em>${escapeHtml(category)}</em></li>`;
  }).join('')}</ul>`;
}

function buildPrintAlmanacWeatherHtml(date) {
  const entries = getAlmanacForDate(date);
  const dayWx = weather.forecast && weather.location ? dayForecast(weather.forecast, date) : null;
  if (entries.length === 0 && !dayWx) return '';

  let wxHtml = '';
  if (dayWx) {
    const code = dayWx.isToday ? dayWx.currentCode : dayWx.code;
    const info = describeWeather(code);
    const offlineNote = weather.source === 'cache' ? ` · ${OFFLINE_CACHE_LABEL} (${formatDateTime(weather.fetchedAt)})` : '';
    wxHtml = `<div class="print-alm-wx">
      <span class="print-wx-icon" aria-hidden="true">${weatherIcon(code)}</span>
      <div class="print-wx-text">
        <strong>${escapeHtml(info.label)} · ${roundTemp(dayWx.tMin)} / ${roundTemp(dayWx.tMax)}</strong>
        <span>Yağış olasılığı ${dayWx.precipProb !== null ? `%${dayWx.precipProb}` : '—'} · Yağış ${formatMm(dayWx.precipSum)} · Rüzgar ${formatKmh(dayWx.windMax)} · ${escapeHtml(locationLabel(weather.location, weather.forecast))}${offlineNote}</span>
      </div>
    </div>`;
  } else if (weather.location) {
    const note = weather.error ? weather.error : '14 günlük tahmin aralığının dışında veya henüz yüklenmedi.';
    wxHtml = `<div class="print-alm-wx print-alm-wx-empty"><div class="print-wx-text"><strong>Hava durumu</strong><span>${escapeHtml(note)}</span></div></div>`;
  }

  return `<section class="print-alm">
    <div class="print-alm-head"><strong>Almanak &amp; Hava</strong><span>${escapeHtml(formatShortDate(date))} · ${escapeHtml(weekdayLong(date))}</span></div>
    <div class="print-alm-body">
      <div class="print-alm-days">${printAlmanacListHtml(date)}</div>
      ${wxHtml}
    </div>
  </section>`;
}

function buildPrintWeekWeatherHtml(date) {
  if (!weather.forecast || !weather.location) return '';
  const dayWx = dayForecast(weather.forecast, date);
  if (!dayWx) return '';
  const info = describeWeather(dayWx.code);
  return `<span class="print-week-wx" title="${escapeHtml(info.label)}"><span class="print-week-wx-ico" aria-hidden="true">${weatherIcon(dayWx.code)}</span><b>${roundTemp(dayWx.tMin)} / ${roundTemp(dayWx.tMax)}</b></span>`;
}

function buildPrintWeekAlmanacHtml(date) {
  const entries = getAlmanacForDate(date);
  if (entries.length === 0) return '';
  return `<div class="print-week-almanac">${entries.map((entry) => {
    const country = ALMANAC_COUNTRY_META[entry.country] || { short: entry.country };
    return `<span class="print-alm-tag print-alm-${entry.country.toLowerCase()}" title="${escapeHtml(entry.note)}"><b>${escapeHtml(country.short)}</b> ${escapeHtml(entry.title)}</span>`;
  }).join('')}</div>`;
}

/* ── Arama: metin katlama ve eşleştirme ───────────────────── */

const SEARCH_TYPE_META = {
  task: { label: 'Görev' },
  goal: { label: 'Top 3 Hedefi' },
  note: { label: 'Günlük Not' },
  summary: { label: 'Gün Özeti' },
  monthGoal: { label: 'Aylık Hedef' }
};

/** Küçük harfe indirger, Türkçe karakterleri ve aksanları sadeleştirir. */
function foldChar(char) {
  return char.toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}

function foldText(value) {
  let out = '';
  for (const char of String(value ?? '')) out += foldChar(char);
  return out;
}

/** Katlanmış metni ve her katlanmış karakterin özgün metindeki aralığını döndürür. */
function foldWithMap(value) {
  let folded = '';
  const map = [];
  let offset = 0;
  for (const char of String(value ?? '')) {
    const start = offset;
    const end = offset + char.length;
    const part = foldChar(char);
    for (let index = 0; index < part.length; index += 1) {
      folded += part[index];
      map.push([start, end]);
    }
    offset = end;
  }
  return { folded, map };
}

function parseSearchTokens(query) {
  const tokens = [];
  const seen = new Set();
  for (const raw of String(query ?? '').trim().split(/\s+/)) {
    if (!raw) continue;
    const isTag = raw.startsWith('#');
    const folded = foldText(isTag ? raw.replace(/^#+/, '') : raw);
    if (!folded) continue;
    const key = `${isTag ? 't' : 'w'}:${folded}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push({ tag: isTag, q: folded });
  }
  return tokens;
}

function matchesTokens(textFold, tagsFold, tokens) {
  for (const token of tokens) {
    if (token.tag) {
      if (!tagsFold.some((tag) => tag.includes(token.q))) return false;
    } else if (!textFold.includes(token.q) && !tagsFold.some((tag) => tag.includes(token.q))) {
      return false;
    }
  }
  return tokens.length > 0;
}

function getAllTags() {
  const counts = new Map();
  for (const day of Object.values(state.days)) {
    for (const task of day.tasks) {
      for (const tag of task.tags) {
        const key = tag.toLocaleLowerCase('tr-TR');
        const existing = counts.get(key);
        if (existing) existing.count += 1;
        else counts.set(key, { tag, count: 1 });
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'tr'));
}

/** Uzun notlardan eşleşme çevresinden kısa bir alıntı üretir. */
function buildSnippet(rawValue, tokens, maxLength = 180) {
  const raw = String(rawValue ?? '').replace(/\s+/g, ' ').trim();
  if (raw.length <= maxLength) return raw;
  const { folded, map } = foldWithMap(raw);
  let hit = -1;
  for (const token of tokens) {
    if (token.tag) continue;
    const index = folded.indexOf(token.q);
    if (index !== -1 && (hit === -1 || index < hit)) hit = index;
  }
  if (hit === -1) return `${raw.slice(0, maxLength - 1).trimEnd()}…`;
  const hitPos = map[hit] ? map[hit][0] : 0;
  let start = Math.max(0, hitPos - Math.floor(maxLength * 0.3));
  let end = Math.min(raw.length, start + maxLength);
  if (start > 0) {
    const space = raw.indexOf(' ', start);
    if (space !== -1 && space - start < 18) start = space + 1;
  }
  if (end < raw.length) {
    const space = raw.lastIndexOf(' ', end);
    if (space > end - 24 && space > start) end = space;
  }
  return `${start > 0 ? '…' : ''}${raw.slice(start, end).trim()}${end < raw.length ? '…' : ''}`;
}

/** Eşleşen kelimeleri <mark> ile vurgular; çıktı HTML olarak güvenlidir. */
function highlightText(rawValue, tokens) {
  const raw = String(rawValue ?? '');
  const terms = tokens.filter((token) => !token.tag).map((token) => token.q).sort((a, b) => b.length - a.length);
  if (terms.length === 0) return escapeHtml(raw);

  const { folded, map } = foldWithMap(raw);
  const ranges = [];
  for (const term of terms) {
    let from = 0;
    while (from <= folded.length - term.length) {
      const index = folded.indexOf(term, from);
      if (index === -1) break;
      ranges.push([map[index][0], map[index + term.length - 1][1]]);
      from = index + Math.max(1, term.length);
    }
  }
  if (ranges.length === 0) return escapeHtml(raw);

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }

  let html = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) html += escapeHtml(raw.slice(cursor, start));
    html += `<mark>${escapeHtml(raw.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < raw.length) html += escapeHtml(raw.slice(cursor));
  return html;
}

function searchEntries(query) {
  const tokens = parseSearchTokens(query);
  if (tokens.length === 0) return [];
  const results = [];
  const order = { task: 0, goal: 1, summary: 2, note: 3, monthGoal: 4 };

  const dates = Object.keys(state.days).sort((a, b) => b.localeCompare(a));
  for (const date of dates) {
    const day = state.days[date];
    if (!day) continue;
    const dateLabel = formatLongWithDay(date);

    for (const task of sortTasks(day.tasks)) {
      const tagsFold = task.tags.map(foldText);
      if (!matchesTokens(foldText(task.text), tagsFold, tokens)) continue;
      results.push({
        type: 'task', sort: date, date, dateLabel, taskId: task.id,
        snippet: buildSnippet(task.text, tokens, 220), tags: task.tags,
        status: task.status, priority: task.priority, sortIndex: order.task
      });
    }
    day.top3.forEach((goal, goalIndex) => {
      if (!goal.text.trim() || !matchesTokens(foldText(goal.text), [], tokens)) return;
      results.push({
        type: 'goal', sort: date, date, dateLabel, goalIndex,
        snippet: buildSnippet(goal.text, tokens, 220), tags: [], done: goal.done, sortIndex: order.goal
      });
    });
    if (day.summary.trim() && matchesTokens(foldText(day.summary), [], tokens)) {
      results.push({ type: 'summary', sort: date, date, dateLabel, snippet: buildSnippet(day.summary, tokens, 220), tags: [], sortIndex: order.summary });
    }
    if (day.notes.trim() && matchesTokens(foldText(day.notes), [], tokens)) {
      results.push({ type: 'note', sort: date, date, dateLabel, snippet: buildSnippet(day.notes, tokens, 240), tags: [], sortIndex: order.note });
    }
  }

  for (const [month, goals] of Object.entries(state.monthGoals)) {
    const monthDate = parseDateStr(`${month}-01`);
    const monthLabel = `${MONTHS[monthDate.getMonth()]} ${monthDate.getFullYear()}`;
    for (const goal of goals) {
      if (!goal.text.trim() || !matchesTokens(foldText(goal.text), [], tokens)) continue;
      results.push({
        type: 'monthGoal', sort: `${month}-00`, date: `${month}-01`, dateLabel: `${monthLabel} · Aylık Hedef`,
        goalId: goal.id, snippet: buildSnippet(goal.text, tokens, 220), tags: [], done: goal.done, sortIndex: order.monthGoal
      });
    }
  }

  results.sort((a, b) => b.sort.localeCompare(a.sort) || a.sortIndex - b.sortIndex);
  return results;
}

function tagCloudTemplate(tags, title = 'Sık kullanılan etiketler') {
  if (tags.length === 0) return '';
  return `<div class="tag-cloud">
    <p class="tag-cloud-title">${title}</p>
    <div class="tag-cloud-list">${tags.map((item) => `<button class="tag-cloud-btn" type="button" data-search-tag="${escapeHtml(item.tag)}">#${escapeHtml(item.tag)}<span>${item.count}</span></button>`).join('')}</div>
  </div>`;
}

function searchResultTemplate(result, tokens) {
  let glyph = '';
  if (result.type === 'task') glyph = STATUSES[result.status].mark;
  else if (result.type === 'goal') glyph = '◎';
  else if (result.type === 'note') glyph = icon('edit');
  else if (result.type === 'summary') glyph = icon('book');
  else glyph = icon('sparkles');

  const chips = [];
  if (result.type === 'task') {
    chips.push(`<span class="result-chip result-chip-status state-${result.status}">${STATUSES[result.status].label}</span>`);
    if (result.priority === 'high') chips.push('<span class="result-chip result-chip-prio prio-high">Yüksek öncelik</span>');
    else if (result.priority === 'low') chips.push('<span class="result-chip result-chip-prio">Düşük öncelik</span>');
  } else if (result.type === 'goal') {
    chips.push(`<span class="result-chip">${result.done ? 'Tamamlandı' : 'Açık hedef'}</span>`);
  } else if (result.type === 'monthGoal') {
    chips.push(`<span class="result-chip">${result.done ? 'Tamamlandı' : 'Açık hedef'}</span>`);
  }
  for (const tag of result.tags) {
    chips.push(`<span class="result-chip result-chip-tag">#${escapeHtml(tag)}</span>`);
  }

  return `<button class="search-result type-${result.type}" type="button" data-action="open-search-result" data-type="${result.type}" data-date="${result.date}" data-task-id="${escapeHtml(result.taskId || '')}" data-goal-index="${result.goalIndex ?? ''}" data-goal-id="${escapeHtml(result.goalId || '')}">
    <span class="result-glyph" aria-hidden="true">${glyph}</span>
    <span class="result-body">
      <span class="result-top"><span class="result-type">${SEARCH_TYPE_META[result.type].label}</span><span class="result-date">${escapeHtml(result.dateLabel)}</span></span>
      <span class="result-text">${highlightText(result.snippet, tokens)}</span>
      ${chips.length > 0 ? `<span class="result-tags">${chips.join('')}</span>` : ''}
    </span>
    <span class="result-go" aria-hidden="true">${icon('arrow-right')}</span>
  </button>`;
}

function updateSearchResults(rawQuery) {
  const container = document.getElementById('search-results');
  if (!container) return;
  const query = String(rawQuery ?? '');
  const trimmed = query.trim();
  const clearBtn = document.getElementById('search-clear');
  if (clearBtn) clearBtn.hidden = query.length === 0;
  const tags = getAllTags();

  if (!trimmed) {
    container.innerHTML = `<div class="search-empty">
      <div class="search-empty-icon">${icon('search')}</div>
      <p class="search-empty-title">Ajandanda ara</p>
      <p class="search-empty-text">Görevleri, Top 3 hedeflerini, günlük notları, özetleri ve aylık hedefleri tek yerden ara. Yalnızca etikette aramak için <b>#etiket</b> yaz.</p>
      ${tags.length > 0 ? tagCloudTemplate(tags.slice(0, 16)) : '<p class="search-tip">Henüz etiket yok. Görev eklerken <b>#etiket</b> yazarsan burada görünür.</p>'}
    </div>`;
    return;
  }

  const tokens = parseSearchTokens(trimmed);
  const results = tokens.length > 0 ? searchEntries(trimmed) : [];
  if (results.length === 0) {
    container.innerHTML = `<div class="search-empty">
      <div class="search-empty-icon">${icon('search')}</div>
      <p class="search-empty-title">Sonuç bulunamadı</p>
      <p class="search-empty-text"><b>“${escapeHtml(trimmed)}”</b> için bir kayıt yok. Farklı bir kelime ya da <b>#etiket</b> dene.</p>
      ${tags.length > 0 ? tagCloudTemplate(tags.slice(0, 12), 'Kayıtlı etiketler') : ''}
    </div>`;
    return;
  }

  container.innerHTML = `<p class="search-count"><strong>${results.length}</strong> sonuç bulundu <span>“${escapeHtml(trimmed)}”</span></p>
    <div class="search-result-list">${results.map((result) => searchResultTemplate(result, tokens)).join('')}</div>`;
}

function openSearchModal() {
  openModal({
    overline: 'Anlık Arama',
    title: 'Ajandada Ara',
    size: 'xl',
    className: 'search-modal',
    body: `<div class="search-box">
      ${icon('search')}
      <input id="search-input" data-autofocus type="search" placeholder="Görev, hedef, not veya #etiket ara…" maxlength="120" autocomplete="off" spellcheck="false" aria-label="Ajanda kayıtlarında ara">
      <button class="search-clear" id="search-clear" type="button" data-action="clear-search" aria-label="Aramayı temizle" title="Temizle" hidden>${icon('x')}</button>
    </div>
    <div id="search-results" class="search-results" aria-live="polite"></div>`
  });
  updateSearchResults('');
}

function openSearchResult(dataset) {
  const type = dataset.type;
  const date = dataset.date;
  closeModal({ restoreFocus: false });

  if (type === 'monthGoal') {
    selectedDate = `${date.slice(0, 7)}-01`;
    currentView = 'month';
  } else {
    selectedDate = date;
    currentView = 'day';
  }
  paint({ animate: true });

  let target = null;
  if (type === 'task') {
    target = Array.from(document.querySelectorAll('.task-card[data-task-id]'))
      .find((element) => element.dataset.taskId === dataset.taskId) || null;
  } else if (type === 'monthGoal') {
    target = document.querySelector('[data-card="month-goals"]');
  } else if (type === 'goal') {
    target = document.querySelector('[data-card="top3"]');
  } else if (type === 'note') {
    target = document.querySelector('[data-card="notes"]');
  } else if (type === 'summary') {
    target = document.querySelector('[data-card="summary"]');
  }
  if (!target) return;

  requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
    target.classList.remove('is-flash');
    void target.offsetWidth;
    target.classList.add('is-flash');
    setTimeout(() => target.classList.remove('is-flash'), 1900);
  });
}

function clearSearch() {
  const input = document.getElementById('search-input');
  if (!input) return;
  input.value = '';
  updateSearchResults('');
  input.focus({ preventScroll: true });
}

/* ── Tema seçici ───────────────────────────────────────────── */

function openThemeModal() {
  const current = THEMES.includes(state.settings.theme) ? state.settings.theme : 'ivory';
  const cards = [
    { id: 'ivory', name: 'Klasik Defter', desc: 'Dokulu fildişi kağıt, sıcak mürekkep ve terracotta vurgular.' },
    { id: 'dot', name: 'Dot-Grid', desc: 'Noktalı bullet journal sayfaları, sakin teal ve gök mavisi detaylar.' },
    { id: 'night', name: 'Gece Mürekkebi', desc: 'Göz yormayan koyu kağıt, kehribar ve adaçayı vurguları.' }
  ];
  openModal({
    overline: 'Görünüm',
    title: 'Ajanda Teması',
    size: 'lg',
    className: 'theme-modal',
    body: `<p class="modal-lead">Kağıdının dokusunu ve mürekkebinin rengini seç. Seçimin bu cihazda saklanır.</p>
      <div class="theme-grid">
        ${cards.map((card) => `<button class="theme-card${card.id === current ? ' is-active' : ''}" type="button" data-action="choose-theme" data-theme="${card.id}" aria-pressed="${card.id === current}">
          <span class="theme-preview theme-preview-${card.id}" aria-hidden="true">
            <span class="tp-seal">KA</span>
            <span class="tp-title"></span>
            <span class="tp-line"></span>
            <span class="tp-line tp-line-short"></span>
            <span class="tp-tag"></span>
            <span class="tp-dot"></span>
          </span>
          <span class="theme-card-body">
            <span class="theme-card-top"><strong>${card.name}</strong>${card.id === current ? `<span class="theme-check">${icon('check')} Seçili</span>` : ''}</span>
            <span class="theme-card-desc">${card.desc}</span>
          </span>
        </button>`).join('')}
      </div>`
  });
}

/* ── Görev ekleme / düzenleme penceresi ────────────────────── */

function buildTimeOptions(selected) {
  const options = [''];
  for (let minutes = 6 * 60; minutes <= 23 * 60 + 30; minutes += 30) {
    options.push(`${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`);
  }
  if (selected && !options.includes(selected)) {
    options.push(selected);
    options.sort((a, b) => {
      if (!a) return -1;
      if (!b) return 1;
      return a.localeCompare(b);
    });
  }
  return options.map((timeValue) => `<option value="${timeValue}"${timeValue === (selected || '') ? ' selected' : ''}>${timeValue || 'Saatsiz'}</option>`).join('');
}

function buildReminderOptions(selected) {
  const current = normalizeReminder(selected);
  return REMINDER_OPTIONS.map((option) => {
    const value = option.value === null ? '' : String(option.value);
    const selectedAttr = (current === null && option.value === null) || (current !== null && option.value === current) ? ' selected' : '';
    return `<option value="${value}"${selectedAttr}>${escapeHtml(option.label)}</option>`;
  }).join('');
}

function syncRecurrenceFields(form) {
  if (!form) return;
  const freq = form.querySelector('[name="recurrence-freq"]')?.value || 'none';
  form.querySelectorAll('[data-rec-show]').forEach((element) => {
    let show = freq !== 'none';
    if (element.dataset.recShow === 'weekly') show = freq === 'weekly';
    element.hidden = !show;
  });
  if (freq === 'weekly') {
    const boxes = Array.from(form.querySelectorAll('[name="recurrence-weekday"]'));
    if (boxes.length > 0 && !boxes.some((box) => box.checked)) {
      const dateValue = form.querySelector('[name="date"]')?.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateValue || '')) {
        const weekday = ((parseDateStr(dateValue).getDay() + 6) % 7) + 1;
        const box = boxes.find((item) => Number(item.value) === weekday);
        if (box) box.checked = true;
      }
    }
  }
}

function openTaskModal({ date = selectedDate, taskId = null, time = undefined } = {}) {
  const editing = Boolean(taskId);
  const task = editing ? findTask(date, taskId) : null;
  if (editing && !task) {
    showToast('Görev bulunamadı.', 'error');
    return;
  }
  const formDate = date;
  const formTime = editing ? (task.time || '') : (time ?? '');
  const selectedPriority = editing ? task.priority : 'medium';
  const selectedLayer = editing ? taskLayer(task) : 'personal';
  const rec = editing ? task.recurrence : null;
  const recFreq = rec ? rec.freq : 'none';
  const recInterval = rec ? rec.interval : 1;
  const startWeekday = ((parseDateStr(formDate).getDay() + 6) % 7) + 1;
  const recWeekdays = rec && rec.freq === 'weekly' && rec.weekdays.length > 0 ? rec.weekdays : [startWeekday];
  const recUntil = rec && rec.until ? rec.until : '';
  const weekdayChecks = WEEKDAYS_SHORT.map((label, index) => {
    const value = index + 1;
    const checked = recWeekdays.includes(value);
    return `<label class="weekday-check"><input type="checkbox" name="recurrence-weekday" value="${value}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
  }).join('');

  const body = `<form id="task-form" class="form-stack" data-mode="${editing ? 'edit' : 'new'}" data-original-date="${escapeHtml(formDate)}" data-task-id="${editing ? escapeHtml(task.id) : ''}" novalidate>
    <div class="field">
      <label for="task-text">Görev</label>
      <input id="task-text" name="text" data-autofocus type="text" maxlength="400" required placeholder="Ne yapılacak?" value="${escapeHtml(editing ? task.text : '')}" autocomplete="off">
      <p class="field-error" id="task-text-error" hidden>Lütfen bir görev metni yaz.</p>
    </div>
    <div class="form-row form-row-2">
      <div class="field">
        <label for="task-date">Tarih</label>
        <input id="task-date" name="date" type="date" value="${escapeHtml(formDate)}" required>
      </div>
      <div class="field">
        <label for="task-time">Saat</label>
        <select id="task-time" name="time">${buildTimeOptions(formTime)}</select>
      </div>
    </div>
    <div class="form-row form-row-2">
      <div class="field">
        <label for="task-layer">Katman</label>
        <select id="task-layer" name="layer">${TASK_LAYERS.map((key) => `<option value="${key}"${selectedLayer === key ? ' selected' : ''}>${escapeHtml(layerLabel(key))}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="task-reminder">Hatırlatıcı</label>
        <select id="task-reminder" name="reminder">${buildReminderOptions(editing ? task.reminder : null)}</select>
      </div>
    </div>
    <fieldset class="field">
      <legend>Öncelik</legend>
      <div class="segmented priority-options">
        ${PRIORITY_KEYS.map((key) => `<label class="seg-option prio-${key}"><input type="radio" name="priority" value="${key}"${selectedPriority === key ? ' checked' : ''}><span><i aria-hidden="true"></i>${PRIORITIES[key].label}</span></label>`).join('')}
      </div>
    </fieldset>
    <div class="field">
      <label for="task-location">Konum / toplantı bağlantısı <span class="label-hint">isteğe bağlı</span></label>
      <input id="task-location" name="location" type="text" maxlength="300" placeholder="ör. Toplantı odası, https://meet.google.com/… veya telefon" value="${escapeHtml(editing ? task.location || '' : '')}" autocomplete="off">
    </div>
    <div class="field">
      <label for="task-note">Not / erişim bilgisi <span class="label-hint">telefon + PIN yazabilirsin</span></label>
      <textarea id="task-note" name="note" rows="2" maxlength="2000" placeholder="ör. Toplantı notu · Tel: +90 555 111 22 33 PIN: 1234" spellcheck="true">${escapeHtml(editing ? task.note || '' : '')}</textarea>
    </div>
    <div class="field">
      <label for="task-tags">Etiketler <span class="label-hint">virgül veya boşlukla ayır</span></label>
      <input id="task-tags" name="tags" type="text" maxlength="160" placeholder="ör. iş, sağlık, önemli" value="${escapeHtml(editing ? task.tags.join(', ') : '')}" autocomplete="off">
    </div>
    <fieldset class="field recurrence-box">
      <legend>Yineleme</legend>
      <div class="form-row form-row-2">
        <div class="field">
          <label for="task-rec-freq">Tekrar sıklığı</label>
          <select id="task-rec-freq" name="recurrence-freq">
            <option value="none"${recFreq === 'none' ? ' selected' : ''}>Tekrarlanmaz</option>
            ${['daily', 'weekly', 'monthly', 'yearly'].map((key) => `<option value="${key}"${recFreq === key ? ' selected' : ''}>${RECURRENCE_FREQ_LABELS[key]}</option>`).join('')}
          </select>
        </div>
        <div class="field" data-rec-show="interval"${recFreq === 'none' ? ' hidden' : ''}>
          <label for="task-rec-interval">Kaç birimde bir?</label>
          <input id="task-rec-interval" name="recurrence-interval" type="number" min="1" max="99" value="${recInterval}" inputmode="numeric">
        </div>
      </div>
      <div class="field recurrence-weekdays" data-rec-show="weekly"${recFreq === 'weekly' ? '' : ' hidden'}>
        <span class="label-hint">Haftanın günleri</span>
        <div class="weekday-check-row">${weekdayChecks}</div>
      </div>
      <div class="field" data-rec-show="until"${recFreq === 'none' ? ' hidden' : ''}>
        <label for="task-rec-until">Bitiş tarihi <span class="label-hint">isteğe bağlı</span></label>
        <input id="task-rec-until" name="recurrence-until" type="date" value="${escapeHtml(recUntil)}">
      </div>
      <p class="form-hint recurrence-hint" data-rec-show="hint"${recFreq === 'none' ? ' hidden' : ''}>Kural bu görevin tarihinden başlar; serideki diğer günlerde otomatik görünür.</p>
    </fieldset>
    ${editing ? `<div class="field">
      <label for="task-status">Durum <span class="label-hint">bullet journal işareti</span></label>
      <select id="task-status" name="status">${STATUS_KEYS.map((key) => `<option value="${key}"${task.status === key ? ' selected' : ''}>${STATUSES[key].mark} ${STATUSES[key].label}</option>`).join('')}</select>
    </div>` : ''}
  </form>`;

  const footer = `<div class="modal-foot-left">${editing ? `<button class="btn btn-danger-ghost" type="button" data-action="delete-task" data-date="${escapeHtml(formDate)}" data-task-id="${escapeHtml(task.id)}">${icon('trash')} Sil</button>
    <button class="btn btn-soft" type="button" data-action="share-task" data-date="${escapeHtml(formDate)}" data-task-id="${escapeHtml(task.id)}">${icon('share')} Paylaş</button>` : ''}</div>
    <div class="modal-foot-right">
      <button class="btn btn-soft" type="button" data-action="close-modal">Vazgeç</button>
      <button class="btn btn-primary" type="submit" form="task-form">${editing ? 'Değişiklikleri Kaydet' : 'Göreve Ekle'}</button>
    </div>`;

  const panel = openModal({
    overline: editing ? 'Görev Detayı' : 'Hızlı Planlama',
    title: editing ? 'Görevi Düzenle' : 'Yeni Görev',
    size: 'lg',
    className: 'task-modal',
    body,
    footer
  });
  syncRecurrenceFields(panel ? panel.querySelector('#task-form') : null);
}

function readRecurrenceFromForm(form, existing = null) {
  const freq = form.querySelector('[name="recurrence-freq"]')?.value || 'none';
  if (freq === 'none') return null;
  const interval = Number(form.querySelector('[name="recurrence-interval"]')?.value || 1);
  let weekdays = [];
  if (freq === 'weekly') {
    weekdays = Array.from(form.querySelectorAll('[name="recurrence-weekday"]:checked'))
      .map((input) => Number(input.value))
      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 7);
    if (weekdays.length === 0) {
      const dateValue = form.querySelector('[name="date"]')?.value || selectedDate;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) weekdays = [((parseDateStr(dateValue).getDay() + 6) % 7) + 1];
    }
  }
  const until = form.querySelector('[name="recurrence-until"]')?.value || null;
  return normalizeRecurrence({
    freq, interval, weekdays, until,
    exdates: existing && existing.exdates ? existing.exdates : []
  });
}

function submitTaskForm(form) {
  const editing = form.dataset.mode === 'edit';
  const originalDate = form.dataset.originalDate;
  const taskId = form.dataset.taskId;
  const textInput = form.querySelector('[name="text"]');
  const errorEl = form.querySelector('#task-text-error');
  const rawText = textInput ? textInput.value.trim() : '';

  if (!rawText) {
    if (errorEl) errorEl.hidden = false;
    if (textInput) {
      textInput.setAttribute('aria-invalid', 'true');
      textInput.focus();
    }
    return;
  }
  if (errorEl) errorEl.hidden = true;
  if (textInput) textInput.removeAttribute('aria-invalid');

  const dateInput = form.querySelector('[name="date"]');
  const dateValue = dateInput ? dateInput.value : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
    showToast('Geçerli bir tarih seç.', 'info');
    if (dateInput) dateInput.focus();
    return;
  }
  const timeValue = form.querySelector('[name="time"]')?.value || null;
  const priorityValue = form.querySelector('[name="priority"]:checked')?.value || 'medium';
  const tagsValue = uniqueTags(form.querySelector('[name="tags"]')?.value || '');
  const layerValue = form.querySelector('[name="layer"]')?.value || 'personal';
  const locationValue = String(form.querySelector('[name="location"]')?.value || '').trim().slice(0, 300);
  const noteValue = String(form.querySelector('[name="note"]')?.value || '').slice(0, 2000);
  const reminderValue = normalizeReminder(form.querySelector('[name="reminder"]')?.value);

  if (!editing) {
    addTask(dateValue, {
      text: rawText, time: timeValue, priority: priorityValue, tags: tagsValue, status: 'todo',
      layer: layerValue, location: locationValue, note: noteValue,
      recurrence: readRecurrenceFromForm(form, null), reminder: reminderValue
    });
    selectedDate = dateValue;
    closeModal();
    paint();
    persist(0);
    tickReminders();
    showToast('Görev eklendi.', 'success');
    return;
  }

  const statusValue = form.querySelector('[name="status"]')?.value || 'todo';
  const oldDay = state.days[originalDate];
  const task = oldDay ? oldDay.tasks.find((candidate) => candidate.id === taskId) : null;
  if (!task) {
    closeModal();
    showToast('Görev bulunamadı.', 'error');
    return;
  }
  const oldStatus = task.status;

  if (dateValue !== originalDate) {
    oldDay.tasks = oldDay.tasks.filter((candidate) => candidate.id !== taskId);
    ensureDay(dateValue).tasks.push(task);
    cleanupDay(originalDate);
  }
  if (oldStatus === 'postponed' && statusValue !== 'postponed') {
    removePendingMigratedCopies(task);
  }

  const recurrenceValue = readRecurrenceFromForm(form, task.recurrence);
  task.text = rawText.slice(0, 400);
  task.priority = PRIORITIES[priorityValue] ? priorityValue : 'medium';
  task.time = timeValue;
  task.tags = tagsValue;
  task.layer = TASK_LAYERS.includes(layerValue) ? layerValue : 'personal';
  task.location = locationValue;
  task.note = noteValue;
  task.reminder = reminderValue;
  task.recurrence = recurrenceValue;
  if (recurrenceValue) {
    task.recurrenceOriginId = null;
    task.recurrenceOriginDate = null;
  }
  task.status = STATUSES[statusValue] ? statusValue : 'todo';
  if (task.status === 'done') {
    if (oldStatus !== 'done' || !task.completedAt) task.completedAt = new Date().toISOString();
  } else {
    task.completedAt = null;
  }
  if (task.status !== 'postponed') task.migratedTo = null;

  selectedDate = dateValue;
  closeModal();
  paint();
  persist(0);
  tickReminders();
  showToast('Görev güncellendi.', 'success');
}

/* ── Doğum günü yönetimi ──────────────────────────────────── */

function openBirthdayModal() {
  const currentYear = new Date().getFullYear();
  const list = [...(state.birthdays || [])].sort((a, b) => a.birthDate.slice(5).localeCompare(b.birthDate.slice(5)));
  const rows = list.length > 0
    ? `<ul class="bday-list">${list.map((item) => {
        const birthYear = Number(item.birthDate.slice(0, 4));
        const age = Math.max(0, currentYear - birthYear);
        return `<li class="bday-item">
          <span class="bday-item-icon" aria-hidden="true">${icon('cake')}</span>
          <div class="bday-item-body"><strong>${escapeHtml(item.name)}</strong><span>${formatFullDate(item.birthDate)} · ${age === 0 ? 'Bu yıl doğdu' : `${age} yaşında`}</span>${item.note ? `<small>${escapeHtml(item.note)}</small>` : ''}</div>
          <button class="icon-btn goal-del" type="button" data-action="delete-birthday" data-id="${escapeHtml(item.id)}" title="Doğum gününü sil" aria-label="${escapeHtml(item.name)} doğum gününü sil">${icon('x')}</button>
        </li>`;
      }).join('')}</ul>`
    : '<p class="empty-hint">Henüz doğum günü kaydı yok. Kişi adı ve doğum tarihini ekle; her yıl pasta ikonuyla hatırlansın.</p>';

  openModal({
    overline: 'Özel Modül',
    title: 'Doğum Günleri',
    size: 'lg',
    className: 'birthday-modal',
    body: `<p class="modal-lead">Doğum günleri her yıl otomatik tekrarlar; o yıl kaç yaşına girileceği hesaplanır ve pasta ikonuyla gösterilir.</p>
      ${rows}
      <form id="birthday-form" class="form-stack birthday-form" autocomplete="off">
        <div class="form-row form-row-2">
          <div class="field"><label for="bday-name">Kişi adı</label><input id="bday-name" name="name" type="text" maxlength="120" required placeholder="ör. Ayşe Yılmaz" data-autofocus autocomplete="off"></div>
          <div class="field"><label for="bday-date">Doğum tarihi</label><input id="bday-date" name="birthDate" type="date" required></div>
        </div>
        <div class="field"><label for="bday-note">Not <span class="label-hint">isteğe bağlı</span></label><input id="bday-note" name="note" type="text" maxlength="300" placeholder="ör. Çiçek gönder" autocomplete="off"></div>
      </form>`,
    footer: `<div class="modal-foot-left"><button class="btn btn-soft" type="button" data-action="close-modal">Kapat</button></div>
      <div class="modal-foot-right"><button class="btn btn-primary" type="submit" form="birthday-form">${icon('plus')} Doğum Günü Ekle</button></div>`
  });
}

function submitBirthdayForm(form) {
  const name = String(form.querySelector('[name="name"]')?.value || '').trim();
  const birthDate = form.querySelector('[name="birthDate"]')?.value || '';
  const note = String(form.querySelector('[name="note"]')?.value || '').trim().slice(0, 300);
  if (!name) {
    showToast('Kişi adı yaz.', 'info');
    form.querySelector('[name="name"]')?.focus();
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
    showToast('Geçerli bir doğum tarihi seç.', 'info');
    form.querySelector('[name="birthDate"]')?.focus();
    return;
  }
  state.birthdays = Array.isArray(state.birthdays) ? state.birthdays : [];
  state.birthdays.push({ id: makeId('bday'), name: name.slice(0, 120), birthDate, note });
  closeModal();
  paint();
  persist(0);
  showToast(`${name} için doğum günü eklendi.`, 'success');
}

function deleteBirthday(id) {
  const before = (state.birthdays || []).length;
  state.birthdays = (state.birthdays || []).filter((item) => item.id !== id);
  if (state.birthdays.length === before) return;
  closeModal({ restoreFocus: false });
  paint();
  persist(0);
  openBirthdayModal();
  showToast('Doğum günü silindi.', 'info');
}

/* ── Paylaşım, kopyalama ve hatırlatıcı denetimi ──────────── */

async function copyFromButton(button) {
  const value = button.dataset.copy || '';
  if (!value) return;
  const label = button.dataset.copyLabel || 'Kopyala';
  const ok = await copyText(value);
  if (ok) {
    const prefix = label.replace(/\s*Kopyala\s*$/i, '').trim() || 'Bilgi';
    showToast(`${prefix} kopyalandı.`, 'success');
  } else {
    showToast('Panoya kopyalanamadı.', 'error');
  }
}

async function shareTask(date, taskId) {
  const task = taskLookup(date, taskId);
  if (!task) {
    showToast('Paylaşılacak görev bulunamadı.', 'error');
    return;
  }
  const payload = buildSharePayload(task, formatLongWithDay(date));
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: payload.title, text: payload.text, url: payload.url || undefined });
      showToast('Etkinlik paylaşıldı.', 'success');
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
  }
  const copied = await copyText(payload.text);
  showToast(copied ? 'Paylaşım desteklenmedi; etkinlik metni kopyalandı.' : 'Etkinlik paylaşılamadı.', copied ? 'info' : 'error');
}

function collectReminderEvents(now = new Date()) {
  const masters = allRecurringMasters();
  const today = toDateStr(now);
  const start = addDays(today, -1);
  const end = addDays(today, 14);
  const list = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 20) {
    for (const task of getTasksForDate(cursor, masters)) {
      if (!task.time || task.status !== 'todo') continue;
      if (normalizeReminder(task.reminder) === null) continue;
      list.push({ key: task.id, id: task.id, date: cursor, time: task.time, title: task.text, reminder: task.reminder });
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return list;
}

function tickReminders() {
  try {
    const events = collectReminderEvents(new Date());
    const result = processDueReminders(events, new Date(), reminderStore);
    reminderStore = result.store;
    saveReminderStore(reminderStore);
    if (result.due.length === 0) return;
    for (const item of result.due) {
      const key = item.key;
      if (!activeReminders.some((entry) => entry.key === key)) activeReminders.push({ ...item, key });
      showNativeNotification('Kağıt Ajanda Pro', {
        body: `${item.title} · ${item.date} ${item.time}`,
        tag: key
      });
    }
    refreshReminderSlot();
    showToast(`Hatırlatıcı: ${result.due.map((item) => item.title).join(', ')}`, 'info');
  } catch (error) {
    console.warn('Hatırlatıcı denetimi başarısız:', error);
  }
}

function tickCountdowns() {
  const nodes = document.querySelectorAll('[data-countdown][data-date][data-time]');
  for (const node of nodes) {
    const at = buildEventDate(node.dataset.date, node.dataset.time);
    if (!at) continue;
    const ms = at.getTime() - Date.now();
    node.textContent = formatCountdown(ms);
    node.classList.toggle('is-soon', ms >= 0 && ms < 10 * 60000);
    node.classList.toggle('is-now', ms <= 0 && ms > -60000);
  }
}

function refreshCountdownBars() {
  document.querySelectorAll('.countdown-bar').forEach((bar) => {
    bar.outerHTML = countdownBarTemplate();
  });
}

async function requestNotificationsFromUser() {
  const result = await requestNotificationPermission();
  if (result === 'granted') showToast('Tarayıcı bildirimleri açıldı.', 'success');
  else if (result === 'denied') showToast('Bildirim izni reddedildi.', 'info');
  else if (result === 'unsupported') showToast('Bu tarayıcı bildirimleri desteklemiyor.', 'info');
  else showToast('Bildirim izni verilmedi.', 'info');
  refreshCountdownBars();
}

function snoozeActiveReminder(key, minutes) {
  reminderStore = snoozeReminder(reminderStore, key, minutes, new Date());
  saveReminderStore(reminderStore);
  activeReminders = activeReminders.filter((item) => item.key !== key);
  refreshReminderSlot();
  showToast(minutes >= 60 ? 'Hatırlatıcı 1 saat ertelendi.' : `Hatırlatıcı ${minutes} dakika ertelendi.`, 'info');
}

function dismissActiveReminder(key) {
  activeReminders = activeReminders.filter((item) => item.key !== key);
  refreshReminderSlot();
}

/* ── iCalendar (.ics) dışa/içe aktarma ───────────────────── */

function icsEventFromTask(date, task) {
  const conf = parseConferenceInfo(task);
  const descriptionParts = [];
  if (task.note) descriptionParts.push(task.note);
  if (conf && conf.phone) descriptionParts.push(`Tel: ${conf.phone}${conf.pin ? ` PIN: ${conf.pin}` : ''}`);
  if (task.tags.length > 0) descriptionParts.push(`#${task.tags.join(' #')}`);
  return {
    id: task.id,
    date,
    time: task.time,
    allDay: !task.time,
    text: task.text,
    description: descriptionParts.join('\n'),
    location: task.location || '',
    url: conf && conf.url ? conf.url : '',
    recurrence: task.recurrence ? { rule: task.recurrence, startDate: date } : null,
    reminder: task.reminder,
    categories: [layerLabel(taskLayer(task)), ...task.tags]
  };
}

function gatherIcsEvents() {
  const events = [];
  for (const [date, day] of Object.entries(state.days)) {
    if (!day || !Array.isArray(day.tasks)) continue;
    for (const task of day.tasks) {
      if (!task || !task.text) continue;
      events.push(icsEventFromTask(date, task));
    }
  }
  return events;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportIcsFile() {
  try {
    const events = gatherIcsEvents();
    if (events.length === 0) {
      showToast('Dışa aktarılacak etkinlik yok.', 'info');
      return;
    }
    const textValue = buildIcs(events, { calendarName: 'Kağıt Ajanda Pro' });
    downloadBlob(new Blob([textValue], { type: 'text/calendar;charset=utf-8' }), `kagit-ajanda-${todayStr()}.ics`);
    showToast(`${events.length} etkinlik .ics olarak indirildi.`, 'success');
    closeModal({ restoreFocus: false });
  } catch (error) {
    console.error('ICS dışa aktarma hatası:', error);
    showToast('iCalendar dosyası oluşturulamadı.', 'error');
  }
}

async function handleImportIcsFile(file) {
  try {
    const content = await file.text();
    const events = parseIcs(content);
    closeModal({ restoreFocus: false });
    const accepted = await confirmAction({
      overline: 'iCalendar İçe Aktarma',
      title: 'Etkinlikler ajandaya eklensin mi?',
      message: `“${file.name}” dosyasında ${events.length} etkinlik bulundu. Etkinlikler mevcut günlere eklenir; mevcut kayıtların korunur.`,
      confirmLabel: 'İçe Aktar',
      cancelLabel: 'Vazgeç',
      danger: false
    });
    if (!accepted) return;
    let added = 0;
    for (const event of events) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date || '')) continue;
      const noteParts = [];
      if (event.description && event.description !== event.text) noteParts.push(event.description);
      if (event.url && !String(event.location || '').includes(event.url) && !noteParts.join(' ').includes(event.url)) {
        noteParts.push(event.url);
      }
      let layer = 'personal';
      for (const category of event.categories || []) {
        const folded = category.toLocaleLowerCase('tr-TR');
        if (folded === 'iş' || folded === 'work') layer = 'work';
        else if (folded === 'aile' || folded === 'family') layer = 'family';
        else if (folded === 'kişisel' || folded === 'personal') layer = 'personal';
      }
      const tags = (event.categories || []).filter((category) => !['Kişisel', 'İş', 'Aile', 'personal', 'work', 'family'].includes(category));
      const created = addTask(event.date, {
        text: event.text, time: event.time, priority: 'medium', tags, status: 'todo',
        layer, location: event.location, note: noteParts.join('\n'),
        recurrence: event.recurrence, reminder: event.reminder
      });
      if (created) added += 1;
    }
    if (added === 0) {
      showToast('İçe aktarılabilir etkinlik bulunamadı.', 'info');
      return;
    }
    const firstDate = events.map((event) => event.date).filter(Boolean).sort()[0];
    selectedDate = firstDate || todayStr();
    currentView = 'day';
    paint({ animate: true });
    persist(0);
    tickReminders();
    window.scrollTo({ top: 0, behavior: 'auto' });
    showToast(`${added} etkinlik iCalendar dosyasından eklendi.`, 'success');
  } catch (error) {
    console.error('ICS içe aktarma hatası:', error);
    showToast(error && error.message ? error.message : 'iCalendar dosyası içe aktarılamadı.', 'error');
  } finally {
    if (els.importIcsFile) els.importIcsFile.value = '';
  }
}

/* ── Yedekleme ve veri yönetimi ────────────────────────────── */

function openBackupModal() {
  const info = getStorageInfo();
  const daysCount = Object.keys(state.days).length;
  const taskCount = Object.values(state.days).reduce((sum, day) => sum + day.tasks.length, 0);
  const goalCount = Object.values(state.monthGoals).reduce((sum, goals) => sum + goals.length, 0);
  const birthdayCount = (state.birthdays || []).length;
  const lastSaved = info.updatedAt ? formatDateTime(info.updatedAt) : 'Henüz kayıt yok';

  openModal({
    overline: 'Yerel Veri',
    title: 'Yedekleme & Veri',
    size: 'lg',
    className: 'backup-modal',
    body: `<div class="backup-hero">
        <div class="backup-hero-icon">${icon('backup')}</div>
        <div><strong>Verilerin bu cihazda güvende.</strong><p>Kağıt Ajanda Pro sunucusuz çalışır. Kayıtların IndexedDB’ye yazılır ve localStorage üzerinde aynalanır; hiçbir veri dışarı gönderilmez.</p></div>
      </div>
      <dl class="data-stats">
        <div><dt>Depolama</dt><dd>${storageModeLabel(info.mode)}</dd></div>
        <div><dt>Şema sürümü</dt><dd>v${info.schemaVersion}</dd></div>
        <div><dt>Kayıtlı gün</dt><dd>${daysCount}</dd></div>
        <div><dt>Görev / hedef</dt><dd>${taskCount} / ${goalCount}</dd></div>
        <div><dt>Doğum günü</dt><dd>${birthdayCount}</dd></div>
        <div><dt>Son kayıt</dt><dd>${escapeHtml(lastSaved)}</dd></div>
      </dl>
      <div class="backup-grid">
        <button class="backup-action" type="button" data-action="export-backup">
          <span class="backup-action-icon">${icon('download')}</span>
          <span class="backup-action-text"><strong>JSON Yedek İndir</strong><small>Tüm günleri, görevleri, notları ve hedefleri tek dosyada dışa aktar.</small></span>
        </button>
        <button class="backup-action" type="button" data-action="import-backup">
          <span class="backup-action-icon">${icon('upload')}</span>
          <span class="backup-action-text"><strong>JSON Yedek Yükle</strong><small>Daha önce indirdiğin bir yedeği bu cihaza geri yükle.</small></span>
        </button>
        <button class="backup-action backup-action-ics" type="button" data-action="export-ics">
          <span class="backup-action-icon">${icon('calendar')}</span>
          <span class="backup-action-text"><strong>iCalendar (.ics) Dışa Aktar</strong><small>Tüm etkinlik ve görevleri Google Takvim, Exchange veya Apple Takvim ile uyumlu .ics dosyası olarak indir.</small></span>
        </button>
        <button class="backup-action backup-action-ics" type="button" data-action="import-ics">
          <span class="backup-action-icon">${icon('upload')}</span>
          <span class="backup-action-text"><strong>iCalendar (.ics) İçe Aktar</strong><small>Google Takvim, Exchange veya Apple Takvim’den aldığın .ics dosyasındaki etkinlikleri ajandaya ekle.</small></span>
        </button>
      </div>
      <p class="form-hint">JSON içe aktarma mevcut verilerin yerine koyar; .ics içe aktarma mevcut kayıtları korur. Yüklemeden önce onay istenir.</p>
      <div class="backup-danger">
        <div><strong>Bu cihazdaki ajandayı sıfırla</strong><small>Tüm günler, görevler, notlar ve hedefler silinir.</small></div>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-action="reset-data">${icon('trash')} Sıfırla</button>
      </div>`
  });
}

function exportBackup() {
  try {
    const payload = buildBackup(state);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kagit-ajanda-yedek-${todayStr()}.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('JSON yedek indirildi.', 'success');
    closeModal({ restoreFocus: false });
  } catch (error) {
    console.error('Yedek dışa aktarma hatası:', error);
    showToast('Yedek indirilemedi.', 'error');
  }
}

async function handleImportFile(file) {
  try {
    const content = await file.text();
    const imported = parseBackup(content);
    closeModal({ restoreFocus: false });

    const dayCount = Object.keys(imported.days).length;
    const taskCount = Object.values(imported.days).reduce((sum, day) => sum + day.tasks.length, 0);
    const accepted = await confirmAction({
      overline: 'Yedek İçe Aktarma',
      title: 'Mevcut veriler değiştirilsin mi?',
      message: `“${file.name}” dosyasında ${dayCount} gün ve ${taskCount} görev bulundu. Bu işlem mevcut ajanda verilerinin yerine yedekteki verileri koyar.`,
      confirmLabel: 'Yedeği Yükle',
      cancelLabel: 'Vazgeç',
      danger: true
    });
    if (!accepted) return;

    state = imported;
    selectedDate = todayStr();
    currentView = 'day';
    applyTheme(state.settings.theme, { persistChange: false });
    paint({ animate: true });
    persist(0);
    window.scrollTo({ top: 0, behavior: 'auto' });
    showToast(`Yedek içe aktarıldı: ${dayCount} gün, ${taskCount} görev.`, 'success');
  } catch (error) {
    console.error('Yedek içe aktarma hatası:', error);
    showToast(error && error.message ? error.message : 'Yedek içe aktarılamadı.', 'error');
  } finally {
    if (els.importFile) els.importFile.value = '';
  }
}

async function resetAllData() {
  closeModal({ restoreFocus: false });
  const accepted = await confirmAction({
    overline: 'Dikkat',
    title: 'Tüm ajanda verileri silinsin mi?',
    message: 'Bu cihazdaki tüm günler, görevler, notlar, aylık hedefler ve tema tercihi kalıcı olarak silinecek. Bu işlem geri alınamaz.',
    confirmLabel: 'Evet, tümünü sil',
    cancelLabel: 'Vazgeç',
    danger: true
  });
  if (!accepted) return;

  state = createEmptyState();
  selectedDate = todayStr();
  currentView = 'day';
  reminderStore = { fired: {}, snoozed: {} };
  saveReminderStore(reminderStore);
  activeReminders = [];
  applyTheme('ivory', { persistChange: false });
  if (modalState) closeModal({ restoreFocus: false });
  paint({ animate: true });
  persist(0);
  window.scrollTo({ top: 0, behavior: 'auto' });
  showToast('Tüm veriler sıfırlandı.', 'info');
}

/* ── Eylem yönlendirici (data-action) ──────────────────────── */

function handleAction(element) {
  const action = element.dataset.action;
  const date = element.dataset.date || selectedDate;
  const taskId = element.dataset.taskId || '';

  switch (action) {
    case 'prev-day':
      selectedDate = addDays(selectedDate, -1);
      paint({ animate: true });
      break;
    case 'next-day':
      selectedDate = addDays(selectedDate, 1);
      paint({ animate: true });
      break;
    case 'go-today':
    case 'go-this-week':
    case 'go-this-month':
    case 'go-this-year':
      selectedDate = todayStr();
      paint({ animate: true });
      break;
    case 'prev-week':
      selectedDate = addDays(selectedDate, -weekSpan());
      paint({ animate: true });
      break;
    case 'next-week':
      selectedDate = addDays(selectedDate, weekSpan());
      paint({ animate: true });
      break;
    case 'prev-month':
      selectedDate = addMonths(selectedDate, -1);
      paint({ animate: true });
      break;
    case 'next-month':
      selectedDate = addMonths(selectedDate, 1);
      paint({ animate: true });
      break;
    case 'prev-year':
      selectedDate = addYears(selectedDate, -1);
      paint({ animate: true });
      break;
    case 'next-year':
      selectedDate = addYears(selectedDate, 1);
      paint({ animate: true });
      break;
    case 'set-week-span': {
      const span = Number(element.dataset.span);
      if (!WEEK_SPANS.includes(span)) break;
      state.settings.weekSpan = span;
      paint();
      persist(0);
      break;
    }
    case 'set-calendar-mode': {
      const mode = element.dataset.mode === 'bar' ? 'bar' : 'text';
      state.settings.calendarMode = mode;
      paint();
      persist(0);
      break;
    }
    case 'toggle-layer': {
      const layerKey = element.dataset.layer;
      if (!LAYER_META[layerKey]) break;
      const layers = state.settings.layers || {};
      layers[layerKey] = layers[layerKey] === false;
      state.settings.layers = layers;
      commit(`${LAYER_META[layerKey].label} katmanı ${layers[layerKey] ? 'gösterildi' : 'gizlendi'}.`, 'info');
      break;
    }
    case 'peek-day': {
      const nowMs = Date.now();
      if (lastPeek.date === date && nowMs - lastPeek.at < 380) {
        lastPeek = { date: '', at: 0 };
        selectedDate = date;
        currentView = 'day';
        paint({ animate: true });
        window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      } else {
        lastPeek = { date, at: nowMs };
        renderQuickPeek(date, element);
      }
      break;
    }
    case 'close-quick-peek':
      closeQuickPeek();
      break;
    case 'quick-peek-add':
      closeQuickPeek({ silent: true });
      openTaskModal({ date });
      break;
    case 'open-day':
      closeQuickPeek({ silent: true });
      selectedDate = date;
      currentView = 'day';
      paint({ animate: true });
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      break;
    case 'new-task':
      closeQuickPeek({ silent: true });
      openTaskModal({ date });
      break;
    case 'add-at':
      openTaskModal({ date, time: element.dataset.time || '' });
      break;
    case 'edit-task': {
      let targetId = taskId;
      if (!findTask(date, taskId)) {
        const copy = materializeRecurringOccurrence(date, taskId);
        if (copy) {
          targetId = copy.id;
          paint();
          persist(0);
        }
      }
      openTaskModal({ date, taskId: targetId });
      break;
    }
    case 'delete-task':
      closeModal({ restoreFocus: false });
      deleteTask(date, taskId);
      break;
    case 'toggle-task':
      toggleTaskDone(date, taskId);
      break;
    case 'carry-task':
      carryTask(date, taskId, element.dataset.to || addDays(date, 1));
      break;
    case 'cancel-task':
      cancelTask(date, taskId);
      break;
    case 'restore-task':
      restoreTask(date, taskId);
      break;
    case 'carry-all':
      carryAllPending(date);
      break;
    case 'toggle-goal':
      toggleTopGoal(Number(element.dataset.index));
      break;
    case 'set-mood':
      setMood(Number(element.dataset.value));
      break;
    case 'set-energy':
      setEnergy(Number(element.dataset.value));
      break;
    case 'toggle-month-goal':
      toggleMonthGoal(element.dataset.month, element.dataset.id);
      break;
    case 'delete-month-goal':
      deleteMonthGoal(element.dataset.month, element.dataset.id);
      break;
    case 'open-birthday-modal':
      openBirthdayModal();
      break;
    case 'delete-birthday':
      deleteBirthday(element.dataset.id || '');
      break;
    case 'copy-text':
      copyFromButton(element);
      break;
    case 'share-task':
      shareTask(date, taskId);
      break;
    case 'request-notifications':
      requestNotificationsFromUser();
      break;
    case 'snooze-reminder':
      snoozeActiveReminder(element.dataset.key || '', Number(element.dataset.minutes) || 10);
      break;
    case 'dismiss-reminder':
      dismissActiveReminder(element.dataset.key || '');
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'clear-search':
      clearSearch();
      break;
    case 'open-search-result':
      openSearchResult(element.dataset);
      break;
    case 'choose-theme': {
      const theme = element.dataset.theme;
      if (THEMES.includes(theme)) {
        applyTheme(theme, { persistChange: true });
        closeModal();
        showToast(`Tema: ${THEME_META[theme].label}`, 'success');
      }
      break;
    }
    case 'wx-toggle-loc': {
      weather.pickerOpen = !weather.pickerOpen;
      refreshWeatherUI({ preservePicker: true });
      if (weather.pickerOpen) {
        const input = document.getElementById('wx-city-input');
        if (input) input.focus({ preventScroll: true });
      }
      break;
    }
    case 'wx-refresh':
      refreshWeather({ force: true, notify: true });
      break;
    case 'wx-use-gps':
      useGpsLocation();
      break;
    case 'wx-use-default':
      setWeatherLocation({ ...DEFAULT_LOCATION });
      break;
    case 'wx-pick-city':
      setWeatherLocation({
        name: element.dataset.name || 'Şehir',
        admin1: element.dataset.admin1 || '',
        country: element.dataset.country || '',
        latitude: Number(element.dataset.lat),
        longitude: Number(element.dataset.lon),
        source: 'city'
      });
      break;
    case 'export-backup':
      exportBackup();
      break;
    case 'import-backup':
      if (els.importFile) els.importFile.click();
      break;
    case 'export-ics':
      exportIcsFile();
      break;
    case 'import-ics':
      if (els.importIcsFile) els.importIcsFile.click();
      break;
    case 'reset-data':
      resetAllData();
      break;
    default:
      break;
  }
}

/* ── Yazdırma / PDF ────────────────────────────────────────── */

function printTaskItem(task, withTime = true) {
  const status = STATUSES[task.status] || STATUSES.todo;
  const priorityLabel = task.priority === 'high' ? 'Yüksek öncelik' : task.priority === 'low' ? 'Düşük öncelik' : '';
  const statusNote = task.status === 'postponed'
    ? (task.migratedTo ? `→ ${formatShortDate(task.migratedTo)}` : 'Ertelendi')
    : task.status === 'cancelled' ? 'İptal edildi' : '';
  const meta = [priorityLabel, statusNote].filter(Boolean).join(' · ');
  const tags = task.tags.map((tag) => `#${escapeHtml(tag)}`).join(' ');

  return `<li class="print-task pstate-${task.status} pprio-${task.priority}">
    <span class="print-mark">${status.mark}</span>
    <span class="print-task-text">${withTime && task.time ? `<b>${task.time}</b> ` : ''}${escapeHtml(task.text)}${tags ? ` <span class="print-tag">${tags}</span>` : ''}</span>
    ${meta ? `<span class="print-meta">${meta}</span>` : ''}
  </li>`;
}

function buildDayPrintHtml(paper) {
  const date = selectedDate;
  const day = getDay(date);
  const stats = getDayStats(day, date);
  const mood = moodFor(day.mood);
  const printTasks = getVisibleTasksForDate(date);
  const scheduled = sortTasks(printTasks.filter((task) => task.time));
  const unscheduled = sortTasks(printTasks.filter((task) => !task.time));
  const allTasks = [...scheduled, ...unscheduled];
  const goals = day.top3;

  const tasksHtml = allTasks.length > 0
    ? `<ul class="print-tasks">${allTasks.map((task) => printTaskItem(task)).join('')}</ul>`
    : '<p class="print-empty">Bu gün için henüz görev eklenmemiş.</p>';

  const notesHtml = day.notes.trim()
    ? day.notes.trim().split(/\r?\n/).map((line) => `<p>${line.trim() ? escapeHtml(line) : '&nbsp;'}</p>`).join('')
    : '<p class="print-empty">Not eklenmemiş.</p>';

  return `<article class="print-page print-${paper} print-day">
    <header class="print-head">
      <div class="print-brand"><span class="print-seal">KA</span><div><strong>Kağıt Ajanda Pro</strong><small>Günlük Plan Sayfası</small></div></div>
      <div class="print-date"><span>${weekdayLong(date)}</span><strong>${formatFullDate(date)}</strong></div>
    </header>
    ${buildPrintAlmanacWeatherHtml(date)}

    <section class="print-block">
      <h2>Günün Top 3’ü</h2>
      <ol class="print-goals">
        ${goals.map((goal, index) => `<li><span class="print-box">${goal.done ? '×' : ''}</span><span class="print-goal-num">${index + 1}.</span><span class="${goal.done ? 'print-done' : ''}">${escapeHtml(goal.text || '—')}</span></li>`).join('')}
      </ol>
    </section>

    <div class="print-cols">
      <section class="print-block print-schedule">
        <h2>Saatlik Plan ve Görevler</h2>
        ${tasksHtml}
        <p class="print-legend"><b>•</b> Açık &nbsp; <b>×</b> Tamamlandı &nbsp; <b>›</b> Ertelendi &nbsp; <b>–</b> İptal</p>
      </section>
      <aside class="print-side">
        <section class="print-block">
          <h2>Günün Özeti</h2>
          <p class="print-summary">${escapeHtml(summarySentence(day))}</p>
          <div class="print-stats">
            <span><b>${stats.done}</b> Tamamlanan</span>
            <span><b>${stats.todo}</b> Bekleyen</span>
            <span><b>${stats.postponed}</b> Ertelenen</span>
            <span><b>${stats.cancelled}</b> İptal</span>
          </div>
          ${day.summary.trim() ? `<p class="print-user-summary"><em>“${escapeHtml(day.summary.trim())}”</em></p>` : ''}
        </section>
        <section class="print-block">
          <h2>Ruh Hali & Enerji</h2>
          <p class="print-mood">Ruh hali: <b>${mood ? `${mood.emoji} ${mood.label}` : 'Belirtilmedi'}</b><br>Enerji: <b>${day.energy != null ? `${day.energy}/5` : 'Belirtilmedi'}</b></p>
        </section>
      </aside>
    </div>

    <section class="print-block print-notes">
      <h2>Günün Notları</h2>
      <div class="print-notes-body">${notesHtml}</div>
    </section>

    <footer class="print-foot"><span>Kağıt Ajanda Pro</span><span>${formatLongWithDay(todayStr())} tarihinde oluşturuldu</span></footer>
  </article>`;
}

function buildWeekPrintHtml(paper) {
  const today = todayStr();
  const weekStart = startOfWeek(selectedDate);
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  let done = 0;
  let total = 0;

  const sections = days.map((date) => {
    const day = getDay(date);
    const stats = getDayStats(day, date);
    done += stats.done;
    total += stats.total;
    const tasks = sortTasks(getVisibleTasksForDate(date));
    const goals = day.top3.filter((goal) => goal.text.trim() !== '');
    const mood = moodFor(day.mood);
    const hasAny = dayHasContent(day);
    const notes = day.notes.trim();

    return `<section class="print-week-day">
      <header class="print-week-dayhead">
        <h3>${weekdayLong(date)} <span>${formatShortDate(date)}</span></h3>
        <div class="print-week-head-right">
          ${buildPrintWeekWeatherHtml(date)}
          ${date === today ? '<span class="print-today">Bugün</span>' : ''}
        </div>
      </header>
      ${buildPrintWeekAlmanacHtml(date)}
      <div class="print-week-meta">
        <span>Görev: <b>${stats.total > 0 ? `${stats.done}/${stats.total}` : '—'}</b></span>
        ${mood ? `<span>Ruh hali: <b>${mood.emoji} ${mood.label}</b></span>` : ''}
        ${day.energy != null ? `<span>Enerji: <b>${day.energy}/5</b></span>` : ''}
      </div>
      ${goals.length > 0 ? `<ul class="print-week-goals">${goals.map((goal) => `<li class="${goal.done ? 'print-done' : ''}"><b>${goal.done ? '×' : '•'}</b> ${escapeHtml(goal.text)}</li>`).join('')}</ul>` : ''}
      ${tasks.length > 0 ? `<ul class="print-tasks print-week-tasks">${tasks.map((task) => printTaskItem(task)).join('')}</ul>` : `<p class="print-empty">${hasAny ? 'Görev eklenmemiş.' : 'Boş gün.'}</p>`}
      ${notes ? `<p class="print-week-notes"><b>Not:</b> ${escapeHtml(notes.replace(/\s+/g, ' ').slice(0, 280))}${notes.length > 280 ? '…' : ''}</p>` : ''}
    </section>`;
  }).join('');

  return `<article class="print-page print-${paper} print-week">
    <header class="print-head">
      <div class="print-brand"><span class="print-seal">KA</span><div><strong>Kağıt Ajanda Pro</strong><small>Haftalık Bakış Özeti</small></div></div>
      <div class="print-date"><span>Haftalık Bakış</span><strong>${formatWeekRange(weekStart)}</strong></div>
    </header>
    <p class="print-week-summary">Bu hafta <b>${done}/${total}</b> görev tamamlandı · <b>${Math.max(0, total - done)}</b> görev yolda.</p>
    <div class="print-week-grid">${sections}</div>
    <footer class="print-foot"><span>Kağıt Ajanda Pro</span><span>${formatLongWithDay(today)} tarihinde oluşturuldu</span></footer>
  </article>`;
}

function ensurePrintStyle(paper) {
  let styleEl = document.getElementById('print-page-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'print-page-style';
    styleEl.media = 'print';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = paper === 'a5'
    ? '@page { size: A5 portrait; margin: 8mm; }'
    : '@page { size: A4 portrait; margin: 12mm; }';
}

function openPrint(scope, paper) {
  ensurePrintStyle(paper);
  els.printRoot.innerHTML = scope === 'week' ? buildWeekPrintHtml(paper) : buildDayPrintHtml(paper);
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        window.print();
      } catch (error) {
        console.error('Yazdırma hatası:', error);
        showToast('Yazdırma penceresi açılamadı.', 'error');
      }
    }, 80);
  });
}

function openPrintModal() {
  const date = selectedDate;
  const weekStart = startOfWeek(date);
  openModal({
    overline: 'Yazdırma Atölyesi',
    title: 'Yazdır veya PDF Kaydet',
    size: 'md',
    className: 'print-modal',
    body: `<form id="print-form" class="form-stack">
      <fieldset class="field">
        <legend>Ne yazdırılsın?</legend>
        <div class="choice-grid">
          <label class="choice-card">
            <input type="radio" name="scope" value="day" checked>
            <span class="choice-body"><span class="choice-icon">${icon('sun')}</span><span><strong>Günlük Sayfa</strong><small>${formatLongWithDay(date)}</small></span></span>
          </label>
          <label class="choice-card">
            <input type="radio" name="scope" value="week">
            <span class="choice-body"><span class="choice-icon">${icon('columns')}</span><span><strong>Haftalık Özet</strong><small>${formatWeekRange(weekStart)}</small></span></span>
          </label>
        </div>
      </fieldset>
      <fieldset class="field">
        <legend>Kağıt boyutu</legend>
        <div class="segmented paper-options">
          <label class="seg-option"><input type="radio" name="paper" value="a4" checked><span>A4 <small>210 × 297 mm</small></span></label>
          <label class="seg-option"><input type="radio" name="paper" value="a5"><span>A5 <small>148 × 210 mm</small></span></label>
        </div>
      </fieldset>
      <div class="print-note">${icon('print')}<p>Yazdır penceresinde yazıcı yerine <strong>“PDF olarak kaydet”</strong> seçeneğini seçerek belgeni kaydedebilirsin. Renkli ve temiz bir baskı düzeni otomatik hazırlanır.</p></div>
    </form>`,
    footer: `<div class="modal-foot-left"><button class="btn btn-soft" type="button" data-action="close-modal">Vazgeç</button></div>
      <div class="modal-foot-right"><button class="btn btn-primary" type="submit" form="print-form">${icon('print')} Yazdır / PDF</button></div>`
  });
}

function submitPrintForm(form) {
  const formData = new FormData(form);
  const scope = formData.get('scope') === 'week' ? 'week' : 'day';
  const paper = formData.get('paper') === 'a5' ? 'a5' : 'a4';
  closeModal({ restoreFocus: false });
  openPrint(scope, paper);
}

/* ── Form gönderimleri ─────────────────────────────────────── */

function submitQuickAdd(form) {
  const input = form.querySelector('input[name="text"]');
  if (!input) return;
  const parsed = parseQuickAdd(input.value);
  if (!parsed) {
    showToast('Görev metni yaz. İpucu: 09:30 Spor #sağlık !yüksek', 'info');
    form.classList.remove('is-shake');
    void form.offsetWidth;
    form.classList.add('is-shake');
    input.focus({ preventScroll: true });
    return;
  }
  const date = form.dataset.date || selectedDate;
  addTask(date, parsed);
  pendingFocus = input.dataset.focusId || null;
  paint();
  persist(0);
  showToast(parsed.time ? `Görev ${parsed.time} saatine eklendi.` : 'Görev eklendi.', 'success');
}

function submitMonthGoal(form) {
  const input = form.querySelector('input[name="text"]');
  const month = form.dataset.month || monthKeyOf(selectedDate);
  if (!input || !input.value.trim()) {
    showToast('Hedef metni yaz.', 'info');
    if (input) input.focus({ preventScroll: true });
    return;
  }
  addMonthGoal(month, input.value);
  pendingFocus = 'month-goal-input';
  paint();
  persist(0);
  showToast('Aylık odak hedefi eklendi.', 'success');
}

/* ── Olay yöneticileri ─────────────────────────────────────── */

function handleDocumentClick(event) {
  if (!(event.target instanceof Element)) return;

  if (event.target.matches('[data-modal-backdrop]')) {
    closeModal();
    return;
  }

  if (quickPeekDate) {
    const insidePeek = event.target.closest('#quick-peek');
    const onPeekCell = event.target.closest('.cal-cell[data-action="peek-day"]');
    if (!insidePeek && !onPeekCell) closeQuickPeek();
  }

  const searchTag = event.target.closest('[data-search-tag]');
  if (searchTag) {
    event.preventDefault();
    const input = document.getElementById('search-input');
    if (input) {
      input.value = `#${searchTag.dataset.searchTag}`;
      updateSearchResults(input.value);
      input.focus({ preventScroll: true });
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (error) { /* yoksay */ }
    }
    return;
  }

  const navButton = event.target.closest('[data-nav]');
  if (navButton) {
    switchView(navButton.dataset.nav);
    return;
  }

  const actionEl = event.target.closest('[data-action]');
  if (actionEl) {
    if (actionEl.tagName === 'A') event.preventDefault();
    handleAction(actionEl);
  }
}

function handleDocumentInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'search-input') {
    updateSearchResults(target.value);
    return;
  }
  if (target.matches('[data-notes-input]')) {
    const day = ensureDay(selectedDate);
    day.notes = target.value.slice(0, 20000);
    persist(350);
    return;
  }
  if (target.matches('[data-summary-input]')) {
    const day = ensureDay(selectedDate);
    day.summary = target.value.slice(0, 400);
    persist(350);
    return;
  }
  if (target.matches('[data-goal-input]')) {
    const day = ensureDay(selectedDate);
    const index = Number(target.dataset.index);
    if (day.top3[index]) {
      day.top3[index].text = target.value.slice(0, 160);
      persist(350);
    }
  }
}

function handleDocumentChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.matches('[name="recurrence-freq"]')) {
    syncRecurrenceFields(target.closest('#task-form'));
    return;
  }

  if (target.matches('[data-date-jump]')) {
    const value = target.value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      selectedDate = value;
      paint({ animate: true });
    } else {
      target.value = selectedDate;
    }
    return;
  }

  if (target.id === 'import-file') {
    const file = target.files && target.files[0];
    if (file) handleImportFile(file);
    else target.value = '';
    return;
  }

  if (target.id === 'import-ics-file') {
    const file = target.files && target.files[0];
    if (file) handleImportIcsFile(file);
    else target.value = '';
    return;
  }

  if (target.matches('[data-goal-input]')) {
    const day = state.days[selectedDate];
    const index = Number(target.dataset.index);
    const goal = day ? day.top3[index] : null;
    if (!goal) return;
    if (!goal.text.trim()) {
      const wasDone = goal.done;
      goal.done = false;
      cleanupDay(selectedDate);
      persist(0);
      if (wasDone) paint();
    }
  }
}

function handleDocumentSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;

  if (form.id === 'day-quick-form' || form.matches('[data-week-add]')) {
    event.preventDefault();
    submitQuickAdd(form);
    return;
  }
  if (form.id === 'month-goal-form') {
    event.preventDefault();
    submitMonthGoal(form);
    return;
  }
  if (form.id === 'task-form') {
    event.preventDefault();
    submitTaskForm(form);
    return;
  }
  if (form.id === 'birthday-form') {
    event.preventDefault();
    submitBirthdayForm(form);
    return;
  }
  if (form.id === 'wx-search-form') {
    event.preventDefault();
    submitWeatherSearch(form);
    return;
  }
  if (form.id === 'print-form') {
    event.preventDefault();
    submitPrintForm(form);
  }
}

function clearDragStyles() {
  document.querySelectorAll('.week-card.is-drag-over').forEach((element) => element.classList.remove('is-drag-over'));
  document.querySelectorAll('.week-task.is-dragging').forEach((element) => element.classList.remove('is-dragging'));
}

function handleDragStart(event) {
  if (!(event.target instanceof Element)) return;
  const row = event.target.closest('.week-task[draggable="true"]');
  if (!row) return;
  dragState = { fromDate: row.dataset.date, taskId: row.dataset.taskId };
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    try { event.dataTransfer.setData('text/plain', JSON.stringify(dragState)); } catch (error) { /* yoksay */ }
  }
  setTimeout(() => row.classList.add('is-dragging'), 0);
}

function handleDragEnd() {
  dragState = null;
  clearDragStyles();
}

function handleDragOver(event) {
  if (!(event.target instanceof Element) || !dragState) return;
  const card = event.target.closest('.week-card[data-drop-date]');
  if (!card || card.dataset.dropDate === dragState.fromDate) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.week-card.is-drag-over').forEach((element) => {
    if (element !== card) element.classList.remove('is-drag-over');
  });
  card.classList.add('is-drag-over');
}

function handleDragLeave(event) {
  if (!(event.target instanceof Element)) return;
  const card = event.target.closest('.week-card[data-drop-date]');
  if (!card) return;
  if (event.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return;
  card.classList.remove('is-drag-over');
}

function handleDrop(event) {
  if (!(event.target instanceof Element)) return;
  const card = event.target.closest('.week-card[data-drop-date]');
  if (!card) return;
  event.preventDefault();

  let payload = dragState;
  if (!payload && event.dataTransfer) {
    try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch (error) { payload = null; }
  }
  const targetDate = card.dataset.dropDate;
  dragState = null;
  clearDragStyles();
  if (!payload || !targetDate || !payload.fromDate || !payload.taskId || targetDate === payload.fromDate) return;
  carryTask(payload.fromDate, payload.taskId, targetDate);
}

function trapModalFocus(event) {
  const panel = els.modalRoot.querySelector('.modal-panel');
  if (!panel) return;
  const focusables = Array.from(panel.querySelectorAll('a[href], button:not([disabled]):not([hidden]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    .filter((element) => element.offsetParent !== null);
  if (focusables.length === 0) {
    event.preventDefault();
    panel.focus({ preventScroll: true });
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!panel.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({ preventScroll: true });
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape' && modalState) {
    event.preventDefault();
    closeModal();
    return;
  }

  if (event.key === 'Escape' && quickPeekDate) {
    event.preventDefault();
    closeQuickPeek();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (modalState && els.modalRoot.querySelector('.search-modal')) {
      const input = document.getElementById('search-input');
      if (input) input.focus({ preventScroll: true });
    } else {
      openSearchModal();
    }
    return;
  }

  if (event.key === 'Tab' && modalState) {
    trapModalFocus(event);
    return;
  }

  if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.matches('.week-task[data-week-task]')) {
    event.preventDefault();
    openTaskModal({ date: event.target.dataset.date, taskId: event.target.dataset.taskId });
  }
}

/* ── Başlatma ──────────────────────────────────────────────── */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(window.location.protocol)) return;
  navigator.serviceWorker.register('./sw.js').catch((error) => {
    console.warn('Service Worker kaydedilemedi:', error);
  });
}

function handleSwipeStart(event) {
  if (!event.touches || event.touches.length !== 1) {
    swipeState = null;
    return;
  }
  const target = event.target;
  if (target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"],.quick-peek,.wx-hourly-track')) {
    swipeState = null;
    return;
  }
  const touch = event.touches[0];
  const board = target instanceof Element ? target.closest('.week-board') : null;
  swipeState = { x: touch.clientX, y: touch.clientY, at: Date.now(), view: currentView, board };
}

function handleSwipeEnd(event) {
  if (!swipeState) return;
  const start = swipeState;
  swipeState = null;
  const touch = event.changedTouches && event.changedTouches[0];
  if (!touch) return;
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  const elapsed = Date.now() - start.at;
  if (elapsed > 900 || Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
  if (start.board) {
    const maxScroll = start.board.scrollWidth - start.board.clientWidth;
    if (dx < 0 && start.board.scrollLeft < maxScroll - 4) return;
    if (dx > 0 && start.board.scrollLeft > 4) return;
  }
  const direction = dx < 0 ? 1 : -1;
  if (start.view === 'day') selectedDate = addDays(selectedDate, direction);
  else if (start.view === 'week') selectedDate = addDays(selectedDate, direction * weekSpan());
  else if (start.view === 'month') selectedDate = addMonths(selectedDate, direction);
  else if (start.view === 'year') selectedDate = addYears(selectedDate, direction);
  else return;
  closeQuickPeek({ silent: true });
  paint({ animate: true });
}

function bindEvents() {
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('input', handleDocumentInput);
  document.addEventListener('change', handleDocumentChange);
  document.addEventListener('submit', handleDocumentSubmit);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('dragstart', handleDragStart);
  document.addEventListener('dragend', handleDragEnd);
  document.addEventListener('dragover', handleDragOver);
  document.addEventListener('dragleave', handleDragLeave);
  document.addEventListener('drop', handleDrop);
  if (els.bookPage) {
    els.bookPage.addEventListener('touchstart', handleSwipeStart, { passive: true });
    els.bookPage.addEventListener('touchend', handleSwipeEnd, { passive: true });
  }
  window.addEventListener('resize', () => closeQuickPeek({ silent: true }));

  const searchBtn = document.getElementById('btn-search');
  const backupBtn = document.getElementById('btn-backup');
  const printBtn = document.getElementById('btn-print');
  const themeBtn = document.getElementById('btn-theme');
  if (searchBtn) searchBtn.addEventListener('click', openSearchModal);
  if (backupBtn) backupBtn.addEventListener('click', openBackupModal);
  if (printBtn) printBtn.addEventListener('click', openPrintModal);
  if (themeBtn) themeBtn.addEventListener('click', openThemeModal);

  window.addEventListener('online', () => {
    if (weather.location) refreshWeather({ notify: false });
  });
  window.addEventListener('offline', () => {
    if (weather.location) refreshWeatherUI();
  });

  const flushOnHide = () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    saveState(state).catch((error) => console.warn('Sayfa kapanırken kayıt hatası:', error));
  };
  window.addEventListener('pagehide', flushOnHide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushOnHide();
  });
}

async function init() {
  let loaded = null;
  try {
    loaded = await loadState();
  } catch (error) {
    console.error('Kayıtlı veriler yüklenemedi:', error);
  }

  state = loaded || createEmptyState();
  if (!THEMES.includes(state.settings.theme)) state.settings.theme = 'ivory';
  applyTheme(state.settings.theme, { persistChange: false });

  const params = new URLSearchParams(window.location.search);
  const requestedView = params.get('view');
  if (['day', 'week', 'month', 'year'].includes(requestedView)) currentView = requestedView;
  selectedDate = todayStr();
  reminderStore = loadReminderStore();

  const savedWeatherLocation = loadSavedLocation();
  if (savedWeatherLocation) {
    weather.location = savedWeatherLocation;
    const cachedWeather = getCachedWeather(savedWeatherLocation);
    if (cachedWeather) {
      weather.forecast = cachedWeather.forecast;
      weather.fetchedAt = cachedWeather.savedAt;
      weather.source = 'cache';
    }
  }

  bindEvents();
  paint({ animate: true });
  updateFooterStorage(getStorageInfo().mode);
  if (loaded) {
    setSaveStatus('Tüm değişiklikler kaydedildi', 'saved');
  } else {
    setSaveStatus('Yeni ajanda hazır', 'saved');
    persist(0);
  }

  if (els.app) els.app.hidden = false;
  if (els.loader) {
    els.loader.classList.add('is-done');
    setTimeout(() => els.loader.remove(), 420);
  }
  if (weather.location) refreshWeather({ notify: false });
  tickCountdowns();
  tickReminders();
  window.setInterval(tickCountdowns, 1000);
  window.setInterval(tickReminders, 15000);
  registerServiceWorker();
}

init().catch((error) => {
  console.error('Uygulama başlatılamadı:', error);
  if (els.loader) {
    els.loader.innerHTML = '<div class="loader-book"><p class="loader-title">Ajanda açılamadı</p><p class="loader-sub">Sayfayı yenileyip tekrar dene.</p></div>';
  }
});

