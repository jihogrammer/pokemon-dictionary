import { test, expect } from '@playwright/test';
import {
  BASE_URL,
  STATE_FILE,
  GIST_DESCRIPTION,
  mockPokemonData,
  createGistStore,
  mockGistApi,
  evalLocalState,
} from './helpers.js';

const TOKEN = 'ghp_test_token_1234';

function makeOwnedEntry(overrides = {}) {
  return {
    uid: 'u-default',
    speciesId: 25,
    nickname: '',
    location: '',
    level: null,
    gender: '',
    nature: '',
    evs: { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 },
    moves: ['', '', '', ''],
    memo: '',
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('③ 비공개 Gist 생성·자동 디바운스 업로드·다른 기기에서 같은 PAT로 불러오기', async ({ browser }) => {
  const store = createGistStore(TOKEN);

  // 기기 A
  const contextA = await browser.newContext();
  await mockPokemonData(contextA);
  await mockGistApi(contextA, store);
  const pageA = await contextA.newPage();
  const errorsA = [];
  pageA.on('pageerror', (err) => errorsA.push(err.message));
  await pageA.goto(BASE_URL);
  await expect(pageA.getByTestId('result-count')).toContainText('전체 13마리');
  await expect(pageA.getByTestId('sync-status')).toHaveText('미연결');

  // 토큰 없이 지금 동기화 → 설정 안내
  await pageA.getByTestId('sync-now').click();
  const settings = pageA.getByTestId('settings-modal');
  await expect(settings).toBeVisible();
  await expect(pageA.getByTestId('token-guide')).toContainText('Gists');
  await expect(pageA.getByTestId('token-guide')).toContainText('gist');
  await expect(pageA.getByTestId('token-guide')).toContainText('public: false');

  // 연결: 응답을 잠깐 지연시켜 '동기화 중…' 배지도 확인
  store.latencyMs = 450;
  await pageA.getByTestId('pat-input').fill(TOKEN);
  await pageA.getByTestId('pat-connect').click();
  await expect(pageA.getByTestId('sync-status')).toHaveText('동기화 중…');
  await expect(pageA.getByTestId('sync-status')).toHaveText('동기화됨', { timeout: 10_000 });
  store.latencyMs = 0;

  // 비공개 Gist 가 정확한 이름/설명/파일로 하나 생성됨
  expect(store.gists.size).toBe(1);
  const gist = store.lastGist();
  expect(gist.public).toBe(false);
  expect(gist.description).toBe(GIST_DESCRIPTION);
  expect(gist.files[STATE_FILE]).toBeTruthy();
  const createReq = store.requestsOf('POST').find((r) => r.path === '/gists');
  expect(createReq.body.public).toBe(false);
  expect(createReq.body.description).toBe(GIST_DESCRIPTION);
  expect(createReq.body.files[STATE_FILE]).toBeTruthy();
  const getList = store.requestsOf('GET').find((r) => r.path.startsWith('/gists?per_page=100'));
  expect(getList).toBeTruthy();

  // PAT 는 브라우저 localStorage 에만 저장
  expect(await pageA.evaluate(() => localStorage.getItem('pd:githubToken'))).toBe(TOKEN);
  await expect(pageA.getByTestId('connected-token')).toContainText('••••1234');
  await expect(pageA.getByTestId('gist-info')).toContainText(gist.id);
  await expect(pageA.getByTestId('pat-input')).toHaveValue('');
  await pageA.getByTestId('settings-close').click();

  // 보유 추가 → 1.2초 디바운스 자동 업로드
  await pageA.locator('[data-testid="pokemon-card"][data-id="133"] .card-hit').click();
  await pageA.getByTestId('add-owned').click();
  await pageA.getByTestId('owned-nickname').fill('이브이홈');
  await pageA.getByTestId('owned-level').fill('42');
  await pageA.getByTestId('location-HOME').click();
  await pageA.getByTestId('owned-save').click();
  await pageA.getByTestId('detail-close').click();

  await expect
    .poll(() => JSON.parse(gist.files[STATE_FILE]).owned.length, { timeout: 10_000 })
    .toBe(1);
  const uploaded = JSON.parse(gist.files[STATE_FILE]);
  expect(uploaded.owned[0]).toMatchObject({
    speciesId: 133,
    nickname: '이브이홈',
    level: 42,
    location: 'HOME',
  });
  expect(uploaded.caught).toContain(133);
  await expect(pageA.getByTestId('sync-status')).toHaveText('동기화됨');
  expect(store.requestsOf('PATCH').length).toBeGreaterThanOrEqual(1);

  // 즐겨찾기 변경 → 다시 자동 업로드
  await pageA.getByTestId('fav-133').click();
  await expect.poll(() => JSON.parse(gist.files[STATE_FILE]).favorites).toEqual([133]);

  // 수동 지금 동기화 (최신 상태 확인)
  await pageA.getByTestId('sync-now').click();
  await expect(pageA.getByTestId('sync-status')).toHaveText('동기화됨');
  await expect(pageA.getByTestId('toast')).toContainText('이미 최신 상태입니다');

  // 기기 B: 완전히 새 context(빈 localStorage/IndexedDB), 같은 PAT
  const contextB = await browser.newContext();
  await mockPokemonData(contextB);
  await mockGistApi(contextB, store);
  const pageB = await contextB.newPage();
  const errorsB = [];
  pageB.on('pageerror', (err) => errorsB.push(err.message));
  await pageB.goto(BASE_URL);
  await expect(pageB.getByTestId('result-count')).toContainText('전체 13마리');
  expect(await pageB.evaluate(() => localStorage.getItem('pd:state:v1'))).toBeNull();

  await pageB.getByTestId('open-settings').click();
  await pageB.getByTestId('pat-input').fill(TOKEN);
  await pageB.getByTestId('pat-connect').click();
  await expect(pageB.getByTestId('sync-status')).toHaveText('동기화됨');
  // 로컬이 비어 있어 충돌 없이 원격을 그대로 받는다
  await expect(pageB.getByTestId('conflict-modal')).toHaveCount(0);
  expect(store.gists.size).toBe(1);
  await pageB.getByTestId('settings-close').click();

  await expect(pageB.getByTestId('owned-count')).toHaveText('1');
  await pageB.getByTestId('tab-owned').click();
  await expect(pageB.getByTestId('owned-card')).toContainText('이브이홈');
  await expect(pageB.getByTestId('owned-card')).toContainText('HOME');
  await expect(pageB.getByTestId('owned-card')).toContainText('Lv.42');
  await pageB.getByTestId('tab-dex').click();
  await expect(pageB.getByTestId('fav-133')).toHaveText('★');
  await expect(pageB.getByTestId('fav-133')).toHaveAttribute('aria-pressed', 'true');
  const stateB = await evalLocalState(pageB);
  expect(stateB.favorites).toEqual([133]);
  expect(stateB.caught).toContain(133);

  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
  await contextA.close();
  await contextB.close();
});

test('④ 원격이 더 최신일 때 덮어쓰기 전 확인: 병합·원격 덮어쓰기·나중에·로컬 유지', async ({ browser }) => {
  const token = 'ghp_conflict_token_9999';
  const store = createGistStore(token);
  const now = Date.now();
  const localState = {
    version: 1,
    updatedAt: new Date(now - 120_000).toISOString(),
    owned: [makeOwnedEntry({ uid: 'local-1', speciesId: 25, nickname: '로컬피카', location: 'HOME', level: 50, updatedAt: new Date(now - 120_000).toISOString() })],
    favorites: [25],
    caught: [25],
  };
  const remoteState = {
    version: 1,
    updatedAt: new Date(now + 60_000).toISOString(),
    owned: [makeOwnedEntry({ uid: 'remote-1', speciesId: 133, nickname: '원격이브이', location: 'GO', level: 20, updatedAt: new Date(now + 60_000).toISOString() })],
    favorites: [133],
    caught: [133],
  };
  store.seedGist({ id: 'gist-remote01', state: remoteState, updatedAt: new Date(now + 60_000).toISOString() });

  const context = await browser.newContext();
  await mockPokemonData(context);
  await mockGistApi(context, store);
  await context.addInitScript(
    ({ state, storedToken }) => {
      localStorage.setItem('pd:state:v1', JSON.stringify(state));
      localStorage.setItem('pd:githubToken', storedToken);
    },
    { state: localState, storedToken: token },
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(BASE_URL);

  // 시작 시 원격이 더 최신 → 덮어쓰기 전에 확인 모달
  const modal = page.getByTestId('conflict-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('conflict-title')).toContainText('원격 Gist가 이 기기보다 최신입니다');
  await expect(page.getByTestId('conflict-remote-info')).toContainText('보유 1마리');
  await expect(page.getByTestId('conflict-local-info')).toContainText('보유 1마리');
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-detail', '원격 변경 확인 필요');

  // 선택 전에는 어느 쪽도 덮어쓰지 않는다
  expect(store.requestsOf('PATCH')).toHaveLength(0);
  expect(store.getState('gist-remote01').owned[0].nickname).toBe('원격이브이');
  expect((await evalLocalState(page)).owned[0].nickname).toBe('로컬피카');

  // 1) 병합: 양쪽 보유·즐겨찾기·수집 합집합 후 Gist 업로드
  await page.getByTestId('conflict-merge').click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('sync-status')).toHaveText('동기화됨');
  const merged = await evalLocalState(page);
  expect(merged.owned.map((o) => o.nickname).sort()).toEqual(['로컬피카', '원격이브이'].sort());
  expect(merged.favorites).toEqual([25, 133]);
  expect(merged.caught).toEqual([25, 133]);
  expect(store.requestsOf('PATCH').length).toBeGreaterThanOrEqual(1);
  const mergedRemote = store.getState('gist-remote01');
  expect(mergedRemote.owned.map((o) => o.nickname).sort()).toEqual(['로컬피카', '원격이브이'].sort());
  expect(mergedRemote.favorites).toEqual([25, 133]);

  // 2) 다시 원격이 최신 → 수동 동기화에서 확인 모달 → 원격으로 덮어쓰기
  const remote2 = {
    ...mergedRemote,
    updatedAt: new Date(now + 120_000).toISOString(),
    owned: [
      ...mergedRemote.owned,
      makeOwnedEntry({ uid: 'remote-2', speciesId: 150, nickname: '원격뮤츠', location: 'S/V', level: 100, updatedAt: new Date(now + 120_000).toISOString() }),
    ],
    favorites: [25, 133, 150],
    caught: [25, 133, 150],
  };
  store.setRemoteState('gist-remote01', remote2, new Date(now + 120_000).toISOString());
  const patchBeforeRemoteChoice = store.requestsOf('PATCH').length;
  await page.getByTestId('sync-now').click();
  await expect(modal).toBeVisible();
  await page.getByTestId('conflict-remote').click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('sync-status')).toHaveText('동기화됨');
  const overwritten = await evalLocalState(page);
  expect(overwritten.owned.map((o) => o.nickname)).toContain('원격뮤츠');
  expect(overwritten.favorites).toEqual([25, 133, 150]);
  expect(overwritten.caught).toEqual([25, 133, 150]);
  expect(store.requestsOf('PATCH')).toHaveLength(patchBeforeRemoteChoice);

  // 3) 원격 변경을 '나중에' → 덮어쓰지 않고 오류 배지, 다시 동기화 → '로컬 유지 (업로드)'
  const remote3 = {
    ...remote2,
    updatedAt: new Date(now + 180_000).toISOString(),
    favorites: [25, 133, 150, 6],
    caught: [25, 133, 150, 6],
  };
  store.setRemoteState('gist-remote01', remote3, new Date(now + 180_000).toISOString());
  await page.getByTestId('sync-now').click();
  await expect(modal).toBeVisible();
  await page.getByTestId('conflict-cancel').click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('sync-status')).toHaveText('오프라인·오류');
  expect((await evalLocalState(page)).favorites).not.toContain(6);
  expect(store.getState('gist-remote01').favorites).toContain(6);

  await page.getByTestId('sync-now').click();
  await expect(modal).toBeVisible();
  const patchBeforeLocalChoice = store.requestsOf('PATCH').length;
  await page.getByTestId('conflict-local').click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('sync-status')).toHaveText('동기화됨');
  expect(store.requestsOf('PATCH').length).toBeGreaterThan(patchBeforeLocalChoice);
  const localKept = await evalLocalState(page);
  expect(localKept.favorites).not.toContain(6);
  expect(store.getState('gist-remote01').favorites).toEqual(localKept.favorites);

  expect(errors).toEqual([]);
  await context.close();
});

test('⑤ 잘못된 토큰 오류 배지와 연결 해제', async ({ page }) => {
  const store = createGistStore(TOKEN);
  await mockPokemonData(page.context());
  await mockGistApi(page.context(), store);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.getByTestId('open-settings').click();
  await page.getByTestId('pat-input').fill('ghp_wrong_token');
  await page.getByTestId('pat-connect').click();
  await expect(page.getByTestId('sync-status')).toHaveText('오프라인·오류');
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-status', 'error');
  await expect(page.getByTestId('sync-detail')).toContainText('토큰이 유효하지 않습니다');
  await expect(page.getByTestId('gist-info')).toContainText('토큰이 유효하지 않습니다');

  // 연결 해제: 토큰 삭제, 배지 미연결, 로컬 데이터는 유지
  await page.getByTestId('pat-disconnect').click();
  await expect(page.getByTestId('sync-status')).toHaveText('미연결');
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-status', 'disconnected');
  expect(await page.evaluate(() => localStorage.getItem('pd:githubToken'))).toBeNull();
  await expect(page.getByTestId('pat-disconnect')).toBeHidden();
  await expect(page.getByTestId('pat-connect')).toContainText('연결 및 동기화');
  expect(errors).toEqual([]);
});
