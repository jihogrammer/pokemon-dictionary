import { migrateOwnedEntry, migrateSpeciesId } from './forms.js';

export const STATE_VERSION = 1;

export const STORAGE_KEYS = {
  state: 'pd:state:v1',
  token: 'pd:githubToken',
  gistId: 'pd:gistId',
  theme: 'pd:theme',
};

export const LOCATION_PRESETS = ['HOME', 'S/V', 'Z-A', 'GO', '챔피언스'];

export const GENDERS = [
  { value: '', label: '선택 안 함' },
  { value: 'male', label: '수컷 ♂' },
  { value: 'female', label: '암컷 ♀' },
  { value: 'genderless', label: '성별 없음' },
];

export const NATURES = [
  '성실', '외로움', '용감', '고집', '개구쟁이',
  '대담', '온순', '느긋', '장난꾸러기', '쾌활',
  '겁쟁이', '성급', '진지', '명랑', '천진난만',
  '조심', '냉정', '얌전', '수줍음', '무모',
  '차분', '온화', '건방', '신중', '변덕',
];

export const EV_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed'];

// 사이즈 마커: Z-A 미니앱과 같은 6가지 크기(XS·S·M·L·XL·우두머리 α)를
// 도감 번호(종)마다 0(미기록)·1(잡음)·2(이로치) 로 기록한다.
export const SIZE_KEYS = ['xs', 's', 'm', 'l', 'xl', 'alpha'];

export const SIZE_LABELS = { xs: 'XS', s: 'S', m: 'M', l: 'L', xl: 'XL', alpha: 'α' };

export const SIZE_NAMES = {
  xs: '매우 작음',
  s: '작음',
  m: '보통',
  l: '큼',
  xl: '매우 큼',
  alpha: '우두머리',
};

/** 탭할 때마다 미기록 → 잡음 → 이로치 → 미기록 순으로 돈다. */
export function nextSizeState(value) {
  return value === 1 ? 2 : value === 2 ? 0 : 1;
}

export function sizeMarksOf(state, speciesId) {
  const marks = state?.sizes?.[speciesId];
  return marks && typeof marks === 'object' ? marks : {};
}

export function sizeCountOf(state, speciesId) {
  return SIZE_KEYS.reduce((n, key) => n + (sizeMarksOf(state, speciesId)[key] ? 1 : 0), 0);
}

/** 사이즈 마커가 하나라도 기록된 종의 수 */
export function sizeSpeciesCount(state) {
  return Object.values(state?.sizes || {}).filter(
    (marks) => marks && SIZE_KEYS.some((key) => marks[key]),
  ).length;
}

// 개체값(IV)도 노력치와 같은 6스탯을 쓴다. 값 범위만 0~31 로 다르다.
export const IV_KEYS = EV_KEYS;
export const IV_MAX = 31;
export const EV_MAX_PER_STAT = 252;
export const EV_MAX_TOTAL = 510;

export const EV_LABELS = {
  hp: 'HP',
  attack: '공격',
  defense: '방어',
  specialAttack: '특수공격',
  specialDefense: '특수방어',
  speed: '스피드',
};

/** 자주 쓰는 노력치 배분 프리셋 (합계 508 이내) */
export const EV_PRESETS = [
  {
    id: 'physical',
    label: '물리 어태커',
    evs: { hp: 4, attack: 252, defense: 0, specialAttack: 0, specialDefense: 0, speed: 252 },
  },
  {
    id: 'special',
    label: '특수 어태커',
    evs: { hp: 4, attack: 0, defense: 0, specialAttack: 252, specialDefense: 0, speed: 252 },
  },
  {
    id: 'bulky-physical',
    label: '내구 물리',
    evs: { hp: 252, attack: 252, defense: 4, specialAttack: 0, specialDefense: 0, speed: 0 },
  },
  {
    id: 'bulky-special',
    label: '내구 특수',
    evs: { hp: 252, attack: 0, defense: 4, specialAttack: 252, specialDefense: 0, speed: 0 },
  },
  {
    id: 'tank',
    label: '내구 (HB)',
    evs: { hp: 252, attack: 0, defense: 252, specialAttack: 0, specialDefense: 4, speed: 0 },
  },
];

