// 한글 초성 검색 지원.
// '피카츄' → 'ㅍㅋㅊ' 처럼 이름의 초성만 뽑아 두고, 초성만으로 된 검색어와 비교한다.

const HANGUL_BASE = 0xac00;
const HANGUL_LAST = 0xd7a3;
const JAMO_FIRST = 0x3131; // ㄱ
const JAMO_LAST = 0x314e; // ㅎ
const INITIAL_CONSONANTS = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];
const MEDIAL_COUNT = 21;
const FINAL_COUNT = 28;

/**
 * 문자열을 초성 문자열로 바꾼다.
 * 한글 음절은 초성 자모로, 그 밖의 문자(영문·숫자·공백·괄호)는 소문자 그대로 둔다.
 * 예: '피카츄' → 'ㅍㅋㅊ', '꼬렛 (알로라의 모습)' → 'ㄲㄹ (ㅇㄹㄹㅇ ㅁㅅ)'
 */
export function choseongOf(text) {
  if (!text) return '';
  const source = String(text).toLowerCase();
  let out = '';
  for (const char of source) {
    const code = char.codePointAt(0);
    if (code >= HANGUL_BASE && code <= HANGUL_LAST) {
      const index = Math.floor((code - HANGUL_BASE) / (MEDIAL_COUNT * FINAL_COUNT));
      out += INITIAL_CONSONANTS[index] || '';
      continue;
    }
    // 초성이 아닌 문자(영문·숫자·공백·괄호)는 비교를 위해 그대로 남긴다.
    out += char;
  }
  return out;
}

/**
 * 검색어 토큰이 초성만으로 이루어졌는지 확인한다.
 * 'ㅍㅋㅊ' → true, '피카츄' → false, 'ㅍㅋㅊa' → false
 */
export function isChoseongToken(token) {
  if (!token) return false;
  const chars = [...String(token)];
  if (!chars.length) return false;
  return chars.every((char) => {
    const code = char.codePointAt(0);
    return code >= JAMO_FIRST && code <= JAMO_LAST;
  });
}

/**
 * 초성 검색용 haystack 을 만든다. 한국어 이름과 (이름에 붙은) 별칭을 모두 담는다.
 */
export function choseongHaystack(...names) {
  return names
    .filter(Boolean)
    .map((name) => choseongOf(name))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
