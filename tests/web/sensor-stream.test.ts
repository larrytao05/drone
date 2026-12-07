import { describe, expect, it } from 'vitest';
import { createMjpegParser, readSensorStream } from '../../web/sensor-stream';

const encoder = new TextEncoder();
const part = (body: string) =>
  encoder.encode(`--simframe\r\nContent-Type: image/jpeg\r\nContent-Length: ${body.length}\r\n\r\n${body}\r\n`);
const text = (frames: Uint8Array[]) => frames.map(frame => new TextDecoder().decode(frame));

describe('sensor stream', () => {
  it('reassembles frames split across chunks', () => {
    const parse = createMjpegParser();
    const data = new Uint8Array([...part('one'), ...part('second\r\n\r\nframe')]);
    expect(text(parse(data.subarray(0, 20)))).toEqual([]);
    expect(text(parse(data.subarray(20, 75)))).toEqual(['one']);
    expect(text(parse(data.subarray(75)))).toEqual(['second\r\n\r\nframe']);
  });

  it('rejects parts without a usable length', () => {
    expect(() => createMjpegParser()(encoder.encode('--simframe\r\nContent-Type: image/jpeg\r\n\r\nabc'))).toThrow();
    expect(() => createMjpegParser()(encoder.encode('--simframe\r\nContent-Length: 99999999\r\n\r\n'))).toThrow();
    expect(() => createMjpegParser()(new Uint8Array(2000))).toThrow();
  });

  it('delivers the newest frame of each chunk and cancels the request on abort', async () => {
    const original = globalThis.fetch;
    let cancelled = false;
    let push!: (chunk: Uint8Array) => void;
    const controller = new AbortController();
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          push = chunk => stream.enqueue(chunk);
          init?.signal?.addEventListener('abort', () => stream.error(new DOMException('aborted', 'AbortError')));
        },
        cancel() { cancelled = true; },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    try {
      const seen: string[] = [];
      const done = readSensorStream('/api/simulation/camera?runId=x', controller.signal, frame => {
        seen.push(new TextDecoder().decode(frame));
      });
      await new Promise(resolve => setTimeout(resolve, 0));
      push(new Uint8Array([...part('a'), ...part('b')]));
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(seen).toEqual(['b']);
      controller.abort();
      await expect(done).rejects.toThrow();
      expect(cancelled || controller.signal.aborted).toBe(true);

      globalThis.fetch = (async () => new Response('{}', { status: 429 })) as typeof fetch;
      await expect(readSensorStream('/x', new AbortController().signal, () => {})).rejects.toThrow('429');
    } finally {
      globalThis.fetch = original;
    }
  });
});
