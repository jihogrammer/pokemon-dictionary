import { normalizeState } from './state.js';

export const GITHUB_API = 'https://api.github.com';
export const GIST_DESCRIPTION = 'pokemon-dictionary-sync';
export const STATE_FILE = 'pokemon-dictionary-state.json';

export class GistError extends Error {
  constructor(message, status = 0, apiMessage = '') {
    super(message);
    this.name = 'GistError';
    this.status = status;
    this.apiMessage = apiMessage;
  }
}

function friendlyMessage(status, apiMessage, tokenMissing) {
  if (tokenMissing) return 'GitHub 토큰을 먼저 입력해 주세요.';
  if (status === 0) return '네트워크에 연결할 수 없습니다.';
  if (status === 401) return '토큰이 유효하지 않습니다. PAT를 확인해 주세요.';
  if (status === 403) return '권한이 없거나 요청 한도를 초과했습니다. gist 권한을 확인해 주세요.';
  if (status === 404) return 'Gist를 찾을 수 없습니다.';
  if (status === 422) return 'Gist 요청 형식이 올바르지 않습니다.';
  return `GitHub API 오류 (HTTP ${status})${apiMessage ? `: ${apiMessage}` : ''}`;
}

async function githubFetch(token, pathOrUrl, options = {}) {
  if (!token) throw new GistError(friendlyMessage(0, '', true), 0);
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GITHUB_API}${pathOrUrl}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (options.body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, { method: options.method || 'GET', headers, body: options.body });
  } catch {
    throw new GistError(friendlyMessage(0, ''), 0);
  }
  if (!res.ok) {
    let apiMessage = '';
    try {
      const data = await res.json();
      apiMessage = data?.message || '';
    } catch {
      /* ignore */
    }
    throw new GistError(friendlyMessage(res.status, apiMessage), res.status, apiMessage);
  }
  if (res.status === 204) return null;
  try {
    return await res.json();
  } catch {
    throw new GistError('GitHub 응답을 해석하지 못했습니다.', res.status);
  }
}

export function serializeGistState(state) {
  return JSON.stringify(state, null, 2);
}

/**
 * 내 Gist 목록에서 전용 동기화 Gist 를 찾는다.
 * description 이 'pokemon-dictionary-sync' 이거나 상태 파일을 가진 Gist.
 */
export async function findSyncGist(token) {
  let best = null;
  for (let page = 1; page <= 5; page++) {
    const list = await githubFetch(token, `/gists?per_page=100&page=${page}`);
    if (!Array.isArray(list)) break;
    for (const gist of list) {
      if (!gist || !gist.id) continue;
      const hasFile = Boolean(gist.files && gist.files[STATE_FILE]);
      const hasDescription = gist.description === GIST_DESCRIPTION;
      if (!hasFile && !hasDescription) continue;
      const score = (hasDescription ? 2 : 0) + (hasFile ? 1 : 0);
      const updated = Date.parse(gist.updated_at || gist.created_at || 0) || 0;
      if (
        !best ||
        score > best.score ||
        (score === best.score && updated > best.updated)
      ) {
        best = { gist, score, updated };
      }
    }
    if (list.length < 100) break;
  }
  return best ? best.gist : null;
}

export async function createSyncGist(token, state) {
  const body = {
    description: GIST_DESCRIPTION,
    public: false,
    files: {
      [STATE_FILE]: { content: serializeGistState(state) },
    },
  };
  return githubFetch(token, '/gists', { method: 'POST', body: JSON.stringify(body) });
}

export async function updateSyncGist(token, gistId, state) {
  const body = {
    description: GIST_DESCRIPTION,
    files: {
      [STATE_FILE]: { content: serializeGistState(state) },
    },
  };
  return githubFetch(token, `/gists/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function getGist(token, gistId) {
  return githubFetch(token, `/gists/${encodeURIComponent(gistId)}`);
}

function parseStateContent(content) {
  if (!content || typeof content !== 'string') return null;
  try {
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.owned) && !Array.isArray(parsed.favorites) && !Array.isArray(parsed.caught)) {
      return null;
    }
    return normalizeState(parsed);
  } catch {
    return null;
  }
}

/**
 * Gist 응답에서 상태 파일을 읽어 정규화된 상태로 돌려준다.
 * 1MB 를 넘어 잘린(truncated) 파일은 raw_url 에서 토큰으로 다시 받는다.
 */
export async function readStateFromGist(token, gist) {
  const file = gist?.files?.[STATE_FILE];
  if (!file) return null;
  let content = file.content || '';
  if (file.truncated && file.raw_url) {
    let res;
    try {
      res = await fetch(file.raw_url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
      });
    } catch {
      throw new GistError('Gist 파일을 내려받지 못했습니다. 네트워크를 확인해 주세요.', 0);
    }
    if (!res.ok) {
      throw new GistError(friendlyMessage(res.status, ''), res.status);
    }
    content = await res.text();
  }
  return parseStateContent(content);
}
