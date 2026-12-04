// 양식 한 벌의 「줄」 목록 — 본문 문단, 표 칸 문단, 칸 안 표(깊이 2) 문단. 줄 하나 = 문단 하나(결정 3291 A).
// 엔진 호출은 rhwp WasmBridge 와 같은 모양의 InventoryEngine 만 쓴다(Node 엔진·브라우저 스튜디오 둘 다 어댑터로 붙인다).
export type FormLine = {
  /** body=본문, cell=최상위 표 칸, nest=칸 안 표 칸 */
  k: "body" | "cell" | "nest";
  s: number; p: number;
  c?: number; ci?: number; cp?: number; cpc?: number;
  ic?: number; ni?: number; nq?: number; ncp?: number;
  text: string;
  /** 첫 글자 글자색 #rrggbb 소문자. 글이 없으면 없음 */
  color?: string;
  italic?: boolean;
};

export interface InventoryEngine {
  getSectionCount(): number;
  getParagraphCount(sec: number): number;
  getParagraphLength(sec: number, para: number): number;
  getTextRange(sec: number, para: number, offset: number, count: number): string;
  getCharPropertiesAt(sec: number, para: number, offset: number): string | Record<string, unknown>;
  getTableDimensions(sec: number, para: number, ctrl: number): string | { cellCount: number };
  getCellInfo(sec: number, para: number, ctrl: number, cell: number): string | { hasObject?: boolean };
  getCellParagraphCount(sec: number, para: number, ctrl: number, cell: number): number;
  getCellParagraphLength(sec: number, para: number, ctrl: number, cell: number, cellPara: number): number;
  getTextInCell(sec: number, para: number, ctrl: number, cell: number, cellPara: number, offset: number, count: number): string;
  getCellCharPropertiesAt(sec: number, para: number, ctrl: number, cell: number, cellPara: number, offset: number): string | Record<string, unknown>;
  getTableDimensionsByPath(sec: number, para: number, pathJson: string): string | { cellCount: number };
  getCellParagraphCountByPath(sec: number, para: number, pathJson: string): number;
  getCellParagraphLengthByPath(sec: number, para: number, pathJson: string): number;
  getTextInCellByPath(sec: number, para: number, pathJson: string, offset: number, count: number): string;
  getCellCharPropertiesAtByPath(sec: number, para: number, pathJson: string, offset: number): string | Record<string, unknown>;
}

const J = <T>(x: string | T): T => (typeof x === "string" ? (JSON.parse(x) as T) : x);
const firstNonSpace = (t: string) => { const m = t.search(/\S/); return m < 0 ? 0 : m; };
function props(fn: () => string | Record<string, unknown>): { color?: string; italic?: boolean } {
  try { const p = J<Record<string, unknown>>(fn()); return { color: String(p.textColor ?? "").toLowerCase() || undefined, italic: p.italic === true }; } catch { return {}; }
}
const tryNum = (fn: () => number) => { try { return fn(); } catch { return 0; } };

/** 문서 전체 줄 목록. 칸 안 표는 본문 문단의 컨트롤 0..4, 그 칸 문단의 컨트롤 0..4 까지만 본다(guide-box.ts 와 같다). */
export function buildInventory(d: InventoryEngine): FormLine[] {
  const out: FormLine[] = [];
  for (let s = 0; s < d.getSectionCount(); s++) {
    const pc = d.getParagraphCount(s);
    for (let p = 0; p < pc; p++) {
      const len = tryNum(() => d.getParagraphLength(s, p));
      const text = len ? d.getTextRange(s, p, 0, len) : "";
      out.push({ k: "body", s, p, text, ...(text.trim() ? props(() => d.getCharPropertiesAt(s, p, firstNonSpace(text))) : {}) });
      for (let c = 0; c < 5; c++) {
        let cc = 0;
        try { cc = J<{ cellCount: number }>(d.getTableDimensions(s, p, c)).cellCount; } catch { continue; }
        for (let ci = 0; ci < cc; ci++) {
          const cpc = tryNum(() => d.getCellParagraphCount(s, p, c, ci));
          let hasObj = false;
          try { hasObj = J<{ hasObject?: boolean }>(d.getCellInfo(s, p, c, ci)).hasObject === true; } catch { /* no */ }
          for (let cp = 0; cp < cpc; cp++) {
            const l = tryNum(() => d.getCellParagraphLength(s, p, c, ci, cp));
            const t = l ? d.getTextInCell(s, p, c, ci, cp, 0, l) : "";
            out.push({ k: "cell", s, p, c, ci, cp, cpc, text: t, ...(t.trim() ? props(() => d.getCellCharPropertiesAt(s, p, c, ci, cp, firstNonSpace(t))) : {}) });
            if (!hasObj) continue;
            const outer = { controlIndex: c, cellIndex: ci, cellParaIndex: cp };
            for (let ic = 0; ic < 5; ic++) {
              let n = 0;
              try { n = J<{ cellCount: number }>(d.getTableDimensionsByPath(s, p, JSON.stringify([outer, { controlIndex: ic, cellIndex: 0, cellParaIndex: 0 }]))).cellCount; } catch { continue; }
              for (let ni = 0; ni < n; ni++) {
                const ncp = tryNum(() => d.getCellParagraphCountByPath(s, p, JSON.stringify([outer, { controlIndex: ic, cellIndex: ni, cellParaIndex: 0 }])));
                for (let nq = 0; nq < ncp; nq++) {
                  const path = JSON.stringify([outer, { controlIndex: ic, cellIndex: ni, cellParaIndex: nq }]);
                  const nl = tryNum(() => d.getCellParagraphLengthByPath(s, p, path));
                  const nt = nl ? d.getTextInCellByPath(s, p, path, 0, nl) : "";
                  out.push({ k: "nest", s, p, c, ci, cp, ic, ni, nq, ncp, text: nt, ...(nt.trim() ? props(() => d.getCellCharPropertiesAtByPath(s, p, path, firstNonSpace(nt))) : {}) });
                }
              }
            }
          }
        }
      }
    }
  }
  return out;
}
