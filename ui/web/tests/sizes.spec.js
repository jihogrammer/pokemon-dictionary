import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BASE_URL,
  mockPokemonData,
  createGistStore,
  mockGistApi,
  evalLocalState,
} from './helpers.js';

const TOKEN = 'ghp_size_token_2468';
const SIZES = ['xs', 's', 'm', 'l', 'xl', 'alpha'];

// 가상화(무한 스크롤) 구간을 확인하려면 60마리를 넘겨야 한다.
const MANY_TOTAL = 300;
const TYPE_CYCLE = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison'];

function makeManyDataset(count = MANY_TOTAL) {
  return Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    const slug = `mon${id}`;
    return {
      id,
      name: slug,
      base_experience: 64,
      height: 10,
      weight: 100,
      types: [{ slot: 1, type: { name: TYPE_CYCLE[i % TYPE_CYCLE.length], url: '' } }],
      abilities: [],
      stats: [{ base_stat: 50 + (i % 60), stat: { name: 'hp', url: '' } }],
      moves: [],
      sprites: {
        front_default: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`,
        other: {
          'official-artwork': {
            front_default: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`,
          },
        },
      },
      species: { name: slug, url: '' },
    };
  });
}

const MANY_DATA = makeManyDataset();

function cardSizes(page, id) {
  return page.locator(`[data-testid="card-sizes-${id}"] .sz-mark`);
}

async function cardHeights(page) {
  return page.evaluate(() =>
    [...new Set([...document.querySelectorAll('[data-testid="pokemon-card"]')].map((card) => Math.round(card.getBoundingClientRect().height * 100)))],
  );
}

function stateSizes(state) {
  return state?.sizes || {};
}

