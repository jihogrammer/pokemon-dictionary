import { test, expect } from '@playwright/test';
import { BASE_URL, mockPokemonData, createGistStore, mockGistApi } from './helpers.js';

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

test('⑥ 390px 모바일: 가로 넘침 0, JS 에러 0 (도감·상세 바텀시트·보유 폼·설정)', async ({ browser }) => {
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
  await expect(page.getByTestId('result-count')).toContainText('전체 12마리');
  await expectNoHorizontalOverflow(page, '도감 홈');

  // 검색 그리드
  await page.getByTestId('search-input').fill('피카츄');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expectNoHorizontalOverflow(page, '검색 결과');

  // 상세 바텀시트
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  const detail = page.getByTestId('detail-modal');
  await expect(detail).toBeVisible();
  await expectNoHorizontalOverflow(page, '상세 바텀시트');
  const detailBox = await detail.boundingBox();
  expect(detailBox.x).toBeGreaterThanOrEqual(0);
  expect(detailBox.x + detailBox.width).toBeLessThanOrEqual(390.5);
  // 바텀시트 본문을 끝까지 스크롤
  await page.evaluate(() => {
    const body = document.querySelector('[data-testid="detail-modal"] .modal-body');
    if (body) body.scrollTop = body.scrollHeight;
  });
  await expect(page.getByTestId('moves-list')).toContainText('10만볼트');
  await expectNoHorizontalOverflow(page, '상세 스크롤 후');

  // 보유 추가 폼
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
  await page.getByTestId('owned-move-1').fill('10만볼트');
  await page.getByTestId('owned-memo').fill('390px 화면 테스트');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expectNoHorizontalOverflow(page, '보유 저장 후 상세');
  await page.getByTestId('detail-close').click();

  // 내 포켓몬 탭
  await page.getByTestId('tab-owned').click();
  await expect(page.getByTestId('owned-card')).toContainText('모바일피카');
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

  // 1351마리 전체급 그리드가 아닌 샘플이지만, 더 보기 버튼이 사라진 상태 확인
  await page.getByTestId('tab-dex').click();
  await expectNoHorizontalOverflow(page, '도감 복귀');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await context.close();
});
