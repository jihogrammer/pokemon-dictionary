import { test, expect } from '@playwright/test';
import { BASE_URL, mockPokemonData } from './helpers.js';

const LARGE_TOTAL = 1147;
const TYPE_CYCLE = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison',
  'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
];

// 실제 배포 데이터처럼 1,147마리 규모의 최소 데이터를 만든다.
// (폼 정책에서 빠지는 slug 가 없도록 'mon<번호>' 규칙을 쓴다)
function makeLargeDataset(count = LARGE_TOTAL) {
  return Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    const slug = `mon${id}`;
    const types = [{ slot: 1, type: { name: TYPE_CYCLE[i % TYPE_CYCLE.length], url: '' } }];
    if (i % 3 === 0) types.push({ slot: 2, type: { name: TYPE_CYCLE[(i + 5) % TYPE_CYCLE.length], url: '' } });
    return {
      id,
      name: slug,
      base_experience: 64,
      height: 10,
      weight: 100,
      types,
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

const LARGE_DATA = makeLargeDataset();

async function gridSnapshot(page) {
  return page.evaluate(() => {
    const grid = document.querySelector('#grid');
    const cards = [...document.querySelectorAll('[data-testid="pokemon-card"]')];
    const heights = [...new Set(cards.map((card) => Math.round(card.getBoundingClientRect().height * 100)))];
    return {
      scrollY: Math.round(window.scrollY),
      scrollHeight: document.documentElement.scrollHeight,
      gridHeight: Math.round(grid.getBoundingClientRect().height),
      cards: cards.length,
      imgs: grid.querySelectorAll('img').length,
      domNodes: document.getElementsByTagName('*').length,
      heights,
      firstId: cards[0]?.dataset.id || null,
      lastId: cards[cards.length - 1]?.dataset.id || null,
      heapMb: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
    };
  });
}

async function scrollBy(page, dy) {
  await page.evaluate((delta) => window.scrollBy(0, delta), dy);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

async function newMobileContext(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await mockPokemonData(context, { data: LARGE_DATA, etag: '"large-v1"' });
  return context;
}

test('⑪ 390px 아이폰: 더 보기 버튼 없이 무한 스크롤 — 끝까지 내려도 DOM·이미지는 상한 안에서 재사용된다', async ({ browser }) => {
  const context = await newMobileContext(browser);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${LARGE_TOTAL.toLocaleString()}마리`);
  await expect(page.getByTestId('load-more')).toHaveCount(0);
  await expect(page.locator('button', { hasText: '더 보기' })).toHaveCount(0);
  await expect(page.getByTestId('pokemon-card')).not.toHaveCount(0);
  // 카드 이미지는 공식 일러스트를 그대로 쓴다(문서에 붙기 전 complete/naturalWidth 검사로 스프라이트 폴백이 되지 않는다).
  await expect(page.locator('[data-testid="pokemon-card"][data-id="1"] img')).toHaveAttribute(
    'src',
    /official-artwork\/1\.png$/,
  );

  const initial = await gridSnapshot(page);
  // 처음부터 전부 그리지 않는다(작은 화면 + 큰 목록 = 창 주변만).
  expect(initial.cards).toBeLessThanOrEqual(30);
  expect(initial.domNodes).toBeLessThan(500);
  expect(initial.heights).toHaveLength(1);
  expect(initial.firstId).toBe('1');

  // 끝까지 스크롤하며 매 구간 DOM 노드·카드·이미지·행 높이를 검사한다.
  let maxCards = 0;
  let maxImgs = 0;
  let maxDom = 0;
  let maxHeap = initial.heapMb || 0;
  let heightChanged = false;
  let gridHeightChanged = false;
  for (let step = 0; step < 260; step += 1) {
    const before = await page.evaluate(() => window.scrollY);
    await scrollBy(page, 800);
    const snap = await gridSnapshot(page);
    maxCards = Math.max(maxCards, snap.cards);
    maxImgs = Math.max(maxImgs, snap.imgs);
    maxDom = Math.max(maxDom, snap.domNodes);
    if (snap.heapMb) maxHeap = Math.max(maxHeap, snap.heapMb);
    if (snap.heights.length !== 1) heightChanged = true;
    if (Math.abs(snap.gridHeight - initial.gridHeight) > 1) gridHeightChanged = true;
    const after = snap.scrollY;
    if (after === before) break;
  }
  // 스크롤 중 한 번도 전체 목록(1,147마리)이 DOM에 쌓이지 않는다.
  expect(maxCards).toBeLessThanOrEqual(30);
  expect(maxImgs).toBeLessThanOrEqual(30);
  expect(maxDom).toBeLessThan(600);
  expect(heightChanged).toBe(false);
  expect(gridHeightChanged).toBe(false);
  if (initial.heapMb) {
    // 1,147마리를 끝까지 내려도 JS 힙이 누적되지 않는다.
    expect(maxHeap - initial.heapMb).toBeLessThan(30);
  }

  // 맨 아래: 마지막 포켓몬(#1147)이 지연 렌더로 나타난다.
  const bottom = await gridSnapshot(page);
  expect(bottom.lastId).toBe(String(LARGE_TOTAL));
  expect(bottom.cards).toBeLessThanOrEqual(30);
  expect(bottom.domNodes).toBeLessThan(600);
  await expect(page.locator(`[data-testid="pokemon-card"][data-id="${LARGE_TOTAL}"]`)).toBeVisible();

  // 상세 모달을 열고 닫아도 배경 스크롤 위치가 그대로다.
  const beforeModalY = bottom.scrollY;
  await page.locator(`[data-testid="pokemon-card"][data-id="${LARGE_TOTAL}"] .card-hit`).click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expect(page.getByTestId('detail-modal')).toHaveAttribute('data-id', String(LARGE_TOTAL));
  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('detail-modal')).toHaveCount(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  const afterModal = await gridSnapshot(page);
  expect(Math.abs(afterModal.scrollY - beforeModalY)).toBeLessThanOrEqual(1);
  await expect(page.locator(`[data-testid="pokemon-card"][data-id="${LARGE_TOTAL}"]`)).toBeVisible();

  // 다시 맨 위로 올라가면 앞쪽 카드가 다시 렌더된다.
  for (let step = 0; step < 260; step += 1) {
    await scrollBy(page, -1200);
    if ((await page.evaluate(() => window.scrollY)) === 0) break;
  }
  const top = await gridSnapshot(page);
  expect(top.scrollY).toBe(0);
  expect(top.firstId).toBe('1');
  expect(top.cards).toBeLessThanOrEqual(30);
  expect(top.domNodes).toBeLessThan(500);
  await expect(page.locator('[data-testid="pokemon-card"][data-id="1"] img')).toHaveAttribute(
    'src',
    /official-artwork\/1\.png$/,
  );

  expect(errors).toEqual([]);
  await context.close();
});

test('⑫ 무한 스크롤에서도 검색·초성·타입 필터·즐겨찾기·스크롤 복원이 그대로 동작한다', async ({ browser }) => {
  const context = await newMobileContext(browser);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${LARGE_TOTAL.toLocaleString()}마리`);

  // 중간으로 내려가 보이는 카드의 즐겨찾기를 켠다.
  await scrollBy(page, 30000);
  const favId = await page.locator('[data-testid="pokemon-card"] .card-hit').first().getAttribute('data-id');
  await page.locator(`[data-testid="pokemon-card"][data-id="${favId}"] [data-testid="fav-${favId}"]`).click();
  await expect(page.locator(`[data-testid="fav-${favId}"]`)).toHaveAttribute('aria-pressed', 'true');

  // 멀리 내려갔다가 돌아와도 즐겨찾기 표시가 유지된다(카드는 다시 만들어지지만 상태는 복원).
  await scrollBy(page, 25000);
  await scrollBy(page, -25000);
  await expect(page.locator(`[data-testid="fav-${favId}"]`)).toHaveAttribute('aria-pressed', 'true');

  // 검색(작은 결과)으로 바꾸면 결과 전체를 그리고, 지우면 무한 스크롤 목록으로 돌아온다.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByTestId('search-input').fill('피카츄');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');

  // 초성 검색
  await page.getByTestId('search-input').fill('ㅍㅋㅊ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');

  await page.getByTestId('search-input').fill('');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${LARGE_TOTAL.toLocaleString()}마리`);
  const restored = await gridSnapshot(page);
  expect(restored.firstId).toBe('1');
  expect(restored.cards).toBeLessThanOrEqual(30);
  expect(restored.heights).toHaveLength(1);

  // 타입 필터(2개) → 결과가 줄어도 동작하고, 전체로 되돌리면 다시 무한 스크롤 목록이다.
  await page.getByTestId('type-electric').click();
  await expect(page.getByTestId('type-filter-active')).toContainText('전기');
  const electric = await gridSnapshot(page);
  expect(electric.cards).toBeGreaterThan(0);
  expect(electric.cards).toBeLessThanOrEqual(30);
  await expect(page.getByTestId('result-count')).toContainText('검색 결과');
  await page.getByTestId('type-all').click();
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${LARGE_TOTAL.toLocaleString()}마리`);

  expect(errors).toEqual([]);
  await context.close();
});

test('⑬ 넓은 화면(1280px)에서도 무한 스크롤 창이 DOM 상한을 지킨다', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await mockPokemonData(context, { data: LARGE_DATA, etag: '"large-v1"' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${LARGE_TOTAL.toLocaleString()}마리`);

  const columns = await page.evaluate(() => getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').filter(Boolean).length);
  expect(columns).toBeGreaterThanOrEqual(5);
  await expect(page.getByTestId('load-more')).toHaveCount(0);

  let maxCards = 0;
  let maxDom = 0;
  for (let step = 0; step < 120; step += 1) {
    const before = await page.evaluate(() => window.scrollY);
    await scrollBy(page, 1600);
    const snap = await gridSnapshot(page);
    maxCards = Math.max(maxCards, snap.cards);
    maxDom = Math.max(maxDom, snap.domNodes);
    if (snap.heights.length !== 1) throw new Error(`카드 높이가 달라졌습니다: ${snap.heights}`);
    if (snap.scrollY === before) break;
  }
  expect(maxCards).toBeLessThanOrEqual(60);
  expect(maxDom).toBeLessThan(1000);
  const bottom = await gridSnapshot(page);
  expect(bottom.lastId).toBe(String(LARGE_TOTAL));
  expect(errors).toEqual([]);
  await context.close();
});
