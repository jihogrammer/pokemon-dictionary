import './styles.css';
import { loadPokemonData } from './lib/data.js';
import {
  typeNames,
  abilityNames,
  moveNames,
  statName,
  TYPE_ORDER,
  getPokemonNames,
} from './lib/names.js';
import {
  STORAGE_KEYS,
  LOCATION_PRESETS,
  GENDERS,
  NATURES,
  EV_KEYS,
  EV_LABELS,
  IV_KEYS,
  IV_MAX,
  EV_MAX_PER_STAT,
  EV_MAX_TOTAL,
  EV_PRESETS,
  IV_PRESETS,
  evTotal,
  ivSummary,
  SIZE_KEYS,
  SIZE_LABELS,
  SIZE_NAMES,
  nextSizeState,
  sizeMarksOf,
  sizeCountOf,
  sizeSpeciesCount,
  storageGet,
  storageSet,
  storageRemove,
  newUid,
  normalizeState,
  loadLocalState,
  saveLocalState,
  normalizeOwnedEntry,
  serializeBackup,
  parseBackup,
} from './lib/state.js';
import { SyncManager } from './lib/sync.js';
import { choseongHaystack, isChoseongToken } from './lib/hangul.js';
import { applyHomeFormPolicy } from './lib/forms.js';

// 검색 결과처럼 작은 목록은 한 번에 다 그리고, 이보다 많으면 화면 주변 행만 DOM에 둔다.
const VIRTUAL_THRESHOLD = 60;
// 화면 위·아래로 미리 그려 둘 행 수 (빠르게 스크롤해도 빈 화면이 보이지 않을 만큼만)
const OVERSCAN_ROWS = 2;

const app = {
  data: [],
  index: [],
  byId: new Map(),
  dataStatus: 'loading',
  dataSource: 'loading',
  dataVersion: '',
  dataError: '',
  filtered: [],
  ownedCounts: new Map(),
  gridView: null,
  query: '',
  typeFilters: [],
  sort: 'id-asc',
  favOnly: false,
  caughtOnly: false,
  sizeFilter: '',
  tab: 'dex',
  state: loadLocalState(),
  theme: 'light',
  modal: null,
  toastTimer: null,
  gmaxSpecies: new Set(),
  formPolicy: null,
};

/** @type {SyncManager | null} */
let sync = null;

// ---------------------------------------------------------------------------
// 유틸
// ---------------------------------------------------------------------------
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function padId(id) {
  return `#${String(id).padStart(4, '0')}`;
}

function fmtDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '알 수 없음';
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${p(date.getMonth() + 1)}.${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function fmtTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ko-KR', { hour12: false });
}

function artworkOf(pokemon) {
  const art = pokemon?.sprites?.other?.['official-artwork'];
  return art?.front_default || art?.front_shiny || pokemon?.sprites?.front_default || '';
}

function frontSpriteOf(pokemon) {
  return pokemon?.sprites?.front_default || pokemon?.sprites?.other?.['official-artwork']?.front_default || '';
}

function typeSlugsOf(pokemon) {
  return [...(pokemon?.types || [])]
    .sort((a, b) => (a?.slot || 0) - (b?.slot || 0))
    .map((item) => item?.type?.name)
    .filter(Boolean);
}

function statsTotalOf(pokemon) {
  return (pokemon?.stats || []).reduce((sum, s) => sum + (Number(s?.base_stat) || 0), 0);
}

// 기술 습득 정보는 두 형태를 모두 읽는다.
//  - 새 배포 데이터: { move: { name }, learn: { level, methods: ['level-up', ...] } }
//  - 예전 배포 데이터·예전 캐시: { move: { name }, version_group_details: [ ... ] }
const METHOD_ORDER = ['machine', 'egg', 'tutor', 'level-up', 'other'];
const METHOD_LABELS = {
  'level-up': '레벨',
  machine: '기술머신',
  egg: '알',
  tutor: '가르침',
  other: '기타',
};

function methodLabelOf(method) {
  return METHOD_LABELS[method] || method;
}

function moveLearnInfo(moveEntry) {
  const learn = moveEntry?.learn;
  if (learn && (Array.isArray(learn.methods) || Number.isFinite(Number(learn.level)))) {
    return {
      level: Number(learn.level) || 0,
      methods: Array.isArray(learn.methods) ? learn.methods.filter(Boolean) : [],
    };
  }
  const details = Array.isArray(moveEntry?.version_group_details) ? moveEntry.version_group_details : [];
  let level = 0;
  const methods = [];
  for (const d of details) {
    const method = d?.move_learn_method?.name;
    if (method && !methods.includes(method)) methods.push(method);
    const lvl = Number(d?.level_learned_at) || 0;
    if (lvl > 0 && (level === 0 || lvl < level)) level = lvl;
  }
  return { level, methods };
}

function typeBadgeHtml(slug) {
  const safe = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy', 'unknown', 'stellar'].includes(slug)
    ? slug
    : 'unknown';
  return `<span class="type-badge type-${safe}" data-type="${esc(slug)}">${esc(typeNames(slug).ko)}</span>`;
}

function genderLabel(value) {
  return GENDERS.find((g) => g.value === value)?.label || '';
}

// ---------------------------------------------------------------------------
// 데이터 인덱스 & 검색
// ---------------------------------------------------------------------------
const moveTokenCache = new Map();
const abilityTokenCache = new Map();

function moveTokens(slug) {
  let token = moveTokenCache.get(slug);
  if (!token) {
    const n = moveNames(slug);
    token = `${slug} ${n.ko} ${n.en} ${n.ja}`;
    moveTokenCache.set(slug, token);
  }
  return token;
}

function abilityTokens(slug) {
  let token = abilityTokenCache.get(slug);
  if (!token) {
    const n = abilityNames(slug);
    token = `${slug} ${n.ko} ${n.en} ${n.ja}`;
    abilityTokenCache.set(slug, token);
  }
  return token;
}

function buildIndex(data) {
  moveTokenCache.clear();
  abilityTokenCache.clear();
  return data.map((p) => {
    const id = Number(p.id);
    const slug = p.name || '';
    const baseNames = getPokemonNames(id, slug);
    // 규칙 파일(또는 batch 가 넣은 폼 표기)의 한국어 이름을 화면 이름으로 쓴다.
    const curatedName = p.curation?.displayName || '';
    const names = curatedName ? { ...baseNames, ko: curatedName } : baseNames;
    const formOptions = Array.isArray(p.curation?.forms) ? p.curation.forms : [];
    const specialAbilities = Array.isArray(p.curation?.abilities) ? p.curation.abilities : [];
    const typeSlugs = typeSlugsOf(p);
    const abilities = (p.abilities || []).map((a) => a?.ability?.name).filter(Boolean);
    const moves = (p.moves || []).map((m) => m?.move?.name).filter(Boolean);
    const typeTokens = typeSlugs.map((t) => {
      const n = typeNames(t);
      return `${t} ${n.ko} ${n.en} ${n.ja}`;
    });
    const haystack = [
      String(id),
      String(id).padStart(4, '0'),
      slug,
      names.ko,
      names.en,
      names.ja,
      ...typeTokens,
      ...abilities.map(abilityTokens),
      ...moves.map(moveTokens),
      // 기본 종으로 합친 폼도 한국어 폼명으로 찾을 수 있게 한다(예: '오리지널캡' → 피카츄).
      ...formOptions.map((form) => `${form.label || ''} ${form.slug || ''}`),
      ...specialAbilities.map(abilityTokens),
    ]
      .join(' ')
      .toLowerCase();
    const statsTotal = statsTotalOf(p);
    const statMap = {};
    for (const s of p.stats || []) {
      if (s?.stat?.name) statMap[s.stat.name] = Number(s.base_stat) || 0;
    }
    const speciesSlug = p.species?.name || slug;
    return {
      raw: p,
      id,
      idPadded: padId(id),
      slug,
      speciesSlug,
      names,
      typeSlugs,
      abilities,
      moves,
      statMap,
      statsTotal,
      haystack,
      // 초성 검색용: '피카츄' → 'ㅍㅋㅊ'
      initials: choseongHaystack(names.ko, names.en, slug),
      canGmax: Boolean(p.curation?.canGmax) || app.gmaxSpecies.has(speciesSlug),
      formOptions,
      specialAbilities,
    };
  });
}

