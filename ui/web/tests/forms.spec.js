import { test, expect } from '@playwright/test';
import { mockPokemonData, SAMPLE_DATA, evalLocalState } from './helpers.js';

// 폼 정책 규칙(shared/form_curation.json)이 화면과 데이터 파이프라인에서
// 같은 결과를 내는지 확인하는 테스트.

test('④ 예전 데이터의 통합 대상 id 는 기본 종 + 폼/특수 특성으로 옮겨진다', async ({ page }) => {
  await mockPokemonData(page.context());
  await page.addInitScript(() => {
    localStorage.setItem(
      'pd:state:v1',
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        owned: [
          { uid: 'legacy-cap', speciesId: 10094, nickname: '옛모자피카', level: 20 },
          { uid: 'legacy-bond', speciesId: 10116, nickname: '옛유대개굴', level: 40 },
          { uid: 'legacy-magearna', speciesId: 10147, nickname: '옛마기아나', level: 50 },
        ],
        favorites: [10147],
        caught: [10094, 10116],
      }),
    );
  });

  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');
  await page.getByTestId('tab-owned').click();

  const cards = page.getByTestId('owned-card');
  await expect(cards).toHaveCount(3);
  const cap = page.locator('article[data-uid="legacy-cap"]');
  await expect(cap).toContainText('피카츄');
  await expect(cap.getByTestId('owned-form-display')).toContainText('오리지널캡');
  const bond = page.locator('article[data-uid="legacy-bond"]');
  await expect(bond).toContainText('개굴닌자');
  await expect(bond.getByTestId('owned-ability-display')).toContainText('유대변화');
  const magearna = page.locator('article[data-uid="legacy-magearna"]');
  await expect(magearna).toContainText('마기아나');
  await expect(magearna.getByTestId('owned-form-display')).toContainText('500년 전의 색');

  // 저장이 한 번 일어나면 상태도 기본 종 id 로 정리된다
  await page.getByTestId('tab-dex').click();
  await page.locator('[data-testid="pokemon-card"][data-id="133"] [data-testid="fav-133"]').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pd:state:v1')))).not.toBeNull();
  const state = await evalLocalState(page);
  expect(state.owned.map((entry) => entry.speciesId).sort()).toEqual([25, 658, 801]);
  expect(state.owned.find((entry) => entry.uid === 'legacy-cap')?.form).toBe('original-cap');
  expect(state.owned.find((entry) => entry.uid === 'legacy-bond')?.ability).toBe('battle-bond');
  expect(state.caught).toEqual([25, 658]);
  expect(state.favorites).toEqual([133, 801]);
});

test('⑤ batch 가 정리해 둔 데이터(curation 메타)도 화면에서 같은 모습이 된다', async ({ page }) => {
  // batch 는 제외·통합을 이미 끝낸 뒤, 합쳐진 폼 선택지를 curation 에 담아 내보낸다.
  const capSlugs = [
    ['original-cap', '오리지널캡', 10094],
    ['hoenn-cap', '호연캡', 10095],
    ['sinnoh-cap', '신오캡', 10096],
    ['unova-cap', '하나캡', 10097],
    ['kalos-cap', '칼로스캡', 10098],
    ['alola-cap', '알로라캡', 10099],
    ['partner-cap', '너로정했다캡', 10148],
    ['world-cap', '월드캡', 10160],
  ];
  const mergedIds = new Set([...capSlugs.map(([, , id]) => id), 10116, 10151, 10147, 10192]);
  const excludedIds = new Set([10034, 10196, 10085, 10143, 10264, 10271, 10118]);
  const prepared = SAMPLE_DATA.filter((p) => !mergedIds.has(Number(p.id)) && !excludedIds.has(Number(p.id))).map((p) => {
    if (p.id === 25) {
      return {
        ...p,
        curation: {
          displayName: '피카츄',
          forms: capSlugs.map(([id, label, sourceId]) => ({
            id,
            label,
            slug: `pikachu-${id}`,
            artwork: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${sourceId}.png`,
          })),
        },
      };
    }
    if (p.id === 658) {
      return { ...p, curation: { displayName: '개굴닌자', abilities: ['battle-bond'] } };
    }
    if (p.id === 10061) {
      return { ...p, curation: { displayName: '플라엣테 (영원의 꽃)' } };
    }
    if (p.id === 6) {
      return { ...p, curation: { displayName: '리자몽', canGmax: true } };
    }
    return p;
  });

  await mockPokemonData(page.context(), { data: prepared });
  await page.goto('/');
  await expect(page.getByTestId('result-count')).toContainText('전체 29마리');
  await expect(page.getByTestId('pokemon-card')).toHaveCount(29);
  // 이미 정리된 데이터에는 뺄 폼이 없으므로 제외 수 표시가 없다
  await expect(page.getByTestId('data-source')).not.toContainText('HOME 폼');

  await expect(page.locator('[data-testid="pokemon-card"][data-id="10061"] .card-name')).toHaveText(
    '플라엣테 (영원의 꽃)',
  );

  // batch 가 넣은 폼 이름도 검색에 걸린다
  await page.getByTestId('search-input').fill('오리지널캡');
  await expect(page.getByTestId('result-count')).toContainText('검색 결과 1마리');
  await page.getByTestId('search-input').fill('');

  // batch 가 넣은 폼 선택지로도 모자 폼이 보인다
  await page.locator('[data-testid="pokemon-card"][data-id="25"] .card-hit').click();
  await expect(page.getByTestId('detail-form-section').getByRole('button')).toHaveCount(9);
  await page.getByTestId('detail-form-world-cap').click();
  await expect(page.getByTestId('detail-selected-form')).toContainText('월드캡');
  await page.getByTestId('detail-close').click();

  // batch 가 넣은 특수 특성·거다이맥스 플래그도 그대로 읽는다
  await page.getByTestId('search-input').fill('개굴닌자');
  await page.locator('[data-testid="pokemon-card"][data-id="658"] .card-hit').click();
  await expect(page.locator('[data-testid="ability-item"][data-special="1"]')).toContainText('유대변화');
  await page.getByTestId('detail-close').click();

  await page.getByTestId('search-input').fill('리자몽');
  await page.locator('[data-testid="pokemon-card"][data-id="6"] .card-hit').click();
  await expect(page.getByTestId('detail-gmax')).toHaveText('가능');
});
