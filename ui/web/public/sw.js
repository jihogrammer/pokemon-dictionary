/* 포켓몬 도감 서비스 워커
 * - 앱 셸(HTML·CSS·JS·아이콘)을 캐시해 오프라인에서도 열린다.
 * - GitHub API(api.github.com)는 절대 캐시하지 않는다. 보유 데이터는 항상 최신이어야 한다.
 * - GitHub Pages 하위 경로(/pokemon-dictionary/)와 루트 배포 모두에서 동작하도록 상대 경로를 쓴다.
 */
const CACHE_NAME = 'pokemon-dictionary-shell-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(CORE_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

function isCacheExcluded(url) {
  // 동기화·데이터 API 는 캐시 금지
  return (
    url.hostname === 'api.github.com' ||
    url.hostname === 'gist.githubusercontent.com' ||
    url.pathname.includes('/data/pokemons')
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: false });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type !== 'opaque') {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (err) {
    const cached = (await cache.match(request)) || (fallbackUrl ? await cache.match(fallbackUrl) : null);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isCacheExcluded(url)) return; // 브라우저 기본(네트워크) 동작에 맡긴다.

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './index.html'));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // 공식 일러스트(raw.githubusercontent.com) 등 외부 이미지는 한 번 받으면 재사용한다.
  if (request.destination === 'image') {
    event.respondWith(cacheFirst(request));
  }
});
