/* Kağıt Ajanda Pro — Hava Durumu modülü (Vanilla ES6+ modül)
 * ─────────────────────────────────────────────────────────────
 * • Sağlayıcı: Open-Meteo Forecast API + Open-Meteo Geocoding API
 *   (harici SDK yok, API anahtarı yok)
 * • Konum: şehir arama veya tarayıcı Geolocation API'si; seçim localStorage'da saklanır
 * • Çevrimdışı önbellek: başarılı her yanıt zaman damgasıyla localStorage'a yazılır;
 *   internet yoksa son kayıtlı tahmin "Çevrimdışı Önbellek" olarak kullanılır
 * • WMO hava kodu → Türkçe açıklama + sade özel SVG ikon
 */

export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
export const FORECAST_DAYS = 14;
/** Varsayılan konum: Lahti, Finlandiya. */
export const DEFAULT_LOCATION = Object.freeze({
  name: 'Lahti',
  admin1: 'Päijät-Häme',
  country: 'Finlandiya',
  latitude: 60.9827,
  longitude: 25.6612,
  source: 'city'
});
export const LOCATION_KEY = 'kagit-ajanda-pro:weather:location';
export const WEATHER_CACHE_KEY = 'kagit-ajanda-pro:weather:cache';
export const WEATHER_CACHE_VERSION = 1;
export const OFFLINE_CACHE_LABEL = 'Çevrimdışı Önbellek';

const REQUEST_TIMEOUT_MS = 9000;
const MAX_CACHE_ENTRIES = 6;
const HOURLY_FIELDS = ['temperature_2m', 'precipitation_probability', 'weather_code', 'wind_speed_10m'];
const DAILY_FIELDS = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'wind_speed_10m_max'
];

/* ── WMO hava kodu tablosu ─────────────────────────────────── */

const WMO_GROUPS = [
  { codes: [0], key: 'clear', label: 'Açık', icon: 'sun' },
  { codes: [1], key: 'mainly-clear', label: 'Az bulutlu', icon: 'partly' },
  { codes: [2], key: 'partly-cloudy', label: 'Parçalı bulutlu', icon: 'partly' },
  { codes: [3], key: 'overcast', label: 'Kapalı', icon: 'cloud' },
  { codes: [45, 48], key: 'fog', label: 'Sisli', icon: 'fog' },
  { codes: [51, 53, 55], key: 'drizzle', label: 'Çisenti', icon: 'drizzle' },
  { codes: [56, 57], key: 'freezing-drizzle', label: 'Donan çisenti', icon: 'drizzle' },
  { codes: [61], key: 'rain-light', label: 'Hafif yağmurlu', icon: 'rain' },
  { codes: [63], key: 'rain', label: 'Yağmurlu', icon: 'rain' },
  { codes: [65], key: 'rain-heavy', label: 'Şiddetli yağmurlu', icon: 'rain' },
  { codes: [66, 67], key: 'freezing-rain', label: 'Donan yağmurlu', icon: 'rain' },
  { codes: [71], key: 'snow-light', label: 'Hafif kar yağışlı', icon: 'snow' },
  { codes: [73], key: 'snow', label: 'Kar yağışlı', icon: 'snow' },
  { codes: [75], key: 'snow-heavy', label: 'Yoğun kar yağışlı', icon: 'snow' },
  { codes: [77], key: 'snow-grains', label: 'Kar taneleri', icon: 'snow' },
  { codes: [80], key: 'showers-light', label: 'Hafif sağanak', icon: 'rain' },
  { codes: [81], key: 'showers', label: 'Sağanak yağışlı', icon: 'rain' },
  { codes: [82], key: 'showers-heavy', label: 'Şiddetli sağanak', icon: 'rain' },
  { codes: [85, 86], key: 'snow-showers', label: 'Kar sağanağı', icon: 'snow' },
  { codes: [95], key: 'thunder', label: 'Gökgürültülü fırtına', icon: 'storm' },
  { codes: [96, 99], key: 'thunder-hail', label: 'Dolulu fırtına', icon: 'storm' }
];

