import { test, expect } from '@playwright/test';
import { BASE_URL, mockPokemonData, createGistStore, mockGistApi } from './helpers.js';

const DEX_TOTAL = 13;

async function expectNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.docScrollWidth, `${label}: document scrollWidth ${metrics.docScrollWidth} > innerWidth ${metrics.innerWidth}`).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.bodyScrollWidth, `${label}: body scrollWidth ${metrics.bodyScrollWidth} > innerWidth ${metrics.innerWidth}`).toBeLessThanOrEqual(metrics.innerWidth);
}

test('⑥ 390px 아이폰: 가로 넘침 0, JS 에러 0 (도감·상세 바텀시트·EV/IV 폼·설정)', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await mockPokemonData(context);
  const store = createGistStore('ghp_mobile_token_0000');
  await mockGistApi(context, store);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  await expectNoHorizontalOverflow(page, '도감 홈');

  // 검색 그리드 + 초성 검색
  await page.getByTestId('search-input').fill('ㅍㅋㅊ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(2);
  await expectNoHorizontalOverflow(page, '초성 검색 결과');

  // 타입 2개 필터
  await page.getByTestId('search-input').fill('');
  await page.getByTestId('type-dark').click();
  await page.getByTestId('type-normal').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expectNoHorizontalOverflow(page, '2타입 필터');
  await page.getByTestId('type-all').click();

  // 상세 바텀시트
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  const detail = page.getByTestId('detail-modal');
  await expect(detail).toBeVisible();
  await expectNoHorizontalOverflow(page, '상세 바텀시트');
  const detailBox = await detail.boundingBox();
  expect(detailBox.x).toBeGreaterThanOrEqual(0);
  expect(detailBox.x + detailBox.width).toBeLessThanOrEqual(390.5);
  await page.evaluate(() => {
    const body = document.querySelector('[data-testid="detail-modal"] .modal-body');
    if (body) body.scrollTop = body.scrollHeight;
  });
  await expect(page.getByTestId('moves-list')).toContainText('10만볼트');
  await expectNoHorizontalOverflow(page, '상세 스크롤 후');

  // 보유 추가 폼 (EV·IV·우두머리·이로치)
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-form-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, '보유 폼');
  const formBox = await page.getByTestId('owned-form-modal').boundingBox();
  expect(formBox.x).toBeGreaterThanOrEqual(0);
  expect(formBox.x + formBox.width).toBeLessThanOrEqual(390.5);

  await page.getByTestId('owned-nickname').fill('모바일피카');
  await page.getByTestId('owned-level').fill('36');
  await page.getByTestId('location-SV').click();
  await expect(page.getByTestId('owned-location')).toHaveValue('S/V');
  await page.getByTestId('flag-alpha').click();
  await page.getByTestId('flag-shiny').click();
  await page.getByTestId('ev-preset-special').click();
  await expect(page.getByTestId('ev-total')).toHaveText('508 / 510');
  await page.getByTestId('iv-preset-6v').click();
  await expect(page.getByTestId('iv-summary')).toContainText('6V');
  await page.getByTestId('owned-move-1').fill('10만볼트');
  await page.getByTestId('owned-memo').fill('390px 화면 테스트');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, '보유 저장 후 상세');
  await page.getByTestId('detail-close').click();

  // 내 포켓몬 탭
  await page.getByTestId('tab-owned').click();
  await expect(page.getByTestId('owned-card')).toContainText('모바일피카');
  await expect(page.getByTestId('owned-alpha-display')).toContainText('우두머리');
  await expect(page.getByTestId('owned-iv-display')).toHaveText('IV 6V');
  await expectNoHorizontalOverflow(page, '내 포켓몬');

  // 설정 모달
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, '설정 모달');
  const settingsBox = await page.getByTestId('settings-modal').boundingBox();
  expect(settingsBox.x).toBeGreaterThanOrEqual(0);
  expect(settingsBox.x + settingsBox.width).toBeLessThanOrEqual(390.5);
  await page.getByTestId('pat-input').fill('ghp_mobile_token_0000');
  await page.getByTestId('pat-connect').click();
  await expect(page.getByTestId('sync-status')).toHaveText('동기화됨');
  await expectNoHorizontalOverflow(page, '연결 후 설정');
  await page.getByTestId('settings-close').click();

  // 다크 모드에서도 확인
  await page.getByTestId('theme-toggle').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await expectNoHorizontalOverflow(page, '다크 모드 내 포켓몬');

  await page.getByTestId('tab-dex').click();
  await expectNoHorizontalOverflow(page, '도감 복귀');

  // PWA 메타가 아이폰 홈 화면 추가에 맞게 들어 있다
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', './icons/apple-touch-icon.png');
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', './manifest.webmanifest');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await context.close();
});

async function expectGridColumns(page, label, minColumns) {
  const columns = await page.evaluate(() => {
    const grid = document.querySelector('#grid');
    return getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  });
  expect(columns, `${label}: ${columns} columns`).toBeGreaterThanOrEqual(minColumns);
}

test('⑦ 아이패드 미니 744px: 3열 이상 그리드 · 가로 넘침 0', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 744, height: 1133 }, hasTouch: true, deviceScaleFactor: 2 });
  await mockPokemonData(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  await expectNoHorizontalOverflow(page, '744 도감');
  await expectGridColumns(page, '744 그리드', 3);

  await page.locator('[data-testid="pokemon-card"][data-id="6"] .card-hit').click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, '744 상세');
  await page.getByTestId('add-owned').click();
  await expectNoHorizontalOverflow(page, '744 보유 폼');
  await page.getByTestId('flag-gmax').click();
  await page.getByTestId('ev-preset-physical').click();
  await page.getByTestId('iv-preset-6v').click();
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('detail-owned-list')).toContainText('거다이맥스');
  await expectNoHorizontalOverflow(page, '744 보유 저장 후');

  expect(errors).toEqual([]);
  await context.close();
});

test('⑧ 맥북 1280px: 5열 이상 그리드 · 넓은 화면 레이아웃', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await mockPokemonData(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(BASE_URL);
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  await expectNoHorizontalOverflow(page, '1440 도감');
  await expectGridColumns(page, '1440 그리드', 5);

  // 타입 칩이 한 줄에 넉넉히 배치된다
  const chips = await page.evaluate(() => {
    const list = [...document.querySelectorAll('.type-chip')];
    return { count: list.length, rows: new Set(list.map((el) => Math.round(el.getBoundingClientRect().top))).size };
  });
  expect(chips.count).toBe(19);
  expect(chips.rows).toBeLessThanOrEqual(2);

  expect(errors).toEqual([]);
  await context.close();
});