/** 개체값 빠른 프리셋: 6V · 5V(특공0/공격0) · 4V · 0V */
export const IV_PRESETS = [
  { id: '6v', label: '6V', ivs: { hp: 31, attack: 31, defense: 31, specialAttack: 31, specialDefense: 31, speed: 31 } },
  {
    id: '5v-spa0',
    label: '5V · 특공0',
    ivs: { hp: 31, attack: 31, defense: 31, specialAttack: 0, specialDefense: 31, speed: 31 },
  },
  {
    id: '5v-atk0',
    label: '5V · 공격0',
    ivs: { hp: 31, attack: 0, defense: 31, specialAttack: 31, specialDefense: 31, speed: 31 },
  },
  {
    id: '4v',
    label: '4V',
    ivs: { hp: 31, attack: 0, defense: 31, specialAttack: 0, specialDefense: 31, speed: 31 },
  },
  { id: '0v', label: '0V', ivs: { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 } },
];

export function evTotal(evs) {
  return EV_KEYS.reduce((sum, key) => sum + (Number(evs?.[key]) || 0), 0);
}

/** '6V' 처럼 개체값을 짧게 표기한다. */
export function ivSummary(ivs) {
  const values = IV_KEYS.map((key) => Number(ivs?.[key]) || 0);
  const perfect = values.filter((value) => value === IV_MAX).length;
  if (perfect === 6) return '6V';
  if (perfect > 0) return `${perfect}V`;
  return '0V';
}

export function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    if (value === null || value === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(value));
  } catch {
    /* 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)은 조용히 무시 */
  }
}

export function storageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function newUid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function toInt(value, fallback = 0) {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function clampInt(value, min, max, fallback = 0) {
  const n = toInt(value, fallback);
  return Math.max(min, Math.min(max, n));
}

function normalizeEvs(evs) {
  const source = evs && typeof evs === 'object' ? evs : {};
  const out = {};
  for (const key of EV_KEYS) out[key] = clampInt(source[key], 0, EV_MAX_PER_STAT, 0);
  return out;
}

function normalizeIvs(ivs) {
  const source = ivs && typeof ivs === 'object' ? ivs : {};
  const out = {};
  for (const key of IV_KEYS) out[key] = clampInt(source[key], 0, IV_MAX, 0);
  return out;
}

function toBool(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value === 'true' || value === '1';
  return false;
}

function normalizeMoves(moves) {
  const arr = Array.isArray(moves) ? moves : [];
  return Array.from({ length: 4 }, (_, i) => String(arr[i] ?? '').trim().slice(0, 60));
}

export function normalizeOwnedEntry(raw) {
  const entry = raw && typeof raw === 'object' ? raw : {};
  const speciesId = toInt(entry.speciesId, 0);
  const levelRaw = entry.level;
  const level = levelRaw === '' || levelRaw === null || levelRaw === undefined ? null : clampInt(levelRaw, 1, 100, 1);
  const gender = ['male', 'female', 'genderless'].includes(entry.gender) ? entry.gender : '';
  return {
    uid: entry.uid ? String(entry.uid) : newUid(),
    speciesId,
    nickname: String(entry.nickname ?? '').slice(0, 40),
    location: String(entry.location ?? '').slice(0, 30),
    level,
    gender,
    nature: String(entry.nature ?? '').slice(0, 20),
    evs: normalizeEvs(entry.evs),
    ivs: normalizeIvs(entry.ivs),
    alpha: toBool(entry.alpha),
    gmax: toBool(entry.gmax),
    shiny: toBool(entry.shiny),
    // 기본 종으로 합친 폼(모자 피카츄·마기아나 등)과 특수 특성(유대변화·마이페이스 등) 표시.
    form: String(entry.form ?? '').slice(0, 40),
    ability: String(entry.ability ?? '').slice(0, 40),
    moves: normalizeMoves(entry.moves),
    memo: String(entry.memo ?? '').slice(0, 500),
    updatedAt: typeof entry.updatedAt === 'string' && entry.updatedAt ? entry.updatedAt : new Date().toISOString(),
  };
}

function normalizeIdList(list) {
  if (!Array.isArray(list)) return [];
  const ids = new Set();
  for (const item of list) {
    const n = toInt(item, 0);
    if (n > 0) ids.add(n);
  }
  return [...ids].sort((a, b) => a - b);
}

function normalizeSizes(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, value] of Object.entries(source)) {
    const speciesId = toInt(key, 0);
    if (speciesId <= 0) continue;
    const marks = value && typeof value === 'object' ? value : {};
    const entry = {};
    for (const size of SIZE_KEYS) {
      const state = clampInt(marks[size], 0, 2, 0);
      if (state > 0) entry[size] = state;
    }
    // 기록이 하나도 없는 종은 상태에 남기지 않는다(Gist 파일을 가볍게 유지).
    if (Object.keys(entry).length) out[speciesId] = entry;
  }
  return out;
}

