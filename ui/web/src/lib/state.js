export const STATE_VERSION = 1;

export const STORAGE_KEYS = {
  state: 'pd:state:v1',
  token: 'pd:githubToken',
  gistId: 'pd:gistId',
  theme: 'pd:theme',
};

export const LOCATION_PRESETS = ['HOME', 'S/V', 'Z-A', 'GO'];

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

export const EV_LABELS = {
  hp: 'HP',
  attack: '공격',
  defense: '방어',
  specialAttack: '특수공격',
  specialDefense: '특수방어',
  speed: '스피드',
};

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
  for (const key of EV_KEYS) out[key] = clampInt(source[key], 0, 252, 0);
  return out;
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

export function createEmptyState() {
  return {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    owned: [],
    favorites: [],
    caught: [],
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return createEmptyState();
  const ownedRaw = Array.isArray(raw.owned) ? raw.owned : [];
  const seenUids = new Set();
  const owned = [];
  for (const item of ownedRaw) {
    const entry = normalizeOwnedEntry(item);
    if (!entry.speciesId) continue;
    if (seenUids.has(entry.uid)) entry.uid = newUid();
    seenUids.add(entry.uid);
    owned.push(entry);
  }
  const updatedAt =
    typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString()
      : new Date().toISOString();
  return {
    version: STATE_VERSION,
    updatedAt,
    owned,
    favorites: normalizeIdList(raw.favorites),
    caught: normalizeIdList(raw.caught),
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
  return !state || (state.owned.length === 0 && state.favorites.length === 0 && state.caught.length === 0);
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
  return {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    owned: ordered,
    favorites,
    caught,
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
