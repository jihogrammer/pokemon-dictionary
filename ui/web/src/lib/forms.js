// Pokémon HOME 에 보관할 수 있는 '영구 폼'만 도감 목록에 남기는 정책.
//
// PokeAPI(/pokemon)는 게임 데이터의 폼을 모두 별도 엔트리로 내려준다.
// 그중에는 HOME 에 넣을 수 없는 폼(메가진화·원시회귀·거다이맥스·토템·ORAS 코스프레 등),
// 같은 개체를 두 번 세게 되는 상태 폼(메테노 코어 등), 라이드 연출(코라이돈·미라이돈)이 섞여 있다.
//
// 이 정책의 단일 규칙은 저장소 루트의 shared/form_curation.json 이다.
// Rust batch(데이터 수집)도 같은 파일을 읽어 필터·병합·한국어 폼명을 적용하므로,
// 이미 정리된 데이터와 아직 정리되지 않은 데이터 모두 이 모듈을 거치면 같은 결과가 된다.
//
//   exclude   : 도감에서 빼는 폼 (slugs / suffixes / contains)
//   merge     : 기본 종으로 합치는 폼과 그 표시 방법 (form = 폼 선택, ability = 특수 특성)
//   formNames : 남은 폼의 한국어 표기
//   baseNames : 성별·색·품종 차이를 이름에 드러내야 하는 기본 종의 한국어 표기

import CURATION from '../../../../shared/form_curation.json';

export const FORM_CURATION = CURATION;

const EXCLUDE_RULES = (CURATION.exclude || []).map((rule) => ({
  reason: rule.id,
  label: rule.label,
  test(slug) {
    if (Array.isArray(rule.slugs) && rule.slugs.includes(slug)) return true;
    if (Array.isArray(rule.suffixes) && rule.suffixes.some((suffix) => suffix && slug.endsWith(suffix))) return true;
    if (Array.isArray(rule.contains) && rule.contains.some((part) => part && slug.includes(part))) return true;
    return false;
  },
}));

export const MERGE_RULES = Array.isArray(CURATION.merge) ? CURATION.merge : [];
const MERGE_BY_SLUG = new Map(MERGE_RULES.map((rule) => [rule.slug, rule]));
const MERGE_BY_ID = new Map(
  MERGE_RULES.filter((rule) => Number(rule.id) > 0).map((rule) => [Number(rule.id), rule]),
);

const FORM_NAMES = CURATION.formNames || {};
const BASE_NAMES = CURATION.baseNames || {};

export const FORM_REASON_LABELS = EXCLUDE_RULES.reduce((acc, rule) => {
  acc[rule.reason] = rule.label;
  return acc;
}, {});

/** 폼 slug 하나를 판정한다. @returns {{ storable: boolean, reason: string|null, label: string|null }} */
export function classifyForm(slug) {
  const name = String(slug || '').toLowerCase();
  for (const rule of EXCLUDE_RULES) {
    if (rule.test(name)) return { storable: false, reason: rule.reason, label: rule.label };
  }
  return { storable: true, reason: null, label: null };
}

/** 규칙 파일에 적힌 한국어 폼명(또는 기본 종 표기). 없으면 빈 문자열. */
export function koreanFormName(slug) {
  return FORM_NAMES[slug] || BASE_NAMES[slug] || '';
}

/** 이 slug 가 기본 종으로 합쳐지는 폼이면 그 규칙을 돌려준다. */
export function mergeRuleOf(slug) {
  return MERGE_BY_SLUG.get(String(slug || '')) || null;
}

/** 예전 데이터(합쳐지기 전 id)를 기본 종 id 로 옮긴다. */
export function migrateSpeciesId(id) {
  const rule = MERGE_BY_ID.get(Number(id));
  return rule ? Number(rule.intoId) : Number(id);
}

/** 보유 개체 하나를 병합 규칙에 맞춰 기본 종 + 폼/특수 특성으로 옮긴다. */
export function migrateOwnedEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const rule = MERGE_BY_ID.get(Number(entry.speciesId));
  if (!rule) return entry;
  const next = { ...entry, speciesId: Number(rule.intoId) };
  if (rule.kind === 'form' && !next.form) next.form = rule.formId || '';
  if (rule.kind === 'ability' && !next.ability) next.ability = rule.ability || '';
  return next;
}