export function createEmptyState() {
  return {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    owned: [],
    favorites: [],
    caught: [],
    sizes: {},
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return createEmptyState();
  const ownedRaw = Array.isArray(raw.owned) ? raw.owned : [];
  const seenUids = new Set();
  const owned = [];
  for (const item of ownedRaw) {
    const entry = normalizeOwnedEntry(migrateOwnedEntry(item));
    if (!entry.speciesId) continue;
    if (seenUids.has(entry.uid)) entry.uid = newUid();
    seenUids.add(entry.uid);
    owned.push(entry);
  }
  const updatedAt =
    typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString()
      : new Date().toISOString();
  // 예전 상태 파일에는 sizes 가 없다 → 빈 객체로 채워 오류 없이 읽는다.
  const sizes = normalizeSizes(raw.sizes);
  return {
    version: STATE_VERSION,
    updatedAt,
    owned,
    favorites: normalizeIdList(raw.favorites).map(migrateSpeciesId).filter((id, i, arr) => arr.indexOf(id) === i).sort((a, b) => a - b),
    caught: normalizeIdList(raw.caught).map(migrateSpeciesId).filter((id, i, arr) => arr.indexOf(id) === i).sort((a, b) => a - b),
    sizes,
  };
}

export function loadLocalState() {
  const raw = storageGet(STORAGE_KEYS.state);
  if (!raw) return createEmptyState();
  try {
    return normalizeState(JSON.parse(raw));
  } catch {
    return createEmptyState();
  }
}

export function saveLocalState(state) {
  try {
    storageSet(STORAGE_KEYS.state, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function isEmptyState(state) {
  return (
    !state ||
    (state.owned.length === 0 &&
      state.favorites.length === 0 &&
      state.caught.length === 0 &&
      sizeSpeciesCount(state) === 0)
  );
}

function canonicalSizes(sizes) {
  const out = [];
  for (const speciesId of Object.keys(sizes || {})
    .map((key) => Number(key))
    .filter((id) => Number.isFinite(id) && id > 0)
    .sort((a, b) => a - b)) {
    const marks = sizes[speciesId] || {};
    const parts = SIZE_KEYS.filter((key) => marks[key]).map((key) => `${key}${marks[key]}`);
    if (parts.length) out.push(`${speciesId}:${parts.join(',')}`);
  }
  return out;
}

function canonicalOwned(entry) {
  return [
    entry.uid,
    entry.speciesId,
    entry.nickname,
    entry.location,
    entry.level ?? '',
    entry.gender,
    entry.nature,
    ...EV_KEYS.map((k) => entry.evs?.[k] ?? 0),
    ...IV_KEYS.map((k) => entry.ivs?.[k] ?? 0),
    entry.alpha ? '1' : '0',
    entry.gmax ? '1' : '0',
    entry.shiny ? '1' : '0',
    entry.form ?? '',
    entry.ability ?? '',
    ...normalizeMoves(entry.moves),
    entry.memo,
  ].join('\u0001');
}

export function canonicalState(state) {
  const owned = (state.owned || []).map(canonicalOwned).sort();
  return JSON.stringify({
    owned,
    favorites: [...(state.favorites || [])].sort((a, b) => a - b),
    caught: [...(state.caught || [])].sort((a, b) => a - b),
    sizes: canonicalSizes(state.sizes),
  });
}

export function compareStates(local, remote) {
  const sameContent = canonicalState(local) === canonicalState(remote);
  if (sameContent) return 'equal';
  const lt = Date.parse(local.updatedAt || 0) || 0;
  const rt = Date.parse(remote.updatedAt || 0) || 0;
  if (rt > lt) return 'remote-newer';
  if (lt > rt) return 'local-newer';
  return 'different';
}

/**
 * 두 상태를 합친다.
 * - 보유 개체: uid 기준 합집합, 같은 개체는 updatedAt 이 더 최근인 쪽을 사용
 * - 즐겨찾기/수집 체크: 합집합
 */
export function mergeStates(local, remote) {
  const map = new Map();
  for (const entry of remote.owned || []) {
    map.set(entry.uid, entry);
  }
  for (const entry of local.owned || []) {
    const existing = map.get(entry.uid);
    if (!existing) {
      map.set(entry.uid, entry);
      continue;
    }
    const lt = Date.parse(entry.updatedAt || 0) || 0;
    const rt = Date.parse(existing.updatedAt || 0) || 0;
    if (lt >= rt) map.set(entry.uid, entry);
  }
  // 로컬 순서를 우선 유지하고 원격에만 있던 개체를 뒤에 붙인다.
  const ordered = [];
  const added = new Set();
  for (const entry of local.owned || []) {
    const chosen = map.get(entry.uid);
    if (chosen && !added.has(chosen.uid)) {
      ordered.push(chosen);
      added.add(chosen.uid);
    }
  }
  for (const entry of remote.owned || []) {
    const chosen = map.get(entry.uid);
    if (chosen && !added.has(chosen.uid)) {
      ordered.push(chosen);
      added.add(chosen.uid);
    }
  }
  const favorites = [...new Set([...(local.favorites || []), ...(remote.favorites || [])])].sort((a, b) => a - b);
  const caught = [...new Set([...(local.caught || []), ...(remote.caught || [])])].sort((a, b) => a - b);
  // 사이즈 마커는 종·크기마다 더 많이 기록된 쪽(1 잡음 < 2 이로치)을 남긴다.
  const sizes = {};
  for (const source of [remote.sizes || {}, local.sizes || {}]) {
    for (const [key, marks] of Object.entries(source)) {
      const speciesId = Number(key);
      if (!Number.isFinite(speciesId) || speciesId <= 0 || !marks) continue;
      const merged = { ...(sizes[speciesId] || {}) };
      for (const size of SIZE_KEYS) {
        const value = Number(marks[size]) || 0;
        if (value > (merged[size] || 0)) merged[size] = Math.min(2, value);
      }
      if (Object.keys(merged).length) sizes[speciesId] = merged;
    }
  }
  return {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    owned: ordered,
    favorites,
    caught,
    sizes,
  };
}

export function serializeBackup(state) {
  return JSON.stringify(
    {
      app: 'pokemon-dictionary',
      kind: 'backup',
      version: STATE_VERSION,
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2,
  );
}

export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON 파일을 읽을 수 없습니다. 올바른 JSON 파일인지 확인해 주세요.');
  }
  let candidate = parsed;
  if (parsed && typeof parsed === 'object' && parsed.app === 'pokemon-dictionary' && parsed.state) {
    candidate = parsed.state;
  }
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    !Array.isArray(candidate.owned) ||
    !Array.isArray(candidate.favorites) ||
    !Array.isArray(candidate.caught)
  ) {
    throw new Error('포켓몬 도감 백업 형식이 아닙니다.');
  }
  return normalizeState(candidate);
}