test('⑭ 상세 모달 사이즈 마커: 미기록 → 잡음 → 이로치 → 해제, 카드는 DOM 재생성 없이 마커만 갱신', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await mockPokemonData(context, { data: MANY_DATA, etag: '"many-v1"' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${MANY_TOTAL.toLocaleString()}마리`);

  // 가상화 목록이라 화면 근처 카드만 DOM에 있다 — 25번 카드가 창에 들어올 때까지 내린다.
  for (let step = 0; step < 30; step += 1) {
    if ((await page.locator('[data-testid="pokemon-card"][data-id="25"]').count()) > 0) break;
    await page.evaluate(() => window.scrollBy(0, 600));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  }
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 카드마다 항상 XS·S·M·L·XL·α 6칸이 있고, 처음에는 모두 미기록이다.
  await expect(cardSizes(page, 25)).toHaveCount(6);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark.on')).toHaveCount(0);
  const initialHeights = await cardHeights(page);
  expect(initialHeights).toHaveLength(1);

  // 카드 DOM 은 그대로 둔 채(가상화) 사이즈만 바뀌는지 확인하려고 노드를 기억해 둔다.
  await page.evaluate(() => {
    window.__pdCard25 = document.querySelector('[data-testid="pokemon-card"][data-id="25"]');
  });

  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  const modal = page.getByTestId('detail-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('detail-size-section')).toBeVisible();
  await expect(page.getByTestId('size-count')).toHaveText('0/6');
  for (const key of SIZES) await expect(page.getByTestId(`size-${key}`)).toHaveAttribute('aria-pressed', 'false');

  // 1탭 = 잡음
  await page.getByTestId('size-m').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { m: 1 } });
  await expect(page.getByTestId('size-m')).toHaveClass(/\bon\b/);
  await expect(page.getByTestId('size-m')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('size-m')).toContainText('잡음');
  await expect(page.getByTestId('size-count')).toHaveText('1/6');

  // 2탭 = 이로치
  await page.getByTestId('size-m').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { m: 2 } });
  await expect(page.getByTestId('size-m')).toHaveClass(/\bsh\b/);
  await expect(page.getByTestId('size-m')).toContainText('이로치');

  // 3탭 = 해제 → 기록이 하나도 없으면 상태에서 종 자체가 빠진다(Gist 파일을 가볍게 유지)
  await page.getByTestId('size-m').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({});
  await expect(page.getByTestId('size-m')).not.toHaveClass(/\bon\b/);
  await expect(page.getByTestId('size-count')).toHaveText('0/6');

  // XL·α 를 따로 기록하고, 모달 뒤의 카드 마커도 함께 갱신됐는지 본다.
  await page.getByTestId('size-xl').click();
  await page.getByTestId('size-alpha').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { xl: 1, alpha: 1 } });
  await expect(page.getByTestId('size-count')).toHaveText('2/6');
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="xl"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="alpha"]')).toHaveClass(/\bon\b/);

  // 무한 스크롤 카드는 다시 만들지 않고 마커 클래스만 제자리에서 바뀐다.
  const cardKept = await page.evaluate(
    () => window.__pdCard25 === document.querySelector('[data-testid="pokemon-card"][data-id="25"]') && window.__pdCard25.isConnected,
  );
  expect(cardKept).toBe(true);

  await page.getByTestId('detail-close').click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="xl"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="m"]')).not.toHaveClass(/\bon\b/);

  // 사이즈 마커가 붙어도 모든 카드 높이는 하나로 유지된다(가상화 행 높이).
  const afterHeights = await cardHeights(page);
  expect(afterHeights).toHaveLength(1);
  expect(afterHeights[0]).toBe(initialHeights[0]);

  // 이로치 마커는 금색 ★ 로 표시된다.
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await page.getByTestId('size-s').click();
  await page.getByTestId('size-s').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { xl: 1, alpha: 1, s: 2 } });
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="s"]')).toHaveClass(/\bsh\b/);
  // 이로치 ★ 는 칩 위로 솟아오르므로 마커 줄이 그것을 자르지 않아야 한다.
  expect(
    await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="card-sizes-25"]')).overflow),
  ).toBe('visible');
  await page.getByTestId('detail-close').click();

  expect(errors).toEqual([]);
  await context.close();
});

test('⑮ 사이즈 기록이 많아도 무한 스크롤 창·카드 높이·스크롤 위치가 흔들리지 않는다', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await mockPokemonData(context, { data: MANY_DATA, etag: '"many-v1"' });
  // 3마리 중 1마리꼴로 사이즈를 미리 기록해 둔 상태로 시작한다.
  const seeded = {};
  for (let id = 1; id <= MANY_TOTAL; id += 3) {
    seeded[id] = id % 2 ? { m: 1 } : { xl: 2, alpha: 1 };
  }
  await context.addInitScript((sizes) => {
    localStorage.setItem(
      'pd:state:v1',
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), owned: [], favorites: [], caught: [], sizes }),
    );
  }, seeded);

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${MANY_TOTAL.toLocaleString()}마리`);

  const scrollBy = async (dy) => {
    await page.evaluate((delta) => window.scrollBy(0, delta), dy);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  };

  await scrollBy(2400);
  const before = await page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    gridHeight: Math.round(document.querySelector('#grid').getBoundingClientRect().height),
  }));
  const heights = await cardHeights(page);
  expect(heights).toHaveLength(1);

  // 화면 안에 완전히 들어와 있는 카드를 열어 크기를 기록하고 닫아도 스크롤이 튀지 않는다.
  // (클릭 시 자동 스크롤이 끼어들지 않도록 뷰포트 안의 카드를 고른다)
  const id = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-testid="pokemon-card"]')];
    const inView = cards.find((card) => {
      const rect = card.getBoundingClientRect();
      return rect.top >= 120 && rect.bottom <= window.innerHeight - 20;
    });
    return (inView || cards[Math.floor(cards.length / 2)]).dataset.id;
  });
  await page.locator(`[data-testid="pokemon-card"][data-id="${id}"] .card-hit`).click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await page.getByTestId('size-l').click();
  await expect(page.locator(`[data-testid="card-sizes-${id}"] .sz-mark[data-size="l"]`)).toHaveClass(/\bon\b/);
  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('detail-modal')).toHaveCount(0);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

  const after = await page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    gridHeight: Math.round(document.querySelector('#grid').getBoundingClientRect().height),
  }));
  expect(Math.abs(after.scrollY - before.scrollY)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.gridHeight - before.gridHeight)).toBeLessThanOrEqual(1);
  expect(await cardHeights(page)).toHaveLength(1);
  await expect(page.locator(`[data-testid="card-sizes-${id}"] .sz-mark[data-size="l"]`)).toHaveClass(/\bon\b/);

  // 끝까지 내려도 마지막 카드까지 나오고 카드 높이는 하나다.
  let maxCards = 0;
  for (let step = 0; step < 400; step += 1) {
    const y = await page.evaluate(() => window.scrollY);
    await scrollBy(1200);
    const snap = await page.evaluate(() => ({
      cards: document.querySelectorAll('[data-testid="pokemon-card"]').length,
      heights: [...new Set([...document.querySelectorAll('[data-testid="pokemon-card"]')].map((c) => Math.round(c.getBoundingClientRect().height * 100)))],
      lastId: document.querySelector('[data-testid="pokemon-card"]:last-of-type')?.dataset.id || null,
    }));
    maxCards = Math.max(maxCards, snap.cards);
    expect(snap.heights.length).toBeLessThanOrEqual(1);
    if ((await page.evaluate(() => window.scrollY)) === y) break;
  }
  expect(maxCards).toBeLessThanOrEqual(30);
  await expect(page.locator(`[data-testid="pokemon-card"][data-id="${MANY_TOTAL}"]`)).toBeVisible();

  expect(errors).toEqual([]);
  await context.close();
});

