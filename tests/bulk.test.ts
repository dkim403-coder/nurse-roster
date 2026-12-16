import { describe, expect, it } from 'vitest';
import { parseBulk } from '../src/core/bulk.ts';

const S = ['섹터 1', '응급', '섹터 3'];
describe('이름 목록 붙여넣기', () => {
  it('한 줄에 한 명, 빈 줄과 앞 번호는 무시한다', () => {
    expect(parseBulk('가나다\r\n\n2. 라마바\n 3) 사아자 ', S)).toEqual([{ name: '가나다' }, { name: '라마바' }, { name: '사아자' }]);
    expect(parseBulk(' \n', S)).toEqual([]);
  });
  it('제목 줄이 없으면 이름, 직책, 그룹, 섹터, 차지 순서로 읽는다', () => {
    expect(parseBulk('가나다\t책임간호사\tA팀\t2\tO\n라마바\t\tB팀\t\tX', S)).toEqual([
      { name: '가나다', title: '책임간호사', group: 'A팀', sector: 2, charge: 'yes' }, { name: '라마바', group: 'B팀', charge: 'no' }]);
  });
  it('제목 줄이 있으면 열 순서와 상관없이 읽고 모르는 열은 넘긴다', () => {
    expect(parseBulk('번호\t직책\t성 명\t전화\t섹터\n1\t간호사\t가나다\t010\t응급', S)).toEqual([{ name: '가나다', title: '간호사', sector: 2 }]);
  });
  it('첫 열이 번호뿐이면 버린다', () => expect(parseBulk('1\t가나다\t간호사\n2\t라마바\t간호사', S).map((r) => r.name)).toEqual(['가나다', '라마바']));
  it('차지 열에 O만 표시하면 빈칸은 불가로 읽는다', () => {
    expect(parseBulk('이름\t차지\n가나다\tO\n라마바\t\n사아자\t트레이닝', S).map((r) => r.charge)).toEqual(['yes', 'no', 'train']);
    expect(parseBulk('이름\t차지\n가나다\t\n라마바\t', S).map((r) => r.charge)).toEqual([undefined, undefined]);
  });
  it('없는 섹터는 알려준다', () => {
    const [r] = parseBulk('가나다,,,9', S);
    expect(r.sector).toBeUndefined();
    expect(r.note).toContain("'9'");
  });
});
