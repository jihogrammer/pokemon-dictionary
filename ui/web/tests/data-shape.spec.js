import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { mockPokemonData, readIdbCache } from './helpers.js';

// batch 가 실제로 내보내는 형태(기술 습득 정보를 learn 한 줄로 접은 데이터).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SLIM_DATA = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'fixtures/pokemons.slim.sample.json'), 'utf8'),
);

// 픽스처 48개에 폼 정책을 적용하면 29마리가 남는다(app.spec.js 와 같은 기준).
const DEX_TOTAL = 29;

test('④ 배포용 데이터 형태(learn 한 줄)로 검색·상세·필터가 동작한다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const stats = await mockPokemonData(page.context(), { data: SLIM_DATA, etag: '"slim-v1"' });

  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);
  expect(stats.requests).toHaveLength(1);

  // 상세: 기술 목록과 습득 정보(Lv + 방법)가 그대로 보인다
  await page.getByTestId('search-input').fill('라이츄');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await page.getByTestId('pokemon-card').first().click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  const moves = page.getByTestId('moves-list');
  await expect(moves).toContainText('번개펀치');
  // 라이츄의 번개펀치는 레벨 1 습득 + 기술머신/가르침이 함께 붙는다
  const punchRow = moves.locator('.move-row[data-move="thunder-punch"]');
  await expect(punchRow.locator('.move-meta')).toContainText('Lv.1');
  await expect(punchRow.locator('.move-meta')).toContainText('기술머신');

  await page.getByTestId('detail-close').click();
  await page.getByTestId('search-input').fill('');

  // 타입 필터
  await page.getByTestId('type-electric').click();
  await expect(page.getByTestId('type-filter-active')).toHaveText('전기');
  await expect(page.getByTestId('pokemon-card').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('⑤ 예전 거대 데이터 캐시(형태 버전 없음)는 쓰지 않고 버리고 다시 받는다', async ({ page }) => {
  await mockPokemonData(page.context(), { data: SLIM_DATA, etag: '"slim-v1"' });
  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');

  // 예전 배포(약 250MB 상세 데이터)가 기기에 남아 있는 상황을 흉내 낸다.
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('pokemon-dictionary-data', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('cache', 'readwrite');
        tx.objectStore('cache').put({
          key: 'pokemons',
          etag: '"legacy-v0"',
          version: 'legacy',
          count: 1,
          data: [{ id: 1, name: 'bulbasaur', moves: [], types: [], abilities: [], stats: [], sprites: {} }],
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });

  await page.reload();
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  const cached = await readIdbCache(page);
  expect(cached?.version).toBe('"slim-v1"');
});

test('⑥ 해제 크기가 한도를 넘는 데이터는 탭을 죽이지 않고 오류로 알린다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // 48MB 한도를 넘는, 압축은 잘 되는 쓰레기 데이터 (iOS Safari 메모리 보호 경로)
  const huge = gzipSync(Buffer.alloc(60 * 1024 * 1024, 0x61));
  await page.context().route('**/data/pokemons.json.gz', (route) =>
    route.fulfill({ status: 200, headers: { 'content-type': 'application/gzip' }, body: huge }),
  );

  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'error');
  await expect(page.getByTestId('grid-empty')).toContainText('도감 데이터가 예상보다 커서');
  await expect(page.getByTestId('retry-data')).toBeVisible();
  expect(errors).toEqual([]);
});
