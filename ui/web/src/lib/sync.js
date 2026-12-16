import {
  findSyncGist,
  createSyncGist,
  updateSyncGist,
  getGist,
  readStateFromGist,
  GistError,
} from './gist.js';
import { compareStates, isEmptyState, mergeStates } from './state.js';

export const AUTO_DEBOUNCE_MS = 1200;

/**
 * 로컬 상태(즉시 저장)와 GitHub 비공개 Gist 사이의 동기화를 담당한다.
 *
 * 상태 배지 상태값: 'disconnected' | 'synced' | 'syncing' | 'error'
 */
export class SyncManager {
  constructor({ getState, applyState, onStatus, onConflict, notify, getToken, setToken, getGistId, setGistId }) {
    this.getState = getState;
    this.applyState = applyState;
    this.onStatus = onStatus;
    this.onConflict = onConflict;
    this.notify = notify;
    this.setTokenStore = setToken;
    this.setGistIdStore = setGistId;
    this.token = getToken() || '';
    this.gistId = getGistId() || '';
    this.status = { state: 'disconnected', detail: '', at: null, error: '' };
    this.conflict = null;
    this.ready = false;
    this.pendingDirty = false;
    this.timer = null;
    this.queue = Promise.resolve();
    this.lastSyncedAt = null;
  }

  hasToken() {
    return Boolean(this.token);
  }

  getStatus() {
    return this.status;
  }

  _setStatus(state, detail = '', extra = {}) {
    this.status = { ...this.status, state, detail, ...extra };
    if (state !== 'error') this.status.error = '';
    if (this.onStatus) this.onStatus({ ...this.status });
  }

  _handleError(err) {
    const message = err instanceof GistError ? err.message : err?.message || '알 수 없는 오류가 발생했습니다.';
    this._setStatus('error', message, { at: this.lastSyncedAt, error: message });
    if (this.notify) this.notify(`동기화 실패: ${message}`, 'error');
  }