function getFilteredEntries() {
  const fav = new Set(app.state.favorites);
  const caught = new Set(app.state.caught);
  const tokens = app.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const digits = token.replace(/^#/, '');
      const isNumber = /^\d+$/.test(digits);
      return {
        raw: token,
        num: isNumber ? Number(digits) : null,
        choseong: isChoseongToken(token) ? token : null,
      };
    });

  const typeFilters = app.typeFilters;
  const sizeFilter = app.sizeFilter;
  const filtered = app.index.filter((entry) => {
    if (typeFilters.length && !typeFilters.every((slug) => entry.typeSlugs.includes(slug))) return false;
    if (app.favOnly && !fav.has(entry.id)) return false;
    if (app.caughtOnly && !caught.has(entry.id)) return false;
    // 사이즈 필터: 'any' 는 아무 크기나 기록된 종, 그 외에는 그 크기가 기록된 종
    if (sizeFilter === 'any') {
      if (sizeCountOf(app.state, entry.id) === 0) return false;
    } else if (sizeFilter) {
      if (!sizeMarksOf(app.state, entry.id)[sizeFilter]) return false;
    }
    for (const token of tokens) {
      if (token.num !== null) {
        if (entry.id !== token.num) return false;
      } else if (token.choseong) {
        // 초성만 입력한 경우: 이름의 초성 문자열에서 찾는다. (ㅍㅋㅊ → 피카츄)
        if (!entry.initials.includes(token.choseong)) return false;
      } else if (!entry.haystack.includes(token.raw)) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  if (app.sort === 'id-desc') sorted.sort((a, b) => b.id - a.id);
  else if (app.sort === 'name-ko') sorted.sort((a, b) => a.names.ko.localeCompare(b.names.ko, 'ko') || a.id - b.id);
  else if (app.sort === 'stats-desc') sorted.sort((a, b) => b.statsTotal - a.statsTotal || a.id - b.id);
  else sorted.sort((a, b) => a.id - b.id);
  return sorted;
}

// ---------------------------------------------------------------------------
// 테마
// ---------------------------------------------------------------------------
function loadTheme() {
  const saved = storageGet(STORAGE_KEYS.theme);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme, persist = true) {
  app.theme = theme;
  document.documentElement.dataset.theme = theme;
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    const dark = theme === 'dark';
    btn.textContent = dark ? '☀️' : '🌙';
    btn.setAttribute('aria-label', dark ? '라이트 모드로 전환' : '다크 모드로 전환');
    btn.title = dark ? '라이트 모드' : '다크 모드';
  }
  if (persist) storageSet(STORAGE_KEYS.theme, theme);
}

// ---------------------------------------------------------------------------
// 셸 렌더링
// ---------------------------------------------------------------------------
function renderShell() {
  document.getElementById('app').innerHTML = `
    <header class="app-header">
      <div class="header-inner">
        <div class="brand">
          <span class="brand-ball" aria-hidden="true"></span>
          <div>
            <h1>포켓몬 도감</h1>
            <p class="brand-sub">검색 · 보유 관리 · GitHub Gist 동기화</p>
          </div>
        </div>
        <div class="header-actions">
          <div class="sync-box">
            <span class="badge" id="sync-badge" data-testid="sync-status" data-status="disconnected" role="status">미연결</span>
            <span class="sync-detail" id="sync-detail" data-testid="sync-detail"></span>
          </div>
          <button type="button" class="btn btn-primary" id="sync-now" data-action="sync-now" data-testid="sync-now">지금 동기화</button>
          <button type="button" class="btn" data-action="open-settings" data-testid="open-settings" aria-label="설정 열기">⚙ 설정</button>
          <button type="button" class="btn icon-btn" id="theme-toggle" data-action="toggle-theme" data-testid="theme-toggle" aria-label="다크 모드로 전환">🌙</button>
        </div>
      </div>
    </header>

    <nav class="tabs" role="tablist" aria-label="화면 전환">
      <button type="button" class="tab active" id="tab-dex" role="tab" data-action="switch-tab" data-tab="dex" data-testid="tab-dex" aria-selected="true" aria-controls="dex-view">도감</button>
      <button type="button" class="tab" id="tab-owned" role="tab" data-action="switch-tab" data-tab="owned" data-testid="tab-owned" aria-selected="false" aria-controls="owned-view">내 포켓몬 <span id="owned-count" class="pill" data-testid="owned-count">0</span></button>
    </nav>

    <main id="main">
      <section id="dex-view" aria-label="도감 검색">
        <div class="toolbar card-surface">
          <div class="search-row">
            <label class="search-box">
              <span aria-hidden="true">🔍</span>
              <input id="search-input" data-testid="search-input" type="search" placeholder="이름·초성(ㅍㅋㅊ)·번호·타입·특성·기술 검색" autocomplete="off" enterkeyhint="search" aria-label="포켓몬 검색" />
              <button type="button" class="clear-btn" data-action="clear-search" data-testid="clear-search" aria-label="검색어 지우기" hidden>✕</button>
            </label>
            <select id="sort-select" data-testid="sort-select" aria-label="정렬">
              <option value="id-asc">도감번호 ↑</option>
              <option value="id-desc">도감번호 ↓</option>
              <option value="name-ko">이름 가나다순</option>
              <option value="stats-desc">종족값 합계 높은순</option>
            </select>
          </div>
          <div class="type-filter-head">
            <span class="filter-label">타입 <span class="muted" data-testid="type-filter-hint">최대 2개 · 둘 다 가진 포켓몬만</span></span>
            <span class="type-filter-active" id="type-filter-active" data-testid="type-filter-active"></span>
          </div>
          <div class="type-chips" id="type-chips" role="group" aria-label="타입 필터"></div>
          <div class="filter-row">
            <label class="check-chip"><input type="checkbox" id="fav-only" data-testid="fav-only" /> ★ 즐겨찾기만</label>
            <label class="check-chip"><input type="checkbox" id="caught-only" data-testid="caught-only" /> ✓ 수집 체크만</label>
            <select id="size-filter" data-testid="size-filter" aria-label="사이즈 필터">
              <option value="">📏 사이즈 전체</option>
              <option value="any">📏 기록 있음</option>
              ${SIZE_KEYS.map((key) => `<option value="${key}">📏 ${SIZE_LABELS[key]} · ${SIZE_NAMES[key]}</option>`).join('')}
            </select>
            <span class="data-source" id="data-source" data-testid="data-source" data-source="loading">데이터 불러오는 중…</span>
          </div>
        </div>
        <div class="results-head">
          <span id="result-count" data-testid="result-count" aria-live="polite">…</span>
          <span id="collection-summary" class="muted" data-testid="collection-summary"></span>
        </div>
        <div id="grid" class="grid" data-testid="pokemon-grid"></div>
        <div id="grid-empty" class="empty-state" data-testid="grid-empty" hidden></div>
      </section>

      <section id="owned-view" aria-label="내 보유 포켓몬" hidden>
        <div class="owned-head card-surface">
          <div>
            <h2>내 보유 포켓몬</h2>
            <p class="muted" id="owned-summary" data-testid="owned-summary"></p>
          </div>
          <button type="button" class="btn btn-primary" data-action="switch-tab" data-tab="dex" data-testid="owned-add-from-dex">＋ 도감에서 추가</button>
        </div>
        <div id="owned-list" class="owned-list" data-testid="owned-list"></div>
      </section>
    </main>

    <footer class="app-footer">
      데이터: PokeAPI · 이름: PokeAPI 다국어 데이터 · 동기화: GitHub 비공개 Gist(<code>pokemon-dictionary-state.json</code>) · 토큰은 이 브라우저에만 저장
    </footer>

    <div id="modal-root"></div>
    <div id="toast-root" class="toast-root" role="status" aria-live="polite" data-testid="toast-root"></div>
  `;
}

function renderTypeChips() {
  const el = document.getElementById('type-chips');
  if (!el) return;
  const selected = app.typeFilters;
  const allActive = selected.length === 0;
  el.innerHTML =
    `<button type="button" class="type-chip ${allActive ? 'active' : ''}" data-action="filter-type" data-type="" data-testid="type-all" aria-pressed="${allActive}">전체</button>` +
    TYPE_ORDER.map((slug) => {
      const active = selected.includes(slug);
      const order = active ? selected.indexOf(slug) + 1 : 0;
      return `<button type="button" class="type-chip ${active ? 'active' : ''}" data-action="filter-type" data-type="${slug}" data-testid="type-${slug}" aria-pressed="${active}"${active ? ` data-order="${order}"` : ''}>${order ? `<span class="chip-order">${order}</span>` : ''}${esc(typeNames(slug).ko)}</button>`;
    }).join('');
  const activeLabel = document.getElementById('type-filter-active');
  if (activeLabel) {
    activeLabel.textContent = selected.length
      ? `${selected.map((slug) => typeNames(slug).ko).join(' + ')}${selected.length === 2 ? ' (모두 보유)' : ''}`
      : '';
    activeLabel.dataset.count = String(selected.length);
  }
}

/** 타입 칩 토글: 최대 2개. 2개를 넘기면 먼저 고른 타입을 밀어낸다. */
function toggleTypeFilter(slug) {
  if (!slug) {
    app.typeFilters = [];
    renderTypeChips();
    renderGrid();
    return;
  }
  const current = app.typeFilters;
  if (current.includes(slug)) {
    app.typeFilters = current.filter((item) => item !== slug);
  } else if (current.length < 2) {
    app.typeFilters = [...current, slug];
  } else {
    app.typeFilters = [current[1], slug];
    showToast('타입은 최대 2개까지 선택할 수 있어 먼저 고른 타입을 해제했습니다.');
  }
  renderTypeChips();
  renderGrid();
}

function renderTabs() {
  const dexTab = document.getElementById('tab-dex');
  const ownedTab = document.getElementById('tab-owned');
  const dexView = document.getElementById('dex-view');
  const ownedView = document.getElementById('owned-view');
  const isDex = app.tab === 'dex';
  if (dexTab) {
    dexTab.classList.toggle('active', isDex);
    dexTab.setAttribute('aria-selected', String(isDex));
  }
  if (ownedTab) {
    ownedTab.classList.toggle('active', !isDex);
    ownedTab.setAttribute('aria-selected', String(!isDex));
  }
  if (dexView) dexView.hidden = !isDex;
  if (ownedView) ownedView.hidden = isDex;
  const count = document.getElementById('owned-count');
  if (count) count.textContent = String(app.state.owned.length);
}

function renderDataStatus() {
  const el = document.getElementById('data-source');
  if (!el) return;
  el.dataset.source = app.dataSource;
  if (app.dataStatus === 'loading') {
    el.textContent = '데이터 불러오는 중…';
  } else if (app.dataStatus === 'error') {
    el.textContent = `데이터 오류: ${app.dataError}`;
  } else {
    const label =
      app.dataSource === 'network'
        ? '네트워크'
        : app.dataSource === 'cache'
          ? '캐시(IndexedDB)'
          : app.dataSource === 'cached-offline'
            ? '오프라인 캐시'
            : app.dataSource;
    const versionText = app.dataVersion ? ` · 버전 ${String(app.dataVersion).replace(/"/g, '').slice(0, 22)}` : '';
    const excludedCount = app.formPolicy?.excluded?.length || 0;    const policyText = excludedCount ? ` · HOME 폼 ${excludedCount.toLocaleString()}개 제외` : '';
    el.textContent = `데이터: ${label} · ${app.data.length.toLocaleString()}마리${policyText}${versionText}`;
  }
}

// ---------------------------------------------------------------------------
// 동기화 상태 표시
// ---------------------------------------------------------------------------
function renderSync() {
  const badge = document.getElementById('sync-badge');
  const detail = document.getElementById('sync-detail');
  if (!badge || !sync) return;
  const st = sync.getStatus();
  const labels = {
    disconnected: '미연결',
    synced: '동기화됨',
    syncing: '동기화 중…',
    error: '오프라인·오류',
  };
  const label = labels[st.state] || labels.disconnected;
  badge.textContent = label;
  badge.dataset.status = st.state;
  badge.dataset.detail = st.detail || '';
  badge.title = st.error || st.detail || label;

  let detailText = '';
  if (st.state === 'syncing' && st.detail) detailText = st.detail;
  else if (st.state === 'synced' && st.at) detailText = `마지막 동기화 ${fmtTime(st.at)}`;
  else if (st.state === 'error') detailText = st.error || '동기화 오류';
  else if (st.state === 'disconnected') detailText = '';
  if (detail) {
    detail.textContent = detailText;
    detail.title = detailText;
  }
  updateGistInfo();
}

function showToast(message, kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const cls = kind === 'error' ? 'error' : kind === 'success' ? 'success' : '';
  root.innerHTML = `<div class="toast ${cls}" data-testid="toast">${esc(message)}</div>`;
  root.classList.add('show');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => {
    root.classList.remove('show');
  }, 4200);
}

// ---------------------------------------------------------------------------
// 데이터 적용
// ---------------------------------------------------------------------------
function applyDataset(data, source, version) {
  // 도감에는 Pokémon HOME 에 보관 가능한 영구 폼만 남긴다.
  const policy = applyHomeFormPolicy(data);
  app.formPolicy = policy;
  app.gmaxSpecies = policy.gmaxSpecies;
  app.data = policy.entries;
  app.dataStatus = 'ready';
  app.dataSource = source;
  app.dataVersion = version || '';
  app.dataError = '';
  app.index = buildIndex(app.data);
  app.byId = new Map(app.index.map((entry) => [entry.id, entry]));
  renderDataStatus();
  if (app.tab === 'dex') renderGrid();
  else renderOwned();
  if (app.modal?.type === 'detail') renderModal({ preserveScroll: true });
}

