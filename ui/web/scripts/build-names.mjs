#!/usr/bin/env node
/**
 * PokeAPI 이름 데이터(한/영/일)를 모아 src/data/names.json 을 생성한다.
 *
 * 사용법:
 *   node scripts/build-names.mjs                 # PokeAPI GitHub CSV 를 내려받아 생성
 *   node scripts/build-names.mjs --csv-dir=DIR   # 이미 받아 둔 CSV 폴더 사용
 *   node scripts/build-names.mjs --data=FILE     # 대상 pokemons.json.gz (기본: ../_pd_inspect/pokemons.json.gz)
 *
 * 생성 결과물(names.json)은 커밋되므로 앱 실행 시 외부 네트워크가 필요 없다.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CSV_BASE = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/';
const CSV_FILES = [
  'pokemon.csv',
  'pokemon_forms.csv',
  'pokemon_species_names.csv',
  'pokemon_form_names.csv',
  'types.csv',
  'type_names.csv',
  'abilities.csv',
  'ability_names.csv',
  'moves.csv',
  'move_names.csv',
  'stats.csv',
  'stat_names.csv',
];

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=?(.*)$/);
    return m ? [m[1], m[2] || 'true'] : [a, 'true'];
  }),
);

const csvDir = args['csv-dir'] ? path.resolve(args['csv-dir']) : null;
const dataCandidates = [
  path.resolve(ROOT, '.cache/pokemons.json.gz'),
  path.resolve(ROOT, '../../_pd_inspect/pokemons.json.gz'),
  path.resolve(ROOT, '../../../_pd_inspect/pokemons.json.gz'),
  path.resolve(ROOT, 'public/data/pokemons.json.gz'),
];
let dataFile = args.data ? path.resolve(args.data) : null;
if (!dataFile) {
  for (const candidate of dataCandidates) {
    try {
      await readFile(candidate);
      dataFile = candidate;
      break;
    } catch {
      /* 다음 후보 */
    }
  }
}
if (!dataFile) {
  throw new Error('pokemons.json.gz 를 찾지 못했습니다. --data=경로 로 지정하세요.');
}
const outFile = args.out ? path.resolve(args.out) : path.resolve(ROOT, 'src/data/names.json');

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }
  const header = rows.shift();
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

async function loadCsv(name) {
  if (csvDir) {
    return parseCsv(await readFile(path.join(csvDir, name), 'utf8'));
  }
  const tmp = path.join(ROOT, 'node_modules/.cache/pd-csv', name);
  try {
    return parseCsv(await readFile(tmp, 'utf8'));
  } catch {
    const res = await fetch(CSV_BASE + name);
    if (!res.ok) throw new Error(`CSV 다운로드 실패: ${name} (${res.status})`);
    const text = await res.text();
    await mkdir(path.dirname(tmp), { recursive: true });
    await writeFile(tmp, text);
    return parseCsv(text);
  }
}

const KO = '3';
const EN = '9';
const JA_A = '11';
const JA_B = '1';

function pickLang(byLang, lang) {
  if (lang === 'ja') return byLang[JA_A] || byLang[JA_B] || '';
  return byLang[lang] || '';
}

function namesFromRows(rows, idKey, langMap = {}) {
  const map = new Map();
  for (const r of rows) {
    const id = r[idKey];
    if (!map.has(id)) map.set(id, {});
    map.get(id)[r.local_language_id] = r.name;
  }
  const out = {};
  for (const [id, byLang] of map) {
    out[id] = [
      byLang[KO] || byLang[EN] || '',
      byLang[EN] || '',
      byLang[JA_A] || byLang[JA_B] || byLang[EN] || '',
    ];
  }
  return out;
}

function formNamesFromRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const id = Number(r.pokemon_form_id);
    if (!map.has(id)) map.set(id, {});
    const value = r.pokemon_name || r.form_name;
    if (value) map.get(id)[r.local_language_id] = value;
  }
  return map;
}

function prettifySlug(slug) {
  return slug
    .split('-')
    .map((s) => (s.length ? s[0].toUpperCase() + s.slice(1) : s))
    .join(' ');
}

