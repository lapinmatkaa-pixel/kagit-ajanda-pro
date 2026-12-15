/* Kağıt Ajanda Pro — Almanak modülü (Vanilla ES6+ modül)
 * ─────────────────────────────────────────────────────────────
 * • Tamamen çevrimdışı çalışır; harici API veya anahtar gerektirmez.
 * • Finlandiya Takvimi: resmî tatiller, bayrak günleri ve kültürel/dinî günler.
 * • Türkiye Takvimi: ulusal/resmî tatiller, arife günleri ve 2025–2035
 *   Diyanet Hicri takvim eşlemesine göre Ramazan/Kurban Bayramı günleri.
 * • Her kayıt: { date, country, category, title, note } döndürür.
 */

export const ALMANAC_COUNTRY_META = Object.freeze({
  FI: { code: 'FI', label: 'Finlandiya', short: 'FI' },
  TR: { code: 'TR', label: 'Türkiye', short: 'TR' }
});

export const ALMANAC_CATEGORY_META = Object.freeze({
  'resmi-tatil': { label: 'Resmî Tatil' },
  'bayrak-gunu': { label: 'Bayrak Günü' },
  'dini-gun': { label: 'Dinî Gün' },
  'arife': { label: 'Arife' },
  'kulturel': { label: 'Kültürel Gün' }
});

const CATEGORY_ORDER = {
  'resmi-tatil': 0,
  'bayrak-gunu': 1,
  'dini-gun': 2,
  'arife': 3,
  'kulturel': 4
};

/* ── Tarih yardımcıları (UTC ile, saat diliminden bağımsız) ─── */

function pad2(value) {
  return String(value).padStart(2, '0');
}

function iso(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function addDaysIso(dateStr, amount) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Verilen tarih aralığında belirli hafta gününü (0=Pazar) bulur. */
function weekdayInRange(year, month, startDay, endDay, weekday) {
  for (let day = startDay; day <= endDay; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDay() === weekday) return iso(year, month, day);
  }
  return null;
}

/** Ayın n. hafta günü (ör. Mayıs 2. Pazar). */
function nthWeekdayOfMonth(year, month, weekday, n) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const firstWeekday = first.getUTCDay();
  const offset = (weekday - firstWeekday + 7) % 7;
  const day = 1 + offset + (n - 1) * 7;
  return iso(year, month, day);
}

/** Batı (Gregoryen) Paskalya Pazarı — Meeus/Jones/Butcher algoritması. */
export function easterSunday(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1583) return null;
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

function makeEntry(date, country, category, title, note) {
  return { date, country, category, title, note };
}

/* ── Finlandiya Takvimi ────────────────────────────────────── */