test('⑯ 사이즈 필터(기록 있음·크기별)와 요약 표시가 도감 목록에서 동작한다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());
  await page.addInitScript(() => {
    localStorage.setItem(
      'pd:state:v1',
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [],
        favorites: [],
        caught: [],
        sizes: { 25: { m: 1 }, 6: { xl: 2, alpha: 2 } },
      }),
    );
  });
  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');
  await expect(page.getByTestId('collection-summary')).toContainText('사이즈 2');
  await expect(page.locator('[data-testid="card-sizes-6"] .sz-mark[data-size="xl"]')).toHaveClass(/\bsh\b/);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="m"]')).toHaveClass(/\bon\b/);

  // 기록 있음 → 사이즈가 하나라도 있는 2마리
  await page.getByTestId('size-filter').selectOption('any');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 2마리');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(2);

  // XL → 리자몽 한 마리
  await page.getByTestId('size-filter').selectOption('xl');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="6"]')).toBeVisible();

  // α 우두머리 → 같은 리자몽
  await page.getByTestId('size-filter').selectOption('alpha');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="6"]')).toBeVisible();

  // M → 피카츄 한 마리
  await page.getByTestId('size-filter').selectOption('m');
  await expect(page.locator('[data-testid="pokemon-card"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 전체로 되돌리면 다시 29마리
  await page.getByTestId('size-filter').selectOption('');
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(29);

  // 검색어로 좁힌 목록에도 사이즈 마커가 그대로 보인다.
  await page.getByTestId('search-input').fill('피카츄');
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="m"]')).toHaveClass(/\bon\b/);

  expect(errors).toEqual([]);
});

