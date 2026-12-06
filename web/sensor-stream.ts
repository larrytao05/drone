/** Splits the bridge's multipart/x-mixed-replace body into JPEG frames. */

const headerEnd = new Uint8Array([13, 10, 13, 10]);
const maxHeaderBytes = 1024;
const maxFrameBytes = 2 * 1024 * 1024;

function indexOf(data: Uint8Array, pattern: Uint8Array): number {
  outer: for (let i = 0; i <= data.length - pattern.length; i++) {
    for (let j = 0; j < pattern.length; j++) {
      if (data[i + j] !== pattern[j]) continue outer;
    }
    return i;
  }
  return -1;
}

export function createMjpegParser(): (chunk: Uint8Array) => Uint8Array[] {
  let buffer = new Uint8Array(0);
  return chunk => {
    const joined = new Uint8Array(buffer.length + chunk.length);
    joined.set(buffer);
    joined.set(chunk, buffer.length);
    buffer = joined;
    const frames: Uint8Array[] = [];
    for (;;) {
      const end = indexOf(buffer, headerEnd);
      if (end < 0) {
        if (buffer.length > maxHeaderBytes) throw new Error('Sensor stream part has no header.');
        return frames;
      }
      const match = /content-length:\s*(\d+)/i.exec(new TextDecoder('latin1').decode(buffer.subarray(0, end)));
      const length = match ? Number(match[1]) : NaN;
      if (!(length > 0 && length <= maxFrameBytes)) throw new Error('Sensor stream part has no valid length.');
      const start = end + headerEnd.length;
      // Each part ends with CRLF after the image.
      if (buffer.length < start + length + 2) return frames;
      frames.push(buffer.slice(start, start + length));
      buffer = buffer.subarray(start + length + 2);
    }
  };
}

/** Reads sensor frames until the signal aborts or the bridge ends the stream. */
export async function readSensorStream(
  url: string,
  signal: AbortSignal,
  onFrame: (jpeg: Uint8Array) => void,
): Promise<void> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error(`Sensor video unavailable (${response.status}).`);
  const reader = response.body.getReader();
  const parse = createMjpegParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const frames = parse(value);
      // Only the newest frame of a chunk is worth drawing.
      if (frames.length > 0) onFrame(frames[frames.length - 1]!);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
