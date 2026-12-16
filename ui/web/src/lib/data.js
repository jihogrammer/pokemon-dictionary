import { decompressGzip, UnsupportedGzipError } from './gzip.js';
import { getDataCache, putDataCache } from './db.js';

const GZ_NAME = 'data/pokemons.json.gz';
const JSON_NAME = 'data/pokemons.json';

function resolveDataUrl(name) {
  // 상대 경로(base: './')라서 GitHub Pages 하위 경로와 루트 도메인 모두에서 동작한다.
  const base = document.baseURI || window.location.href;
  return new URL(name, base).href;
}

function simpleSignature(text, byteLength, count) {
  let hash = 2166136261;
  const sample = text.slice(0, 2048) + text.slice(-2048) + text.length;
  for (let i = 0; i < sample.length; i++) {
    hash ^= sample.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `v:${(hash >>> 0).toString(16)}:${byteLength}:${count}`;
}

async function decodePayload(buffer) {
  try {
    return await decompressGzip(buffer);
  } catch (err) {
    if (err instanceof UnsupportedGzipError) {
      // 구형 브라우저 폴백: 같은 경로에 비압축 JSON이 있으면 사용한다.
      let res;
      try {
        res = await fetch(resolveDataUrl(JSON_NAME), { cache: 'no-store' });
      } catch {
        res = null;
      }
      if (res && res.ok) {
        return await res.text();
      }
      throw new Error(
        '이 브라우저는 gzip 해제(DecompressionStream)를 지원하지 않아 데이터를 불러올 수 없습니다. 최신 브라우저(Chrome 80+, Edge 80+, Safari 16.4+, Firefox 113+)에서 열어 주세요.',
      );
    }
    throw new Error('포켓몬 데이터(gzip)를 해제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

/**
 * 네트워크에서 포켓몬 데이터를 받아 파싱하고 IndexedDB에 ETag/버전과 함께 저장한다.
 * 캐시가 있고 ETag가 같으면 서버는 304를 돌려주고 저장된 데이터를 그대로 쓴다.
 */
export async function fetchPokemonData(cached = null) {
  const headers = { Accept: 'application/gzip, application/json;q=0.9, */*;q=0.5' };
  if (cached?.etag) headers['If-None-Match'] = cached.etag;

  let res;
  try {
    res = await fetch(resolveDataUrl(GZ_NAME), { headers, cache: 'no-store' });
  } catch {
    throw new Error('네트워크에 연결할 수 없어 포켓몬 데이터를 불러오지 못했습니다.');
  }

  if (res.status === 304 && cached?.data?.length) {
    return { status: 'not-modified', record: cached };
  }
  if (!res.ok) {
    throw new Error(`포켓몬 데이터를 불러오지 못했습니다 (HTTP ${res.status}).`);
  }

  const buffer = await res.arrayBuffer();
  let text = '';
  let parsedFrom = resolveDataUrl(GZ_NAME);
  // gzip 매직 바이트(1f 8b)가 아니면 이미 JSON 평문일 수 있다.
  const view = new Uint8Array(buffer.slice(0, 2));
  if (view.length === 2 && view[0] === 0x1f && view[1] === 0x8b) {
    text = await decodePayload(buffer);
  } else {
    text = new TextDecoder().decode(buffer);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('포켓몬 데이터 형식이 올바르지 않습니다.');
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('포켓몬 데이터가 비어 있습니다.');
  }

  const etag = res.headers.get('etag') || '';
  const lastModified = res.headers.get('last-modified') || '';
  const version = etag || lastModified || simpleSignature(text, buffer.byteLength, data.length);
  const record = {
    key: 'pokemons',
    etag,
    lastModified,
    version,
    sourceUrl: parsedFrom,
    count: data.length,
    savedAt: Date.now(),
    data,
  };
  await putDataCache(record);
  return { status: 'ok', record };
}

/**
 * 캐시 우선 로딩 후 백그라운드 재검증.
 * onUpdate({ data, source, version, count, error })
 * source: 'loading' | 'network' | 'cache' | 'cached-offline'
 */
export async function loadPokemonData(onUpdate) {
  const cached = await getDataCache();
  if (cached?.data?.length) {
    onUpdate({
      status: 'ok',
      data: cached.data,
      source: 'cache',
      version: cached.version,
      count: cached.count || cached.data.length,
    });
    try {
      const result = await fetchPokemonData(cached);
      if (result.status === 'not-modified') {
        onUpdate({
          status: 'ok',
          data: cached.data,
          source: 'cache',
          version: cached.version,
          count: cached.data.length,
          revalidated: true,
        });
      } else {
        onUpdate({
          status: 'ok',
          data: result.record.data,
          source: 'network',
          version: result.record.version,
          count: result.record.data.length,
        });
      }
    } catch (err) {
      onUpdate({
        status: 'ok',
        data: cached.data,
        source: 'cached-offline',
        version: cached.version,
        count: cached.data.length,
        warning: err.message,
      });
    }
    return;
  }

  try {
    const result = await fetchPokemonData(null);
    onUpdate({
      status: 'ok',
      data: result.record.data,
      source: 'network',
      version: result.record.version,
      count: result.record.data.length,
    });
  } catch (err) {
    onUpdate({ status: 'error', error: err.message || '데이터를 불러오지 못했습니다.' });
  }
}
