/* [genDOC patch 0032 / FE-1893] 작성 안내 상자(칸 안 중첩 표) 판정·삭제 — 순수 로직.
 * 이 파일이 원본이다. scripts/rhwp/build-studio.sh 가 rhwp-studio/src/engine/guide-box.ts 로 복사한다(손으로 고치지 말 것).
 * 판정 규칙은 src/app/editor/fillOnlyEmptyGuard.ts 의 isDeletableGuideBox 와 같다(정규식 두 줄 — 시험이 일치를 지킨다).
 * 엔진 호출은 WasmBridge(파싱된 결과)와 같은 모양의 GuideBoxEngine 만 쓴다 — Node 엔진 시험에서 어댑터로 붙인다. */

export type CellPathEntryLike = { controlIndex: number; cellIndex: number; cellParaIndex: number };

export interface GuideBoxEngine {
  getSectionCount(): number;
  getParagraphCount(sec: number): number;
  getTableDimensions(sec: number, para: number, ctrl: number): { cellCount: number };
  getCellInfo(sec: number, para: number, ctrl: number, cell: number): { hasObject?: boolean };
  getCellParagraphCount(sec: number, para: number, ctrl: number, cell: number): number;
  getTableDimensionsByPath(sec: number, para: number, pathJson: string): { cellCount: number };
  getCellParagraphCountByPath(sec: number, para: number, pathJson: string): number;
  getTextInCellByPath(sec: number, para: number, pathJson: string, offset: number, count: number): string;
  deleteCellTableControlByPath(sec: number, para: number, pathJson: string, innerCtrl: number): { ok: boolean };
  /** 양식 전체 「제출 때 지우라」 선언을 찾을 때만 쓴다. 없으면 선언 없는 양식으로 본다(옛 어댑터 호환). */
  getTextRange?(sec: number, para: number, offset: number, count: number): string;
  getTextInCell?(sec: number, para: number, ctrl: number, cell: number, cellPara: number, offset: number, count: number): string;
}

// 상자 안 지시: 「삭제 후 제출」「제출 시 … 삭제」「본 내용 삭제 요망」「삭제할 것」(FE-1893 후속, 결정 3253 질문: 다른 양식도 되나).
export const DELETE_ON_SUBMIT_RE = /삭제\s*(?:후|하고|하여)\s*제출|제출\s*(?:시|전|때)[^\n]{0,12}삭제|삭제\s*(?:요망|바람|할\s*것)/;
export const GUIDE_BOX_LABEL_RE = /^작성\s*(?:요령|방법)$|^세부\s*가이드$/;
// 양식 한 곳이 「안내·예시(파란 글씨, ※ 표시)는 제출 때 삭제」라고 선언한 줄. 지우라는 말과 안내 글을 가리키는 말이 같이 있어야 한다.
const DECLARE_GUIDE_RE = /안내|예시|요령|가이드|파란|청색|기울임|작성\s*(?:시|방법)|※\s*표시|본\s*내용/;
// 「‘파란색 글씨로 작성된 안내 문구’는 삭제하고 검정 글씨로 작성하여 제출」처럼 안내 글을 가리키는 말 뒤에 삭제 지시가 이어지는 줄. 「삭제할 수 없으며」는 걸리지 않는다.
const GUIDE_THEN_DELETE_RE = /(?:안내|예시|요령|가이드|파란|청색|기울임|※\s*표시)[^\n]{0,40}삭제\s*(?:하고|하여|후|해\s*주|할\s*것|요망|바람)/;
// 동의·법적 고지·제재 문구가 든 ※ 상자는 선언이 있어도 안내 상자로 보지 않는다(제출본에 남아야 하는 글).
const LEGAL_NOTICE_RE = /동의|거부|불이익|개인정보|수집|제3자|서명|날인|책임|위반|환수|취소|제재|처벌|허위|확인합니다/;
// ※ 줄이 작성 지시인가(「…기재」「…작성」「…기술」「…삽입」「예시」).
const INSTRUCTION_RE = /기재|작성|기술(?:하|해|할|함|바)|서술|삽입|입력|설명|명기|제시|기입|표기|요약|예시/;

