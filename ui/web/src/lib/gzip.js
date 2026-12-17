export class UnsupportedGzipError extends Error {
  constructor() {
    super('DecompressionStream(gzip)을 지원하지 않는 브라우저입니다.');
    this.name = 'UnsupportedGzipError';
  }
}

/** 해제한 데이터가 허용 크기를 넘었을 때. 탭을 죽이지 않고 오류 화면을 보여 주기 위한 신호. */
export class PayloadTooLargeError extends Error {
  constructor(limitBytes) {
    super(`데이터 파일이 너무 큽니다(${(limitBytes / 1048576).toFixed(0)}MB 초과).`);
    this.name = 'PayloadTooLargeError';
    this.limitBytes = limitBytes;
  }
}

/** 도감 하나를 화면에 올리기 위해 허용하는 최대 바이트. 넘으면 파싱하지 않는다. */
export const DEFAULT_MAX_BYTES = 48 * 1024 * 1024;

/**
 * gzip 바이트를 UTF-8 문자열로 해제한다.
 * 브라우저 내장 DecompressionStream('gzip')을 사용한다.
 *
 * iOS Safari 는 한 번에 큰 문자열을 만들다가 탭 프로세스가 죽고, 그 뒤로 같은
 * 페이지를 다시 열다 또 죽어 "문제가 반복되어 이 웹페이지가 다시 로드되었습니다"
 * 를 띄운다. 그래서 해제하면서 크기를 세고, 한도를 넘으면 즉시 멈춘다.
 */
export async function decompressGzip(buffer, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (typeof DecompressionStream !== 'function') {
    throw new UnsupportedGzipError();
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new PayloadTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* 이미 끝났으면 무시 */
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export function utf8ByteLength(text) {
  return new TextEncoder().encode(text).byteLength;
}