/** Finlandiya resmî tatilleri, bayrak günleri ve kültürel/dinî günleri. */
export function getFinlandAlmanac(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1600 || y > 9999) return [];
  const easter = easterSunday(y);
  const entries = [];
  const add = (date, category, title, note) => {
    if (date) entries.push(makeEntry(date, 'FI', category, title, note));
  };

  /* Resmî tatiller */
  add(iso(y, 1, 1), 'resmi-tatil', 'Uudenvuodenpäivä (Yılbaşı)',
    'Yeni yılın ilk günü; Finlandiya’da resmî tatil.');
  add(iso(y, 1, 6), 'resmi-tatil', 'Loppiainen (Epifani)',
    'Epifani; İsa’nın Tanrı’nın Oğlu olarak ortaya çıkışı, resmî tatil.');
  add(addDaysIso(easter, -2), 'resmi-tatil', 'Pitkäperjantai (Kutsal Cuma)',
    'Paskalya’dan önceki cuma; İsa’nın çarmıha gerilişini anma günü, resmî tatil.');
  add(easter, 'resmi-tatil', 'Pääsiäispäivä (Paskalya Pazarı)',
    'İsa’nın dirilişinin kutlandığı Paskalya Pazarı; resmî tatil.');
  add(addDaysIso(easter, 1), 'resmi-tatil', '2. pääsiäispäivä (Paskalya Pazartesi)',
    'Paskalya’nın ikinci günü; resmî tatil.');
  add(iso(y, 5, 1), 'resmi-tatil', 'Vappu (İşçi Bayramı)',
    'İşçi Bayramı ve baharın gelişinin kutlandığı gün; resmî tatil.');
  add(addDaysIso(easter, 39), 'resmi-tatil', 'Helatorstai (Yükseliş Perşembesi)',
    'Paskalya’dan 39 gün sonra İsa’nın göğe yükselişi; resmî tatil.');
  const juhannusEve = weekdayInRange(y, 6, 19, 25, 5);
  const juhannusDay = weekdayInRange(y, 6, 20, 26, 6);
  add(juhannusEve, 'resmi-tatil', 'Juhannusaatto (Yaz Gündönümü Arifesi)',
    'Haziran ayının 19–25’i arasındaki cuma; yaz gündönümü arifesi, resmî tatil.');
  add(juhannusDay, 'resmi-tatil', 'Juhannuspäivä (Yaz Gündönümü Bayramı)',
    'Haziran ayının 20–26’sı arasındaki cumartesi; yaz gündönümü bayramı, resmî tatil.');
  add(weekdayInRange(y, 10, 31, 37, 6), 'resmi-tatil', 'Pyhäinpäivä (Azizler Günü)',
    '31 Ekim–6 Kasım arasındaki cumartesi; Azizler Günü, resmî tatil.');
  add(iso(y, 12, 6), 'resmi-tatil', 'Itsenäisyyspäivä (Bağımsızlık Günü)',
    'Finlandiya’nın 1917’de bağımsızlığını kazanmasının anma günü; resmî tatil.');
  add(iso(y, 12, 24), 'resmi-tatil', 'Jouluaatto (Noel Arifesi)',
    'Noel arifesi; Finlandiya’da resmî tatil.');
  add(iso(y, 12, 25), 'resmi-tatil', 'Joulupäivä (Noel)',
    'Noel günü; resmî tatil.');
  add(iso(y, 12, 26), 'resmi-tatil', 'Tapaninpäivä (Noel’in İkinci Günü)',
    'Noel’in ikinci günü; resmî tatil.');

  /* Resmî ve yerleşik bayrak günleri (Liputuspäivät) */
  add(iso(y, 2, 5), 'bayrak-gunu', 'Runebergin päivä (Runeberg Günü)',
    'Ulusal şair J. L. Runeberg’in doğum günü; bayrak günü.');
  add(iso(y, 2, 28), 'bayrak-gunu', 'Kalevalan päivä (Kalevala Günü)',
    'Fin halk destanı Kalevala’nın derlendiği gün; Fin kültürü ve bayrak günü.');
  add(iso(y, 3, 19), 'bayrak-gunu', 'Minna Canthin päivä (Minna Canth Günü)',
    'Yazar ve toplumsal reformcu Minna Canth’ın doğum günü; eşitlik ve bayrak günü.');
  add(iso(y, 4, 9), 'bayrak-gunu', 'Mikael Agricolan päivä (Mikael Agricola Günü)',
    'Fin yazı dilinin kurucusu Mikael Agricola’nın ölüm yıl dönümü; bayrak günü.');
  add(iso(y, 4, 27), 'bayrak-gunu', 'Kansallinen veteraanipäivä (Ulusal Gaziler Günü)',
    'Finlandiya’nın savaş gazilerini anma günü; bayrak günü.');
  add(iso(y, 5, 9), 'bayrak-gunu', 'Eurooppa-päivä (Avrupa Günü)',
    'Avrupa Birliği’nin kuruluş ilkelerinin kutlandığı gün; bayrak günü.');
  add(nthWeekdayOfMonth(y, 5, 0, 2), 'bayrak-gunu', 'Äitienpäivä (Anneler Günü)',
    'Mayıs ayının ikinci pazarı; anneleri onurlandırma günü ve bayrak günü.');
  add(iso(y, 5, 12), 'bayrak-gunu', 'Snellmanin päivä (Snellman Günü)',
    'Devlet adamı ve filozof J. V. Snellman’ın doğum günü; bayrak günü.');
  add(nthWeekdayOfMonth(y, 5, 0, 3), 'bayrak-gunu', 'Kaatuneitten muistopäivä (Savaşta Ölenlerin Anma Günü)',
    'Mayıs ayının üçüncü pazarı; savaşta ölen Fin askerlerini anma günü, bayrak günü.');
  add(iso(y, 6, 4), 'bayrak-gunu', 'Puolustusvoimain lippujuhlan päivä (Savunma Kuvvetleri Bayrak Günü)',
    'Finlandiya Savunma Kuvvetleri’nin bayrak günü.');
  add(juhannusDay, 'bayrak-gunu', 'Suomen lipun päivä (Finlandiya Bayrağı Günü)',
    'Juhannuspäivä; Finlandiya bayrağının resmî bayrak günü.');
  add(iso(y, 7, 6), 'bayrak-gunu', 'Eino Leinon päivä (Eino Leino Günü)',
    'Şair Eino Leino’nun doğum günü; şiir ve yaz günü, bayrak günü.');
  add(iso(y, 10, 1), 'bayrak-gunu', 'Miina Sillanpään päivä (Miina Sillanpää Günü)',
    'Finlandiya’nın ilk kadın bakanı Miina Sillanpää’nın doğum günü; bayrak günü.');
  add(iso(y, 10, 10), 'bayrak-gunu', 'Aleksis Kiven päivä (Aleksis Kivi Günü)',
    'Fin edebiyatının öncüsü Aleksis Kivi’nin doğum günü; bayrak günü.');
  add(iso(y, 10, 24), 'bayrak-gunu', 'YK:n päivä (Birleşmiş Milletler Günü)',
    'Birleşmiş Milletler’in kuruluş günü; bayrak günü.');
  add(iso(y, 11, 6), 'bayrak-gunu', 'Ruotsalaisuuden päivä (İsveç Kültürü Günü)',
    'Finlandiya’daki İsveççe konuşan azınlığın kültür günü; bayrak günü.');
  add(nthWeekdayOfMonth(y, 11, 0, 2), 'bayrak-gunu', 'Isänpäivä (Babalar Günü)',
    'Kasım ayının ikinci pazarı; babaları onurlandırma günü ve bayrak günü.');
  add(iso(y, 12, 8), 'bayrak-gunu', 'Jean Sibeliuksen päivä (Sibelius Günü)',
    'Besteci Jean Sibelius’un doğum günü; Fin müziği ve bayrak günü.');

  /* Önemli kültürel ve dinî günler */
  add(addDaysIso(easter, -49), 'dini-gun', 'Laskiaissunnuntai (Oruç Öncesi Pazar)',
    'Paskalya’dan 49 gün önce; oruç dönemi öncesi son pazar.');
  add(addDaysIso(easter, -47), 'kulturel', 'Laskiaistiistai (Yağlı Salı)',
    'Paskalya’dan 47 gün önce; kızak kayma ve kardan adam geleneğiyle kutlanan kış günü.');
  add(addDaysIso(easter, -7), 'dini-gun', 'Palmusunnuntai (Palm Pazarı)',
    'Paskalya’dan bir hafta önce; İsa’nın Kudüs’e girişini anma günü.');
  add(addDaysIso(easter, 49), 'dini-gun', 'Helluntai (Pentikost)',
    'Paskalya’dan 49 gün sonra; Kutsal Ruh’un inişinin kutlandığı gün.');
  add(iso(y, 12, 13), 'kulturel', 'Lucian päivä (Azize Lucia Günü)',
    'Kış ortasında ışık ve umut geleneği; mum ve şarkılarla kutlanan kültür günü.');

  return entries;
}