const WMO_MAP = new Map();
for (const group of WMO_GROUPS) {
  for (const code of group.codes) WMO_MAP.set(code, group);
}

/** WMO hava kodunu { key, label, icon } nesnesine çevirir. */
export function describeWeather(code) {
  if (code === null || code === undefined || code === '') {
    return { key: 'unknown', label: 'Bilinmeyen hava', icon: 'cloud' };
  }
  const numeric = Number(code);
  if (WMO_MAP.has(numeric)) {
    const group = WMO_MAP.get(numeric);
    return { key: group.key, label: group.label, icon: group.icon };
  }
  return { key: 'unknown', label: 'Bilinmeyen hava', icon: 'cloud' };
}

/* ── Sade özel SVG hava ikonları ───────────────────────────── */

const CLOUD_SMALL = '<path class="wx-cloud" d="M13 29h22a6.5 6.5 0 0 0 1.2-12.9A9.5 9.5 0 0 0 16.5 14 7.3 7.3 0 0 0 13 29Z"/>';

const ICON_BODIES = {
  sun: '<circle class="wx-sun" cx="24" cy="24" r="9"/>'
    + '<path class="wx-ray" d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M11.3 36.7l3.5-3.5M33.2 14.8l3.5-3.5"/>',
  partly: '<circle class="wx-sun" cx="17" cy="16" r="6.5"/>'
    + '<path class="wx-ray" d="M17 3.5v4M17 24.5v4M4.5 16h4M25.5 16h4M8.2 7.2l2.8 2.8M23 22l2.8 2.8M8.2 24.8 11 22"/>'
    + '<path class="wx-cloud" d="M14 39h20a7 7 0 0 0 1.3-13.9A10 10 0 0 0 16 23.2 8 8 0 0 0 14 39Z"/>',
  cloud: '<path class="wx-cloud" d="M12 36h24a7.5 7.5 0 0 0 1.4-14.9A11 11 0 0 0 15.5 19.4 8.5 8.5 0 0 0 12 36Z"/>',
  fog: '<path class="wx-cloud" d="M13 29h22a6.5 6.5 0 0 0 1.2-12.9A9.5 9.5 0 0 0 16.5 14 7.3 7.3 0 0 0 13 29Z"/>'
    + '<path class="wx-fogline" d="M9 35h30M13 40h22M18 45h12"/>',
  drizzle: CLOUD_SMALL
    + '<path class="wx-drop" d="M18 34v3M24 34v3M30 34v3M21 41v3M27 41v3"/>',
  rain: CLOUD_SMALL
    + '<path class="wx-drop" d="M18 33l-2.5 7M25 33l-2.5 7M32 33l-2.5 7"/>',
  snow: CLOUD_SMALL
    + '<circle class="wx-flake" cx="18" cy="37" r="2"/>'
    + '<circle class="wx-flake" cx="25" cy="42" r="2"/>'
    + '<circle class="wx-flake" cx="31" cy="36" r="2"/>'
    + '<circle class="wx-flake" cx="24" cy="34" r="1.4"/>',
  storm: CLOUD_SMALL
    + '<path class="wx-drop" d="M17 33l-2 5M35 33l-2 5"/>'
    + '<path class="wx-bolt" d="M26 31l-5 8h4l-2 7 7-10h-4l3-5Z"/>'
};

/** Hava koduna uygun sade SVG ikonunu döndürür. Renkler CSS değişkenlerinden gelir. */
export function weatherIcon(code, className = '') {
  const group = describeWeather(code).icon;
  const body = ICON_BODIES[group] || ICON_BODIES.cloud;
  const cls = `wx-ico wx-ico-${group}${className ? ` ${className}` : ''}`;
  return `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">${body}</svg>`;
}

/* ── Küçük yardımcılar ─────────────────────────────────────── */

function pad2(value) {
  return String(value).padStart(2, '0');
}

function toFinite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function localDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function readJsonStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    console.warn('Hava durumu kaydı okunamadı:', error);
    return null;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn('Hava durumu kaydı yazılamadı:', error);
    return false;
  }
}

