import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';

/** 사이트에 실리는 오픈소스의 저작권 표기를 모아 licenses.txt로 만든다. 설치된 패키지에서 읽으므로 따로 고칠 필요가 없다. */
export function licenseText(root: string): string {
  const lock = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8')) as { packages: Record<string, { dev?: boolean; version: string }> };
  const parts = Object.entries(lock.packages).filter(([dir, x]) => dir && !x.dev && !dir.includes('/@types/') && existsSync(`${root}/${dir}`)).map(([dir, x]) => {
    const files = readdirSync(`${root}/${dir}`).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f)).sort();
    if (!files.length) throw new Error(`${dir}에 라이선스 파일이 없습니다.`);
    const license = JSON.parse(readFileSync(`${root}/${dir}/package.json`, 'utf8')).license as string;
    return { name: `${dir.split('node_modules/').at(-1)} ${x.version} (${license})`, text: files.map((f) => readFileSync(`${root}/${dir}/${f}`, 'utf8').trim()).join('\n\n') };
  });
  parts.push({ name: '나눔고딕 (SIL Open Font License 1.1)', text: readFileSync(`${root}/public/fonts/OFL.txt`, 'utf8').trim() });
  return `이 앱에 들어 있는 오픈소스와 라이선스\n\n${parts.map((p) => `- ${p.name}`).join('\n')}\n${parts.map((p) => `\n${'='.repeat(72)}\n${p.name}\n${'='.repeat(72)}\n\n${p.text}\n`).join('')}`;
}

export const licenses = (): Plugin => ({
  name: 'licenses',
  configureServer(server) {
    server.middlewares.use('/licenses.txt', (_req, res) => { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(licenseText(server.config.root)); });
  },
  generateBundle() { if (this.environment.name === 'client') this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: licenseText(this.environment.config.root) }); },
});
