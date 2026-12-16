import RAW_NAMES from '../data/names.json';

export const NAMES = RAW_NAMES;

export const TYPE_ORDER = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison',
  'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark',
  'steel', 'fairy',
];

export const STAT_KEYS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

export function prettifySlug(slug) {
  if (!slug) return '';
  return String(slug)
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function recordToTriple(record, slug) {
  if (Array.isArray(record) && record.length) {
    return {
      ko: record[0] || prettifySlug(slug),
      en: record[1] || record[0] || prettifySlug(slug),
      ja: record[2] || record[1] || record[0] || prettifySlug(slug),
    };
  }
  const pretty = prettifySlug(slug);
  return { ko: pretty, en: pretty, ja: pretty };
}

export function getPokemonNames(id, slug = '') {
  return recordToTriple(NAMES.pokemon?.[String(id)], slug);
}

export function typeNames(slug) {
  return recordToTriple(NAMES.types?.[slug], slug);
}

export function abilityNames(slug) {
  return recordToTriple(NAMES.abilities?.[slug], slug);
}

export function moveNames(slug) {
  return recordToTriple(NAMES.moves?.[slug], slug);
}

export function statName(slug) {
  const triple = recordToTriple(NAMES.stats?.[slug], slug);
  return triple.ko;
}

export function languageLabel(lang) {
  if (lang === 'ko') return '한국어';
  if (lang === 'en') return 'English';
  if (lang === 'ja') return '日本語';
  return lang;
}
