import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BASE_URL = 'http://127.0.0.1:4173/';

export const SAMPLE_DATA = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'fixtures/pokemons.sample.json'), 'utf8'),
);
export const SAMPLE_GZ = gzipSync(Buffer.from(JSON.stringify(SAMPLE_DATA), 'utf8'));

const TINY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
  '<circle cx="32" cy="32" r="28" fill="#f4f6fb" stroke="#d9372b" stroke-width="4"/>' +
  '<path d="M4 32h56" stroke="#222" stroke-width="4"/><circle cx="32" cy="32" r="9" fill="#fff" stroke="#222" stroke-width="4"/></svg>';

/**
 * pokemons.json.gz 요청을 샘플 데이터로 가로챈다.
 * ETag 가 같은 If-None-Match 요청에는 304 를 돌려준다.
 */
export async function mockPokemonData(context, { etag = '"sample-v1"', data = SAMPLE_DATA, gz = null } = {}) {
  const stats = {
    requests: [],
    notModified: 0,
    body: gz || (data === SAMPLE_DATA ? SAMPLE_GZ : gzipSync(Buffer.from(JSON.stringify(data), 'utf8'))),
  };
  await context.route('**/data/pokemons.json.gz', async (route) => {
    const req = route.request();
    const headers = req.headers();
    stats.requests.push({ ifNoneMatch: headers['if-none-match'] || null });
    if (etag && headers['if-none-match'] === etag) {
      stats.notModified += 1;
      await route.fulfill({ status: 304, headers: { ETag: etag } });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        'content-type': 'application/gzip',
        'content-length': String(stats.body.length),
        etag: etag || '',
        'last-modified': 'Wed, 16 Dec 2026 00:00:00 GMT',
        'cache-control': 'no-cache',
      },
      body: stats.body,
    });
  });
  // 공식 일러스트 외부 요청은 가짜 SVG 로 응답해 테스트를 빠르고 결정적으로 만든다.
  await context.route('https://raw.githubusercontent.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: TINY_SVG }),
  );
  return stats;
}

export const STATE_FILE = 'pokemon-dictionary-state.json';
export const GIST_DESCRIPTION = 'pokemon-dictionary-sync';

export function createGistStore(token = 'ghp_test_token_1234') {
  const store = {
    token,
    gists: new Map(),
    requests: [],
    latencyMs: 0,
    failStatus: 0,
    nextId: 1,
    seedGist({ id, description = GIST_DESCRIPTION, state, isPublic = false, updatedAt = new Date().toISOString() }) {
      const gist = {
        id,
        description,
        public: isPublic,
        files: { [STATE_FILE]: typeof state === 'string' ? state : JSON.stringify(state, null, 2) },
        created_at: updatedAt,
        updated_at: updatedAt,
      };
      store.gists.set(id, gist);
      return gist;
    },
    setRemoteState(id, state, updatedAt) {
      const gist = store.gists.get(id);
      if (!gist) throw new Error(`no gist ${id}`);
      gist.files[STATE_FILE] = JSON.stringify(state, null, 2);
      gist.updated_at = updatedAt || new Date().toISOString();
      return gist;
    },
    getState(id) {
      const gist = store.gists.get(id);
      if (!gist) throw new Error(`no gist ${id}`);
      return JSON.parse(gist.files[STATE_FILE]);
    },
    lastGist() {
      const list = [...store.gists.values()];
      return list[list.length - 1];
    },
    requestsOf(method) {
      return store.requests.filter((r) => r.method === method);
    },
  };
  return store;
}

function apiGist(gist) {
  const files = {};
  for (const [name, content] of Object.entries(gist.files)) {
    files[name] = {
      filename: name,
      type: 'application/json',
      language: 'JSON',
      raw_url: `https://gist.githubusercontent.com/mock/${gist.id}/raw/${encodeURIComponent(name)}`,
      size: Buffer.byteLength(content),
      truncated: false,
      content,
    };
  }
  return {
    id: gist.id,
    description: gist.description,
    public: gist.public,
    html_url: `https://gist.github.com/${gist.id}`,
    created_at: gist.created_at,
    updated_at: gist.updated_at,
    files,
  };
}

