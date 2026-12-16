import { test, expect } from '@playwright/test';
import { mockPokemonData } from './helpers.js';

function pngSize(buffer) {
  // PNG: 8바이트 시그니처 뒤 IHDR 길이(4)+타입(4)+width(4)+height(4)
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('⑨ PWA: manifest·아이콘·서비스 워커가 배포 경로에서 200으로 응답한다', async ({ page, request }) => {
  await mockPokemonData(page.context());
  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');

  // manifest
  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifest = await manifestRes.json();
  expect(manifest.name).toContain('포켓몬 도감');
  expect(manifest.start_url).toBe('./');
  expect(manifest.scope).toBe('./');
  expect(manifest.display).toBe('standalone');
  expect(manifest.theme_color).toBe('#d9372b');
  const sizes = manifest.icons.map((icon) => icon.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(manifest.icons.some((icon) => (icon.purpose || '').includes('maskable'))).toBe(true);

  // 아이콘 실제 크기
  const icon192 = await request.get('/icons/icon-192.png');
  expect(icon192.status()).toBe(200);
  expect(icon192.headers()['content-type']).toContain('image/png');
  expect(pngSize(await icon192.body())).toEqual({ width: 192, height: 192 });

  const icon512 = await request.get('/icons/icon-512.png');
  expect(icon512.status()).toBe(200);
  expect(pngSize(await icon512.body())).toEqual({ width: 512, height: 512 });

  const appleIcon = await request.get('/icons/apple-touch-icon.png');
  expect(appleIcon.status()).toBe(200);
  expect(pngSize(await appleIcon.body())).toEqual({ width: 180, height: 180 });

  // 서비스 워커: 200 + GitHub API 캐시 제외 + 하위 경로 안전
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  const swText = await sw.text();
  expect(swText).toContain("const CACHE_NAME");
  expect(swText).toContain('api.github.com');
  expect(swText).toContain("url.pathname.includes('/data/pokemons')");
  expect(swText).toContain("request.mode === 'navigate'");

  // HTML 메타
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#d9372b');
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'black-translucent');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', '포켓몬 도감');
});

test('⑩ HOME 폼 정책: 메가·거다이맥스·토템·코스프레는 빠지고 영구 폼은 남는다', async ({ page }) => {
  // 실제 데이터 대신 정책 경계를 정확히 찌르는 최소 데이터를 만든다.
  const base = (id, name, type = 'normal') => ({
    id,
    name,
    types: [{ slot: 1, type: { name: type, url: `https://pokeapi.co/api/v2/type/1/` } }],
    abilities: [],
    moves: [],
    stats: [],
    sprites: {},
    species: { name: name.split('-')[0], url: '' },
  });
  const dataset = [
    base(6, 'charizard', 'fire'),
    base(25, 'pikachu', 'electric'),
    base(26, 'raichu', 'electric'),
    base(133, 'eevee'),
    base(386, 'deoxys', 'psychic'),
    base(778, 'mimikyu', 'ghost'),
    base(10196, 'charizard-gmax', 'fire'),
    base(10034, 'charizard-mega-x', 'fire'),
    base(10085, 'pikachu-cosplay', 'electric'),
    base(10158, 'pikachu-starter', 'electric'),
    base(10159, 'eevee-starter'),
    base(10153, 'araquanid-totem', 'bug'),
    base(10190, 'eternatus-eternamax', 'poison'),
    base(10094, 'pikachu-original-cap', 'electric'),
    base(10001, 'deoxys-attack', 'psychic'),
    base(10143, 'mimikyu-busted', 'ghost'),
    base(10091, 'rattata-alola', 'dark'),
    base(10136, 'minior-red', 'rock'),
    base(10130, 'minior-red-meteor', 'rock'),
  ];
  await page.context().route('**/data/pokemons.json.gz', async (route) => {
    // gzip 없이 평문 JSON 으로 내려도 앱이 읽는다.
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"policy-v1"' },
      body: JSON.stringify(dataset),
    });
  });
  await page.goto('/');
  // 19개 중 9개(메가·G-Max·코스프레·파트너·토템·무한맥스·배틀폼·메테노 코어)를 빼고
  // 모자 피카츄 1개를 피카츄로 합치면 9마리다.
  await expect(page.getByTestId('result-count')).toContainText('전체 9마리');
  await expect(page.getByTestId('data-source')).toContainText('HOME 폼 9개 제외');

  for (const id of [6, 25, 26, 133, 386, 778, 10001, 10091, 10130]) {
    await expect(page.locator(`[data-testid="pokemon-card"][data-id="${id}"]`)).toBeVisible();
  }
  for (const id of [10196, 10034, 10085, 10158, 10159, 10153, 10190, 10143, 10136, 10094]) {
    await expect(page.locator(`[data-testid="pokemon-card"][data-id="${id}"]`)).toHaveCount(0);
  }

  // 모자 피카츄는 피카츄의 폼 선택지로 들어간다
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await expect(page.getByTestId('detail-form-original-cap')).toBeVisible();
  await page.getByTestId('detail-close').click();

  // 거다이맥스는 종(charizard)의 플래그로 남는다
  await page.locator('[data-testid="pokemon-card"][data-id="6"] .card-hit').click();
  await expect(page.getByTestId('detail-gmax')).toHaveText('가능');
});