/** 줄 하나가 「이 양식 안내·예시는 제출 때 지운다」는 선언인가. */
export function isDeleteDeclaration(line: string): boolean {
  return (DELETE_ON_SUBMIT_RE.test(line) && DECLARE_GUIDE_RE.test(line)) || GUIDE_THEN_DELETE_RE.test(line);
}

/** 상자 칸 글 목록 → 「제출 때 지우라는 안내 상자」인가.
 *  ① 칸이 전부 ※ 이거나 「작성 요령」 머리 칸이 있고 ② 상자 안에 「삭제 후 제출」류 지시가 있다.
 *  또는(양식이 안내·예시 삭제를 선언한 경우, declared) ② 대신: 칸이 전부 ※ 이고 작성 지시로 읽히며 법적 고지가 없다. */
export function isGuideBoxTexts(cellTexts: string[], declared = false): boolean {
  const texts = cellTexts.map((t) => t.trim()).filter(Boolean);
  if (texts.length === 0) return false;
  const allMark = texts.every((t) => t.startsWith('※'));
  const guide = allMark || texts.some((t) => GUIDE_BOX_LABEL_RE.test(t));
  if (!guide) return false;
  if (texts.some((t) => DELETE_ON_SUBMIT_RE.test(t))) return true;
  return declared && allMark && !texts.some((t) => LEGAL_NOTICE_RE.test(t)) && texts.some((t) => INSTRUCTION_RE.test(t));
}

export type GuideBox = {
  sec: number;
  para: number;
  /** 상자를 품은 칸의 경로(깊이 1). */
  parent: CellPathEntryLike[];
  /** 그 칸 문단 안에서 상자(표)의 컨트롤 번호. */
  inner: number;
  texts: string[];
};

/** 중첩 표 안 한 칸의 경로(깊이 2) → 그 표 모든 칸의 글. 못 읽으면 null. */
export function nestedTableTexts(e: GuideBoxEngine, sec: number, para: number, cellPath: CellPathEntryLike[]): string[] | null {
  if (cellPath.length !== 2) return null;
  const [outer, inner] = cellPath;
  try {
    const dims = e.getTableDimensionsByPath(sec, para, JSON.stringify([outer, { ...inner, cellIndex: 0, cellParaIndex: 0 }]));
    const texts: string[] = [];
    for (let ci = 0; ci < dims.cellCount; ci++) {
      const cellJson = JSON.stringify([outer, { ...inner, cellIndex: ci, cellParaIndex: 0 }]);
      const n = e.getCellParagraphCountByPath(sec, para, cellJson);
      let t = '';
      for (let cp = 0; cp < n; cp++) {
        t += (e.getTextInCellByPath(sec, para, JSON.stringify([outer, { ...inner, cellIndex: ci, cellParaIndex: cp }]), 0, 400) ?? '') + (cp < n - 1 ? '\n' : '');
      }
      texts.push(t);
    }
    return texts;
  } catch {
    return null;
  }
}

/** 커서·선택이 가리키는 중첩 표가 안내 상자인가(깊이 2만). */
export function isGuideBoxAtPath(e: GuideBoxEngine, sec: number, para: number, cellPath: CellPathEntryLike[]): boolean {
  const texts = nestedTableTexts(e, sec, para, cellPath);
  if (texts === null) return false;
  return isGuideBoxTexts(texts) || (texts.length > 0 && isGuideBoxTexts(texts, docDeclaresGuideDelete(e)));
}