/* ── Türkiye Takvimi ───────────────────────────────────────── */

/* Diyanet İşleri Başkanlığı dini günler listesine göre 2025–2035.
 * Her dizinin ilk elemanı arife, sonrakiler bayram günleridir.
 * 2033 yılında iki Ramazan Bayramı bulunur (Ocak ve Aralık). */
const TR_RELIGIOUS_FEASTS = {
  2025: {
    ramazan: [['2025-03-29', '2025-03-30', '2025-03-31', '2025-04-01']],
    kurban: [['2025-06-05', '2025-06-06', '2025-06-07', '2025-06-08', '2025-06-09']]
  },
  2026: {
    ramazan: [['2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22']],
    kurban: [['2026-05-26', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30']]
  },
  2027: {
    ramazan: [['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11']],
    kurban: [['2027-05-15', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19']]
  },
  2028: {
    ramazan: [['2028-02-25', '2028-02-26', '2028-02-27', '2028-02-28']],
    kurban: [['2028-05-04', '2028-05-05', '2028-05-06', '2028-05-07', '2028-05-08']]
  },
  2029: {
    ramazan: [['2029-02-13', '2029-02-14', '2029-02-15', '2029-02-16']],
    kurban: [['2029-04-23', '2029-04-24', '2029-04-25', '2029-04-26', '2029-04-27']]
  },
  2030: {
    ramazan: [['2030-02-03', '2030-02-04', '2030-02-05', '2030-02-06']],
    kurban: [['2030-04-12', '2030-04-13', '2030-04-14', '2030-04-15', '2030-04-16']]
  },
  2031: {
    ramazan: [['2031-01-23', '2031-01-24', '2031-01-25', '2031-01-26']],
    kurban: [['2031-04-01', '2031-04-02', '2031-04-03', '2031-04-04', '2031-04-05']]
  },
  2032: {
    ramazan: [['2032-01-13', '2032-01-14', '2032-01-15', '2032-01-16']],
    kurban: [['2032-03-21', '2032-03-22', '2032-03-23', '2032-03-24', '2032-03-25']]
  },
  2033: {
    ramazan: [
      ['2033-01-01', '2033-01-02', '2033-01-03', '2033-01-04'],
      ['2033-12-22', '2033-12-23', '2033-12-24', '2033-12-25']
    ],
    kurban: [['2033-03-10', '2033-03-11', '2033-03-12', '2033-03-13', '2033-03-14']]
  },
  2034: {
    ramazan: [['2034-12-11', '2034-12-12', '2034-12-13', '2034-12-14']],
    kurban: [['2034-02-28', '2034-03-01', '2034-03-02', '2034-03-03', '2034-03-04']]
  },
  2035: {
    ramazan: [['2035-11-30', '2035-12-01', '2035-12-02', '2035-12-03']],
    kurban: [['2035-02-17', '2035-02-18', '2035-02-19', '2035-02-20', '2035-02-21']]
  }
};

/** Türkiye ulusal/resmî tatilleri ve 2025–2035 dini bayram günleri. */
export function getTurkeyAlmanac(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1600 || y > 9999) return [];
  const entries = [];
  const add = (date, category, title, note) => {
    entries.push(makeEntry(date, 'TR', category, title, note));
  };

  /* Ulusal, resmî ve genel tatiller */
  add(iso(y, 1, 1), 'resmi-tatil', 'Yılbaşı',
    'Yeni yılın ilk günü; resmî tatil.');
  add(iso(y, 4, 23), 'resmi-tatil', 'Ulusal Egemenlik ve Çocuk Bayramı',
    'TBMM’nin açılış günü; ulusal bayram ve resmî tatil.');
  add(iso(y, 5, 1), 'resmi-tatil', 'Emek ve Dayanışma Günü',
    'Emek ve dayanışma günü; resmî tatil.');
  add(iso(y, 5, 19), 'resmi-tatil', 'Atatürk’ü Anma, Gençlik ve Spor Bayramı',
    'Atatürk’ün Samsun’a çıkışı; gençlik ve spor bayramı, resmî tatil.');
  add(iso(y, 7, 15), 'resmi-tatil', 'Demokrasi ve Millî Birlik Günü',
    'Demokrasi ve millî birlik günü; resmî tatil.');
  add(iso(y, 8, 30), 'resmi-tatil', 'Zafer Bayramı',
    'Başkomutanlık Meydan Muharebesi’nin kazanıldığı gün; zafer bayramı ve resmî tatil.');
  add(iso(y, 10, 28), 'arife', 'Cumhuriyet Bayramı Arifesi',
    'Cumhuriyet Bayramı arifesi; öğleden sonra (13.00’ten itibaren) yarım gün tatil.');
  add(iso(y, 10, 29), 'resmi-tatil', 'Cumhuriyet Bayramı',
    'Cumhuriyet’in ilanı; ulusal bayram ve resmî tatil.');

  /* Hicri takvime göre Ramazan ve Kurban Bayramı günleri */
  const feasts = TR_RELIGIOUS_FEASTS[y];
  if (feasts) {
    for (const days of feasts.ramazan || []) {
      if (!Array.isArray(days) || days.length < 2) continue;
      add(days[0], 'arife', 'Ramazan Bayramı Arifesi',
        'Ramazan Bayramı arifesi; öğleden sonra (13.00’ten itibaren) yarım gün tatil.');
      days.slice(1).forEach((date, index) => {
        add(date, 'resmi-tatil', `Ramazan Bayramı (${index + 1}. Gün)`,
          `Ramazan Bayramı’nın ${index + 1}. günü; resmî tatil.`);
      });
    }
    for (const days of feasts.kurban || []) {
      if (!Array.isArray(days) || days.length < 2) continue;
      add(days[0], 'arife', 'Kurban Bayramı Arifesi',
        'Kurban Bayramı arifesi; öğleden sonra (13.00’ten itibaren) yarım gün tatil.');
      days.slice(1).forEach((date, index) => {
        add(date, 'resmi-tatil', `Kurban Bayramı (${index + 1}. Gün)`,
          `Kurban Bayramı’nın ${index + 1}. günü; resmî tatil.`);
      });
    }
  }

  return entries;
}

/* ── Birleşik almanak ve sorgular ──────────────────────────── */

function sortEntries(entries) {
  return entries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.country !== b.country) return a.country === 'FI' ? -1 : 1;
    const orderA = CATEGORY_ORDER[a.category] ?? 99;
    const orderB = CATEGORY_ORDER[b.category] ?? 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.title.localeCompare(b.title, 'fi');
  });
}

const yearCache = new Map();

function buildYear(year) {
  const list = sortEntries([...getFinlandAlmanac(year), ...getTurkeyAlmanac(year)]);
  const byDate = new Map();
  for (const entry of list) {
    if (!byDate.has(entry.date)) byDate.set(entry.date, []);
    byDate.get(entry.date).push(entry);
  }
  return { list, byDate };
}

function yearData(year) {
  if (!yearCache.has(year)) yearCache.set(year, buildYear(year));
  return yearCache.get(year);
}

/** Finlandiya ve Türkiye kayıtlarının birleşik, tarihe göre sıralı listesi. */
export function getAlmanac(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1600 || y > 9999) return [];
  return yearData(y).list.slice();
}

/** Belirli bir ISO tarihin (YYYY-MM-DD) tüm almanak kayıtlarını döndürür. */
export function getAlmanacForDate(dateStr) {
  const value = String(dateStr ?? '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return [];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return [];
  return (yearData(year).byDate.get(value) || []).slice();
}
