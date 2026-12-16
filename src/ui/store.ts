import { useCallback, useEffect, useRef, useState } from 'react';
import { ONCALL, defaultSettings, newNurse, starterConfig } from '../core/defaults.ts';
import { isDate } from '../core/dates.ts';
import { compile } from '../core/problem.ts';
import { ensureRoles } from '../core/roles.ts';
import type { AppData, Config, Nurse, Result, Settings, StaffNeed } from '../core/types.ts';

const KEY = 'nurse-roster-v1';

// 차지가 켜고 끄는 값이던 때와 차지 인원이 없던 때의 자료를 지금 모양으로 바꾼다
const nurse = (n: Nurse): Nurse => ({ ...newNurse(n), /* 관리자 표시가 없던 때의 자료는 직책으로 짐작한다 */ manager: n.manager ?? /수간호사|관리자/.test(n.title ?? ''), charge: (n.charge as unknown) === true ? 'yes' : n.charge === 'yes' || n.charge === 'train' ? n.charge : 'no' });
// 기본 인원이 없던 때의 자료는 최소와 최대의 가운데(내림)를 기본으로 본다
const one = (n: StaffNeed): StaffNeed => ({ ...n, charge: n.charge ?? 1, base: n.base ?? Math.floor((n.min + (n.max ?? n.min)) / 2), max: n.max ?? null });
const needs = (x: Settings['needs']): Settings['needs'] => Object.fromEntries(Object.entries(x ?? {}).map(([id, t]) => [id, {
  weekday: one(t.weekday), weekend: one(t.weekend), holiday: one(t.holiday),
}]));

/** 불러온 자료의 모양을 확인하고 빠진 항목은 기본값으로 채운다. */
export function parseAppData(raw: unknown): AppData {
  const d = raw as Partial<AppData> | null;
  const c = d?.config as Partial<Config> | undefined;
  if (!d || d.version !== 1 || !c?.settings || !Array.isArray(c.nurses) || !isDate(c.settings.start) || !isDate(c.settings.end) || !Array.isArray(c.settings.duties))
    throw new Error('근무표 데이터 파일이 아닙니다.');
  const config = (x: Partial<Config>): Config => {
    const s = x.settings!, base = defaultSettings(s.shiftMode === 3 ? 3 : 2);
    return {
      settings: {
        ...base, ...s,
        // 그룹 목록이 없던 때의 자료는 근무자에게 적힌 그룹을 그대로 쓴다
        groups: s.groups ?? [...new Set(x.nurses!.map((n) => n.group).filter(Boolean))],
        leaveTypes: (s.leaveTypes ?? base.leaveTypes).some((l) => l.oncall) || !s.leaveTypes ? s.leaveTypes ?? base.leaveTypes : [...s.leaveTypes, { ...ONCALL }],
        needs: needs(s.needs ?? base.needs),
        constraints: { ...base.constraints, ...s.constraints, rules: { ...base.constraints.rules, ...s.constraints?.rules }, weights: { ...base.constraints.weights, ...s.constraints?.weights } },
        pdf: { ...base.pdf, ...s.pdf }, engine: { ...base.engine, ...s.engine },
      },
      nurses: x.nurses!.map(nurse),
      mentors: x.mentors ?? [], avoids: x.avoids ?? [], carry: x.carry ?? {},
    };
  };
  const results = (Array.isArray(d.results) ? d.results : []).filter((r) => r?.roster && r.snapshot?.settings).map((r) => { const snapshot = config(r.snapshot); return { ...r, snapshot, roster: ensureRoles(compile(snapshot), r.roster) }; });
  return { version: 1, config: config(c), results, currentId: results.some((r) => r.id === d.currentId) ? d.currentId! : null };
}

const initial = (): { data: AppData; warn: string } => {
  const fresh: AppData = { version: 1, config: starterConfig(), results: [], currentId: null };
  const raw = localStorage.getItem(KEY);
  if (!raw) return { data: fresh, warn: '' };
  try { return { data: parseAppData(JSON.parse(raw)), warn: '' }; }
  catch {
    localStorage.setItem(`${KEY}-backup`, raw);
    return { data: fresh, warn: '저장된 자료를 읽지 못해 처음 상태로 시작합니다. 읽지 못한 자료는 브라우저에 백업으로 남겨 두었습니다.' };
  }
};

export interface Store {
  data: AppData; config: Config; current: Result | null; saveError: string;
  /** 설정 사본을 고치는 함수를 받는다 */
  edit: (fn: (c: Config) => void) => void;
  setResults: (fn: (d: { results: Result[]; currentId: string | null }) => { results: Result[]; currentId: string | null }) => void;
  replace: (d: AppData) => void;
}

export function useStore(): Store {
  const [init] = useState(initial);
  const [data, setData] = useState(init.data);
  const [saveError, setSaveError] = useState(init.warn);
  const latest = useRef(data), first = useRef(true);
  latest.current = data;

  const save = useCallback(() => {
    try { localStorage.setItem(KEY, JSON.stringify(latest.current)); setSaveError(''); }
    catch { setSaveError('브라우저 저장 공간이 부족해 저장하지 못했습니다. 보관한 결과를 지우거나 JSON으로 내보내세요.'); }
  }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = setTimeout(save, 300);
    return () => clearTimeout(id);
  }, [data, save]);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [save]);

  return {
    data, config: data.config, saveError,
    current: data.results.find((r) => r.id === data.currentId) ?? null,
    edit: useCallback((fn) => setData((d) => { const config = structuredClone(d.config); fn(config); return { ...d, config }; }), []),
    setResults: useCallback((fn) => setData((d) => ({ ...d, ...fn(d) })), []),
    replace: useCallback((d) => setData(d), []),
  };
}

/** 읽지 못해 따로 남겨 둔 자료를 지운다 */
export const clearBackup = () => localStorage.removeItem(`${KEY}-backup`);

export function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