async function main() {
  const raw = await readFile(dataFile);
  const pokemons = JSON.parse(
    dataFile.endsWith('.gz') ? gunzipSync(raw).toString('utf8') : raw.toString('utf8'),
  );
  if (!Array.isArray(pokemons)) throw new Error('pokemons 데이터가 배열이 아닙니다.');

  const [pokemonRows, formRows, speciesNameRows, formNameRows, typeRows, typeNameRows,
    abilityRows, abilityNameRows, moveRows, moveNameRows, statRows, statNameRows] =
    await Promise.all(CSV_FILES.map(loadCsv));

  const pokemonMeta = new Map(pokemonRows.map((r) => [Number(r.id), r]));
  const formsByPokemon = new Map();
  for (const f of formRows) {
    const pid = Number(f.pokemon_id);
    if (!formsByPokemon.has(pid)) formsByPokemon.set(pid, []);
    formsByPokemon.get(pid).push(f);
  }
  const formNames = formNamesFromRows(formNameRows);
  const speciesNames = new Map();
  for (const r of speciesNameRows) {
    const id = Number(r.pokemon_species_id);
    if (!speciesNames.has(id)) speciesNames.set(id, {});
    speciesNames.get(id)[r.local_language_id] = r.name;
  }

  const speciesName = (speciesId) => {
    const byLang = speciesNames.get(speciesId) || {};
    return [
      byLang[KO] || byLang[EN] || '',
      byLang[EN] || '',
      byLang[JA_A] || byLang[JA_B] || byLang[EN] || '',
    ];
  };

  const pokemonNames = {};
  let missingKo = 0;
  let missingJa = 0;
  for (const p of pokemons) {
    const pid = Number(p.id);
    const meta = pokemonMeta.get(pid);
    const slug = p.name || meta?.identifier || String(pid);
    const speciesId = Number(meta?.species_id || pid);
    const [baseKo, baseEn, baseJa] = speciesName(speciesId);

    if (!meta || String(meta.is_default) === '1') {
      pokemonNames[String(pid)] = [baseKo, baseEn || prettifySlug(slug), baseJa];
      continue;
    }

    const forms = formsByPokemon.get(pid) || [];
    let form = forms.find((f) => f.form_identifier && slug.endsWith(`-${f.form_identifier}`));
    if (!form && forms.length === 1) form = forms[0];
    if (!form) form = forms.find((f) => String(f.is_default) === '1') || forms[0];
    const byLang = formNames.get(Number(form?.id)) || {};
    const en = byLang[EN] || prettifySlug(slug);
    const koRaw = byLang[KO] || '';
    const jaRaw = byLang[JA_A] || byLang[JA_B] || '';
    let ko;
    if (!koRaw) {
      missingKo++;
      ko = `${baseKo} ${en}`;
    } else if (baseKo && !koRaw.includes(baseKo)) {
      // PokeAPI 폼 이름이 '알로라의 모습'처럼 형태 설명만 담긴 경우 종 이름을 함께 표시
      ko = `${baseKo} (${koRaw})`;
    } else {
      ko = koRaw;
    }
    let ja;
    if (!jaRaw) {
      missingJa++;
      ja = en;
    } else if (baseJa && !jaRaw.includes(baseJa)) {
      ja = `${baseJa} (${jaRaw})`;
    } else {
      ja = jaRaw;
    }
    pokemonNames[String(pid)] = [ko, en, ja];
  }

  const indexByIdentifier = (rows) => new Map(rows.map((r) => [r.identifier, r.id]));
  function localizedMap(rows, idRows, idKey) {
    const ids = indexByIdentifier(idRows);
    const names = namesFromRows(rows, idKey);
    const out = {};
    for (const [identifier, id] of ids) {
      const n = names[String(id)];
      if (n) out[identifier] = n;
    }
    return out;
  }

  const result = {
    generatedFrom: {
      source: 'PokeAPI (github.com/PokeAPI/pokeapi data/v2/csv)',
      pokemonCount: pokemons.length,
    },
    pokemon: pokemonNames,
    types: localizedMap(typeNameRows, typeRows, 'type_id'),
    abilities: localizedMap(abilityNameRows, abilityRows, 'ability_id'),
    moves: localizedMap(moveNameRows, moveRows, 'move_id'),
    stats: localizedMap(statNameRows, statRows, 'stat_id'),
  };

  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(result), 'utf8');
  const koMissingStats = Object.values(result.stats).filter((v) => !v[0]).length;
  console.log(
    `names.json 생성 완료: 포켓몬 ${Object.keys(pokemonNames).length}마리, ` +
      `타입 ${Object.keys(result.types).length}, 특성 ${Object.keys(result.abilities).length}, ` +
      `기술 ${Object.keys(result.moves).length}, 스탯 ${Object.keys(result.stats).length}` +
      ` (폼 ko 누락 대체 ${missingKo}, ja 대체 ${missingJa}, 스탯 ko 누락 ${koMissingStats})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