test('⑰ Gist 동기화: 사이즈 필드가 없는 예전 상태도 읽고, 바뀐 사이즈만 올리고, 병합은 큰 상태를 남긴다', async ({ browser }) => {
  const store = createGistStore(TOKEN);
  const now = Date.now();
  // 사이즈 마커가 없던 시절의 Gist 상태(하위 호환 확인용)
  const legacyState = {
    version: 1,
    updatedAt: new Date(now - 60_000).toISOString(),
    owned: [],
    favorites: [],
    caught: [25],
  };
  store.seedGist({ id: 'gist-sizes-01', state: legacyState, updatedAt: new Date(now - 60_000).toISOString() });

  // 기기 A: 예전 Gist를 읽고 사이즈를 기록
  const contextA = await browser.newContext();
  await mockPokemonData(contextA);
  await mockGistApi(contextA, store);
  await contextA.addInitScript((token) => localStorage.setItem('pd:githubToken', token), TOKEN);
  const pageA = await contextA.newPage();
  const errorsA = [];
  pageA.on('pageerror', (err) => errorsA.push(err.message));
  pageA.on('console', (msg) => {
    if (msg.type() === 'error') errorsA.push(msg.text());
  });
  await pageA.goto(BASE_URL);
  await expect(pageA.getByTestId('sync-status')).toHaveText('동기화됨', { timeout: 10_000 });
  await expect(pageA.getByTestId('result-count')).toContainText('전체 29마리');
  // 사이즈 필드가 없어도 오류 없이 모든 마커가 미기록으로 그려진다.
  await expect(pageA.locator('[data-testid="card-sizes-25"] .sz-mark')).toHaveCount(6);
  await expect(pageA.locator('[data-testid="card-sizes-25"] .sz-mark.on')).toHaveCount(0);
  expect(stateSizes(await evalLocalState(pageA))).toEqual({});

  await pageA.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await pageA.getByTestId('size-l').click();
  await pageA.getByTestId('size-l').click();
  await pageA.getByTestId('detail-close').click();
  await expect.poll(async () => stateSizes(store.getState('gist-sizes-01')), { timeout: 10_000 }).toEqual({ 25: { l: 2 } });
  // 기존 필드는 그대로 유지된다.
  expect(store.getState('gist-sizes-01').caught).toEqual([25]);
  const legacyAfter = await evalLocalState(pageA);
  expect(legacyAfter.caught).toEqual([25]);

  // 기기 B: 빈 기기에서 같은 PAT 로 원격 사이즈를 받아온다.
  const contextB = await browser.newContext();
  await mockPokemonData(contextB);
  await mockGistApi(contextB, store);
  await contextB.addInitScript((token) => localStorage.setItem('pd:githubToken', token), TOKEN);
  const pageB = await contextB.newPage();
  const errorsB = [];
  pageB.on('pageerror', (err) => errorsB.push(err.message));
  await pageB.goto(BASE_URL);
  await expect(pageB.getByTestId('sync-status')).toHaveText('동기화됨', { timeout: 10_000 });
  await expect(pageB.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="l"]')).toHaveClass(/\bsh\b/);
  expect(stateSizes(await evalLocalState(pageB))).toEqual({ 25: { l: 2 } });

  // 원격이 더 최신이고 서로 다른 크기를 기록했다 → 병합은 크기마다 더 큰 상태를 남긴다.
  store.setRemoteState(
    'gist-sizes-01',
    {
      version: 1,
      updatedAt: new Date(now + 120_000).toISOString(),
      owned: [],
      favorites: [],
      caught: [25],
      sizes: { 25: { m: 1 }, 133: { xs: 2 } },
    },
    new Date(now + 120_000).toISOString(),
  );
  await pageB.getByTestId('sync-now').click();
  await expect(pageB.getByTestId('conflict-modal')).toBeVisible();
  await pageB.getByTestId('conflict-merge').click();
  await expect(pageB.getByTestId('conflict-modal')).toHaveCount(0);
  await expect(pageB.getByTestId('sync-status')).toHaveText('동기화됨', { timeout: 10_000 });
  const merged = stateSizes(await evalLocalState(pageB));
  expect(merged).toEqual({ 25: { m: 1, l: 2 }, 133: { xs: 2 } });
  expect(stateSizes(store.getState('gist-sizes-01'))).toEqual({ 25: { m: 1, l: 2 }, 133: { xs: 2 } });
  await expect(pageB.locator('[data-testid="card-sizes-133"] .sz-mark[data-size="xs"]')).toHaveClass(/\bsh\b/);

  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
  await contextA.close();
  await contextB.close();
});

