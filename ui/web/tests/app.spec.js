import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mockPokemonData, evalLocalState, readIdbCache } from './helpers.js';

test('① 데이터 로딩·다국어 검색·타입 필터·정렬·상세 보기', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText('전체 12마리 중 12마리 표시');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(12);

  const search = page.getByTestId('search-input');

  // 한국어 이름 검색
  await search.fill('피카츄');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');

  // 영어 이름 검색
  await search.fill('pikachu');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('#0025');

  // 일본어 이름 검색
  await search.fill('フシギダネ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('이상해씨');

  // 도감 번호 검색 (#25, 25)
  await search.fill('#25');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');
  await search.fill('25');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');
  await search.fill('6');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('리자몽');

  // 특성 검색 (한국어)
  await search.fill('정전기');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과');

  // 기술 검색 (한국어)
  await search.fill('10만볼트');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과');

  // 타입 필터: 전기 → 피카츄, 라이츄
  await search.fill('');
  await page.getByTestId('type-electric').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 2마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await expect(page.locator('[data-testid="pokemon-card"][data-id="26"]')).toBeVisible();
  await page.getByTestId('type-all').click();
  await expect(page.getByTestId('pokemon-card')).toHaveCount(12);

  // 정렬
  await page.getByTestId('sort-select').selectOption('id-desc');
  await expect(page.getByTestId('pokemon-card').first()).toHaveAttribute('data-id', '10034');
  await page.getByTestId('sort-select').selectOption('stats-desc');
  await expect(page.getByTestId('pokemon-card').first()).toContainText('뮤츠');
  await page.getByTestId('sort-select').selectOption('id-asc');
  await expect(page.getByTestId('pokemon-card').first()).toHaveAttribute('data-id', '1');

  // 상세 보기
  await search.fill('피카츄');
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  const modal = page.getByTestId('detail-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('피카츄');
  await expect(modal).toContainText('Pikachu');
  await expect(modal).toContainText('ピカチュウ');
  await expect(page.getByTestId('detail-image')).toHaveAttribute('src', /official-artwork\/25\.png/);
  await expect(page.getByTestId('stat-hp')).toContainText('35');
  await expect(page.getByTestId('stat-speed')).toContainText('90');
  await expect(page.getByTestId('stats-total')).toHaveText('320');
  await expect(modal.getByTestId('ability-item').filter({ hasText: '정전기' })).toBeVisible();
  await expect(modal.getByTestId('ability-item').filter({ hasText: '피뢰침' })).toBeVisible();
  await expect(modal.getByTestId('ability-item').filter({ hasText: '숨겨진 특성' })).toBeVisible();
  await expect(page.getByTestId('moves-list')).toContainText('10만볼트');

  // 즐겨찾기 / 수집 체크
  await expect(page.getByTestId('detail-fav')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('detail-fav').click();
  await expect(page.getByTestId('detail-fav')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('detail-fav')).toContainText('즐겨찾기됨');
  await page.getByTestId('detail-caught').click();
  await expect(page.getByTestId('detail-caught')).toContainText('수집 체크됨');

  // 모달 닫기
  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('detail-modal')).toHaveCount(0);

  // 다크 모드 토글
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByTestId('theme-toggle').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);

  // 필터 초기화/빈 결과
  await search.fill('존재하지않는포켓몬');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(0);
  await expect(page.getByTestId('grid-empty')).toBeVisible();
  await page.getByTestId('reset-filters').click();
  await expect(page.getByTestId('pokemon-card')).toHaveCount(12);

  expect(errors).toEqual([]);
});

