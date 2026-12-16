// Pokémon HOME 에 보관할 수 있는 '영구 폼'만 도감 목록에 남기는 정책.
//
// PokeAPI(/pokemon)는 게임 데이터의 폼을 모두 별도 엔트리로 내려준다.
// 그중에는 HOME 에 넣을 수 없는 폼(메가진화·원시회귀·거다이맥스·토템·ORAS 코스프레 등)과
// 같은 개체를 두 번 세게 되는 상태 폼(미니어의 코어 상태 등)이 섞여 있다.
// 이 모듈은 그런 엔트리를 도감에서 걸러내고, 거다이맥스가 가능한 '종'을 플래그로 표시한다.
//
// 판정 근거
//  - 메가진화·원시회귀·무한맥스·거다이맥스: 배틀/폼 전용. HOME 보관 불가(거다이맥스는 종의 속성).
//  - 토템 폼: Z-A·SM 의 토템 크기 개체 전용 폼. HOME 이전 대상이 아니다.
//  - ORAS 코스프레 피카츄, 레츠고 파트너 피카츄/이브이: HOME 이전 불가.
//  - 배틀 중에만 바뀌는 폼(칼날폼·제노폼·스쿨폼·눈사태 등): HOME 은 원래 폼으로 보관한다.
//  - 미니어 코어 색: 같은 개체의 전투 상태 표시일 뿐이라 메테노(유성의 모습) 쪽만 남긴다.

const RULES = [
  { reason: 'mega', label: '메가진화', test: /-mega(-|$)/ },
  { reason: 'primal', label: '원시회귀', test: /-primal$/ },
  { reason: 'gmax', label: '거다이맥스', test: /-gmax$/ },
  { reason: 'eternamax', label: '무한맥스', test: /-eternamax$/ },
  { reason: 'totem', label: '토템 폼', test: /-totem(-|$)/ },
  {
    reason: 'cosplay',
    label: 'ORAS 코스프레',
    test: /^pikachu-(cosplay|rock-star|belle|pop-star|phd|libre)$/,
  },
  { reason: 'partner', label: '레츠고 파트너', test: /^(pikachu-starter|eevee-starter)$/ },
  {
    reason: 'battle-only',
    label: '배틀 전용 폼',
    test: /^(aegislash-blade|castform-(sunny|rainy|snowy)|darmanitan(-galar)?-zen|cramorant-(gulping|gorging)|eiscue-noice|meloetta-pirouette|mimikyu-busted|morpeko-hangry|necrozma-ultra|palafin-hero|terapagos-(terastal|stellar)|wishiwashi-school|zacian-crowned|zamazenta-crowned|zygarde-complete|greninja-ash)$/,
  },
  {
    reason: 'duplicate-state',
    label: '중복 상태 폼',
    test: /^minior-(red|orange|yellow|green|blue|indigo|violet)$/,
  },
];

export const FORM_REASON_LABELS = RULES.reduce((acc, rule) => {
  acc[rule.reason] = rule.label;
  return acc;
}, {});

/**
 * 폼 slug 하나를 판정한다.
 * @returns {{ storable: boolean, reason: string|null, label: string|null }}
 */
export function classifyForm(slug) {
  const name = String(slug || '').toLowerCase();
  for (const rule of RULES) {
    if (rule.test.test(name)) {
      return { storable: false, reason: rule.reason, label: rule.label };
    }
  }
  return { storable: true, reason: null, label: null };
}

/**
 * 원본 데이터(배열)에서 HOME 보관 가능 엔트리만 남기고,
 * 거다이맥스 가능 종 집합과 제외 통계를 함께 돌려준다.
 * @param {Array} data PokeAPI /pokemon 응답 배열
 */
export function applyHomeFormPolicy(data) {
  const list = Array.isArray(data) ? data : [];
  const entries = [];
  const excluded = [];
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
      // 종 이름이 없을 때를 대비해 slug 앞부분이 기본 종과 일치하는지도 본다.
      if (!species) {
        const base = baseSlugs.find((candidate) => slug.startsWith(`${candidate}-`));
        if (base) gmaxSpecies.add(base);
      }
    }
    if (verdict.storable) entries.push(pokemon);
    else excluded.push({ name: slug, id: Number(pokemon?.id) || 0, reason: verdict.reason, label: verdict.label });
  }

  const byReason = excluded.reduce((acc, item) => {
    acc[item.reason] = (acc[item.reason] || 0) + 1;
    return acc;
  }, {});

  return {
    entries,
    excluded,
    byReason,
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