test('⑱ JSON 백업: 사이즈 마커를 내보내고, 사이즈가 없는 예전 백업도 오류 없이 가져온다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());
  await page.addInitScript(() => {
    localStorage.setItem(
      'pd:state:v1',
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [],
        favorites: [133],
        caught: [25],
        sizes: { 25: { s: 1, xl: 2 } },
      }),
    );
  });
  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');

  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
  const backupPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  expect(backup.state.sizes).toEqual({ 25: { s: 1, xl: 2 } });

  // 사이즈 필드가 없던 예전 백업
  const legacyPath = path.join(os.tmpdir(), `pd-sizes-legacy-${Date.now()}.json`);
  fs.writeFileSync(
    legacyPath,
    JSON.stringify({
      app: 'pokemon-dictionary',
      kind: 'backup',
      version: 1,
      state: {
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [],
        favorites: [],
        caught: [6],
      },
    }),
  );
  await page.getByTestId('import-json-input').setInputFiles(legacyPath);
  await expect.poll(async () => (await evalLocalState(page)).caught).toEqual([6]);
  expect(stateSizes(await evalLocalState(page))).toEqual({});
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark.on')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('JSON 백업을 가져왔습니다');

  // 사이즈가 담긴 백업 → 마커까지 복원
  const sizedPath = path.join(os.tmpdir(), `pd-sizes-backup-${Date.now()}.json`);
  fs.writeFileSync(
    sizedPath,
    JSON.stringify({
      app: 'pokemon-dictionary',
      kind: 'backup',
      version: 1,
      state: {
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [],
        favorites: [133],
        caught: [25, 133],
        sizes: { 25: { s: 1, xl: 2 }, 133: { alpha: 1 } },
      },
    }),
  );
  await page.getByTestId('import-json-input').setInputFiles(sizedPath);
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { s: 1, xl: 2 }, 133: { alpha: 1 } });
  await page.getByTestId('settings-close').click();
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="s"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="xl"]')).toHaveClass(/\bsh\b/);
  await expect(page.locator('[data-testid="card-sizes-133"] .sz-mark[data-size="alpha"]')).toHaveClass(/\bon\b/);

  expect(errors).toEqual([]);
});

test('⑲ 예전 상태(사이즈 없음)·잘못된 사이즈 값은 정규화해서 조용히 받아들인다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());
  await page.addInitScript(() => {
    localStorage.setItem(
      'pd:state:v1',
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [],
        favorites: [],
        caught: [],
        // 3 = 범위 밖, 'shiny' = 숫자가 아님, 0 = 기록 없음, 'abc' = 잘못된 종 번호, 6: 1 = 객체가 아님
        sizes: { 25: { m: 3, l: 'shiny', s: 0 }, 6: 1, abc: { m: 1 }, 0: { xs: 1 } },
      }),
    );
  });
  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');
  // 3 → 2(이로치), 'shiny'·0·객체가 아닌 값·잘못된 종 번호는 버린다.
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark[data-size="m"]')).toHaveClass(/\bsh\b/);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark.on')).toHaveCount(0);
  await expect(page.locator('[data-testid="card-sizes-25"] .sz-mark.sh')).toHaveCount(1);
  await expect(page.locator('[data-testid="card-sizes-6"] .sz-mark.on')).toHaveCount(0);
  await expect(page.getByTestId('collection-summary')).toContainText('사이즈 1');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(29);

  // 다른 상태 변경으로 저장이 일어나도 정규화된 형태로만 남는다.
  await page.locator('[data-testid="pokemon-card"][data-id="133"] [data-testid="fav-133"]').click();
  await expect.poll(async () => stateSizes(await evalLocalState(page))).toEqual({ 25: { m: 2 } });

  expect(errors).toEqual([]);
});