test('② 보유 포켓몬 등록·수정·삭제와 JSON 백업 내보내기/가져오기', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText('전체 12마리');

  // 상세 → 보유 추가
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-form-modal')).toBeVisible();
  await expect(page.getByTestId('owned-form-title')).toContainText('보유 포켓몬 추가');

  // 유효성 검증: 레벨 범위 초과
  await page.getByTestId('owned-level').fill('150');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('owned-form-error')).toBeVisible();
  await expect(page.getByTestId('owned-form-error')).toContainText('1~100');
  expect((await evalLocalState(page))?.owned ?? []).toHaveLength(0);

  // 정상 입력
  await page.getByTestId('owned-level').fill('50');
  await page.getByTestId('owned-nickname').fill('스파크');
  await page.getByTestId('owned-gender').selectOption('male');
  await page.getByTestId('owned-nature').selectOption('명랑');
  await page.getByTestId('location-HOME').click();
  await expect(page.getByTestId('owned-location')).toHaveValue('HOME');
  await page.getByTestId('ev-speed').fill('252');
  await page.getByTestId('owned-move-1').fill('10만볼트');
  await page.getByTestId('owned-move-2').fill('전광석화');
  await page.getByTestId('owned-memo').fill('출근길 레이드용');
  await page.getByTestId('owned-save').click();

  // 상세로 복귀하며 보유 개체 표시
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expect(page.getByTestId('detail-owned-list')).toContainText('스파크');
  await expect(page.getByTestId('detail-owned-list')).toContainText('HOME');

  const stored = await evalLocalState(page);
  expect(stored.owned).toHaveLength(1);
  expect(stored.owned[0]).toMatchObject({
    speciesId: 25,
    nickname: '스파크',
    location: 'HOME',
    level: 50,
    gender: 'male',
    nature: '명랑',
  });
  expect(stored.owned[0].evs.speed).toBe(252);
  expect(stored.owned[0].moves.slice(0, 2)).toEqual(['10만볼트', '전광석화']);
  expect(stored.caught).toContain(25);

  // 도감 카드에 보유 배지
  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('owned-badge-25')).toContainText('보유 1');

  // 내 포켓몬 탭
  await page.getByTestId('tab-owned').click();
  const card = page.getByTestId('owned-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('스파크');
  await expect(card.getByTestId('owned-location-display')).toHaveText('HOME');
  await expect(card).toContainText('Lv.50');
  await expect(card).toContainText('출근길 레이드용');

  // 수정: 닉네임, 레벨, 커스텀 위치 태그
  await card.getByTestId('edit-owned').click();
  await expect(page.getByTestId('owned-form-title')).toContainText('보유 포켓몬 수정');
  await expect(page.getByTestId('owned-nickname')).toHaveValue('스파크');
  await page.getByTestId('owned-nickname').fill('번개');
  await page.getByTestId('owned-level').fill('51');
  await page.getByTestId('owned-location').fill('박스 3');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('owned-form-modal')).toHaveCount(0);
  await expect(card).toContainText('번개');
  await expect(card.getByTestId('owned-location-display')).toHaveText('박스 3');
  await expect(card).toContainText('Lv.51');

  // JSON 내보내기
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-json').click(),
  ]);
  const downloadPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
  expect(backup.state.owned).toHaveLength(1);
  expect(backup.state.owned[0].nickname).toBe('번개');

  // JSON 가져오기 (다른 내용으로 교체)
  const importPath = path.join(os.tmpdir(), `pd-backup-import-${Date.now()}.json`);
  fs.writeFileSync(
    importPath,
    JSON.stringify({
      app: 'pokemon-dictionary',
      kind: 'backup',
      version: 1,
      state: {
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [
          {
            uid: 'import-1',
            speciesId: 25,
            nickname: '가져온피카츄',
            location: 'GO',
            level: 30,
            gender: 'female',
            nature: '조심',
            evs: { hp: 0, attack: 0, defense: 0, specialAttack: 252, specialDefense: 0, speed: 0 },
            moves: ['전기쇼크', '', '', ''],
            memo: '가져옴',
            updatedAt: new Date().toISOString(),
          },
        ],
        favorites: [133],
        caught: [25, 133],
      },
    }),
  );
  await page.getByTestId('import-json-input').setInputFiles(importPath);
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pd:state:v1')).owned[0]?.nickname))
    .toBe('가져온피카츄');
  expect((await evalLocalState(page)).favorites).toEqual([133]);
  await expect(page.getByTestId('toast')).toContainText('JSON 백업을 가져왔습니다');
  await page.getByTestId('settings-close').click();
  const importedCard = page.getByTestId('owned-card');
  await expect(importedCard).toContainText('가져온피카츄');
  await expect(importedCard.getByTestId('owned-location-display')).toHaveText('GO');

  // 삭제
  await importedCard.getByTestId('delete-owned').click();
  await expect(page.getByTestId('owned-card')).toHaveCount(0);
  await expect(page.getByTestId('owned-empty')).toBeVisible();
  expect((await evalLocalState(page)).owned).toHaveLength(0);
  await expect(page.getByTestId('owned-count')).toHaveText('0');

  expect(errors).toEqual([]);
});

test('IndexedDB 캐시와 ETag(If-None-Match → 304) 재검증', async ({ page }) => {
  const stats = await mockPokemonData(page.context(), { etag: '"sample-v1"' });
  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText('전체 12마리');
  expect(stats.requests).toHaveLength(1);
  expect(stats.requests[0].ifNoneMatch).toBeNull();

  const cached = await readIdbCache(page);
  expect(cached).toMatchObject({ etag: '"sample-v1"', count: 12, hasData: true });
  expect(cached.version).toBe('"sample-v1"');

  // 새로고침: 캐시를 먼저 그리고, ETag 를 보내 304 를 받는다
  await page.reload();
  await expect(page.getByTestId('result-count')).toContainText('전체 12마리');
  await expect.poll(() => stats.notModified).toBe(1);
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'cache');
  const lastReq = stats.requests[stats.requests.length - 1];
  expect(lastReq.ifNoneMatch).toBe('"sample-v1"');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(12);
});
