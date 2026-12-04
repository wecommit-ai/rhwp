import type { CommandDef } from '../types';
import { deleteAllGuideBoxes, findGuideBoxes, type GuideBox } from '../../engine/guide-box';
import { deleteFormLines, type LineRef } from '../../engine/form-lines-delete';

// [genDOC patch 0032 / FE-1893] 기능 플래그: 호스트가 iframe 주소에 ?guideBoxBulk=1 을 붙였을 때만 명령이 켜진다.
// 화면 버튼으로 둘지는 Julian 결정 대기라 메뉴 항목은 두지 않는다(호스트 RPC deleteGuideBoxes 로만 부른다).
function guideBoxBulkEnabled(): boolean {
  try { return new URLSearchParams(location.search).get('guideBoxBulk') === '1'; } catch { return false; }
}
// [genDOC patch 0034 / FE-1895] 기능 플래그: iframe 주소 ?formCleanup=1 일 때만 「제출 전 안내 줄 지우기」 명령이 켜진다.
function formCleanupEnabled(): boolean {
  try { return new URLSearchParams(location.search).get('formCleanup') === '1'; } catch { return false; }
}
function notice(text: string): void {
  try { window.parent?.postMessage({ type: 'gendoc:rhwp:notice', text }, '*'); } catch { /* host 없음 */ }
}

/* [genDOC host integration] 호스트(genDOC React) 가 자체 UI 를 띄울 수 있도록
 * 메뉴 클릭을 부모 window 에 postMessage 로 신호한다. 스탠드얼론(부모 없음)에서는
 * no-op. 차트 PNG 자체의 삽입은 별도 RPC(`insertPicture`, patch 0008)가 담당. */
export const gendocCommands: CommandDef[] = [
  {
    // 호스트가 정한 줄(문단) 목록을 한 번에 지운다. snapshot 한 번 → Ctrl+Z 한 번. 확인은 호스트 화면이 받는다.
    id: 'gendoc:form-lines-delete',
    label: '제출 전 안내 줄 지우기',
    canExecute: (ctx) => ctx.hasDocument && ctx.isEditable && !ctx.isFormMode && formCleanupEnabled(),
    execute(services, params) {
      const ih = services.getInputHandler();
      const p = params as { lines?: LineRef[]; boxes?: GuideBox[]; onDone?: (n: number) => void } | undefined;
      const done = (n: number) => p?.onDone?.(n);
      const lines = Array.isArray(p?.lines) ? p!.lines! : [];
      const boxes = Array.isArray(p?.boxes) ? p!.boxes! : [];
      if (!ih || (lines.length === 0 && boxes.length === 0)) return done(0);
      let removed = 0;
      ih.executeOperation({
        kind: 'snapshot',
        operationType: 'deleteFormLines',
        operation: (wasm) => {
          // 상자(칸 안 표)를 먼저 지운다 — 문단 번호는 바뀌지 않는다. 그 뒤 줄을 뒤에서 앞으로 지운다. 한 snapshot → Ctrl+Z 한 번.
          removed = deleteAllGuideBoxes(wasm as never, boxes) + deleteFormLines(wasm as never, lines);
          return { sectionIndex: 0, paragraphIndex: 0, charOffset: 0 };
        },
      });
      notice(removed > 0 ? `안내 ${removed}곳을 지웠어요. 되돌리려면 Ctrl+Z` : '지울 안내가 없어요');
      done(removed);
    },
  },
  {
    // 「작성 요령」·「삭제 후 제출」 안내 상자(칸 안 중첩 표)를 문서 전체에서 한 번에 지운다. 확인 대화상자를 거치고 Ctrl+Z 한 번으로 되돌린다.
    id: 'gendoc:guide-boxes-delete',
    label: '작성 요령 상자 모두 지우기(제출용)',
    canExecute: (ctx) => ctx.hasDocument && ctx.isEditable && !ctx.isFormMode && guideBoxBulkEnabled(),
    execute(services, params) {
      const ih = services.getInputHandler();
      const done = (n: number) => { (params as { onDone?: (n: number) => void } | undefined)?.onDone?.(n); };
      if (!ih) return done(0);
      const boxes = findGuideBoxes(services.wasm as never);
      if (boxes.length === 0) { notice('지울 작성 요령 상자가 없어요'); return done(0); }
      const skipConfirm = (params as { skipConfirm?: boolean } | undefined)?.skipConfirm === true;
      if (!skipConfirm && !window.confirm(`작성 요령 상자 ${boxes.length}개를 지울까요?\nCtrl+Z로 되돌릴 수 있어요.`)) return done(0);
      let removed = 0;
      const firstBox = boxes[0];
      ih.executeOperation({
        kind: 'snapshot',
        operationType: 'deleteGuideBoxes',
        operation: (wasm) => {
          removed = deleteAllGuideBoxes(wasm as never, boxes);
          const c = firstBox.parent[0];
          return {
            sectionIndex: firstBox.sec, paragraphIndex: firstBox.para, parentParaIndex: firstBox.para,
            controlIndex: c.controlIndex, cellIndex: c.cellIndex, cellParaIndex: c.cellParaIndex, charOffset: 0,
          };
        },
      });
      notice(removed > 0 ? `작성 요령 상자 ${removed}개를 지웠어요. 되돌리려면 Ctrl+Z` : '상자를 지우지 못했어요');
      done(removed);
    },
  },
  {
    id: 'gendoc:chart',
    label: '차트 삽입',
    icon: 'icon-image',
    canExecute: (ctx) => ctx.hasDocument,
    execute() {
      try {
        if (typeof window !== 'undefined' && window.parent !== window) {
          window.parent.postMessage({ type: 'gendoc:rhwp:open-chart-picker' }, '*');
        }
      } catch { /* host 없음 — 무시 */ }
    },
  },
];