/** 양식 어딘가(본문·최상위 표 칸·중첩 표 칸)에 「안내·예시는 제출 때 삭제」 선언이 있는가. 읽기 함수가 없으면 false. */
export function docDeclaresGuideDelete(e: GuideBoxEngine): boolean {
  if (!e.getTextRange && !e.getTextInCell) return false;
  const hit = (t: string | undefined | null) => (t ?? '').split('\n').some((l) => isDeleteDeclaration(l));
  for (let s = 0; s < e.getSectionCount(); s++) {
    const pCount = e.getParagraphCount(s);
    for (let p = 0; p < pCount; p++) {
      if (e.getTextRange) { try { if (hit(e.getTextRange(s, p, 0, 400))) return true; } catch { /* skip */ } }
      if (!e.getTextInCell) continue;
      for (let c = 0; c < 5; c++) {
        let cellCount = 0;
        try { cellCount = e.getTableDimensions(s, p, c).cellCount; } catch { continue; }
        for (let ci = 0; ci < cellCount; ci++) {
          let cpc = 0;
          try { cpc = e.getCellParagraphCount(s, p, c, ci); } catch { /* 0 */ }
          for (let cp = 0; cp < cpc; cp++) {
            try { if (hit(e.getTextInCell(s, p, c, ci, cp, 0, 400))) return true; } catch { /* skip */ }
          }
        }
      }
    }
  }
  return false;
}

/** 문서 전체에서 안내 상자(깊이 2 중첩 표)를 찾는다. 상자를 품은 최상위 표는 본문 문단의 컨트롤 0..4 만 본다(getFormSkeleton 과 같다). */
export function findGuideBoxes(e: GuideBoxEngine): GuideBox[] {
  const found: GuideBox[] = [];
  const declared = docDeclaresGuideDelete(e);
  for (let s = 0; s < e.getSectionCount(); s++) {
    const pCount = e.getParagraphCount(s);
    for (let p = 0; p < pCount; p++) {
      for (let c = 0; c < 5; c++) {
        let cellCount = 0;
        try { cellCount = e.getTableDimensions(s, p, c).cellCount; } catch { continue; }
        for (let ci = 0; ci < cellCount; ci++) {
          let hasObject = false;
          try { hasObject = e.getCellInfo(s, p, c, ci).hasObject === true; } catch { /* skip */ }
          if (!hasObject) continue;
          let cpc = 0;
          try { cpc = e.getCellParagraphCount(s, p, c, ci); } catch { /* 0 */ }
          for (let outerCp = 0; outerCp < cpc; outerCp++) {
            for (let innerCtrl = 0; innerCtrl < 5; innerCtrl++) {
              const parent = [{ controlIndex: c, cellIndex: ci, cellParaIndex: outerCp }];
              const texts = nestedTableTexts(e, s, p, [parent[0], { controlIndex: innerCtrl, cellIndex: 0, cellParaIndex: 0 }]);
              if (texts && isGuideBoxTexts(texts, declared)) found.push({ sec: s, para: p, parent, inner: innerCtrl, texts });
            }
          }
        }
      }
    }
  }
  return found;
}

/** 상자 하나 삭제. */
export function deleteGuideBox(e: GuideBoxEngine, sec: number, para: number, parent: CellPathEntryLike[], inner: number): boolean {
  try {
    return e.deleteCellTableControlByPath(sec, para, JSON.stringify(parent), inner)?.ok === true;
  } catch {
    return false;
  }
}

/** 찾은 상자를 모두 지운다. 같은 문단 안에서는 컨트롤 번호가 뒤에서 앞으로 밀리지 않게 큰 번호부터 지운다. 지운 개수를 돌려준다. */
export function deleteAllGuideBoxes(e: GuideBoxEngine, boxes: GuideBox[]): number {
  const order = [...boxes].sort((a, b) =>
    b.sec - a.sec || b.para - a.para || b.parent[0].controlIndex - a.parent[0].controlIndex ||
    b.parent[0].cellIndex - a.parent[0].cellIndex || b.parent[0].cellParaIndex - a.parent[0].cellParaIndex || b.inner - a.inner);
  let n = 0;
  for (const b of order) if (deleteGuideBox(e, b.sec, b.para, b.parent, b.inner)) n++;
  return n;
}
