import type { EventBus } from '@/core/event-bus';
import type { CommandRegistry } from './registry';
import type { CommandResult, CommandServices, EditorContext } from './types';

const FORM_MODE_BLOCKED_IDS = new Set([
  'edit:cut',
  'edit:paste',
  'edit:delete',
  'field:edit',
  'field:remove',
  // [#2361 리뷰] 편집 용지의 파일 메뉴/F7 변형. page:setup 은 'page:' prefix 로 차단되는데
  // 이 변형만 열려 있었다 — 양식 모드에선 snapshot 이 드롭되므로(입력-핸들러 게이트) 다이얼로그가
  // 열리면 확인이 무언 폐기된다. 두 진입점을 동일하게 차단해 정합.
  'file:page-setup',
]);

const FORM_MODE_BLOCKED_PREFIXES = [
  'format:',
  'insert:',
  'table:',
  'page:',
];

function isBlockedInFormMode(commandId: string, ctx: EditorContext): boolean {
  if (!ctx.isFormMode) return false;
  if (FORM_MODE_BLOCKED_IDS.has(commandId)) return true;
  return FORM_MODE_BLOCKED_PREFIXES.some(prefix => commandId.startsWith(prefix));
}

// [genDOC patch 0032 / FE-1893] 중첩 표(칸 안의 표) 안에서 표 명령(줄·칸 추가·지우기, 셀 합치기·나누기, 크기·속성 …)을 부르면
// 명령이 쓰는 flat 인덱스(parentParaIndex/controlIndex/cellIndex)가 안쪽 표가 아니라 바깥 표를 가리킨다 — 바깥 표의 줄·칸이
// 지워져 쓴 글이 사라진다(스테이징 실측: 「작성 요령」 상자에서 줄 지우기 → Q1 본문 칸 전체 삭제). 엔진에 중첩 표용 줄·칸 API 가
// 없어 안쪽 표를 대상으로 바꿀 수 없으므로 막고 한 줄로 알린다. 표 삭제(table:delete)는 안내 상자만 허용하는 자체 경로가 있고,
// 표 만들기(table:create)는 커서 문단에 넣는 명령이라 대상이 아니다.
const NESTED_TABLE_EXEMPT_IDS = new Set(['table:create', 'table:delete']);
function isInNestedTable(services: CommandServices): boolean {
  try {
    const ih = services.getInputHandler();
    if (!ih) return false;
    return (ih.getCursorPosition()?.cellPath?.length ?? 0) > 1
      || (ih.getSelectedTableRef()?.cellPath?.length ?? 0) > 1
      || (ih.getCellTableContext?.()?.cellPath?.length ?? 0) > 1;
  } catch {
    return false;
  }
}

/** 통합 커맨드 디스패처: 메뉴/툴바/키보드 모든 입력의 단일 실행 경로 */
export class CommandDispatcher {
  constructor(
    private registry: CommandRegistry,
    private services: CommandServices,
    private eventBus: EventBus,
  ) {}

  /**
   * 커맨드 실행.
   * @returns true: 실행됨, false: 미등록 또는 비활성
   */
  dispatch(commandId: string, params?: Record<string, unknown>): boolean {
    return this.dispatchWithResult(commandId, params).ok;
  }

  /**
   * 커맨드 실행 — 실패 사유까지 돌려준다.
   *
   * `dispatch()` 와 **같은 경로**다. 두 벌로 갈라 두면 한쪽 게이트만 고치는 드리프트가 생기므로
   * `dispatch()` 는 이 메서드의 결과에서 `ok` 만 꺼낸다. 로그·이벤트 발행도 여기 한 곳이다.
   */
  dispatchWithResult(commandId: string, params?: Record<string, unknown>): CommandResult {
    const def = this.registry.get(commandId);
    if (!def) {
      console.warn(`[CommandDispatcher] 미등록 커맨드: ${commandId}`);
      return { ok: false, reason: 'unregistered' };
    }

    const ctx = this.services.getContext();
    if (isBlockedInFormMode(commandId, ctx)) {
      return { ok: false, reason: 'blocked-in-form-mode' };
    }
    if (def.canExecute && !def.canExecute(ctx)) {
      // canExecute 실패 — 비활성 상태
      return { ok: false, reason: 'disabled' };
    }

    if (commandId.startsWith('table:') && !NESTED_TABLE_EXEMPT_IDS.has(commandId) && isInNestedTable(this.services)) {
      try { window.parent?.postMessage({ type: 'gendoc:rhwp:notice', text: '표 안에 든 표는 줄·칸을 바꿀 수 없어요' }, '*'); } catch { /* host 없음 */ }
      return { ok: false, reason: 'disabled' };
    }

    try {
      def.execute(this.services, params);
      // 커맨드 실행 후 UI 상태 갱신 알림
      this.eventBus.emit('command-state-changed');
      return { ok: true };
    } catch (err) {
      console.error(`[CommandDispatcher] 커맨드 실행 실패: ${commandId}`, err);
      return { ok: false, reason: 'threw', message: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * 커맨드가 현재 활성(실행 가능)인지 확인.
   * 메뉴/툴바의 enabled/disabled 상태 갱신에 사용.
   */
  isEnabled(commandId: string): boolean {
    const def = this.registry.get(commandId);
    if (!def) return false;
    const ctx = this.services.getContext();
    if (isBlockedInFormMode(commandId, ctx)) return false;
    if (!def.canExecute) return true;
    return def.canExecute(ctx);
  }
}