/* ── Konum yönetimi ────────────────────────────────────────── */

export function cleanLocation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const latitude = Number(raw.latitude);
  const longitude = Number(raw.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'Konumum';
  return {
    name,
    admin1: typeof raw.admin1 === 'string' ? raw.admin1.trim().slice(0, 80) : '',
    country: typeof raw.country === 'string' ? raw.country.trim().slice(0, 80) : '',
    latitude,
    longitude,
    source: raw.source === 'gps' ? 'gps' : 'city'
  };
}

export function locationKey(location) {
  const clean = cleanLocation(location);
  if (!clean) return '';
  return `${clean.latitude.toFixed(2)},${clean.longitude.toFixed(2)}`;
}

/** Ekranda gösterilecek konum adı. GPS konumunda saat dilimi şehir adı eklenir. */
export function locationLabel(location, forecast = null) {
  const clean = cleanLocation(location);
  if (!clean) return 'Konum seçilmedi';
  if (clean.source === 'gps') {
    const zone = forecast && typeof forecast.timezone === 'string' ? forecast.timezone : '';
    const city = zone ? zone.split('/').pop().replace(/_/g, ' ') : '';
    return city ? `Konumum · ${city}` : 'Konumum';
  }
  const parts = [clean.name];
  if (clean.admin1 && clean.admin1.toLocaleLowerCase('tr-TR') !== clean.name.toLocaleLowerCase('tr-TR')) {
    parts.push(clean.admin1);
  }
  if (clean.country) parts.push(clean.country);
  return parts.join(', ');
}

/** Seçilen konumu localStorage'a kalıcı olarak yazar. */
export function saveLocation(location) {
  const clean = cleanLocation(location);
  if (!clean) throw new Error('Konum bilgisi geçersiz.');
  writeJsonStorage(LOCATION_KEY, clean);
  return clean;
}

/** Kayıtlı konumu döndürür; kayıt yoksa veya bozuksa varsayılan Lahti konumunu verir. */
export function loadSavedLocation() {
  return cleanLocation(readJsonStorage(LOCATION_KEY)) || cleanLocation(DEFAULT_LOCATION);
}

export function clearSavedLocation() {
  try {
    localStorage.removeItem(LOCATION_KEY);
    return true;
  } catch (error) {
    console.warn('Hava durumu konumu silinemedi:', error);
    return false;
  }
}

/** Tarayıcı Geolocation API'si ile konum izni ister. */
export function getBrowserLocation() {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
    return Promise.reject(new Error('Bu tarayıcı konum hizmetini desteklemiyor. Şehir aramayı kullanabilirsin.'));
  }
  return new Promise((resolve, reject) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const coords = position && position.coords ? position.coords : null;
          if (!coords || !Number.isFinite(Number(coords.latitude)) || !Number.isFinite(Number(coords.longitude))) {
            reject(new Error('Konum bilgisi okunamadı. Lütfen tekrar dene.'));
            return;
          }
          resolve({
            latitude: Number(coords.latitude),
            longitude: Number(coords.longitude),
            accuracy: toFinite(coords.accuracy)
          });
        },
        (error) => {
          const code = error && typeof error.code === 'number' ? error.code : 0;
          if (code === 1) reject(new Error('Konum izni verilmedi. Şehir aramayı kullanabilirsin.'));
          else if (code === 2) reject(new Error('Konum bilgisi şu an alınamadı. Lütfen tekrar dene.'));
          else if (code === 3) reject(new Error('Konum isteği zaman aşımına uğradı. Lütfen tekrar dene.'));
          else reject(new Error('Konum alınamadı. Lütfen tekrar dene.'));
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
      );
    } catch (error) {
      reject(new Error('Konum alınamadı. Lütfen tekrar dene.'));
    }
  });
}

/* ── Çevrimdışı önbellek (localStorage, zaman damgalı) ──────── */

export function loadWeatherCache() {
  const stored = readJsonStorage(WEATHER_CACHE_KEY);
  const entries = stored && stored.entries && typeof stored.entries === 'object' && !Array.isArray(stored.entries)
    ? stored.entries
    : {};
  return { version: WEATHER_CACHE_VERSION, entries };
}

