import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenerateOutput } from '../engine/generate.ts';
import type { WorkerMessage } from '../engine/worker.ts';
import type { Config, Roster } from '../core/types.ts';

export interface Job { n: number; stage: string; frac: number; state: 'wait' | 'run' | 'ok' | 'fail' | 'error'; message?: string }

/** 후보안마다 Web Worker를 하나씩 띄운다. 동시에 도는 수는 CPU에 맞춰 제한한다. */
export function useGenerator(onResult: (n: number, out: GenerateOutput) => void) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const workers = useRef(new Set<Worker>());
  const cb = useRef(onResult);
  cb.current = onResult;
  const stop = useCallback(() => {
    for (const w of workers.current) w.terminate();
    workers.current.clear();
    setJobs((j) => (j.some((x) => x.state === 'run' || x.state === 'wait') ? [] : j));
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback((cfg: Config, locks: Roster | undefined, count: number) => {
    stop();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
    setJobs(Array.from({ length: count }, (_, n) => ({ n, stage: '대기', frac: 0, state: 'wait' })));
    let next = 0;
    const launch = () => {
      if (next >= count) return;
      const n = next++;
      const set = (p: Partial<Job>) => setJobs((j) => j.map((x) => (x.n === n ? { ...x, ...p } : x)));
      const w = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' });
      workers.current.add(w);
      const finish = (p: Partial<Job>) => { w.terminate(); workers.current.delete(w); set(p); launch(); };
      set({ state: 'run', stage: '준비' });
      w.onmessage = (e: MessageEvent<WorkerMessage>) => {
        const m = e.data;
        if (m.type === 'progress') set({ stage: m.stage, frac: m.frac });
        else if (m.type === 'error') finish({ state: 'error', message: m.message });
        else { cb.current(n, m.output); finish({ state: m.output.ok ? 'ok' : 'fail', frac: 1 }); }
      };
      w.onerror = (e) => finish({ state: 'error', message: e.message || '계산 프로그램을 시작하지 못했습니다.' });
      w.postMessage({ cfg, locks, seed: seed + n * 1009 });
    };
    const parallel = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < Math.min(parallel, count); i++) launch();
  }, [stop]);

  return { jobs, start, stop, running: jobs.some((j) => j.state === 'run' || j.state === 'wait') };
}
