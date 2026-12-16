import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mockPokemonData, SAMPLE_DATA, evalLocalState, readIdbCache } from './helpers.js';

// 픽스처 48개에 폼 정책을 적용하면 29마리가 남는다.
//  - 제외 7: 메가리자몽X(10034)·거다이맥스리자몽(10196)·코스프레피카츄(10085)
//            따라큐 벗겨진모습(10143)·코라이돈 라이드(10264)·미라이돈 라이드(10271)
//            지가르데 10% 파워컨스트럭트(10118)
//  - 통합 12: 모자 피카츄 8 + 유대변화 개굴닌자 + 마이페이스 암멍이
//             + 500년 전의 색 마기아나 + 아빠 자루도
const DEX_TOTAL = 29;

test('① 폼 정책 · 한국어 폼명 · 초성/폼명 검색 · 2타입 필터 · 상세와 모자 폼 선택', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('data-source')).toHaveAttribute('data-source', 'network');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리 중 ${DEX_TOTAL}마리 표시`);
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);
  await expect(page.getByTestId('data-source')).toContainText('HOME 폼 7개 제외');

  // 배틀 전용·라이드 폼은 별도 엔트리로 나오지 않는다
  for (const id of [10034, 10196, 10085, 10143, 10264, 10271, 10118]) {
    await expect(page.locator(`[data-testid="pokemon-card"][data-id="${id}"]`)).toHaveCount(0);
  }
  // 기본 종으로 합친 폼도 별도 카드가 아니다
  for (const id of [10094, 10095, 10096, 10097, 10098, 10099, 10148, 10160, 10116, 10151, 10147, 10192]) {
    await expect(page.locator(`[data-testid="pokemon-card"][data-id="${id}"]`)).toHaveCount(0);
  }
  // 유지해야 하는 영구 폼
  for (const id of [10061, 745, 10126, 10152, 10181, 10273, 10091]) {
    await expect(page.locator(`[data-testid="pokemon-card"][data-id="${id}"]`)).toBeVisible();
  }

  // 한국어 폼명
  const nameOf = (id) => page.locator(`[data-testid="pokemon-card"][data-id="${id}"] .card-name`);
  await expect(nameOf(10061)).toHaveText('플라엣테 (영원의 꽃)');
  await expect(nameOf(745)).toHaveText('루가루암 (한낮의 모습)');
  await expect(nameOf(10126)).toHaveText('루가루암 (한밤중의 모습)');
  await expect(nameOf(10152)).toHaveText('루가루암 (황혼의 모습)');
  await expect(nameOf(10272)).toHaveText('다투곰 (붉은 달)');
  await expect(nameOf(10273)).toHaveText('오거폰 (우물의 가면)');
  await expect(nameOf(10229)).toHaveText('가디 (히스이의 모습)');
  await expect(nameOf(10130)).toHaveText('메테노 (주황색 코어)');
  await expect(nameOf(10181)).toHaveText('지가르데 (10%폼)');

  // 화면에 영어 폼명이 남아 있지 않다. (공식 이름 '폴리곤Z' 는 예외)
  const cardNames = await page.locator('.card-name').allTextContents();
  expect(cardNames).toHaveLength(DEX_TOTAL);
  const latin = cardNames.filter((name) => /[A-Za-z]/.test(name) && name !== '폴리곤Z');
  expect(latin).toEqual([]);

  const search = page.getByTestId('search-input');

  // 한국어 이름 검색 — 모자 피카츄는 피카츄 한 마리로 센다
  await search.fill('피카츄');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 초성 검색: ㅍㅋㅊ → 피카츄 1마리
  await search.fill('ㅍㅋㅊ');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 통합된 폼 이름으로도 기본 종을 찾는다: 오리지널캡 → 피카츄
  await search.fill('오리지널캡');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 한국어 폼명 검색
  await search.fill('히스이');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('가디 (히스이의 모습)');

  // 루가루암 3폼
  await search.fill('루가루암');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(3);

  // 메테노는 코어 색으로 구분해 보여 준다
  await search.fill('메테노');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(2);
  await expect(nameOf(774)).toHaveText('메테노 (빨간색 코어)');
  await expect(nameOf(10130)).toHaveText('메테노 (주황색 코어)');

  await search.fill('ㄹㅈㅁ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('리자몽');

  await search.fill('ㅁㅊ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('뮤츠');

  // 영어·일본어·번호 검색
  await search.fill('pikachu');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await search.fill('フシギダネ');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);
  await expect(page.getByTestId('pokemon-card')).toContainText('이상해씨');
  await search.fill('#25');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(1);

  // 특성·기술 검색 (한국어)
  await search.fill('정전기');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();
  await search.fill('번개펀치');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="25"]')).toBeVisible();

  // 타입 필터 1개: 전기 → 피카츄·라이츄·미라이돈 (모자 피카츄는 피카츄로 합쳐졌다)
  await search.fill('');
  await page.getByTestId('type-electric').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 3마리');
  await expect(page.getByTestId('type-filter-active')).toContainText('전기');

  // 타입 2개: 전기 + 노말 → 0마리 (두 타입을 모두 가진 포켓몬만)
  await page.getByTestId('type-normal').click();
  await expect(page.getByTestId('type-filter-active')).toContainText('전기 + 노말');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 0마리');
  await expect(page.getByTestId('grid-empty')).toBeVisible();

  // 악 + 노말 → 알로라 꼬렛 한 마리
  await page.getByTestId('type-dark').click();
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await expect(page.locator('[data-testid="pokemon-card"][data-id="10091"]')).toBeVisible();

  // 전체 버튼 → 필터 전부 해제
  await page.getByTestId('type-all').click();
  await expect(page.getByTestId('type-filter-active')).toHaveText('');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(DEX_TOTAL);

  // 정렬
  await page.getByTestId('sort-select').selectOption('id-desc');
  await expect(page.getByTestId('pokemon-card').first()).toHaveAttribute('data-id', '10273');
  await page.getByTestId('sort-select').selectOption('stats-desc');
  await expect(page.getByTestId('pokemon-card').first()).toContainText('뮤츠');
  await page.getByTestId('sort-select').selectOption('id-asc');
  await expect(page.getByTestId('pokemon-card').first()).toHaveAttribute('data-id', '1');

  // 상세: 피카츄는 모자 폼 8종을 고를 수 있다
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
  await expect(page.getByTestId('moves-list')).toContainText('번개펀치');

  const formSection = page.getByTestId('detail-form-section');
  await expect(formSection).toBeVisible();
  await expect(formSection.getByRole('button')).toHaveCount(9); // 기본 + 모자 8종
  await page.getByTestId('detail-form-original-cap').click();
  await expect(page.getByTestId('detail-selected-form')).toContainText('오리지널캡');
  await expect(page.getByTestId('detail-image')).toHaveAttribute('src', /official-artwork\/10094\.png/);

  // 고른 폼이 보유 등록 폼에 그대로 들어간다
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-form-select')).toHaveValue('original-cap');
  await page.getByTestId('owned-form-close').click();
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await page.getByTestId('detail-close').click();

  // 개굴닌자: 특수 특성 '유대변화' 표시 (폼 선택지는 없다)
  await search.fill('개굴닌자');
  await page.locator('[data-testid="pokemon-card"][data-id="658"] .card-hit').click();
  await expect(page.getByTestId('detail-form-section')).toHaveCount(0);
  const specialAbility = page.locator('[data-testid="ability-item"][data-special="1"]');
  await expect(specialAbility).toHaveCount(1);
  await expect(specialAbility).toContainText('유대변화');
  await expect(specialAbility).toContainText('특수 특성');
  await page.getByTestId('detail-close').click();

  // 암멍이: 특수 특성 '마이페이스'
  await search.fill('암멍이');
  await page.locator('[data-testid="pokemon-card"][data-id="744"] .card-hit').click();
  await expect(page.locator('[data-testid="ability-item"][data-special="1"]')).toContainText('마이페이스');
  await page.getByTestId('detail-close').click();

  // 거다이맥스 가능 종은 상세에 표시된다 (거다이맥스 엔트리는 목록에서 빠져도)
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

test('② 보유 포켓몬 등록·수정: 폼·특수 특성·EV 총합·IV 프리셋·우두머리·거다이맥스·이로치 + JSON 백업', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await mockPokemonData(page.context());

  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText(`전체 ${DEX_TOTAL}마리`);

  // 상세 → 보유 추가 (모자 폼 선택)
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await page.getByTestId('detail-form-world-cap').click();
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-form-modal')).toBeVisible();
  await expect(page.getByTestId('owned-form-title')).toContainText('보유 포켓몬 추가');
  await expect(page.getByTestId('owned-form-select')).toHaveValue('world-cap');
  // 피카츄는 특수 특성 선택지가 없다
  await expect(page.getByTestId('owned-ability')).toHaveCount(0);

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

  await page.getByTestId('owned-move-1').fill('번개펀치');
  await page.getByTestId('owned-move-2').fill('전광석화');
  await page.getByTestId('owned-memo').fill('출근길 레이드용');
  await page.getByTestId('owned-save').click();

  // 상세로 복귀하며 보유 개체 표시 (폼 포함)
  await expect(page.getByTestId('detail-modal')).toBeVisible();
  await expect(page.getByTestId('detail-owned-list')).toContainText('스파크');
  await expect(page.getByTestId('detail-owned-list')).toContainText('HOME');
  await expect(page.getByTestId('detail-owned-list')).toContainText('폼 월드캡');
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
    form: 'world-cap',
    ability: '',
  });
  expect(stored.owned[0].evs).toMatchObject({ hp: 4, attack: 252, defense: 0, speed: 252 });
  expect(Object.values(stored.owned[0].ivs)).toEqual([31, 31, 31, 31, 31, 31]);
  expect(stored.owned[0].moves.slice(0, 2)).toEqual(['번개펀치', '전광석화']);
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
  await expect(card.getByTestId('owned-form-display')).toContainText('월드캡');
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
  await expect(page.getByTestId('owned-form-select')).toHaveValue('world-cap');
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

  // 특수 특성(유대변화)을 가진 개굴닌자 등록
  await page.getByTestId('tab-dex').click();
  await page.getByTestId('search-input').fill('개굴닌자');
  await page.locator('[data-testid="pokemon-card"][data-id="658"] .card-hit').click();
  await page.getByTestId('add-owned').click();
  await expect(page.getByTestId('owned-ability')).toBeVisible();
  await page.getByTestId('owned-ability').selectOption('battle-bond');
  await page.getByTestId('owned-save').click();
  await expect(page.getByTestId('detail-owned-list')).toContainText('특성 유대변화');
  const withAbility = await evalLocalState(page);
  expect(withAbility.owned.find((o) => o.speciesId === 658)?.ability).toBe('battle-bond');
  await page.getByTestId('detail-close').click();

  // 거다이맥스 가능 종(리자몽)은 토글이 켜진다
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

  // JSON 내보내기
  await page.getByTestId('tab-dex').click();
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-json').click(),
  ]);
  const downloadPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
  expect(backup.state.owned).toHaveLength(3);
  expect(backup.state.owned[0].ivs.speed).toBe(31);
  expect(backup.state.owned[2].gmax).toBe(true);

  // 하위 호환: 폼·특수 특성이 없던 예전 백업도 기본값으로 채워 동작한다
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
  expect(imported.owned[0].ivs).toEqual({ hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 });
  expect(imported.owned[0].alpha).toBe(false);
  expect(imported.owned[0].gmax).toBe(false);
  expect(imported.owned[0].shiny).toBe(false);
  expect(imported.owned[0].form).toBe('');
  expect(imported.owned[0].ability).toBe('');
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
  expect(cached).toMatchObject({ etag: '"sample-v1"', count: SAMPLE_DATA.length, hasData: true });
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