function isValidForecast(forecast) {
  return Boolean(
    forecast
    && typeof forecast === 'object'
    && forecast.daily
    && Array.isArray(forecast.daily.time)
    && forecast.daily.time.length > 0
    && forecast.hourly
    && Array.isArray(forecast.hourly.time)
  );
}

/** Başarılı API yanıtını zaman damgasıyla önbelleğe yazar ve zaman damgasını döndürür. */
export function saveWeatherCache(location, forecast) {
  const clean = cleanLocation(location);
  if (!clean || !isValidForecast(forecast)) return null;
  const savedAt = new Date().toISOString();
  const cache = loadWeatherCache();
  cache.entries[locationKey(clean)] = {
    savedAt,
    location: clean,
    forecast
  };
  const pruned = Object.entries(cache.entries)
    .filter(([, entry]) => entry && typeof entry.savedAt === 'string' && isValidForecast(entry.forecast))
    .sort((a, b) => String(b[1].savedAt).localeCompare(String(a[1].savedAt)))
    .slice(0, MAX_CACHE_ENTRIES);
  writeJsonStorage(WEATHER_CACHE_KEY, {
    version: WEATHER_CACHE_VERSION,
    entries: Object.fromEntries(pruned)
  });
  return savedAt;
}

/** Konuma ait son kayıtlı tahmini { savedAt, location, forecast } olarak döndürür. */
export function getCachedWeather(location) {
  const key = locationKey(location);
  if (!key) return null;
  const cache = loadWeatherCache();
  const entry = cache.entries[key];
  if (!entry || typeof entry.savedAt !== 'string' || !isValidForecast(entry.forecast)) return null;
  return entry;
}

/* ── Ağ istekleri ──────────────────────────────────────────── */

async function requestJson(url) {
  if (typeof fetch !== 'function') {
    throw new Error('Bu tarayıcı hava durumu isteklerini desteklemiyor.');
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined
    });
  } catch (error) {
    throw new Error('İnternet bağlantısı kurulamadı.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!response || !response.ok) {
    if (response && response.status === 429) {
      throw new Error('Hava durumu servisi şu an yoğun. Lütfen biraz sonra tekrar dene.');
    }
    throw new Error('Hava durumu servisi yanıt vermedi.');
  }
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error('Hava durumu yanıtı okunamadı.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Hava durumu yanıtı geçersiz.');
  }
  return data;
}

function numberArray(source) {
  return Array.isArray(source) ? source.map(toFinite) : [];
}

function stringArray(source) {
  return Array.isArray(source) ? source.map((item) => String(item)) : [];
}

function normalizeForecast(data) {
  const dailyRaw = data.daily && typeof data.daily === 'object' ? data.daily : null;
  const hourlyRaw = data.hourly && typeof data.hourly === 'object' ? data.hourly : null;
  const currentRaw = data.current && typeof data.current === 'object' ? data.current : null;
  if (!dailyRaw || !hourlyRaw || !Array.isArray(dailyRaw.time) || !Array.isArray(hourlyRaw.time)) {
    throw new Error('Hava durumu verisi eksik döndü.');
  }

  const daily = { time: stringArray(dailyRaw.time) };
  for (const field of DAILY_FIELDS) daily[field] = numberArray(dailyRaw[field]);

  const hourly = { time: stringArray(hourlyRaw.time) };
  for (const field of HOURLY_FIELDS) hourly[field] = numberArray(hourlyRaw[field]);

  return {
    latitude: toFinite(data.latitude),
    longitude: toFinite(data.longitude),
    timezone: typeof data.timezone === 'string' ? data.timezone : '',
    utc_offset_seconds: toFinite(data.utc_offset_seconds),
    current: currentRaw ? {
      time: typeof currentRaw.time === 'string' ? currentRaw.time : '',
      temperature_2m: toFinite(currentRaw.temperature_2m),
      weather_code: toFinite(currentRaw.weather_code),
      precipitation: toFinite(currentRaw.precipitation),
      wind_speed_10m: toFinite(currentRaw.wind_speed_10m)
    } : null,
    hourly,
    daily
  };
}

