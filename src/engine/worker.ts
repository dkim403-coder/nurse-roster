import loadHighs from 'highs';
import wasmUrl from 'highs/runtime?url';
import type { GenerateInput, GenerateOutput } from './generate.ts';
import { generate } from './generate.ts';

export type WorkerMessage =
  | { type: 'progress'; stage: string; frac: number }
  | { type: 'done'; output: GenerateOutput }
  | { type: 'error'; message: string };

const post = (m: WorkerMessage) => self.postMessage(m);

self.onmessage = async (e: MessageEvent<GenerateInput>) => {
  try {
    const output = await generate(e.data, () => loadHighs({ locateFile: () => wasmUrl }), (stage, frac) => post({ type: 'progress', stage, frac }));
    post({ type: 'done', output });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