function artworkOf(pokemon) {
  const art = pokemon?.sprites?.other?.['official-artwork'];
  return art?.front_default || art?.front_shiny || pokemon?.sprites?.front_default || '';
}

function emptyCuration() {
  return { displayName: '', canGmax: false, forms: [], abilities: [] };
}

function normalizeCuration(raw) {
  const base = emptyCuration();
  if (!raw || typeof raw !== 'object') return base;
  return {
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    canGmax: Boolean(raw.canGmax),
    forms: Array.isArray(raw.forms) ? raw.forms.filter((form) => form && form.id) : [],
    abilities: Array.isArray(raw.abilities) ? raw.abilities.filter(Boolean) : [],
  };
}

/**
 * 원본 데이터(배열)에서 HOME 보관 가능 엔트리만 남기고,
 * 기본 종으로 합칠 폼을 합친 뒤 한국어 폼명과 폼 선택지를 붙여 돌려준다.
 * @param {Array} data PokeAPI /pokemon 응답 배열 (batch 가 이미 정리한 데이터도 가능)
 */
export function applyHomeFormPolicy(data) {
  const list = Array.isArray(data) ? data : [];
  const excluded = [];
  const mergedSources = new Map();
  const kept = [];
  const gmaxSpecies = new Set();
  const baseSlugs = list
    .filter((p) => Number(p?.id) < 10000)
    .map((p) => String(p?.name || ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const pokemon of list) {
    const slug = String(pokemon?.name || '');
    const verdict = classifyForm(slug);
    if (verdict.reason === 'gmax') {
      const species = String(pokemon?.species?.name || '');
      if (species) gmaxSpecies.add(species);
      if (!species) {
        const base = baseSlugs.find((candidate) => slug.startsWith(`${candidate}-`));
        if (base) gmaxSpecies.add(base);
      }
    }
    const mergeRule = MERGE_BY_SLUG.get(slug);
    if (mergeRule) {
      mergedSources.set(slug, pokemon);
      continue;
    }
    if (!verdict.storable) {
      excluded.push({
        name: slug,
        id: Number(pokemon?.id) || 0,
        reason: verdict.reason,
        label: verdict.label,
      });
      continue;
    }
    kept.push(pokemon);
  }

  const bySlug = new Map();
  const entries = kept.map((pokemon) => {
    const slug = String(pokemon?.name || '');
    const speciesSlug = String(pokemon?.species?.name || slug);
    const curation = normalizeCuration(pokemon?.curation);
    const entry = {
      ...pokemon,
      curation: {
        ...curation,
        displayName: curation.displayName || koreanFormName(slug),
        canGmax: curation.canGmax || gmaxSpecies.has(speciesSlug),
      },
    };
    bySlug.set(slug, entry);
    return entry;
  });

  let merged = 0;
  for (const rule of MERGE_RULES) {
    const source = mergedSources.get(rule.slug);
    if (!source) continue;
    const base = bySlug.get(rule.into);
    if (!base) continue;
    merged += 1;
    if (rule.kind === 'ability') {
      if (rule.ability && !base.curation.abilities.includes(rule.ability)) {
        base.curation.abilities.push(rule.ability);
      }
    } else {
      const formId = rule.formId || rule.slug;
      if (!base.curation.forms.some((form) => form.id === formId)) {
        base.curation.forms.push({
          id: formId,
          label: rule.label || formId,
          slug: rule.slug,
          artwork: artworkOf(source),
        });
      }
    }
  }

  const byReason = excluded.reduce((acc, item) => {
    acc[item.reason] = (acc[item.reason] || 0) + 1;
    return acc;
  }, {});

  return {
    entries,
    excluded,
    byReason,
    merged,
    mergedSlugs: [...mergedSources.keys()],
    gmaxSpecies,
    rawCount: list.length,
    total: entries.length,
  };
}

/** 도감 카드/상세에서 쓸 수 있는 폼 표기 (예: '메가진화' 대신 화면에 보여줄 짧은 이름) */
export function formNoteOf(slug) {
  const verdict = classifyForm(slug);
  return verdict.storable ? '' : verdict.label;
}