async function initData() {
  app.dataStatus = 'loading';
  app.dataSource = 'loading';
  app.dataError = '';
  renderDataStatus();
  renderGrid();
  await loadPokemonData((update) => {
    if (update.status === 'error') {
      app.dataStatus = 'error';
      app.dataError = update.error || '데이터를 불러오지 못했습니다.';
      app.dataSource = 'error';
      renderDataStatus();
      renderGrid();
      if (app.modal?.type === 'detail') closeModal();
      return;
    }
    applyDataset(update.data, update.source, update.version);
    if (update.warning) {
      showToast(`오프라인 캐시를 사용 중입니다. (${update.warning})`, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// 도감 그리드 — 사이즈 마커 (Z-A 미니앱과 같은 6가지 크기 · 0 미기록 / 1 잡음 / 2 이로치)
// ---------------------------------------------------------------------------
/** 카드 위의 작은 마커. 항상 6칸을 그려 두어 카드 높이가 상태에 따라 달라지지 않는다. */
function sizeChipsHtml(id) {
  const marks = sizeMarksOf(app.state, id);
  return SIZE_KEYS.map((key) => {
    const state = marks[key] || 0;
    return `<i class="sz-mark sz-${key}${state === 1 ? ' on' : ''}${state === 2 ? ' sh' : ''}" data-size="${key}">${SIZE_LABELS[key]}</i>`;
  }).join('');
}

/** 사이즈 상태가 바뀌었을 때 카드 DOM(이미지 포함)을 다시 만들지 않고 마커만 제자리에서 갱신한다. */
function updateCardSizes(node, id) {
  const row = node.querySelector('.card-sizes');
  if (!row) return;
  const marks = sizeMarksOf(app.state, id);
  row.querySelectorAll('.sz-mark').forEach((mark) => {
    const state = marks[mark.dataset.size] || 0;
    mark.classList.toggle('on', state === 1);
    mark.classList.toggle('sh', state === 2);
  });
}

function attachImageFallbacks(container) {
  if (!container) return;
  container.querySelectorAll('img[data-fallback]').forEach((img) => {
    if (img.dataset.fallbackBound === '1') return;
    img.dataset.fallbackBound = '1';
    const applyFallback = () => {
      // 창 밖으로 나가 해제 중인(문서에 없는) 카드의 이미지는 폴백을 시작하지 않는다.
      if (!img.isConnected) return;
      const fallback = img.dataset.fallback;
      if (fallback && img.dataset.fallbackTried !== '1' && img.src !== fallback) {
        img.dataset.fallbackTried = '1';
        img.src = fallback;
        return;
      }
      const holder = img.closest('.card-img, .detail-art, .owned-thumb');
      if (holder) holder.classList.add('img-fallback');
      img.style.visibility = 'hidden';
    };
    img.addEventListener('error', applyFallback);
    // 템플릿에서 막 만든(아직 문서에 붙기 전) 이미지는 complete=true·naturalWidth=0 이라
    // 문서에 붙은 이미지만 즉시 검사한다.
    if (img.isConnected && img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
      applyFallback();
    }
  });
}

function cardHtml(entry, ownedCounts) {
  const id = entry.id;
  const fav = app.state.favorites.includes(id);
  const caught = app.state.caught.includes(id);
  const ownedCount = ownedCounts.get(id) || 0;
  const artwork = artworkOf(entry.raw);
  const fallback = frontSpriteOf(entry.raw);
  return `
    <article class="card" data-id="${id}" data-testid="pokemon-card">
      <button type="button" class="card-hit" data-action="open-detail" data-id="${id}" aria-label="${esc(entry.names.ko)} ${entry.idPadded} 상세 보기">
        <div class="card-img">
          ${artwork ? `<img loading="lazy" decoding="async" src="${esc(artwork)}" alt="" data-fallback="${esc(fallback)}" />` : ''}
        </div>
        <div class="card-info">
          <span class="card-num">${entry.idPadded}</span>
          <strong class="card-name">${esc(entry.names.ko)}</strong>
          <span class="card-sub">${esc(entry.names.en)}</span>
          <span class="card-types">${entry.typeSlugs.map(typeBadgeHtml).join('')}</span>
          <span class="card-sizes" data-testid="card-sizes-${id}" aria-hidden="true">${sizeChipsHtml(id)}</span>
        </div>
      </button>
      <div class="card-tools">
        <button type="button" class="icon-toggle fav ${fav ? 'active' : ''}" data-action="toggle-favorite" data-id="${id}" data-testid="fav-${id}" aria-pressed="${fav}" aria-label="${esc(entry.names.ko)} 즐겨찾기" title="즐겨찾기">${fav ? '★' : '☆'}</button>
        <button type="button" class="icon-toggle caught ${caught ? 'active' : ''}" data-action="toggle-caught" data-id="${id}" data-testid="caught-${id}" aria-pressed="${caught}" aria-label="${esc(entry.names.ko)} 수집 체크" title="수집 체크">${caught ? '✓' : '○'}</button>
      </div>
      ${ownedCount ? `<span class="owned-badge" data-testid="owned-badge-${id}">보유 ${ownedCount}</span>` : ''}
    </article>
  `;
}

function collectOwnedCounts() {
  const ownedCounts = new Map();
  for (const entry of app.state.owned) {
    ownedCounts.set(entry.speciesId, (ownedCounts.get(entry.speciesId) || 0) + 1);
  }
  return ownedCounts;
}

function createCardNode(entry) {
  const template = document.createElement('template');
  template.innerHTML = cardHtml(entry, app.ownedCounts).trim();
  return template.content.firstElementChild;
}

/** 창 밖으로 밀려난 카드: 이미지 비트맵이 붙잡히지 않도록 src 를 떼고 DOM에서 뺀다. */
function releaseCardNode(node) {
  if (!node) return;
  node.querySelectorAll('img').forEach((img) => {
    img.removeAttribute('src');
    img.removeAttribute('srcset');
  });
  node.remove();
}

/** 즐겨찾기·수집 체크·보유 배지가 바뀌었을 때 카드 DOM(이미지 포함)을 다시 만들지 않고 표시만 갱신한다. */
function updateCardState(node, entry) {
  if (!node || !entry) return;
  const id = entry.id;
  const fav = app.state.favorites.includes(id);
  const caught = app.state.caught.includes(id);
  const favBtn = node.querySelector(`[data-testid="fav-${id}"]`);
  if (favBtn) {
    favBtn.classList.toggle('active', fav);
    favBtn.setAttribute('aria-pressed', String(fav));
    favBtn.textContent = fav ? '★' : '☆';
  }
  const caughtBtn = node.querySelector(`[data-testid="caught-${id}"]`);
  if (caughtBtn) {
    caughtBtn.classList.toggle('active', caught);
    caughtBtn.setAttribute('aria-pressed', String(caught));
    caughtBtn.textContent = caught ? '✓' : '○';
  }
  const count = app.ownedCounts.get(id) || 0;
  let badge = node.querySelector('.owned-badge');
  if (count > 0) {
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'owned-badge';
      node.appendChild(badge);
    }
    badge.dataset.testid = `owned-badge-${id}`;
    badge.textContent = `보유 ${count}`;
  } else if (badge) {
    badge.remove();
  }
  updateCardSizes(node, id);
}

// ---------------------------------------------------------------------------
// 무한 스크롤 — 화면 주변 행만 DOM에 두는 윈도우 가상화
// ---------------------------------------------------------------------------
function createGridView() {
  return {
    mode: 'none',
    entries: null,
    dataRef: null,
    width: 0,
    cols: 1,
    rowH: 0,
    gap: 0,
    stride: 0,
    startRow: -1,
    endRow: -1,
    cards: new Map(),
    topSpacer: null,
    bottomSpacer: null,
  };
}

/** 목록과 무관한 빈 그리드 상태로 되돌린다. */
function resetGridDom(grid) {
  grid.classList.remove('grid-virtual');
  grid.style.removeProperty('--pd-card-h');
  grid.replaceChildren();
  app.filtered = [];
  app.gridView = createGridView();
}

/**
 * 첫 카드 하나를 잠깐 그려 실제 열 개수와 카드(행) 높이를 잰다.
 * 잰 값은 같은 작업 안에서 바로 창 렌더로 바뀌므로 화면에는 그려지지 않는다.
 */
function measureGridLayout(entries) {
  const grid = document.getElementById('grid');
  grid.classList.remove('grid-virtual');
  grid.style.removeProperty('--pd-card-h');
  const probe = createCardNode(entries[0]);
  grid.replaceChildren(probe);
  const cs = getComputedStyle(grid);
  const tracks = cs.gridTemplateColumns.split(' ').filter((value) => value && value !== 'none');
  const rect = probe.getBoundingClientRect();
  const view = createGridView();
  view.mode = 'virtual';
  view.cols = Math.max(1, tracks.length);
  view.gap = parseFloat(cs.rowGap) || 0;
  view.rowH = rect.height;
  view.stride = view.rowH + view.gap;
  view.width = grid.clientWidth;
  probe.remove();
  return view;
}

function remeasureVirtualGrid() {
  const grid = document.getElementById('grid');
  const entries = app.filtered;
  if (!grid || !entries.length) return;
  const view = measureGridLayout(entries);
  view.entries = entries;
  view.dataRef = app.data;
  app.gridView = view;
  grid.classList.add('grid-virtual');
  grid.style.setProperty('--pd-card-h', `${view.rowH}px`);
  renderGridWindow({ reset: true });
}

function ensureGridSpacer(view, side, height) {
  const key = side === 'top' ? 'topSpacer' : 'bottomSpacer';
  let el = view[key];
  if (!(height > 0)) {
    if (el) {
      el.remove();
      view[key] = null;
    }
    return null;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'grid-spacer';
    el.dataset.spacer = side;
    el.setAttribute('aria-hidden', 'true');
    view[key] = el;
  }
  el.style.height = `${Math.round(height * 1000) / 1000}px`;
  return el;
}

function computeWindowRows(grid, view, totalRows) {
  const gridTop = grid.getBoundingClientRect().top + window.scrollY;
  const localTop = window.scrollY - gridTop;
  const localBottom = window.scrollY + window.innerHeight - gridTop;
  const stride = view.stride || 1;
  let firstVisible = Math.floor(Math.max(0, localTop) / stride);
  let lastVisible = Math.max(0, Math.floor(localBottom / stride));
  firstVisible = Math.min(Math.max(0, firstVisible), totalRows - 1);
  lastVisible = Math.min(Math.max(firstVisible, lastVisible), totalRows - 1);
  return {
    startRow: Math.max(0, firstVisible - OVERSCAN_ROWS),
    endRow: Math.min(totalRows, lastVisible + 1 + OVERSCAN_ROWS),
  };
}

/**
 * 현재 스크롤 위치 주변 행만 DOM에 유지한다.
 * - 남아 있는 카드는 그대로 두고 새로 들어온 카드만 만들어 끼워 넣는다(이미지 깜빡임 방지).
 * - 위/아래 여백(spacer) 높이로 전체 스크롤 높이를 실제 목록 길이와 맞춰 둔다(스크롤 점프 방지).
 */
function renderGridWindow({ reset = false } = {}) {
  const grid = document.getElementById('grid');
  const view = app.gridView;
  if (!grid || !view || view.mode !== 'virtual') return;
  const entries = app.filtered;
  if (!entries.length) return;

  const totalRows = Math.ceil(entries.length / view.cols);
  const { startRow, endRow } = computeWindowRows(grid, view, totalRows);
  const startIndex = startRow * view.cols;
  const endIndex = Math.min(endRow * view.cols, entries.length);
  const cards = view.cards;

  if (reset) {
    for (const node of cards.values()) releaseCardNode(node);
    cards.clear();
    view.startRow = -1;
    view.endRow = -1;
  }

  // 창 밖으로 나간 카드는 이미지 비트맵까지 놓아 준다.
  for (const [idx, node] of [...cards]) {
    if (idx < startIndex || idx >= endIndex) {
      releaseCardNode(node);
      cards.delete(idx);
    }
  }

  // 새로 들어온 카드만 만든다.
  const created = [];
  for (let idx = startIndex; idx < endIndex; idx += 1) {
    if (cards.has(idx)) continue;
    const node = createCardNode(entries[idx]);
    cards.set(idx, node);
    created.push({ idx, node });
  }
  const topHeight = startRow > 0 ? startRow * view.stride - view.gap : 0;
  const bottomRows = totalRows - endRow;
  const bottomHeight = bottomRows > 0 ? bottomRows * view.stride - view.gap : 0;
  const topSpacer = ensureGridSpacer(view, 'top', topHeight);
  const bottomSpacer = ensureGridSpacer(view, 'bottom', bottomHeight);

  // 새 카드를 도감 순서대로 제자리에 끼워 넣는다.
  for (const { idx, node } of created) {
    let anchor = null;
    for (let j = idx + 1; j < endIndex; j += 1) {
      if (!cards.has(j)) continue;
      const candidate = cards.get(j);
      if (candidate.isConnected) {
        anchor = candidate;
        break;
      }
    }
    if (anchor) grid.insertBefore(node, anchor);
    else if (bottomSpacer && bottomSpacer.isConnected) grid.insertBefore(node, bottomSpacer);
    else grid.appendChild(node);
  }

  if (topSpacer && grid.firstElementChild !== topSpacer) grid.prepend(topSpacer);
  if (bottomSpacer && grid.lastElementChild !== bottomSpacer) grid.appendChild(bottomSpacer);

  // 이미지를 문서에 붙인 뒤에 오류 폴백을 연결한다(붙기 전에는 complete/naturalWidth 가 미확정).
  for (const { node } of created) attachImageFallbacks(node);

  view.startRow = startRow;
  view.endRow = endRow;
}

function onGridScroll() {
  if (app.tab !== 'dex' || app.dataStatus !== 'ready') return;
  if (!app.gridView || app.gridView.mode !== 'virtual') return;
  if (gridScrollRaf) return;
  gridScrollRaf = requestAnimationFrame(() => {
    gridScrollRaf = 0;
    if (app.tab !== 'dex' || app.dataStatus !== 'ready') return;
    renderGridWindow();
  });
}

function onGridResize() {
  if (gridResizeRaf) return;
  gridResizeRaf = requestAnimationFrame(() => {
    gridResizeRaf = 0;
    if (app.tab !== 'dex' || app.dataStatus !== 'ready') return;
    const grid = document.getElementById('grid');
    const view = app.gridView;
    if (!grid || !view || view.mode !== 'virtual') return;
    if (grid.clientWidth !== view.width) remeasureVirtualGrid();
    else renderGridWindow();
  });
}

let gridScrollRaf = 0;
let gridResizeRaf = 0;

function renderGrid() {
  const grid = document.getElementById('grid');
  const meta = document.getElementById('result-count');
  const summary = document.getElementById('collection-summary');
  const empty = document.getElementById('grid-empty');
  if (!grid || !meta || !empty) return;

  if (summary) {
    const sizeSpecies = sizeSpeciesCount(app.state);
    summary.textContent = `즐겨찾기 ${app.state.favorites.length} · 수집 ${app.state.caught.length} · 보유 ${app.state.owned.length}${sizeSpecies ? ` · 사이즈 ${sizeSpecies}` : ''}`;
  }

  if (app.dataStatus === 'loading') {
    meta.textContent = '데이터 불러오는 중…';
    resetGridDom(grid);
    empty.hidden = true;
    return;
  }

  if (app.dataStatus === 'error') {
    meta.textContent = '데이터를 불러오지 못했습니다';
    resetGridDom(grid);
    empty.hidden = false;
    empty.innerHTML = `<p>${esc(app.dataError)}</p><button type="button" class="btn btn-primary" data-action="retry-data" data-testid="retry-data">다시 시도</button>`;
    return;
  }

  const filtered = getFilteredEntries();
  const total = app.index.length;
  const isFiltered = Boolean(app.query.trim() || app.typeFilters.length || app.favOnly || app.caughtOnly || app.sizeFilter);
  const virtual = filtered.length > VIRTUAL_THRESHOLD;
  app.filtered = filtered;
  app.ownedCounts = collectOwnedCounts();

  meta.textContent = isFiltered
    ? `검색 결과 ${filtered.length.toLocaleString()}마리`
    : virtual
      ? `전체 ${total.toLocaleString()}마리`
      : `전체 ${total.toLocaleString()}마리 중 ${filtered.length.toLocaleString()}마리 표시`;

  if (filtered.length === 0) {
    resetGridDom(grid);
    empty.hidden = false;
    empty.innerHTML = `<p>조건에 맞는 포켓몬이 없습니다. 검색어나 필터를 바꿔 보세요.</p><button type="button" class="btn" data-action="reset-filters" data-testid="reset-filters">필터 초기화</button>`;
    return;
  }
  empty.hidden = true;
  empty.innerHTML = '';

  const prev = app.gridView;
  const sameList =
    Boolean(prev) &&
    prev.dataRef === app.data &&
    Array.isArray(prev.entries) &&
    prev.entries.length === filtered.length &&
    prev.entries.every((entry, i) => entry.id === filtered[i].id);

  if (!virtual) {
    // 검색 결과처럼 작은 목록은 한 번에 다 그린다.
    if (sameList && prev.mode === 'small') {
      prev.entries = filtered;
      grid.querySelectorAll('[data-testid="pokemon-card"]').forEach((node, i) => updateCardState(node, filtered[i]));
      return;
    }
    const view = createGridView();
    view.mode = 'small';
    view.entries = filtered;
    view.dataRef = app.data;
    app.gridView = view;
    grid.classList.remove('grid-virtual');
    grid.style.removeProperty('--pd-card-h');
    grid.innerHTML = filtered.map((entry) => cardHtml(entry, app.ownedCounts)).join('');
    attachImageFallbacks(grid);
    return;
  }

  // 큰 목록: 화면 주변 행만 DOM에 둔다(무한 스크롤).
  if (sameList && prev.mode === 'virtual') {
    prev.entries = filtered;
    for (const [idx, node] of prev.cards) {
      if (filtered[idx]) updateCardState(node, filtered[idx]);
    }
    if (grid.clientWidth !== prev.width) remeasureVirtualGrid();
    else renderGridWindow();
    return;
  }

  const view = measureGridLayout(filtered);
  view.entries = filtered;
  view.dataRef = app.data;
  app.gridView = view;
  grid.classList.add('grid-virtual');
  grid.style.setProperty('--pd-card-h', `${view.rowH}px`);
  renderGridWindow({ reset: true });
}

function resetFilters() {
  app.query = '';
  app.typeFilters = [];
  app.favOnly = false;
  app.caughtOnly = false;
  app.sizeFilter = '';
  const search = document.getElementById('search-input');
  if (search) search.value = '';
  const clear = document.querySelector('.clear-btn');
  if (clear) clear.hidden = true;
  const fav = document.getElementById('fav-only');
  if (fav) fav.checked = false;
  const caught = document.getElementById('caught-only');
  if (caught) caught.checked = false;
  const sizeFilter = document.getElementById('size-filter');
  if (sizeFilter) sizeFilter.value = '';
  renderTypeChips();
  renderGrid();
}

// ---------------------------------------------------------------------------
// 보유 포켓몬 뷰
// ---------------------------------------------------------------------------
function ownedCardHtml(entry) {
  const meta = app.byId.get(entry.speciesId);
  const names = meta ? meta.names : getPokemonNames(entry.speciesId, '');
  const artwork = meta ? artworkOf(meta.raw) : '';
  const fallback = meta ? frontSpriteOf(meta.raw) : '';
  const title = entry.nickname || names.ko;
  const moves = entry.moves.filter(Boolean);
  const evPairs = EV_KEYS.filter((key) => entry.evs[key] > 0)
    .map((key) => `${EV_LABELS[key]} ${entry.evs[key]}`)
    .join(' · ');
  const gender = entry.gender ? genderLabel(entry.gender) : '';
  const flags = [
    entry.alpha ? `<span class="tag flag-alpha" data-testid="owned-alpha-display">α 우두머리</span>` : '',
    entry.gmax ? `<span class="tag flag-gmax" data-testid="owned-gmax-display">거다이맥스</span>` : '',
    entry.shiny ? `<span class="tag flag-shiny" data-testid="owned-shiny-display">✦ 이로치</span>` : '',
  ].join('');
  const formTag = meta ? formTagOf(entry, meta) : '';
  const abilityTag = abilityTagOf(entry);

  return `
    <article class="owned-card" data-uid="${esc(entry.uid)}" data-species-id="${entry.speciesId}" data-testid="owned-card">
      ${artwork ? `<img class="owned-thumb" loading="lazy" decoding="async" src="${esc(artwork)}" alt="" data-fallback="${esc(fallback)}" />` : '<div class="owned-thumb" aria-hidden="true"></div>'}
      <div class="owned-main">
        <div class="owned-title">
          <strong data-testid="owned-nickname-display">${esc(title)}</strong>
          <span class="muted">${entry.nickname ? `${esc(names.ko)} ` : ''}${padId(entry.speciesId)}</span>
        </div>
        <div class="owned-tags">
          <span class="tag location-tag" data-testid="owned-location-display">${esc(entry.location || '위치 미지정')}</span>
          ${entry.level != null ? `<span class="tag" data-testid="owned-level-display">Lv.${entry.level}</span>` : ''}
          ${gender ? `<span class="tag">${esc(gender)}</span>` : ''}
          ${entry.nature ? `<span class="tag">${esc(entry.nature)} 성격</span>` : ''}
          ${formTag}
          ${abilityTag}
          ${flags}
          <span class="tag tag-iv" data-testid="owned-iv-display">IV ${esc(ivSummary(entry.ivs))}</span>
        </div>
        ${moves.length ? `<p class="owned-moves">기술: ${esc(moves.join(', '))}</p>` : ''}
        ${evPairs ? `<p class="owned-meta" data-testid="owned-ev-display">노력치: ${esc(evPairs)} <span class="muted">(합계 ${evTotal(entry.evs)}/${EV_MAX_TOTAL})</span></p>` : ''}
        ${entry.memo ? `<p class="owned-memo" data-testid="owned-memo-display">${esc(entry.memo)}</p>` : ''}
      </div>
      <div class="owned-actions">
        <button type="button" class="btn" data-action="open-detail" data-id="${entry.speciesId}">도감</button>
        <button type="button" class="btn" data-action="edit-owned" data-uid="${esc(entry.uid)}" data-testid="edit-owned">수정</button>
        <button type="button" class="btn btn-danger" data-action="delete-owned" data-uid="${esc(entry.uid)}" data-testid="delete-owned">삭제</button>
      </div>
    </article>
  `;
}

function renderOwned() {
  const list = document.getElementById('owned-list');
  const summary = document.getElementById('owned-summary');
  if (!list) return;
  const owned = app.state.owned;
  if (summary) {
    summary.textContent = owned.length
      ? `총 ${owned.length}마리 · 즐겨찾기 ${app.state.favorites.length} · 수집 체크 ${app.state.caught.length}`
      : '아직 등록한 포켓몬이 없습니다.';
  }
  if (!owned.length) {
    list.innerHTML = `<div class="card-surface empty-state" data-testid="owned-empty"><p>보유 포켓몬이 없습니다. 도감에서 포켓몬을 열고 <strong>보유 포켓몬으로 추가</strong>를 눌러 등록해 보세요.</p><button type="button" class="btn btn-primary" data-action="switch-tab" data-tab="dex">도감으로 가기</button></div>`;
    return;
  }
  list.innerHTML = owned.map(ownedCardHtml).join('');
  attachImageFallbacks(list);
}

// ---------------------------------------------------------------------------
// 상태 변경
// ---------------------------------------------------------------------------
function renderAfterStateChange() {
  renderTabs();
  if (app.tab === 'dex') renderGrid();
  else renderOwned();
  if (app.modal?.type === 'detail') renderModal({ preserveScroll: true });
  updateGistInfo();
}

function commitState(nextState, { touch = true, schedule = true } = {}) {
  const normalized = normalizeState(nextState);
  if (touch) normalized.updatedAt = new Date().toISOString();
  app.state = normalized;
  saveLocalState(app.state);
  renderAfterStateChange();
  if (schedule && sync) sync.scheduleUpload();
}

function applyStateFromSync(nextState) {
  const normalized = normalizeState(nextState);
  app.state = normalized;
  saveLocalState(app.state);
  renderAfterStateChange();
}

function toggleFavorite(id) {
  const set = new Set(app.state.favorites);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  commitState({ ...app.state, favorites: [...set].sort((a, b) => a - b) });
}

function toggleCaught(id) {
  const set = new Set(app.state.caught);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  commitState({ ...app.state, caught: [...set].sort((a, b) => a - b) });
}

/**
 * 사이즈 마커 토글: 미기록 → 잡음 → 이로치 → 미기록.
 * 기록이 하나도 남지 않은 종은 상태에서 지워 Gist 파일을 가볍게 유지한다.
 */
function toggleSize(id, size) {
  const sizes = { ...(app.state.sizes || {}) };
  const marks = { ...sizeMarksOf(app.state, id) };
  const next = nextSizeState(marks[size] || 0);
  if (next === 0) delete marks[size];
  else marks[size] = next;
  if (Object.keys(marks).length) sizes[id] = marks;
  else delete sizes[id];
  commitState({ ...app.state, sizes });
  // 다시 그려진 모달에서 방금 누른 버튼으로 포커스를 돌려준다(키보드 사용자).
  const again = document.querySelector(`[data-testid="size-${size}"]`);
  if (again && (document.activeElement === document.body || document.activeElement === null)) {
    try {
      again.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }
}

function deleteOwned(uid) {
  const entry = app.state.owned.find((o) => o.uid === uid);
  if (!entry) return;
  commitState({ ...app.state, owned: app.state.owned.filter((o) => o.uid !== uid) });
  showToast('보유 포켓몬을 삭제했습니다.');
}

// ---------------------------------------------------------------------------
// 모달
// ---------------------------------------------------------------------------
function renderModal({ preserveScroll = false } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (!app.modal) {
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    return;
  }
  let prevScroll = 0;
  if (preserveScroll) {
    const body = root.querySelector('.modal-body');
    if (body) prevScroll = body.scrollTop;
  }
  if (app.modal.type === 'detail') root.innerHTML = detailModalHtml(app.modal.id);
  else if (app.modal.type === 'owned-form') root.innerHTML = ownedFormModalHtml(app.modal);
  else if (app.modal.type === 'settings') root.innerHTML = settingsModalHtml();
  else if (app.modal.type === 'conflict') root.innerHTML = conflictModalHtml(app.modal);
  else root.innerHTML = '';

  if (!root.innerHTML) {
    document.body.classList.remove('modal-open');
    return;
  }
  document.body.classList.add('modal-open');
  attachImageFallbacks(root);
  if (app.modal.type === 'owned-form') {
    const form = document.getElementById('owned-form');
    if (form) {
      updateEvTotalUI(form);
      updateIvSummaryUI(form);
    }
  }
  if (preserveScroll) {
    const body = root.querySelector('.modal-body');
    if (body) body.scrollTop = prevScroll;
  } else {
    const modal = root.querySelector('.modal');
    if (modal) {
      try {
        modal.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }
}

function closeModal() {
  if (!app.modal) return;
  if (app.modal.type === 'owned-form' && app.modal.fromDetail && app.byId.has(app.modal.speciesId)) {
    app.modal = { type: 'detail', id: app.modal.speciesId, formId: app.modal.formId || '' };
    renderModal();
    return;
  }
  app.modal = null;
  renderModal();
}

function openDetail(id) {
  if (!app.byId.has(id)) return;
  app.modal = { type: 'detail', id, formId: '' };
  renderModal();
}

function formLabelOf(entry, formId) {
  if (!formId) return '';
  const found = (entry?.formOptions || []).find((form) => form.id === formId);
  return found?.label || formId;
}

function formTagOf(owned, entry, testid = 'owned-form-display') {
  const label = formLabelOf(entry, owned?.form);
  return label ? `<span class="tag" data-testid="${testid}">폼 ${esc(label)}</span>` : '';
}

function abilityTagOf(owned, testid = 'owned-ability-display') {
  const label = owned?.ability ? abilityNames(owned.ability).ko : '';
  return label ? `<span class="tag" data-testid="${testid}">특성 ${esc(label)}</span>` : '';
}

function detailFormSectionHtml(entry) {
  const forms = entry?.formOptions || [];
  if (!forms.length) return '';
  const selected = app.modal?.formId || '';
  const chip = (id, label, artwork) =>
    `<button type="button" class="chip-btn form-chip ${selected === id ? 'active' : ''}" data-action="select-detail-form" data-form-id="${esc(id)}" data-testid="detail-form-${esc(id || 'default')}" aria-pressed="${selected === id}">` +
    `${artwork ? `<img src="${esc(artwork)}" alt="" loading="lazy" />` : ''}${esc(label)}</button>`;
  return `
          <section class="detail-section" data-testid="detail-form-section">
            <h3>폼 <span class="muted">${forms.length}</span></h3>
            <p class="hint">보유 등록 때 고른 폼이 그대로 기록됩니다.</p>
            <div class="chip-row" role="group" aria-label="폼 선택">
              ${chip('', '기본')}
              ${forms.map((form) => chip(form.id, form.label, form.artwork)).join('')}
            </div>
          </section>`;
}

function detailSizeSectionHtml(entry) {
  const id = entry.id;
  const marks = sizeMarksOf(app.state, id);
  const done = sizeCountOf(app.state, id);
  const buttons = SIZE_KEYS.map((key) => {
    const state = marks[key] || 0;
    const cls = ['size-btn', `sz-${key}`, state === 1 ? 'on' : '', state === 2 ? 'sh' : ''].filter(Boolean).join(' ');
    const stateLabel = state === 0 ? SIZE_NAMES[key] : state === 1 ? '잡음' : '이로치 ★';
    return (
      `<button type="button" class="${cls}" data-action="toggle-size" data-id="${id}" data-size="${key}" data-testid="size-${key}" aria-pressed="${state ? 'true' : 'false'}" aria-label="${SIZE_LABELS[key]} ${SIZE_NAMES[key]} · ${state === 0 ? '미기록' : state === 1 ? '잡음' : '이로치'}">` +
      `<b>${SIZE_LABELS[key]}</b><em>${stateLabel}</em></button>`
    );
  }).join('');
  return `
          <section class="detail-section" data-testid="detail-size-section">
            <h3>사이즈 <span class="muted" data-testid="size-count">${done}/6</span></h3>
            <p class="hint">한 번 잡음 · 두 번 이로치 ★ · 세 번 해제 — 크기마다 따로 기록됩니다.</p>
            <div class="size-grid" role="group" aria-label="사이즈 마커">${buttons}</div>
          </section>`;
}

function detailModalHtml(id) {
  const entry = app.byId.get(id);
  if (!entry) return '';
  const p = entry.raw;
  const fav = app.state.favorites.includes(id);
  const caught = app.state.caught.includes(id);
  const ownedEntries = app.state.owned.filter((o) => o.speciesId === id);
  const formOptions = entry.formOptions || [];
  const selectedFormId = formOptions.length ? app.modal?.formId || '' : '';
  const selectedForm = formOptions.find((form) => form.id === selectedFormId) || null;
  const artwork = selectedForm?.artwork || artworkOf(p);
  const fallback = frontSpriteOf(p);

  const stats = (p.stats || []).map((s) => ({
    slug: s?.stat?.name || '',
    value: Number(s?.base_stat) || 0,
  }));
  const statRows = stats
    .map((s) => {
      const pct = Math.max(2, Math.min(100, Math.round((s.value / 255) * 100)));
      const cls = s.value < 50 ? 'low' : s.value < 90 ? 'mid' : 'high';
      return `<div class="stat-row ${cls}" data-testid="stat-${esc(s.slug)}">
        <span class="stat-label">${esc(statName(s.slug))}</span>
        <div class="stat-bar" role="presentation"><span style="width:${pct}%"></span></div>
        <span class="stat-value">${s.value}</span>
      </div>`;
    })
    .join('');

  const abilityItems = (p.abilities || [])
    .map((a) => ({
      slug: a?.ability?.name,
      hidden: Boolean(a?.is_hidden),
    }))
    .filter((a) => a.slug)
    .sort((a, b) => Number(a.hidden) - Number(b.hidden))
    .map((a) => `<li data-testid="ability-item"><span>${esc(abilityNames(a.slug).ko)}</span>${a.hidden ? '<span class="tag hidden-tag">숨겨진 특성</span>' : ''}</li>`)
    .join('');

  // 기본 종으로 합친 특수 특성(개굴닌자 유대변화, 암멍이 마이페이스)은 따로 표시한다.
  const specialAbilityItems = (entry.specialAbilities || [])
    .map(
      (slug) => `<li data-testid="ability-item" data-special="1"><span>${esc(abilityNames(slug).ko)}</span><span class="tag special-tag">특수 특성</span></li>`,
    )
    .join('');

  const moveRows = (p.moves || [])
    .map((m) => {
      const slug = m?.move?.name;
      if (!slug) return null;
      const { level: minLevel, methods } = moveLearnInfo(m);
      const parts = [];
      if (minLevel > 0) parts.push(`Lv.${minLevel}`);
      for (const mKey of METHOD_ORDER) {
        if (methods.includes(mKey) && !(mKey === 'level-up' && minLevel > 0)) parts.push(methodLabelOf(mKey));
      }
      const meta = parts.join(' · ');
      return `<div class="move-row" data-move="${esc(slug)}"><span class="move-name">${esc(moveNames(slug).ko)}</span><span class="move-meta">${esc(meta)}</span></div>`;
    })
    .filter(Boolean)
    .join('');

  const ownedMini = ownedEntries
    .map(
      (o) => `<div class="owned-mini" data-testid="detail-owned-entry" data-uid="${esc(o.uid)}">
        <div class="owned-mini-info">
          <span class="owned-mini-name">${esc(o.nickname || entry.names.ko)}</span>
          <span class="owned-tags">
            <span class="tag location-tag">${esc(o.location || '위치 미지정')}</span>
            ${o.level != null ? `<span class="tag">Lv.${o.level}</span>` : ''}
            ${o.gender ? `<span class="tag">${esc(genderLabel(o.gender))}</span>` : ''}
            ${o.nature ? `<span class="tag">${esc(o.nature)} 성격</span>` : ''}
            ${formTagOf(o, entry)}
            ${abilityTagOf(o)}
            ${o.alpha ? '<span class="tag flag-alpha">α 우두머리</span>' : ''}
            ${o.gmax ? '<span class="tag flag-gmax">거다이맥스</span>' : ''}
            ${o.shiny ? '<span class="tag flag-shiny">✦ 이로치</span>' : ''}
            <span class="tag tag-iv">IV ${esc(ivSummary(o.ivs))}</span>
          </span>
          ${o.moves.filter(Boolean).length ? `<span class="owned-moves">기술: ${esc(o.moves.filter(Boolean).join(', '))}</span>` : ''}
          ${o.memo ? `<span class="owned-memo">${esc(o.memo)}</span>` : ''}
        </div>
        <div class="owned-mini-actions">
          <button type="button" class="btn" data-action="edit-owned" data-uid="${esc(o.uid)}" data-testid="detail-edit-owned">수정</button>
          <button type="button" class="btn btn-danger" data-action="delete-owned" data-uid="${esc(o.uid)}" data-testid="detail-delete-owned">삭제</button>
        </div>
      </div>`,
    )
    .join('');

  return `
    <div class="modal-backdrop" data-action="backdrop-close">
      <div class="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title" data-testid="detail-modal" data-id="${id}" tabindex="-1">
        <div class="modal-head">
          <div>
            <span class="modal-num">${entry.idPadded}</span>
            <h2 id="detail-title">${esc(entry.names.ko)}</h2>
            <p class="muted">${esc(entry.names.en)} · ${esc(entry.names.ja)} · <span class="muted">${esc(entry.slug)}</span></p>
            ${selectedForm ? `<p class="muted" data-testid="detail-selected-form">선택한 폼: <strong>${esc(selectedForm.label)}</strong></p>` : ''}
          </div>
          <button type="button" class="btn icon-btn" data-action="close-modal" aria-label="상세 닫기" data-testid="detail-close">✕</button>
        </div>
        <div class="modal-body">
          <div class="detail-top">
            <div class="detail-art">
              ${artwork ? `<img src="${esc(artwork)}" alt="${esc(entry.names.ko)} 공식 일러스트" data-fallback="${esc(fallback)}" data-testid="detail-image" />` : ''}
            </div>
            <div class="detail-summary">
              <div class="type-badges">${entry.typeSlugs.map(typeBadgeHtml).join('')}</div>
              <div class="detail-actions">
                <button type="button" class="btn ${fav ? 'btn-accent' : ''}" data-action="toggle-favorite" data-id="${id}" data-testid="detail-fav" aria-pressed="${fav}">${fav ? '★ 즐겨찾기됨' : '☆ 즐겨찾기'}</button>
                <button type="button" class="btn ${caught ? 'btn-accent' : ''}" data-action="toggle-caught" data-id="${id}" data-testid="detail-caught" aria-pressed="${caught}">${caught ? '✓ 수집 체크됨' : '○ 수집 체크'}</button>
              </div>
              ${detailSizeSectionHtml(entry)}
              <dl class="facts">
                <div><dt>키</dt><dd>${p.height != null ? `${(p.height / 10).toFixed(1)} m` : '-'}</dd></div>
                <div><dt>몸무게</dt><dd>${p.weight != null ? `${(p.weight / 10).toFixed(1)} kg` : '-'}</dd></div>
                <div><dt>기본 경험치</dt><dd>${p.base_experience ?? '-'}</dd></div>
                <div><dt>종족값 합계</dt><dd data-testid="stats-total">${entry.statsTotal}</dd></div>
                ${entry.canGmax ? '<div><dt>거다이맥스</dt><dd data-testid="detail-gmax">가능</dd></div>' : ''}
              </dl>
              <div class="owned-summary">
                <h3>보유 개체 <span class="muted">${ownedEntries.length}</span></h3>
                <div class="owned-mini-list" data-testid="detail-owned-list">${ownedMini || '<p class="hint">아직 이 포켓몬을 보유 목록에 추가하지 않았습니다.</p>'}</div>
                <button type="button" class="btn btn-primary" data-action="add-owned" data-id="${id}" data-form-id="${esc(selectedFormId)}" data-testid="add-owned">＋ 보유 포켓몬으로 추가</button>
              </div>
            </div>
          </div>

          ${detailFormSectionHtml(entry)}

          <section class="detail-section">
            <h3>종족값</h3>
            <div class="stats-list">${statRows}</div>
          </section>
          <section class="detail-section">
            <h3>특성 <span class="muted">${(p.abilities || []).length + (entry.specialAbilities || []).length}</span></h3>
            <ul class="ability-list">${abilityItems}${specialAbilityItems}</ul>
          </section>

          <section class="detail-section">
            <h3>기술 <span class="muted">${(p.moves || []).length}개</span></h3>
            <div class="moves-list" data-testid="moves-list">${moveRows || '<p class="hint">기술 정보가 없습니다.</p>'}</div>
          </section>
        </div>
      </div>
    </div>
  `;
}

function openOwnedForm({ mode, speciesId = null, uid = null, fromDetail = false, formId = '' }) {
  let entry = null;
  if (mode === 'edit') {
    entry = app.state.owned.find((o) => o.uid === uid);
    if (!entry) {
      showToast('수정할 보유 포켓몬을 찾지 못했습니다.', 'error');
      return;
    }
    speciesId = entry.speciesId;
  }
  if (!speciesId) return;
  app.modal = {
    type: 'owned-form',
    mode,
    uid: mode === 'edit' ? uid : null,
    speciesId,
    fromDetail,
    formId,
  };
  renderModal();
}

function ownedFormModalHtml(modal) {
  const isEdit = modal.mode === 'edit';
  const existing = isEdit ? app.state.owned.find((o) => o.uid === modal.uid) : null;
  if (isEdit && !existing) return '';
  const entry = existing || normalizeOwnedEntry({ speciesId: modal.speciesId });
  const speciesId = entry.speciesId;
  const meta = app.byId.get(speciesId);
  const names = meta ? meta.names : getPokemonNames(speciesId, '');
  const location = entry.location || '';
  const title = isEdit ? '보유 포켓몬 수정' : '보유 포켓몬 추가';
  const canGmax = Boolean(meta?.canGmax);
  const formOptions = meta?.formOptions || [];
  const specialAbilities = meta?.specialAbilities || [];
  const selectedForm = entry.form || modal.formId || '';
  const selectedAbility = entry.ability || '';
  const formField = formOptions.length
    ? `<label>폼
        <select name="form" data-testid="owned-form-select" aria-label="폼 선택">
          <option value="">선택 안 함</option>
          ${formOptions.map((form) => `<option value="${esc(form.id)}" ${selectedForm === form.id ? 'selected' : ''}>${esc(form.label)}</option>`).join('')}
        </select>
      </label>`
    : '';
  const abilityField = specialAbilities.length
    ? `<label>특수 특성
        <select name="ability" data-testid="owned-ability" aria-label="특수 특성 선택">
          <option value="">선택 안 함</option>
          ${specialAbilities.map((slug) => `<option value="${esc(slug)}" ${selectedAbility === slug ? 'selected' : ''}>${esc(abilityNames(slug).ko)}</option>`).join('')}
        </select>
      </label>`
    : '';

  const genderOpts = GENDERS.map(
    (g) => `<option value="${g.value}" ${entry.gender === g.value ? 'selected' : ''}>${esc(g.label)}</option>`,
  ).join('');
  const natureOpts =
    `<option value="">선택 안 함</option>` +
    NATURES.map((n) => `<option value="${esc(n)}" ${entry.nature === n ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const locationChips = LOCATION_PRESETS.map(
    (preset) =>
      `<button type="button" class="chip-btn ${location === preset ? 'active' : ''}" data-action="location-preset" data-location="${esc(preset)}" data-testid="location-${esc(preset.replace('/', ''))}">${esc(preset)}</button>`,
  ).join('');
  const evInputs = EV_KEYS.map(
    (key) =>
      `<label class="ev-field">${esc(EV_LABELS[key])}<input type="number" name="ev_${key}" min="0" max="${EV_MAX_PER_STAT}" step="1" inputmode="numeric" value="${entry.evs[key] || 0}" data-testid="ev-${key}" /></label>`,
  ).join('');
  const ivInputs = IV_KEYS.map(
    (key) =>
      `<label class="ev-field iv-field">${esc(EV_LABELS[key])}<input type="number" name="iv_${key}" min="0" max="${IV_MAX}" step="1" inputmode="numeric" value="${entry.ivs[key] || 0}" data-testid="iv-${key}" /></label>`,
  ).join('');
  const evPresets = EV_PRESETS.map(
    (preset) =>
      `<button type="button" class="chip-btn preset" data-action="ev-preset" data-preset="${preset.id}" data-testid="ev-preset-${preset.id}">${esc(preset.label)}</button>`,
  ).join('');
  const ivPresets = IV_PRESETS.map(
    (preset) =>
      `<button type="button" class="chip-btn preset" data-action="iv-preset" data-preset="${preset.id}" data-testid="iv-preset-${preset.id}">${esc(preset.label)}</button>`,
  ).join('');
  const moveInputs = [0, 1, 2, 3]
    .map(
      (i) =>
        `<input type="text" name="move_${i + 1}" maxlength="60" list="owned-move-list" value="${esc(entry.moves[i] || '')}" placeholder="기술 ${i + 1}" aria-label="기술 ${i + 1}" data-testid="owned-move-${i + 1}" />`,
    )
    .join('');
  const moveOptions = meta
    ? [...new Set(meta.moves)]
        .map((slug) => moveNames(slug).ko)
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'ko'))
    : [];

  const flagBtn = (flag, label, disabled) =>
    `<button type="button" class="flag-btn" data-action="toggle-flag" data-flag="${flag}" data-testid="flag-${flag}" aria-pressed="${entry[flag] ? 'true' : 'false'}"${disabled ? ' disabled' : ''}>${label}</button>`;

  return `
    <div class="modal-backdrop" data-action="backdrop-close">
      <div class="modal owned-modal" role="dialog" aria-modal="true" aria-labelledby="owned-form-title" data-testid="owned-form-modal" tabindex="-1">
        <div class="modal-head">
          <div>
            <span class="modal-num">${padId(speciesId)} ${esc(names.ko)}</span>
            <h2 id="owned-form-title" data-testid="owned-form-title">${title}</h2>
          </div>
          <button type="button" class="btn icon-btn" data-action="close-modal" aria-label="닫기" data-testid="owned-form-close">✕</button>
        </div>
        <form class="modal-body owned-form" id="owned-form" data-testid="owned-form" data-mode="${modal.mode}" data-uid="${esc(isEdit ? entry.uid : '')}" data-species-id="${speciesId}" data-can-gmax="${canGmax ? '1' : '0'}" data-from-detail="${modal.fromDetail ? '1' : '0'}" novalidate>
          <div class="form-grid">
            <label>닉네임
              <input type="text" name="nickname" maxlength="40" value="${esc(entry.nickname)}" placeholder="비워 두면 종 이름 사용" data-testid="owned-nickname" />
            </label>
            ${formField}
            ${abilityField}
            <label>레벨
              <input type="number" name="level" min="1" max="100" step="1" inputmode="numeric" value="${entry.level ?? ''}" placeholder="1~100" data-testid="owned-level" />
            </label>
            <label>성별
              <select name="gender" data-testid="owned-gender">${genderOpts}</select>
            </label>
            <label>성격
              <select name="nature" data-testid="owned-nature">${natureOpts}</select>
            </label>
          </div>

          <fieldset>
            <legend>개체 특성</legend>
            <div class="flag-row">
              ${flagBtn('alpha', 'α 우두머리', false)}
              ${flagBtn('gmax', '거다이맥스', !canGmax)}
              ${flagBtn('shiny', '✦ 이로치', false)}
            </div>
            <input type="hidden" name="alpha" value="${entry.alpha ? '1' : '0'}" />
            <input type="hidden" name="gmax" value="${entry.gmax ? '1' : '0'}" />
            <input type="hidden" name="shiny" value="${entry.shiny ? '1' : '0'}" />
            <p class="hint">${canGmax ? '이 종은 거다이맥스를 쓸 수 있습니다.' : '이 종은 거다이맥스 대상이 아닙니다.'}</p>
          </fieldset>

          <fieldset>
            <legend>보관 위치 태그</legend>
            <div class="chip-row" id="location-presets">${locationChips}</div>
            <input type="text" name="location" id="owned-location" maxlength="30" value="${esc(location)}" placeholder="프리셋을 고르거나 직접 입력 (예: 박스 3, 홈)" data-testid="owned-location" aria-label="위치 태그 직접 입력" />
          </fieldset>

          <fieldset>
            <legend>노력치 EV <span class="stat-sum" id="ev-total" data-testid="ev-total">0 / ${EV_MAX_TOTAL}</span></legend>
            <div class="chip-row" data-testid="ev-presets">${evPresets}</div>
            <div class="ev-grid">${evInputs}</div>
            <p class="hint">스탯당 ${EV_MAX_PER_STAT}까지 · 합계 ${EV_MAX_TOTAL}까지 넣을 수 있습니다.</p>
          </fieldset>

          <fieldset>
            <legend>개체값 IV <span class="stat-sum" id="iv-summary" data-testid="iv-summary">${esc(ivSummary(entry.ivs))}</span></legend>
            <div class="chip-row" data-testid="iv-presets">${ivPresets}</div>
            <div class="ev-grid">${ivInputs}</div>
            <p class="hint">스탯당 0~${IV_MAX}. 빠른 프리셋으로 6V·5V·0V를 한 번에 넣을 수 있습니다.</p>
          </fieldset>

          <fieldset>
            <legend>기술 4개</legend>
            <div class="moves-grid">${moveInputs}</div>
            <datalist id="owned-move-list">${moveOptions.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist>
          </fieldset>

          <label>메모
            <textarea name="memo" rows="3" maxlength="500" placeholder="실전 용도·잡은 날짜 등" data-testid="owned-memo">${esc(entry.memo)}</textarea>
          </label>

          <p class="form-error" id="owned-form-error" role="alert" hidden data-testid="owned-form-error"></p>
          <div class="form-actions">
            <button type="button" class="btn" data-action="close-modal">취소</button>
            <button type="submit" class="btn btn-primary" data-testid="owned-save">${isEdit ? '수정 저장' : '보유 목록에 추가'}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function setOwnedFormError(message) {
  const el = document.getElementById('owned-form-error');
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

function updateLocationChipStates() {
  const input = document.getElementById('owned-location');
  const value = input ? input.value.trim() : '';
  document.querySelectorAll('#location-presets .chip-btn').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.location === value);
  });
}

function readStatInputs(form, prefix, keys) {
  const out = {};
  for (const key of keys) {
    const raw = String(form.querySelector(`[name="${prefix}${key}"]`)?.value ?? '').trim();
    out[key] = raw === '' ? 0 : Number(raw);
  }
  return out;
}

function updateEvTotalUI(form) {
  const el = document.getElementById('ev-total');
  if (!el) return;
  const total = EV_KEYS.reduce((sum, key) => sum + (Number(form.querySelector(`[name="ev_${key}"]`)?.value) || 0), 0);
  el.textContent = `${total} / ${EV_MAX_TOTAL}`;
  el.classList.toggle('over', total > EV_MAX_TOTAL);
  el.dataset.total = String(total);
}

function updateIvSummaryUI(form) {
  const el = document.getElementById('iv-summary');
  if (!el) return;
  const values = IV_KEYS.map((key) => Number(form.querySelector(`[name="iv_${key}"]`)?.value) || 0);
  const perfect = values.filter((value) => value === IV_MAX).length;
  el.textContent = `${ivSummary(Object.fromEntries(IV_KEYS.map((key, i) => [key, values[i]])))} · 합계 ${values.reduce((a, b) => a + b, 0)}`;
  el.dataset.perfect = String(perfect);
}

function applyEvPreset(form, presetId) {
  const preset = EV_PRESETS.find((item) => item.id === presetId);
  if (!preset) return;
  for (const key of EV_KEYS) {
    const input = form.querySelector(`[name="ev_${key}"]`);
    if (input) input.value = String(preset.evs[key] ?? 0);
  }
  updateEvTotalUI(form);
}

function applyIvPreset(form, presetId) {
  const preset = IV_PRESETS.find((item) => item.id === presetId);
  if (!preset) return;
  for (const key of IV_KEYS) {
    const input = form.querySelector(`[name="iv_${key}"]`);
    if (input) input.value = String(preset.ivs[key] ?? 0);
  }
  updateIvSummaryUI(form);
}

function toggleOwnedFlag(button) {
  const flag = button?.dataset.flag;
  const form = document.getElementById('owned-form');
  if (!flag || !form) return;
  const hidden = form.querySelector(`input[type="hidden"][name="${flag}"]`);
  const next = button.getAttribute('aria-pressed') !== 'true';
  if (flag === 'gmax' && next && form.dataset.canGmax !== '1') {
    setOwnedFormError('이 종은 거다이맥스를 쓸 수 없습니다.');
    return;
  }
  button.setAttribute('aria-pressed', next ? 'true' : 'false');
  button.classList.toggle('active', next);
  if (hidden) hidden.value = next ? '1' : '0';
}

function handleOwnedSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const fd = new FormData(form);

  const levelRaw = String(fd.get('level') ?? '').trim();
  let level = null;
  if (levelRaw !== '') {
    const n = Number(levelRaw);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 100) {
      setOwnedFormError('레벨은 1~100 사이의 정수로 입력해 주세요.');
      form.querySelector('[name="level"]')?.focus();
      return;
    }
    level = n;
  }

  const evs = {};
  let evSum = 0;
  for (const key of EV_KEYS) {
    const raw = String(fd.get(`ev_${key}`) ?? '').trim();
    const n = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > EV_MAX_PER_STAT) {
      setOwnedFormError(`노력치(${EV_LABELS[key]})는 0~${EV_MAX_PER_STAT} 사이의 정수로 입력해 주세요.`);
      form.querySelector(`[name="ev_${key}"]`)?.focus();
      return;
    }
    evs[key] = n;
    evSum += n;
  }
  if (evSum > EV_MAX_TOTAL) {
    setOwnedFormError(`노력치 합계는 ${EV_MAX_TOTAL}을 넘을 수 없습니다. (현재 ${evSum})`);
    updateEvTotalUI(form);
    return;
  }

  const ivs = {};
  for (const key of IV_KEYS) {
    const raw = String(fd.get(`iv_${key}`) ?? '').trim();
    const n = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > IV_MAX) {
      setOwnedFormError(`개체값(${EV_LABELS[key]})은 0~${IV_MAX} 사이의 정수로 입력해 주세요.`);
      form.querySelector(`[name="iv_${key}"]`)?.focus();
      return;
    }
    ivs[key] = n;
  }

  const alpha = String(fd.get('alpha') ?? '0') === '1';
  const gmax = String(fd.get('gmax') ?? '0') === '1';
  const shiny = String(fd.get('shiny') ?? '0') === '1';
  if (gmax && form.dataset.canGmax !== '1') {
    setOwnedFormError('이 종은 거다이맥스를 쓸 수 없습니다.');
    return;
  }
  setOwnedFormError('');

  const speciesId = Number(form.dataset.speciesId);
  const isEdit = form.dataset.mode === 'edit';
  const uid = form.dataset.uid;
  const fromDetail = form.dataset.fromDetail === '1';
  const entryData = {
    speciesId,
    nickname: String(fd.get('nickname') ?? '').trim().slice(0, 40),
    location: String(fd.get('location') ?? '').trim().slice(0, 30),
    level,
    gender: String(fd.get('gender') ?? ''),
    nature: String(fd.get('nature') ?? ''),
    evs,
    ivs,
    alpha,
    gmax,
    shiny,
    form: String(fd.get('form') ?? '').slice(0, 40),
    ability: String(fd.get('ability') ?? '').slice(0, 40),
    moves: [1, 2, 3, 4].map((i) => String(fd.get(`move_${i}`) ?? '').trim().slice(0, 60)),
    memo: String(fd.get('memo') ?? '').trim().slice(0, 500),
  };

  if (isEdit) {
    const owned = app.state.owned.map((o) =>
      o.uid === uid
        ? normalizeOwnedEntry({ ...o, ...entryData, uid, updatedAt: new Date().toISOString() })
        : o,
    );
    commitState({ ...app.state, owned });
    showToast('보유 포켓몬 정보를 수정했습니다.', 'success');
  } else {
    const entry = normalizeOwnedEntry({
      ...entryData,
      uid: newUid(),
      updatedAt: new Date().toISOString(),
    });
    const caught = new Set(app.state.caught);
    caught.add(speciesId);
    commitState({
      ...app.state,
      owned: [...app.state.owned, entry],
      caught: [...caught].sort((a, b) => a - b),
    });
    showToast('보유 포켓몬으로 등록했습니다. (수집 체크 포함)', 'success');
  }

  if (fromDetail && app.byId.has(speciesId)) {
    app.modal = { type: 'detail', id: speciesId, formId: String(fd.get('form') ?? '') };
    renderModal();
  } else {
    app.modal = null;
    renderModal();
  }
}

// ---------------------------------------------------------------------------
// 설정 & Gist
// ---------------------------------------------------------------------------
function openSettings() {
  app.modal = { type: 'settings' };
  renderModal();
}

function gistInfoHtml() {
  if (!sync) return '';
  if (!sync.hasToken()) {
    return '아직 GitHub에 연결되지 않았습니다. 토큰을 입력하면 전용 비공개 Gist(<code>pokemon-dictionary-state.json</code>)를 자동으로 찾거나 새로 만듭니다.';
  }
  const gistId = storageGet(STORAGE_KEYS.gistId) || '';
  const st = sync.getStatus();
  const statusLine =
    st.state === 'error'
      ? `<span style="color:var(--danger);font-weight:700">${esc(st.error || '동기화 오류')}</span>`
      : st.state === 'synced'
        ? `동기화됨${st.at ? ` · 마지막 ${esc(fmtDateTime(new Date(st.at).toISOString()))}` : ''}`
        : st.detail
          ? esc(st.detail)
          : '동기화 중…';
  if (gistId) {
    return `${statusLine}<br />비공개 Gist: <a href="https://gist.github.com/${encodeURIComponent(gistId)}" target="_blank" rel="noopener noreferrer">gist.github.com/${esc(gistId)}</a> · 파일 <code>pokemon-dictionary-state.json</code>`;
  }
  return statusLine;
}

function updateGistInfo() {
  if (app.modal?.type !== 'settings') return;
  const el = document.getElementById('gist-info');
  if (el) el.innerHTML = gistInfoHtml();
}

function settingsModalHtml() {
  const connected = Boolean(sync && sync.hasToken());
  const token = storageGet(STORAGE_KEYS.token) || '';
  const last4 = token ? token.slice(-4) : '';
  return `
    <div class="modal-backdrop" data-action="backdrop-close">
      <div class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-testid="settings-modal" tabindex="-1">
        <div class="modal-head">
          <div>
            <h2 id="settings-title">설정 · 동기화</h2>
            <p class="muted">보유 포켓몬·즐겨찾기·수집 체크를 기기 간에 이어서 관리합니다.</p>
          </div>
          <button type="button" class="btn icon-btn" data-action="close-modal" aria-label="설정 닫기" data-testid="settings-close">✕</button>
        </div>
        <div class="modal-body settings-body">
          <section>
            <h3>GitHub 비공개 Gist 동기화</h3>
            <p class="hint">전용 비공개 Gist(<code>pokemon-dictionary-state.json</code>, 설명 <code>pokemon-dictionary-sync</code>)를 자동으로 찾고, 없으면 새로 만듭니다. 로컬 저장은 토큰 없이도 항상 즉시 동작합니다.</p>
            <form id="settings-token-form" data-testid="settings-token-form" novalidate>
              <label for="pat-input">Personal Access Token (PAT)</label>
              <div class="token-row">
                <input id="pat-input" name="token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${connected ? '새 토큰으로 바꾸려면 입력' : 'ghp_... 또는 github_pat_...'}" data-testid="pat-input" aria-label="GitHub Personal Access Token" />
                <button type="button" class="btn" data-action="toggle-pat" data-testid="toggle-pat">보기</button>
              </div>
              ${connected ? `<div class="connected-token" data-testid="connected-token">연결됨 · 저장된 토큰 끝 ••••${esc(last4)}</div>` : ''}
              <p class="form-error" id="settings-error" role="alert" hidden data-testid="settings-error"></p>
              <div class="form-actions left" style="margin-top:10px">
                <button type="submit" class="btn btn-primary" data-testid="pat-connect">${connected ? '다시 연결 및 동기화' : '연결 및 동기화'}</button>
                <button type="button" class="btn btn-danger" data-action="disconnect" data-testid="pat-disconnect" ${connected ? '' : 'hidden'}>연결 해제</button>
              </div>
            </form>
            <p class="hint">토큰은 이 브라우저의 <code>localStorage</code>에만 저장되며 <code>api.github.com</code> 외에는 어디에도 전송하지 않습니다. 공용 기기에서는 사용 후 <strong>연결 해제</strong>로 지우세요.</p>
            <details class="token-guide" data-testid="token-guide">
              <summary>토큰 발급 방법 (최소 권한)</summary>
              <ul>
                <li><strong>Fine-grained PAT</strong>: GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token → Account permissions → <strong>Gists: Read and write</strong>만 부여합니다. 저장소 권한은 필요 없습니다.</li>
                <li><strong>Classic PAT</strong>: Tokens (classic) → Generate new token (classic) → <code>gist</code> 스코프만 체크합니다. 다른 스코프는 체크하지 마세요.</li>
                <li>Gist는 항상 <code>public: false</code>(비공개)로 생성·수정합니다.</li>
              </ul>
            </details>
            <div class="gist-info" id="gist-info" data-testid="gist-info" style="margin-top:10px">${gistInfoHtml()}</div>
          </section>

          <hr />

          <section>
            <h3>JSON 백업</h3>
            <div class="backup-row">
              <button type="button" class="btn" data-action="export-json" data-testid="export-json">JSON 내보내기</button>
              <label class="btn file-btn">JSON 가져오기<input type="file" id="import-file" accept="application/json,.json" data-testid="import-json-input" hidden /></label>
            </div>
            <p class="hint">내보내기: 보유 포켓몬·즐겨찾기·수집 체크를 JSON 파일로 저장합니다. 가져오기: 이 기기의 로컬 데이터를 파일 내용으로 교체합니다.</p>
          </section>
        </div>
      </div>
    </div>
  `;
}

function setSettingsError(message) {
  const el = document.getElementById('settings-error');
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

async function handleSettingsSubmit(event) {
  event.preventDefault();
  const input = document.getElementById('pat-input');
  const typed = (input?.value || '').trim();
  const stored = storageGet(STORAGE_KEYS.token) || '';
  const token = typed || stored;
  if (!token) {
    setSettingsError('GitHub Personal Access Token을 입력해 주세요.');
    input?.focus();
    return;
  }
  setSettingsError('');
  await sync.connect(token);
  if (app.modal?.type === 'settings') renderModal();
}

function togglePatVisibility() {
  const input = document.getElementById('pat-input');
  const btn = document.querySelector('[data-action="toggle-pat"]');
  if (!input || !btn) return;
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  btn.textContent = showing ? '보기' : '숨기기';
}

function handleDisconnect() {
  if (!sync) return;
  sync.disconnect();
  if (app.modal?.type === 'settings') renderModal();
}

function exportJson() {
  const content = serializeBackup(app.state);
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.href = url;
  a.download = `pokemon-dictionary-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('JSON 백업 파일을 내보냈습니다.', 'success');
}

function handleImportFile(file, inputEl) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = parseBackup(String(reader.result || ''));
      commitState(imported);
      showToast(
        `JSON 백업을 가져왔습니다. (보유 ${imported.owned.length} · 즐겨찾기 ${imported.favorites.length} · 수집 ${imported.caught.length})`,
        'success',
      );
    } catch (err) {
      showToast(err?.message || 'JSON 백업을 가져오지 못했습니다.', 'error');
    }
    if (inputEl) inputEl.value = '';
  };
  reader.onerror = () => {
    showToast('파일을 읽지 못했습니다.', 'error');
    if (inputEl) inputEl.value = '';
  };
  reader.readAsText(file);
}

// ---------------------------------------------------------------------------
// 충돌 확인 모달
// ---------------------------------------------------------------------------
function openConflictModal(local, remote) {
  app.modal = { type: 'conflict', local, remote };
  renderModal();
}

function conflictModalHtml(modal) {
  const { local, remote } = modal;
  const summary = (s) =>
    `보유 ${s.owned.length}마리 · 즐겨찾기 ${s.favorites.length} · 수집 체크 ${s.caught.length}`;
  return `
    <div class="modal-backdrop" data-action="backdrop-close">
      <div class="modal conflict-modal" role="alertdialog" aria-modal="true" aria-labelledby="conflict-title" data-testid="conflict-modal" tabindex="-1">
        <div class="modal-head">
          <div>
            <span class="modal-num">동기화 확인</span>
            <h2 id="conflict-title" data-testid="conflict-title">원격 Gist가 이 기기보다 최신입니다</h2>
          </div>
        </div>
        <div class="modal-body">
          <p class="hint">다른 기기에서 저장한 내용이 원격 Gist에 더 최근 시각으로 저장되어 있습니다. 덮어쓰기 전에 어떻게 처리할지 선택해 주세요.</p>
          <ul class="conflict-compare">
            <li data-testid="conflict-remote-info"><strong>원격 Gist</strong><br />${esc(fmtDateTime(remote.updatedAt))}<br />${esc(summary(remote))}</li>
            <li data-testid="conflict-local-info"><strong>이 기기(로컬)</strong><br />${esc(fmtDateTime(local.updatedAt))}<br />${esc(summary(local))}</li>
          </ul>
          <div class="conflict-actions">
            <button type="button" class="btn btn-primary" data-action="conflict" data-choice="merge" data-testid="conflict-merge">병합 (권장)</button>
            <button type="button" class="btn" data-action="conflict" data-choice="remote" data-testid="conflict-remote">원격으로 덮어쓰기</button>
            <button type="button" class="btn" data-action="conflict" data-choice="local" data-testid="conflict-local">로컬 유지 (업로드)</button>
            <button type="button" class="btn btn-ghost" data-action="conflict" data-choice="cancel" data-testid="conflict-cancel">나중에</button>
          </div>
          <p class="hint"><strong>병합</strong>은 양쪽에만 있는 보유 개체·즐겨찾기·수집 체크를 모두 합치고, 같은 개체(uid)는 더 최근에 수정된 쪽을 사용합니다.</p>
        </div>
      </div>
    </div>
  `;
}

async function handleConflictChoice(choice) {
  if (!app.modal || app.modal.type !== 'conflict') return;
  app.modal = null;
  renderModal();
  if (sync) await sync.resolveConflict(choice);
}

async function handleSyncNow() {
  if (!sync) return;
  if (!sync.hasToken()) {
    showToast('GitHub 토큰을 연결하면 비공개 Gist로 동기화할 수 있습니다.');
    openSettings();
    return;
  }
  await sync.manualSync();
}

// ---------------------------------------------------------------------------
// 이벤트
// ---------------------------------------------------------------------------
function onClick(event) {
  const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'backdrop-close') {
    if (event.target === target && app.modal && app.modal.type !== 'conflict') closeModal();
    return;
  }

  switch (action) {
    case 'switch-tab': {
      const tab = target.dataset.tab === 'owned' ? 'owned' : 'dex';
      app.tab = tab;
      try {
        history.replaceState(null, '', tab === 'owned' ? '#owned' : '#dex');
      } catch {
        /* ignore */
      }
      renderTabs();
      if (tab === 'dex') renderGrid();
      else renderOwned();
      break;
    }
    case 'filter-type': {
      toggleTypeFilter(target.dataset.type || '');
      break;
    }
    case 'clear-search': {
      app.query = '';
      const input = document.getElementById('search-input');
      if (input) {
        input.value = '';
        input.focus();
      }
      target.hidden = true;
      renderGrid();
      break;
    }
    case 'reset-filters': {
      resetFilters();
      break;
    }
    case 'toggle-theme': {
      applyTheme(app.theme === 'dark' ? 'light' : 'dark');
      break;
    }
    case 'toggle-favorite': {
      toggleFavorite(Number(target.dataset.id));
      break;
    }
    case 'toggle-caught': {
      toggleCaught(Number(target.dataset.id));
      break;
    }
    case 'toggle-size': {
      const id = Number(target.dataset.id);
      const size = target.dataset.size || '';
      if (SIZE_KEYS.includes(size)) toggleSize(id, size);
      break;
    }
    case 'open-detail': {
      openDetail(Number(target.dataset.id));
      break;
    }
    case 'close-modal': {
      closeModal();
      break;
    }
    case 'open-settings': {
      openSettings();
      break;
    }
    case 'sync-now': {
      void handleSyncNow();
      break;
    }
    case 'add-owned': {
      openOwnedForm({
        mode: 'add',
        speciesId: Number(target.dataset.id),
        fromDetail: true,
        formId: target.dataset.formId || '',
      });
      break;
    }
    case 'select-detail-form': {
      if (app.modal?.type === 'detail') {
        app.modal = { ...app.modal, formId: target.dataset.formId || '' };
        renderModal({ preserveScroll: true });
      }
      break;
    }
    case 'edit-owned': {
      openOwnedForm({
        mode: 'edit',
        uid: target.dataset.uid,
        fromDetail: app.modal?.type === 'detail',
      });
      break;
    }
    case 'delete-owned': {
      deleteOwned(target.dataset.uid);
      break;
    }
    case 'location-preset': {
      const input = document.getElementById('owned-location');
      if (input) {
        input.value = target.dataset.location || '';
        updateLocationChipStates();
      }
      break;
    }
    case 'toggle-flag': {
      toggleOwnedFlag(target);
      break;
    }
    case 'ev-preset': {
      const form = document.getElementById('owned-form');
      if (form) applyEvPreset(form, target.dataset.preset);
      break;
    }
    case 'iv-preset': {
      const form = document.getElementById('owned-form');
      if (form) applyIvPreset(form, target.dataset.preset);
      break;
    }
    case 'toggle-pat': {
      togglePatVisibility();
      break;
    }
    case 'disconnect': {
      handleDisconnect();
      break;
    }
    case 'export-json': {
      exportJson();
      break;
    }
    case 'conflict': {
      void handleConflictChoice(target.dataset.choice);
      break;
    }
    case 'retry-data': {
      void initData();
      break;
    }
    default:
      break;
  }
}

function onDocumentInput(event) {
  const t = event.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.id === 'search-input') {
    app.query = t.value || '';
    const clear = document.querySelector('.clear-btn');
    if (clear) clear.hidden = !app.query;
    renderGrid();
  } else if (t.id === 'owned-location') {
    updateLocationChipStates();
  } else if (t instanceof HTMLInputElement && t.form?.id === 'owned-form') {
    if (t.name.startsWith('ev_')) updateEvTotalUI(t.form);
    else if (t.name.startsWith('iv_')) updateIvSummaryUI(t.form);
  }
}

function onDocumentChange(event) {
  const t = event.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.id === 'sort-select') {
    app.sort = t.value;
    renderGrid();
  } else if (t.id === 'fav-only') {
    app.favOnly = t.checked;
    renderGrid();
  } else if (t.id === 'caught-only') {
    app.caughtOnly = t.checked;
    renderGrid();
  } else if (t.id === 'size-filter' && t instanceof HTMLSelectElement) {
    app.sizeFilter = t.value || '';
    renderGrid();
  } else if (t.id === 'import-file' && t instanceof HTMLInputElement) {
    handleImportFile(t.files?.[0], t);
  }
}

function onDocumentSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'owned-form') handleOwnedSubmit(event);
  else if (form.id === 'settings-token-form') void handleSettingsSubmit(event);
}

function onKeydown(event) {
  if (event.key !== 'Escape' || !app.modal) return;
  if (app.modal.type === 'conflict') {
    void handleConflictChoice('cancel');
  } else {
    closeModal();
  }
}

// ---------------------------------------------------------------------------
// PWA
// ---------------------------------------------------------------------------
function registerServiceWorker() {
  // 개발 서버(vite dev)에서는 테스트와 HMR 을 방해하지 않도록 등록하지 않는다.
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      /* 오프라인 캐시는 없어도 앱은 동작한다. */
    });
  });
}

// ---------------------------------------------------------------------------
// 초기화
// ---------------------------------------------------------------------------
function init() {
  applyTheme(loadTheme(), false);
  renderShell();
  sync = new SyncManager({
    getState: () => app.state,
    applyState: applyStateFromSync,
    onStatus: () => renderSync(),
    onConflict: ({ local, remote }) => openConflictModal(local, remote),
    notify: (message, kind) => showToast(message, kind),
    getToken: () => storageGet(STORAGE_KEYS.token),
    setToken: (token) => {
      if (token) storageSet(STORAGE_KEYS.token, token);
      else storageRemove(STORAGE_KEYS.token);
    },
    getGistId: () => storageGet(STORAGE_KEYS.gistId),
    setGistId: (gistId) => {
      if (gistId) storageSet(STORAGE_KEYS.gistId, gistId);
      else storageRemove(STORAGE_KEYS.gistId);
    },
  });

  renderTypeChips();
  renderTabs();
  renderSync();
  renderGrid();
  if (window.location.hash === '#owned') {
    app.tab = 'owned';
    renderTabs();
    renderOwned();
  }

  document.addEventListener('click', onClick);
  document.addEventListener('input', onDocumentInput);
  document.addEventListener('change', onDocumentChange);
  document.addEventListener('submit', onDocumentSubmit);
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('scroll', onGridScroll, { passive: true });
  window.addEventListener('resize', onGridResize, { passive: true });
  window.addEventListener('online', () => sync.handleNetworkChange(true));
  window.addEventListener('offline', () => sync.handleNetworkChange(false));

  void initData();
  void sync.init();
  registerServiceWorker();
}

init();