export function buildForecastUrl(latitude, longitude) {
  const params = new URLSearchParams({
    latitude: String(Number(latitude)),
    longitude: String(Number(longitude)),
    current: 'temperature_2m,weather_code,precipitation,wind_speed_10m',
    hourly: HOURLY_FIELDS.join(','),
    daily: DAILY_FIELDS.join(','),
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS)
  });
  return `${FORECAST_URL}?${params.toString()}`;
}

async function requestForecast(latitude, longitude) {
  const data = await requestJson(buildForecastUrl(latitude, longitude));
  return {
    forecast: normalizeForecast(data),
    offlineCache: data._offlineCache === true
  };
}

/** 14 günlük tahmini Open-Meteo Forecast API'den çeker. */
export async function fetchForecast(latitude, longitude) {
  const result = await requestForecast(latitude, longitude);
  return result.forecast;
}

/**
 * Konum için tahmin yükler.
 * Çevrimiçiyse ağdan alır ve önbelleğe yazar; başarısız olursa veya çevrimdışıysa
 * son kayıtlı tahmini source: 'cache' ile döndürür.
 */
export async function loadForecast(location, { force = false } = {}) {
  void force;
  const clean = cleanLocation(location);
  if (!clean) throw new Error('Önce bir konum seç.');
  const cached = getCachedWeather(clean);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  if (!online) {
    if (cached) return { forecast: cached.forecast, source: 'cache', fetchedAt: cached.savedAt };
    throw new Error('İnternet bağlantısı yok ve kayıtlı hava tahmini bulunamadı.');
  }

  try {
    const result = await requestForecast(clean.latitude, clean.longitude);
    if (result.offlineCache) {
      if (cached) return { forecast: cached.forecast, source: 'cache', fetchedAt: cached.savedAt };
      const savedAt = saveWeatherCache(clean, result.forecast);
      return { forecast: result.forecast, source: 'cache', fetchedAt: savedAt || new Date().toISOString() };
    }
    const savedAt = saveWeatherCache(clean, result.forecast);
    return { forecast: result.forecast, source: 'network', fetchedAt: savedAt || new Date().toISOString() };
  } catch (error) {
    if (cached) {
      return { forecast: cached.forecast, source: 'cache', fetchedAt: cached.savedAt, error: error.message };
    }
    throw error instanceof Error ? error : new Error('Hava durumu verisi alınamadı.');
  }
}

/** Open-Meteo Geocoding API ile şehir arar. */
export async function searchCity(query) {
  const term = String(query ?? '').trim();
  if (term.length < 2) throw new Error('Şehir adı en az 2 harf olmalı.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Çevrimdışıyken şehir aranamaz. Kayıtlı konumu kullanabilirsin.');
  }
  const params = new URLSearchParams({
    name: term,
    count: '6',
    language: 'tr',
    format: 'json'
  });
  const data = await requestJson(`${GEOCODING_URL}?${params.toString()}`);
  const results = Array.isArray(data.results) ? data.results : [];
  return results
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const latitude = toFinite(item.latitude);
      const longitude = toFinite(item.longitude);
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name || latitude === null || longitude === null) return null;
      return {
        id: item.id ?? `${latitude},${longitude}`,
        name,
        admin1: typeof item.admin1 === 'string' ? item.admin1 : '',
        country: typeof item.country === 'string' ? item.country : '',
        countryCode: typeof item.country_code === 'string' ? item.country_code : '',
        latitude,
        longitude,
        timezone: typeof item.timezone === 'string' ? item.timezone : '',
        population: toFinite(item.population)
      };
    })
    .filter(Boolean)
    .slice(0, 6);
}

/* ── Günlük ve saatlik tahmin çözümleme ────────────────────── */

function formatHour(value) {
  return pad2(value);
}

