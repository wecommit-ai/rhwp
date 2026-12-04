/* [genDOC patch 0034 / FE-1895] 양식 줄(문단) 단위 삭제 — 순수 로직. 이 파일이 원본이다.
 * scripts/rhwp/build-studio.sh 가 rhwp-studio/src/engine/ 로 복사한다(손으로 고치지 말 것). 엔진 호출은 WasmBridge 와 같은 모양의 DeleteEngine 만 쓴다(문단 지우기는 mergeParagraph 로 — 브리지에 deleteParagraph 가 없다).
 * 줄 = 문단 하나(form-lines.ts 의 FormLine). 글을 비우고, 비운 문단이 지워도 되는 자리면 문단까지 지운다. 한 번의 snapshot 안에서 부르면 Ctrl+Z 한 번이다. */
import type { FormLine } from './form-lines';

export type LineRef = Pick<FormLine, 'k' | 's' | 'p' | 'c' | 'ci' | 'cp' | 'ic' | 'ni' | 'nq'>;

export interface DeleteEngine {
    getParagraphLength(sec: number, para: number): number;
  getCellParagraphLength(sec: number, para: number, ctrl: number, cell: number, cellPara: number): number;
  getCellParagraphLengthByPath(sec: number, para: number, pathJson: string): number;
  deleteText(sec: number, para: number, offset: number, count: number): string;
  deleteTextInCell(sec: number, para: number, ctrl: number, cell: number, cellPara: number, offset: number, count: number): string;
  deleteTextInCellByPath(sec: number, para: number, pathJson: string, offset: number, count: number): string;
  mergeParagraph(sec: number, para: number): string;
  mergeParagraphInCell(sec: number, para: number, ctrl: number, cell: number, cellPara: number): string;
  mergeParagraphInCellByPath(sec: number, para: number, pathJson: string): string;
}

const nestPath = (l: LineRef) => JSON.stringify([
  { controlIndex: l.c!, cellIndex: l.ci!, cellParaIndex: l.cp! },
  { controlIndex: l.ic!, cellIndex: l.ni!, cellParaIndex: l.nq! },
]);

/** 줄 목록을 지운다. 지운 줄 수를 돌려준다. 뒤에서 앞으로(문단 번호가 밀리지 않게) 처리한다. */
export function deleteFormLines(e: DeleteEngine, refs: LineRef[]): number {
  const order = [...refs].sort((a, b) =>
    b.s - a.s || b.p - a.p || (b.c ?? -1) - (a.c ?? -1) || (b.ci ?? -1) - (a.ci ?? -1) || (b.cp ?? -1) - (a.cp ?? -1) ||
    (b.ic ?? -1) - (a.ic ?? -1) || (b.ni ?? -1) - (a.ni ?? -1) || (b.nq ?? -1) - (a.nq ?? -1));
  let n = 0;
  for (const l of order) {
    try {
      if (l.k === 'body') {
        const len = e.getParagraphLength(l.s, l.p);
        if (len > 0) e.deleteText(l.s, l.p, 0, len);
        // 비운 문단을 앞 문단에 합쳐 없앤다(앞이 글 문단일 때만 — 표·그림 문단과 합치지 않는다).
        if (l.p > 0 && e.getParagraphLength(l.s, l.p - 1) > 0) e.mergeParagraph(l.s, l.p);
      } else if (l.k === 'cell') {
        const len = e.getCellParagraphLength(l.s, l.p, l.c!, l.ci!, l.cp!);
        if (len > 0) e.deleteTextInCell(l.s, l.p, l.c!, l.ci!, l.cp!, 0, len);
        if ((l.cp ?? 0) > 0) e.mergeParagraphInCell(l.s, l.p, l.c!, l.ci!, l.cp!);
      } else {
        const path = nestPath(l);
        const len = e.getCellParagraphLengthByPath(l.s, l.p, path);
        if (len > 0) e.deleteTextInCellByPath(l.s, l.p, path, 0, len);
        if ((l.nq ?? 0) > 0) e.mergeParagraphInCellByPath(l.s, l.p, path);
      }
      n++;
    } catch { /* 못 지운 줄은 그대로 둔다 */ }
  }
  return n;
}
