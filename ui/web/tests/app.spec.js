import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mockPokemonData, evalLocalState, readIdbCache } from './helpers.js';

// 픽스처 17개 중 HOME 보관 가능 폼만 남기면 13마리
// (메가리자몽·거다이맥스리자몽·코스프레피카츄·미미큐 벗겨진모습 4개 제외)
const DEX_TOTAL = 13;

test('① HOME 폼만 남긴 도감 · 다국어/초성 검색 · 2타입 필터 · 정렬 · 상세 보기', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리 중 ${DEX_TOTAL}마리 표시`);
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);
  // 배틀 전용 폼(메가·거다이맥스·코스프레)은 도감 목록에서 빠진다
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10034"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10196"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10085"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10143"]')).toHaveCount(0);
  // 영구 폼(알로라 꼬렛·오리지널캡 피카츄)은 남는다
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10091"]')).toBeVisible();
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10094"]')).toBeVisible();
  await expect(page.getByTestId('data-source')).toContainText('HOME 폼 4개 제외');

  const search = page.getByTestId('search-input');

  // 한국어 이름 검색
  await search.fill('피카츄');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 2마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 초성 검색: ㅍㅋㅊ → 피카츄, 피카츄 (오리지널캡)
  await search.fill('ㅍㅋㅊ');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 2마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10094"]')).toBeVisible();

  await search.fill('ㄹㅈㅁ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('리자몽');

  await search.fill('ㅁㅊ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('뮤츠');

  await search.fill('ㅍㅇㄹ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('파이리');

  // 영어 이름 검색
  await search.fill('pikachu');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 일본어 이름 검색
  await search.fill('フシギダネ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('이상해씨');

  // 도감 번호 검색 (#25, 25)
  await search.fill('#25');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('피카츄');

  // 특성 검색 (한국어)
  await search.fill('정전기');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 기술 검색 (한국어)
  await search.fill('10만볼트');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 타입 필터 1개: 전기 → 피카츄·라이츄·오리지널캡 피카츄
  await search.fill('');
  await page.getByTestId('type-electric').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 3마리');
  await expect(page.getByTestId('type-electric')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('type-filter-active')).toContainText('전기');

  // 타입 필터 2개: 전기 + 노말 → 0마리 (두 타입을 모두 가진 포켓몬만)
  await page.getByTestId('type-normal').click();
  await expect(page.getByTestId('type-filter-active')).toContainText('전기 + 노말');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 0마리');
  await expect(page.getByTestId('grid-empty')).toBeVisible();

  // 악 + 노말 → 알로라 꼬렛 한 마리
  await page.getByTestId('type-dark').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10091"]')).toBeVisible();

  // 세 번째 타입을 고르면 가장 먼저 고른 타입이 빠진다 (최대 2개)
  await page.getByTestId('type-fire').click();
  await expect(page.getByTestId('type-filter-active')).toContainText('악 + 불꽃');
  await expect(page.getByTestId('type-normal')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('type-dark')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('toast')).toContainText('최대 2개');

  // 전체 버튼 → 필터 전부 해제
  await page.getByTestId('type-all').click();
  await expect(page.getByTestId('type-filter-active')).toHaveText('');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);

  // 정렬
  await page.getByTestId('sort-select').selectOption('id-desc');
  await expect(page.getByTestId('pokemon-card').first()).toHaveAttribute('data-id', '10094');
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
  await expect(page.getByTestId('moves-list')).toContainText('10만볼트');

  // 즐겨찾기 / 수집 체크
  await expect(page.getByTestId('detail-fav')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('detail-fav').click();
  await expect(page.getByTestId('detail-fav')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('detail-caught').click();
  await expect(page.getByTestId('detail-caught')).toContainText('수집 체크됨');

  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('detail-modal')).toHaveCount(0);

  // 거다이맥스 가능 종은 상세에 표시된다
  await search.fill('리자몽');
  await page.locator('[data-testid="pokemon-card"][data-id="6"] .card-hit').click();
  await expect(page.getByTestId('detail-gmax')).toHaveText('가능');
  await page.getByTestId('detail-close').click();

  // 다크 모드 토글
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByTestId('theme-toggle').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);

  // 필터 초기화/빈 결과
  await search.fill('존재하지않는포켓몬');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(0);
  await expect(page.getByTestId('grid-empty')).toBeVisible();
  await page.getByTestId('reset-filters').click();
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);

  expect(errors).toEqual([]);
});

test('② 보유 포켓몬 등록·수정: EV 총합·IV 프리셋·우두머리·거다이맥스·이로치 + JSON 백업', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);

  // 상세 → 보유 추가
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-form-modal')).toBeVisible();
  await expect(page.getByTestId('owned-form-title')).toContainText('보유 포켓몬 추가');

  // 거다이맥스 대상이 아닌 종은 토글이 비활성화된다
  await expect(page.getByTestId('flag-gmax')).toBeDisabled();

  // 유효성 검증: 레벨 범위 초과
  await page.getByTestId('owned-level').fill('150');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('owned-form-error')).toContainText('1~100');
  expect((await evalLocalState(page))?.owned ?? []).toHaveLength(0);

  // 정상 입력
  await page.getByTestId('owned-level').fill('50');
  await page.getByTestId('owned-nickname').fill('스파크');
  await page.getByTestId('owned-gender').selectOption('male');
  await page.getByTestId('owned-nature').selectOption('명랑');
  await page.getByTestId('location-HOME').click();
  await expect(page.getByTestId('owned-location')).toHaveValue('HOME');

  // 노력치 프리셋(물리: HP4/공252/스252=508) → 합계 표시
  await page.getByTestId('ev-preset-physical').click();
  await expect(page.getByTestId('ev-attack')).toHaveValue('252');
  await expect(page.getByTestId('ev-speed')).toHaveValue('252');
  await expect(page.getByTestId('ev-total')).toHaveText('508 / 510');

  // 합계 510 초과 → 저장 거부
  await page.getByTestId('ev-defense').fill('10');
  await expect(page.getByTestId('ev-total')).toHaveText('518 / 510');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('owned-form-error')).toContainText('510');
  await page.getByTestId('ev-defense').fill('0');

  // 개체값 6V 프리셋
  await page.getByTestId('iv-preset-6v').click();
  await expect(page.getByTestId('iv-hp')).toHaveValue('31');
  await expect(page.getByTestId('iv-speed')).toHaveValue('31');
  await expect(page.getByTestId('iv-summary')).toContainText('6V');

  // 우두머리·이로치 토글
  await page.getByTestId('flag-alpha').click();
  await expect(page.getByTestId('flag-alpha')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('flag-shiny').click();
  await expect(page.getByTestId('flag-shiny')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('owned-move-1').fill('10만볼트');
  await page.getByTestId('owned-move-2').fill('전광석화');
  await page.getByTestId('owned-memo').fill('출근길 레이드용');
  await page.getByTestId('owned-save').click();

  // 상세로 복귀하며 보유 개체 표시
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expect(page.getByTestId('detail-owned-list')).toContainText('스파크');
  await expect(page.getByTestId('detail-owned-list')).toContainText('HOME');
  await expect(page.getByTestId('detail-owned-list')).toContainText('α 우두머리');
  await expect(page.getByTestId('detail-owned-list')).toContainText('✦ 이로치');
  await expect(page.getByTestId('detail-owned-list')).toContainText('IV 6V');

  const stored = await evalLocalState(page);
  expect(stored.owned).toHaveLength(1);
  expect(stored.owned[0]).toMatchObject({
    speciesId: 25,
    nickname: '스파크',
    location: 'HOME',
    level: 50,
    gender: 'male',
    nature: '명랑',
    alpha: true,
    shiny: true,
    gmax: false,
  });
  expect(stored.owned[0].evs).toMatchObject({ hp: 4, attack: 252, defense: 0, speed: 252 });
  expect(Object.values(stored.owned[0].ivs)).toEqual([31, 31, 31, 31, 31, 31]);
  expect(stored.owned[0].moves.slice(0, 2)).toEqual(['10만볼트', '전광석화']);
  expect(stored.caught).toContain(25);

  // 도감 카드에 보유 배지
  await page.getByTestId('detail-close').click();
  await expect(page.getByTestId('owned-badge-25')).toContainText('보유 1');

  // 내 포켓몬 탭 (탭 활성 표시도 함께 바뀐다)
  await page.getByTestId('tab-owned').click();
  await expect(page.getByTestId('tab-owned')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tab-dex')).toHaveAttribute('aria-selected', 'false');
  const card = page.getByTestId('owned-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('스파크');
  await expect(card.getByTestId('owned-location-display')).toHaveText('HOME');
  await expect(card).toContainText('Lv.50');
  await expect(card).toContainText('출근길 레이드용');
  await expect(card.getByTestId('owned-alpha-display')).toContainText('우두머리');
  await expect(card.getByTestId('owned-shiny-display')).toContainText('이로치');
  await expect(card.getByTestId('owned-iv-display')).toHaveText('IV 6V');
  await expect(card.getByTestId('owned-ev-display')).toContainText('합계 508/510');

  // 수정: 닉네임·레벨·커스텀 위치 태그
  await card.getByTestId('edit-owned').click();
  await expect(page.getByTestId('owned-form-title')).toContainText('보유 포켓몬 수정');
  await expect(page.getByTestId('owned-nickname')).toHaveValue('스파크');
  await expect(page.getByTestId('flag-alpha')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('owned-nickname').fill('번개');
  await page.getByTestId('owned-level').fill('51');
  await page.getByTestId('owned-location').fill('박스 3');
  await page.getByTestId('iv-preset-5v-spa0').click();
  await expect(page.getByTestId('iv-specialAttack')).toHaveValue('0');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('owned-form-modal')).toHaveCount(0);
  await expect(card).toContainText('번개');
  await expect(card.getByTestId('owned-location-display')).toHaveText('박스 3');
  await expect(card).toContainText('Lv.51');
  await expect(card.getByTestId('owned-iv-display')).toHaveText('IV 5V');

  // 거다이맥스 가능 종(리자몽)은 토글이 켜진다
  await page.getByTestId('tab-dex').click();
  await page.getByTestId('search-input').fill('리자몽');
  await page.locator('[data-testid="pokemon-card"][data-id="6"] .card-hit').click();
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('flag-gmax')).toBeEnabled();
  await page.getByTestId('flag-gmax').click();
  await expect(page.getByTestId('flag-gmax')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('owned-save').click();
  const withGmax = await evalLocalState(page);
  expect(withGmax.owned.find((o) => o.speciesId === 6)?.gmax).toBe(true);
  await page.getByTestId('detail-close').click();
  await page.getByTestId('tab-owned').click();
  await expect(page.getByTestId('owned-gmax-display')).toContainText('거다이맥스');

  // JSON 내보내기
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-json').click(),
  ]);
  const downloadPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
  expect(backup.state.owned).toHaveLength(2);
  expect(backup.state.owned[0].ivs.speed).toBe(31);
  expect(backup.state.owned[1].gmax).toBe(true);

  // 하위 호환: 이전 버전(EV만 있는) 백업을 가져와도 동작한다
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
  const imported = await evalLocalState(page);
  expect(imported.favorites).toEqual([133]);
  // 예전 백업에는 없던 필드는 기본값으로 채워진다 (하위 호환)
  expect(imported.owned[0].ivs).toEqual({ hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 });
  expect(imported.owned[0].alpha).toBe(false);
  expect(imported.owned[0].gmax).toBe(false);
  expect(imported.owned[0].shiny).toBe(false);
  await page.getByTestId('settings-close').click();
  await page.getByTestId('tab-owned').click();

  // 삭제
  await page.getByTestId('delete-owned').click();
  await expect(page.getByTestId('owned-card')).toHaveCount(0);
  await expect(page.getByTestId('owned-empty')).toBeVisible();
  expect((await evalLocalState(page)).owned).toHaveLength(0);
  await expect(page.getByTestId('owned-count')).toHaveText('0');

  expect(errors).toEqual([]);
});

test('③ IndexedDB 캐시와 ETag(If-None-Match → 304) 재검증', async ({ page }) => {
  const stats = await mockPokemonData(page.context(), { etag: '"sample-v1"' });
  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  expect(stats.requests).toHaveLength(1);
  expect(stats.requests[0].ifNoneMatch).toBeNull();

  const cached = await readIdbCache(page);
  expect(cached).toMatchObject({ etag: '"sample-v1"', count: 17, hasData: true });
  expect(cached.version).toBe('"sample-v1"');

  // 새로고침: 캐시를 먼저 그리고, ETag 를 보내 304 를 받는다
  await page.reload();
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);
  await expect.poll(() => stats.notModified).toBe(1);
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'cache');
  const lastReq = stats.requests[stats.requests.length - 1];
  expect(lastReq.ifNoneMatch).toBe('"sample-v1"');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);
});
