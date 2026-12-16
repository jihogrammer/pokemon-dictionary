export class UnsupportedGzipError extends Error {
  constructor() {
    super('DecompressionStream(gzip)을 지원하지 않는 브라우저입니다.');
    this.name = 'UnsupportedGzipError';
  }
}

/**
 * gzip 바이트를 UTF-8 문자열로 해제한다.
 * 브라우저 내장 DecompressionStream('gzip')을 사용한다.
 */
export async function decompressGzip(buffer) {
  if (typeof DecompressionStream !== 'function') {
    throw new UnsupportedGzipError();
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export function utf8ByteLength(text) {
  return new TextEncoder().encode(text).byteLength;
}