  _enqueue(task) {
    const wrapped = async () => {
      try {
        return await task();
      } catch (err) {
        this._handleError(err);
        return undefined;
      }
    };
    const run = this.queue.then(wrapped, wrapped);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  _rememberGist(gistId) {
    this.gistId = gistId;
    if (this.setGistIdStore) this.setGistIdStore(gistId);
  }

  _markSynced() {
    this.lastSyncedAt = Date.now();
    this._setStatus('synced', '', { at: this.lastSyncedAt, error: '' });
  }

  async init() {
    if (!this.token) {
      this._setStatus('disconnected');
      this.ready = true;
      return;
    }
    this.ready = false;
    await this._enqueue(() => this._reconcile('startup'));
    this.ready = true;
    if (this.pendingDirty) {
      this.pendingDirty = false;
      if (!this.conflict) this.scheduleUpload();
    }
  }

  async connect(rawToken) {
    const token = String(rawToken || '').trim();
    if (!token) {
      if (this.notify) this.notify('GitHub Personal Access Token을 입력해 주세요.', 'error');
      return false;
    }
    this._cancelTimer();
    this.token = token;
    this.setTokenStore(token);
    this._rememberGist('');
    this.conflict = null;
    this.pendingDirty = false;
    this.ready = false;
    await this._enqueue(() => this._reconcile('connect'));
    this.ready = true;
    if (this.pendingDirty) {
      this.pendingDirty = false;
      if (!this.conflict) this.scheduleUpload();
    }
    return true;
  }

  disconnect() {
    this._cancelTimer();
    this.token = '';
    this.setTokenStore(null);
    this._rememberGist('');
    this.conflict = null;
    this.pendingDirty = false;
    this.ready = true;
    this.lastSyncedAt = null;
    this._setStatus('disconnected');
    if (this.notify) this.notify('GitHub 연결을 해제했습니다. 로컬 데이터는 그대로 유지됩니다.');
  }

  _cancelTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** 로컬 상태가 바뀐 직후 호출: 디바운스 후 자동 업로드 */
  scheduleUpload() {
    if (!this.token || this.conflict) return;
    if (!this.ready) {
      this.pendingDirty = true;
      return;
    }
    this._cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this._enqueue(() => this._autoPush());
    }, AUTO_DEBOUNCE_MS);
  }

  async _autoPush() {
    if (!this.token || this.conflict) return;
    const snapshot = this.getState();
    this._setStatus('syncing', '변경 사항 저장 중…');
    await this._upload(snapshot);
  }

  async _findOrCreateGist(state) {
    if (this.gistId) return { id: this.gistId, created: false };
    const found = await findSyncGist(this.token);
    if (found) {
      this._rememberGist(found.id);
      return { id: found.id, created: false };
    }
    const created = await createSyncGist(this.token, state);
    if (!created || !created.id) throw new GistError('Gist 생성 응답에 id 가 없습니다.', 0);
    this._rememberGist(created.id);
    return { id: created.id, created: true };
  }

  async _upload(snapshot) {
    const target = await this._findOrCreateGist(snapshot);
    if (target.created) {
      this._finishUpload(snapshot);
      return;
    }
    try {
      await updateSyncGist(this.token, target.id, snapshot);
    } catch (err) {
      if (err instanceof GistError && err.status === 404 && target.id === this.gistId) {
        // 다른 곳에서 지워진 Gist → 다시 탐색/생성해서 한 번 더 시도
        this._rememberGist('');
        const retry = await this._findOrCreateGist(snapshot);
        if (!retry.created) await updateSyncGist(this.token, retry.id, snapshot);
      } else {
        throw err;
      }
    }
    this._finishUpload(snapshot);
  }

  async _uploadAndFinish(gistId, snapshot) {
    await updateSyncGist(this.token, gistId, snapshot);
    this._finishUpload(snapshot);
  }

  _finishUpload(snapshot) {
    const current = this.getState();
    if (current.updatedAt !== snapshot.updatedAt || compareStates(current, snapshot) !== 'equal') {
      // 업로드하는 동안 로컬이 또 바뀌었으면 이어서 다시 저장한다.
      if (!this.conflict && this.token) {
        if (!this.ready) {
          this.pendingDirty = true;
        } else {
          this._setStatus('syncing', '변경 사항 저장 중…');
          this._cancelTimer();
          this.scheduleUpload();
        }
      }
      return;
    }
    this._markSynced();
  }

  /**
   * Gist 를 확인해 로컬과 맞춘다.
   * reason: 'startup' | 'connect' | 'manual' | 'reconnect'
   */
  async _reconcile(reason) {
    if (!this.token) return;
    const verbose = reason === 'manual' || reason === 'connect';
    this._setStatus('syncing', verbose ? '원격 Gist와 비교 중…' : 'Gist 확인 중…');

    let gist = null;
    if (this.gistId) {
      try {
        gist = await getGist(this.token, this.gistId);
      } catch (err) {
        if (err instanceof GistError && err.status === 404) {
          this._rememberGist('');
          gist = null;
        } else {
          throw err;
        }
      }
    }
    if (!gist) {
      const found = await findSyncGist(this.token);
      if (found) {
        this._rememberGist(found.id);
        gist = await getGist(this.token, found.id);
      }
    }

    const local = this.getState();
    if (!gist) {
      const created = await createSyncGist(this.token, local);
      if (!created || !created.id) throw new GistError('Gist 생성 응답에 id 가 없습니다.', 0);
      this._rememberGist(created.id);
      this.conflict = null;
      this._markSynced();
      if (this.notify) {
        this.notify(
          verbose
            ? '비공개 Gist를 새로 만들고 현재 데이터를 저장했습니다.'
            : '비공개 Gist를 새로 만들었습니다.',
          'success',
        );
      }
      return;
    }

    const remote = await readStateFromGist(this.token, gist);
    if (!remote) {
      // 상태 파일이 없거나 형식이 깨진 Gist → 로컬 데이터로 상태 파일을 만든다.
      this._setStatus('syncing', 'Gist에 저장 중…');
      await this._uploadAndFinish(gist.id, local);
      if (verbose && this.notify) this.notify('Gist에 상태 파일을 새로 저장했습니다.', 'success');
      return;
    }

    const comparison = compareStates(local, remote);
    if (comparison === 'equal') {
      this.conflict = null;
      this._markSynced();
      if (verbose && this.notify) this.notify('이미 최신 상태입니다.');
      return;
    }
    if (isEmptyState(local) && !isEmptyState(remote)) {
      // 이 기기에는 아직 데이터가 없으므로 원격을 그대로 받아들인다.
      this.conflict = null;
      this.applyState(remote);
      this._markSynced();
      if (this.notify) this.notify('원격 Gist의 데이터를 불러왔습니다.', 'success');
      return;
    }
    if (comparison === 'remote-newer' || (verbose && comparison === 'different')) {
      this.conflict = { remoteState: remote, gistId: gist.id };
      this._setStatus('syncing', '원격 변경 확인 필요');
      if (this.onConflict) this.onConflict({ local, remote });
      return;
    }
    // 로컬이 더 최신 → Gist 에 저장
    this._setStatus('syncing', 'Gist에 저장 중…');
    await this._uploadAndFinish(gist.id, local);
    if (verbose && this.notify) this.notify('Gist에 최신 데이터를 저장했습니다.', 'success');
  }

  manualSync() {
    if (!this.token) {
      if (this.notify) this.notify('GitHub 토큰을 연결하면 비공개 Gist로 동기화할 수 있습니다.');
      return Promise.resolve(false);
    }
    this._cancelTimer();
    return this._enqueue(() => this._reconcile('manual')).then(() => true);
  }

  async resolveConflict(choice) {
    const conflict = this.conflict;
    if (!conflict) return;
    this.conflict = null;
    const remote = conflict.remoteState;
    const gistId = conflict.gistId;

    if (choice === 'cancel') {
      this._setStatus('error', '원격 변경을 확인하지 않았습니다.', {
        at: this.lastSyncedAt,
        error: '원격 변경을 확인하지 않았습니다.',
      });
      return;
    }

    await this._enqueue(async () => {
      if (choice === 'remote') {
        this.applyState(remote);
        this._markSynced();
        if (this.notify) this.notify('원격 Gist 데이터로 덮어썼습니다.', 'success');
      } else if (choice === 'merge') {
        const latestLocal = this.getState();
        const merged = mergeStates(latestLocal, remote);
        this.applyState(merged);
        this._setStatus('syncing', '병합 결과 저장 중…');
        await this._uploadAndFinish(gistId, merged);
        if (this.notify) this.notify('원격 데이터와 병합해 Gist에 저장했습니다.', 'success');
      } else if (choice === 'local') {
        const latestLocal = this.getState();
        this._setStatus('syncing', '로컬 데이터 저장 중…');
        await this._uploadAndFinish(gistId, latestLocal);
        if (this.notify) this.notify('로컬 데이터로 Gist를 갱신했습니다.', 'success');
      }
      if (this.pendingDirty && !this.conflict) {
        this.pendingDirty = false;
        this.scheduleUpload();
      }
    });
  }

  handleNetworkChange(online) {
    if (!this.token) return;
    if (!online) {
      this._setStatus('error', '오프라인 상태입니다.', {
        at: this.lastSyncedAt,
        error: '오프라인 상태입니다.',
      });
      return;
    }
    if (this.status.state === 'error' || this.pendingDirty) {
      this._enqueue(() => this._reconcile('reconnect'));
    }
  }
}