/**
 * https://api.github.com/** 를 메모리 가짜 Gist 서버로 가로챈다.
 * 같은 store 를 여러 browser context 에 붙이면 기기 간 동기화를 시뮬레이션할 수 있다.
 */
export async function mockGistApi(context, store) {
  const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers':
      'Authorization, Content-Type, Accept, X-GitHub-Api-Version, If-None-Match, Cache-Control',
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'access-control-max-age': '0',
  };
  const json = (status, body) => ({
    status,
    headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });

  await context.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    if (store.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, store.latencyMs));
    }
    const url = new URL(req.url());
    const auth = req.headers()['authorization'] || '';
    if (auth !== `Bearer ${store.token}`) {
      store.requests.push({ method, path: url.pathname + url.search, unauthorized: true });
      await route.fulfill(json(401, { message: 'Bad credentials' }));
      return;
    }
    if (store.failStatus) {
      await route.fulfill(json(store.failStatus, { message: 'Mock failure' }));
      return;
    }
    let body = null;
    if (req.postData()) {
      try {
        body = req.postDataJSON();
      } catch {
        body = req.postData();
      }
    }
    store.requests.push({ method, path: url.pathname + url.search, body });

    if (url.pathname === '/gists' && method === 'GET') {
      const list = [...store.gists.values()].sort(
        (a, b) => Date.parse(b.updated_at || 0) - Date.parse(a.updated_at || 0),
      );
      await route.fulfill(json(200, list.map(apiGist)));
      return;
    }

    if (url.pathname === '/gists' && method === 'POST') {
      const id = `gist-${String(store.nextId++).padStart(4, '0')}`;
      const files = {};
      for (const [name, file] of Object.entries(body?.files || {})) {
        files[name] = typeof file === 'string' ? file : file.content;
      }
      const now = new Date().toISOString();
      const gist = {
        id,
        description: body?.description || '',
        public: Boolean(body?.public),
        files,
        created_at: now,
        updated_at: now,
      };
      store.gists.set(id, gist);
      await route.fulfill(json(201, apiGist(gist)));
      return;
    }

    const match = url.pathname.match(/^\/gists\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const gist = store.gists.get(id);
      if (!gist) {
        await route.fulfill(json(404, { message: 'Not Found' }));
        return;
      }
      if (method === 'GET') {
        await route.fulfill(json(200, apiGist(gist)));
        return;
      }
      if (method === 'PATCH') {
        if (body && typeof body.description === 'string') gist.description = body.description;
        if (body && body.files) {
          for (const [name, file] of Object.entries(body.files)) {
            if (file && typeof file === 'object' && 'content' in file) {
              gist.files[name] = file.content;
            } else if (typeof file === 'string') {
              gist.files[name] = file;
            }
          }
        }
        gist.updated_at = new Date().toISOString();
        await route.fulfill(json(200, apiGist(gist)));
        return;
      }
    }

    await route.fulfill(json(404, { message: 'Not Found' }));
  });
  return store;
}

export function samplePokemon(id) {
  return SAMPLE_DATA.find((p) => p.id === id);
}

export function evalLocalState(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('pd:state:v1');
    return raw ? JSON.parse(raw) : null;
  });
}

export async function readIdbCache(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('pokemon-dictionary-data', 1);
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('cache')) {
            resolve(null);
            return;
          }
          const tx = db.transaction('cache', 'readonly');
          const get = tx.objectStore('cache').get('pokemons');
          get.onsuccess = () => {
            const rec = get.result;
            db.close();
            if (!rec) resolve(null);
            else resolve({ etag: rec.etag, version: rec.version, count: rec.count, hasData: Array.isArray(rec.data) });
          };
          get.onerror = () => resolve(null);
        };
      }),
  );
}