function hourlyForDate(forecast, dateStr, isToday, now) {
  const hourly = forecast && forecast.hourly ? forecast.hourly : null;
  if (!hourly || !Array.isArray(hourly.time)) return [];
  const indices = [];

  if (isToday) {
    const currentHour = now.getHours();
    let start = hourly.time.findIndex((stamp) => {
      const text = String(stamp);
      return text.startsWith(dateStr) && Number(text.slice(11, 13)) >= currentHour;
    });
    if (start < 0) start = hourly.time.findIndex((stamp) => String(stamp).startsWith(dateStr));
    if (start < 0) return [];
    for (let index = start; index < hourly.time.length && indices.length < 24; index += 1) {
      indices.push(index);
    }
  } else {
    for (let index = 0; index < hourly.time.length; index += 1) {
      if (String(hourly.time[index]).startsWith(dateStr)) indices.push(index);
      if (indices.length >= 24) break;
    }
  }

  return indices.map((index, position) => {
    const stamp = String(hourly.time[index]);
    const hour = Number(stamp.slice(11, 13));
    const rawHour = stamp.slice(11, 16);
    return {
      time: /^\d{2}:\d{2}$/.test(rawHour) ? rawHour : `${formatHour(Number.isFinite(hour) ? hour : position)}:00`,
      hour: Number.isFinite(hour) ? hour : position,
      temp: toFinite(hourly.temperature_2m ? hourly.temperature_2m[index] : null),
      code: toFinite(hourly.weather_code ? hourly.weather_code[index] : null),
      precipProb: toFinite(hourly.precipitation_probability ? hourly.precipitation_probability[index] : null),
      wind: toFinite(hourly.wind_speed_10m ? hourly.wind_speed_10m[index] : null),
      isNow: isToday && position === 0
    };
  });
}

/**
 * Tahminden seçili güne ait özeti döndürür.
 * Gün 14 günlük aralığın dışındaysa null döner.
 */
export function dayForecast(forecast, dateStr, now = new Date()) {
  if (!forecast || !forecast.daily || !Array.isArray(forecast.daily.time)) return null;
  const index = forecast.daily.time.indexOf(dateStr);
  if (index < 0) return null;

  const today = localDateStr(now);
  const isToday = dateStr === today;
  const pick = (field) => {
    const list = forecast.daily[field];
    return Array.isArray(list) ? toFinite(list[index]) : null;
  };

  const code = pick('weather_code');
  const info = describeWeather(code);
  const hours = hourlyForDate(forecast, dateStr, isToday, now);
  let precipProb = pick('precipitation_probability_max');
  if (precipProb === null) {
    const values = hours.map((hour) => hour.precipProb).filter((value) => value !== null);
    precipProb = values.length > 0 ? Math.max(...values) : null;
  }
  const currentTemp = isToday && forecast.current && forecast.current.temperature_2m !== null && forecast.current.temperature_2m !== undefined
    ? toFinite(forecast.current.temperature_2m)
    : null;
  const currentCode = isToday && forecast.current && forecast.current.weather_code !== null && forecast.current.weather_code !== undefined
    ? toFinite(forecast.current.weather_code)
    : null;
  const currentInfo = currentCode !== null ? describeWeather(currentCode) : info;

  return {
    date: dateStr,
    index,
    isToday,
    code,
    label: info.label,
    icon: info.icon,
    key: info.key,
    currentCode: currentCode !== null ? currentCode : code,
    currentLabel: currentInfo.label,
    currentTemp,
    tMax: pick('temperature_2m_max'),
    tMin: pick('temperature_2m_min'),
    precipProb: precipProb !== null ? Math.round(Math.max(0, Math.min(100, precipProb))) : null,
    precipSum: pick('precipitation_sum'),
    windMax: pick('wind_speed_10m_max'),
    hours
  };
}

/** 14 günlük listenin tamamını sırayla döndürür. */
export function forecastDays(forecast, now = new Date()) {
  if (!forecast || !forecast.daily || !Array.isArray(forecast.daily.time)) return [];
  return forecast.daily.time
    .map((dateStr) => dayForecast(forecast, dateStr, now))
    .filter(Boolean);
}
