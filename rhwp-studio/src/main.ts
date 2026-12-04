import { setHostFontProvider, onHostFontsChanged, hasHostFontProvider, prepareHostFontCatalog, getHostFontState, localFontFaceKey, type LocalFontRecord } from '@/core/local-fonts';
import { collectHostFontRequests } from '@/core/host-font-requests';
import { buildInventory } from '@/engine/form-lines';
import { findGuideBoxes } from '@/engine/guide-box';
import { WasmBridge } from '@/core/wasm-bridge';
import { installDocumentTitle } from '@/ui/document-title';
import type { DocumentInfo, PageInfo } from '@/core/types';
import { EventBus } from '@/core/event-bus';
import { assertRemoteDocumentBytes } from '@/core/document-signature';
import { CanvasView } from '@/view/canvas-view';
import { InputHandler } from '@/engine/input-handler';
import { Toolbar } from '@/ui/toolbar';
import { initIconToolbarScroller } from '@/ui/icon-toolbar-scroller';
import { initStyleToolbarOverflow } from '@/ui/style-toolbar-overflow';
import {
  closeToolbarSplitMenus,
  moveToolbarSplitFocus,
  setToolbarSplitOpen,
  toolbarSplitItems,
} from '@/ui/toolbar-split-menu';
import { MenuBar } from '@/ui/menu-bar';
import { loadWebFonts, resolveCanvasKitFontPlan } from '@/core/font-loader';
import { withCanvasKitSurfaceBlockers } from '@/core/canvaskit-document-preflight';
import { loadExtensionViewerSettings, type ExtensionViewerSettings } from '@/core/extension-settings';
import { CommandRegistry } from '@/command/registry';
import { AutomationHost } from '@/automation/host';
import { getChromeVisibility, setChromeVisibility } from '@/automation/chrome';
import type { ChromeVisibility } from '@/automation/types';
import { PluginHostRegistry } from '@/plugin/host';
import type { StudioPlugin } from '@/plugin/types';
import { CommandDispatcher } from '@/command/dispatcher';
import type { EditorContext, CommandServices, EditorEditMode } from '@/command/types';
import { defaultShortcuts, matchShortcut } from '@/command/shortcut-map';
import { handleDocumentSelectAllShortcut, isTextEditingTarget } from '@/command/document-shortcut-guard';
import { confirmSaveBeforeReplacingDocument, fileCommands } from '@/command/commands/file';
import { editCommands } from '@/command/commands/edit';
import { syncClipMenu, syncTextMarkMenu, syncToolboxMenu, viewCommands } from '@/command/commands/view';
import { formatCommands } from '@/command/commands/format';
import { insertCommands } from '@/command/commands/insert';
import { tableCommands } from '@/command/commands/table';
import { pageCommands } from '@/command/commands/page';
import { toolCommands } from '@/command/commands/tool';
import { installPwaFileHandling, type FileHandlingWindowLike } from '@/command/pwa-file-handling';
import {
  isSupportedDocumentFileName,
  type FileSystemFileHandleLike,
} from '@/command/file-system-access';
import { forgetConvertedHmlSaveHandle } from '@/command/save-target';
import { ContextMenu } from '@/ui/context-menu';
import { CommandPalette } from '@/ui/command-palette';
import { MODAL_DIALOG_CLOSED_EVENT } from '@/ui/dialog';
import { showHmlImportWarning } from '@/ui/hml-import-warning';
import { showToast } from '@/ui/toast';
import { addRecentDoc, listRecentDocs } from '@/recent/recent-store';
import { showDropConfirmDialog } from '@/ui/drop-confirm-dialog';
import { showHwpPasswordDialog } from '@/ui/hwp-password-dialog';
import {
  EMBED_HIDDEN_EDIT_COMMAND_IDS,
  EMBED_HIDDEN_FILE_COMMAND_IDS,
  isEmbedSwallowedFileShortcut,
  resolveChromeModeRequest,
} from '@/ui/chrome-mode';
import { initRhwpDev } from '@/core/rhwp-dev';
import { DocumentDirtyState } from '@/core/document-dirty-state';
import { initThemeSync, setThemeMode, getThemeMode, getEffectiveTheme } from '@/core/theme';
import { maybeShowSkinOnboarding } from '@/ui/skin-onboarding-dialog';
import { analyzeDocumentFonts } from '@/core/document-font-status';
import { setDocumentFontSubstitutions } from '@/core/font-substitution';
import {
  clearStoredLocalFonts,
  detectLocalFonts,
  getLocalFontState,
  loadStoredLocalFonts,
  resolveLocalFont,
} from '@/core/local-fonts';
import { userSettings } from '@/core/user-settings';
import { AutosaveManager, type AutosaveScheduleSettings, type AutosaveStatus } from '@/recovery/autosave-manager';
import { clearAutosaveDrafts, deleteAutosaveDraft, listAutosaveDrafts, type AutosaveDraft } from '@/recovery/autosave-store';
import { recoveryFileName } from '@/recovery/recovery-format';
import { showAutosaveRecoveryDialog } from '@/recovery/recovery-ui';
import { CellSelectionRenderer } from '@/engine/cell-selection-renderer';
import { cellSelectionPhaseLabel, type CellSelectionPhase } from '@/engine/cell-selection-phase';
import { TableObjectRenderer } from '@/engine/table-object-renderer';
import { TableResizeRenderer } from '@/engine/table-resize-renderer';
import { Ruler } from '@/view/ruler';
import { detectPlatformKind } from '@/engine/navigation-keymap';
import {
  headerFooterApplyToLabel,
  parseHeaderFooterModeChanged,
} from '@/engine/header-footer-mode';
import {
  percentToZoomSliderPosition,
  zoomPercentShortcutTitle,
  zoomSliderPositionToPercent,
} from '@/view/zoom-status-controls';
import { RendererSession, type RendererSessionDiagnostics } from '@/view/renderer-session';
import {
  resolveCanvasKitRenderModeRequest,
  resolveCanvasKitSurfaceRequest,
  resolveRenderBackendRequest,
  resolveRenderProfile,
  type RenderBackendFallbackReason,
} from '@/view/render-backend';
import { normalizeZoomFitMode, resolveZoomFitZoom, type ZoomFitMode } from '@/view/zoom-fit';
import { CENTER_ZOOM_ANCHOR } from '@/view/zoom-anchor';
import { withBusyCursor } from '@/view/busy-cursor';
import { formatPageIndicator } from '@/view/page-indicator';
import { installEmbedRuntime } from '@/embed/runtime';
import { gendocCommands } from '@/command/commands/gendoc';
import type { EmbedRendererRuntimeRequestV1 } from '@/embed/rpc-router';
import { enrichFontDecisionTrace } from '@/core/font-decision-trace';
import { DocumentAgentController } from '@/document-agent/controller';
import { initI18n, t } from '@/i18n/index.ts';
import { MUTATING_METHODS } from '@/core/mutation-method-registry';

// 언어팩 초기화 — 정적 마크업의 라벨을 결정된 로케일로 갱신한다. 카탈로그에 없는 키는
// 원문(ko)으로 물러나므로 번역이 없는 상태에서도 화면은 도입 전과 같다.
initI18n();

const wasm = new WasmBridge();
installDocumentTitle(wasm);
const eventBus = new EventBus();
const documentState = new DocumentDirtyState(eventBus);
// [genDOC patch 0019 / FE-505·FE-504] genDOC 호스트(iframe 부모) 안에 임베드된 경우,
// 이탈 경고는 호스트가 제품 모달 + 자체 beforeunload로 단독 소유한다. 엔진이 자체 beforeunload를
// 설치하면 브라우저 네이티브 alert와 제품 모달이 이중으로 떠서, 임베드 시엔 설치하지 않는다.
// standalone(직접 접속, parent===window)에서는 기존대로 브라우저 기본 이탈 경고를 유지한다.
const __genDocEmbed = (() => {
  try {
    return window.parent !== window;
  } catch {
    return true;
  }
})();
if (!__genDocEmbed) {
  documentState.installBeforeUnload(window);
}
// [genDOC patch 0018 / BAC-2240] 실시간 공동 편집(Yjs).
// ① 문서를 바꾸는 브리지 호출(바깥 호출만)마다 편집 번호를 올리고, 켜져 있으면 부모(호스트)에 gendoc:rhwp:mutation 을 보낸다.
//    호스트 RPC 'coeditMutationEvents' {on} 로 켠다(기본 꺼짐). 목록은 mutation-method-registry 단일 출처.
// ② 호스트가 원격 변경을 넣을 때(coeditCall)는 이벤트·번호를 올리지 않는다.
let __genDocMutationEvents = false;
let __genDocMutationSeq = 0;
let __genDocApplyingRemote = false;
// ③ 한글 조합(IME) 중에는 원격 변경을 넣지 않고(coeditCall 이 busy 로 거절) 알림도 미룬다. 조합 중 문서를 바꾸면
//    조합 위치가 어긋나 「ㅎ한」처럼 글자가 깨진다. 조합이 끝나면 알림을 한 번 보낸다.
let __genDocComposing = false;
const postGenDocMutation = (method: string, ok: boolean) => {
  if (!__genDocMutationEvents) return;
  try {
    window.parent.postMessage({ type: 'gendoc:rhwp:mutation', method, ok, seq: __genDocMutationSeq }, '*');
  } catch {
    /* 호스트 없음 — 무시 */
  }
};
if (__genDocEmbed) {
  document.addEventListener('compositionstart', () => { __genDocComposing = true; }, true);
  document.addEventListener('compositionend', () => {
    // 입력기가 마지막 글자를 넣은 뒤에 알린다.
    setTimeout(() => { __genDocComposing = false; postGenDocMutation('compositionend', true); }, 0);
  }, true);
  let depth = 0;
  const target = wasm as unknown as Record<string, unknown>;
  for (const name of MUTATING_METHODS) {
    const original = target[name];
    if (typeof original !== 'function') continue;
    target[name] = function (this: unknown, ...args: unknown[]) {
      depth += 1;
      let ok = false;
      try {
        const result = (original as (...a: unknown[]) => unknown).apply(wasm, args);
        ok = true;
        return result;
      } finally {
        depth -= 1;
        if (depth === 0 && !__genDocApplyingRemote) {
          __genDocMutationSeq += 1;
          if (!__genDocComposing) postGenDocMutation(name, ok);
        }
      }
    };
  }
  // 문서를 통째로 다시 열면(버전 복원 등) 편집 번호만 올린다 → 열기 전에 읽은 상태로 만든 원격 반영(coeditCall)은 거절된다.
  // 알림은 보내지 않는다(호스트가 loadFile 응답을 보고 같은 문서인지 판단해 Y 를 맞춘다).
  for (const name of ['loadDocument', 'loadDocumentWithPassword', 'createNewDocument']) {
    const original = target[name];
    if (typeof original !== 'function') continue;
    target[name] = function (this: unknown, ...args: unknown[]) {
      try {
        return (original as (...a: unknown[]) => unknown).apply(wasm, args);
      } finally {
        __genDocMutationSeq += 1;
      }
    };
  }
}
const autosaveManager = new AutosaveManager({
  exportBytes: () => wasm.exportHwp(),
  // exportHwp()는 평문 HWP 바이트를 만든다. 보호 문서에서는 복구본을 남기지 않는다 (#5992).
  isRecoveryBlocked: () => wasm.requiresPasswordForSave,
  schedule: autosaveScheduleFromUserSettings(),
  onStatus: handleAutosaveStatus,
});
// [genDOC v0.8.7] host 모드에서는 저장·자동저장을 호스트(계정 DB)가 소유한다. 엔진 로컬 복구본
// (편집마다 exportHwp + IndexedDB 기록)은 운영(0.7.12)에 없던 동작이라 연결하지 않는다.
if (!isGenDocHostMode()) autosaveManager.connect(eventBus);
initThemeSync((effective, mode) => {
  eventBus.emit('theme-changed', { mode, effective });
  eventBus.emit('command-state-changed');
});
// 저장된 도구 상자(기본/서식) 보이기·숨기기 복원 — 문서 로드와 무관하고, WASM 초기화보다
// 먼저 반영해야 숨긴 도구 모음이 잠깐 보였다 사라지지 않는다(모듈 스크립트라 DOM 은 이미 파싱됨).
syncToolboxMenu();
const iconToolbarScroller = initIconToolbarScroller(document.getElementById('icon-toolbar'));
initStyleToolbarOverflow(document.getElementById('style-bar'));

/**
 * 호스트 저장 완료 통지 (#2660).
 *
 * 호스트가 내보내기 바이트의 영속화(업로드/핸드오프)를 마친 뒤 호출한다.
 * draft 삭제 "완료"까지 await하므로, resolve 이후 팝업을 닫아도 IndexedDB
 * 삭제가 잘리지 않는다. export 시점에는 호출하지 않는다(실패 시 백업 보존).
 */
async function completeHostSave(fileName?: string): Promise<{ ok: true; wasDirty: boolean }> {
  const wasDirty = documentState.isDirty();
  if (fileName) wasm.fileName = fileName;
  documentState.markClean('host-save');
  await autosaveManager.discardCurrentDraft('host-save');
  return { ok: true, wasDirty };
}

// 호스트 통합용 공개 API — 팝업/포크 등 SDK 없이 스튜디오 페이지 안에서 통합하는
// 호스트를 위해 프로덕션 빌드에도 항상 노출한다 (iframe 호스트는 embed RPC 사용).
(window as any).rhwpStudio = {
  notifySaved: (fileName?: string) => completeHostSave(fileName),
  fonts: { setProvider: setHostFontProvider, getState: getHostFontState },
};

// E2E 테스트용 전역 노출 (개발 모드 전용)
if (import.meta.env.DEV) {
  (window as any).__wasm = wasm;
  (window as any).__eventBus = eventBus;
  (window as any).__documentState = documentState;
  (window as any).__autosaveManager = autosaveManager;
  (window as any).__theme = { getThemeMode, getEffectiveTheme, setThemeMode };
  (window as any).__localFonts = {
    clearStoredLocalFonts,
    detectLocalFonts,
    getLocalFontState,
    resolveLocalFont,
  };
  initRhwpDev(wasm);
}
let canvasView: CanvasView | null = null;
let inputHandler: InputHandler | null = null;
let documentAgent: DocumentAgentController | null = null;
let toolbar: Toolbar | null = null;
let ruler: Ruler | null = null;
let rendererSession: RendererSession | null = null;
let editMode: EditorEditMode = 'normal';
let rendererRuntimeRequest: EmbedRendererRuntimeRequestV1 | null = null;
let renderBackendFallbackReason: RenderBackendFallbackReason | null = null;
let rendererInitializationError: string | null = null;
let rendererInitialized = false;
let extensionViewerSettings: ExtensionViewerSettings = {
  disableExternalWebFonts: false,
};
/** DEV 동적 런타임의 realm 단위 해제선. 현재 Studio에는 뷰 교체 경로가 없어 호출하지 않는다. */
let stopDevelopmentRenderRuntime: (() => void) | null = null;

/**
 * 개발 전용 렌더 교체를 앱 조립점에서만 시작한다 (#4636, #4641).
 *
 * `WasmBridge`는 wasm 초기화와 문서 소유만, `CanvasView`는 화면 수명만 맡는다. 개발 소켓과
 * 리비전 감시는 여기서 DEV 동적 import로만 만들고 문서 리비전이 아닌 렌더 코드가 바뀌면 현재
 * 뷰를 직접 다시 그린다. 이 함수 전체는 production build에서 제거돼 runtime chunk도 남지 않는다.
 */
async function startDevelopmentRenderRuntime(): Promise<void> {
  if (!import.meta.env.DEV || stopDevelopmentRenderRuntime || !canvasView) return;
  try {
    const runtime = await import('@/core/subsecond-runtime');
    stopDevelopmentRenderRuntime = runtime.startDevelopmentRenderRuntime(
      wasm.getWasmModuleExports(),
      () => wasm.borrowDocumentHandle(),
      () => canvasView?.refreshPages(),
      { measureHeapBytes: () => wasm.getWasmLinearMemoryBytes() },
    );
  } catch (error) {
    // 개발 편의 기능 실패가 문서 편집기 초기화를 막으면 안 된다.
    console.warn('[main] 개발용 렌더 코드 교체를 시작하지 못했습니다:', error);
  }
}


// ─── UI chrome 프로파일 (#4564) ─────────────────────────────
// 문서 수명주기(열기/저장)를 호스트가 소유하는 임베드 구성용 opt-in 스위치.
// 파라미터가 없거나 미지원 값이면 full — 기존 표면 그대로다.
const chromeModeRequest = resolveChromeModeRequest(window.location.search);
const chromeMode = chromeModeRequest.mode;
if (chromeModeRequest.unsupportedReason) {
  console.warn(
    `[main] 지원하지 않는 chrome 값입니다: ${chromeModeRequest.requested}; full 프로파일을 사용합니다.`,
  );
}

// ─── 커맨드 시스템 ─────────────────────────────
const registry = new CommandRegistry();

function getContext(): EditorContext {
  const hasDoc = wasm.pageCount > 0;
  const canEditFormField = inputHandler?.canEditCurrentFormField() ?? false;
  const isFormMode = editMode === 'form';
  return {
    hasDocument: hasDoc,
    hasSelection: inputHandler?.hasSelection() ?? false,
    hasCopiedFormat: inputHandler?.hasCopiedFormat() ?? false,
    inTable: inputHandler?.isInTable() ?? false,
    inCellSelectionMode: inputHandler?.isInCellSelectionMode() ?? false,
    hasMultiCellSelection: inputHandler?.hasMultiCellSelection() ?? false,
    hasTableTransposeClipboard: wasm.hasTableTransposeClipboard(),
    inTableObjectSelection: inputHandler?.isInTableObjectSelection() ?? false,
    inPictureObjectSelection: inputHandler?.isInPictureObjectSelection() ?? false,
    inField: inputHandler?.isInField() ?? false,
    isEditable: !isFormMode || canEditFormField,
    editMode,
    isFormMode,
    canEditFormField,
    canUndo: inputHandler?.canUndo() ?? false,
    canRedo: inputHandler?.canRedo() ?? false,
    zoom: canvasView?.getViewportManager().getZoom() ?? 1.0,
    showControlCodes: wasm.getShowControlCodes(),
    showParagraphMarks: wasm.getShowParagraphMarks(),
    isDirty: documentState.isDirty(),
    sourceFormat: hasDoc ? (wasm.getSourceFormat() as 'hwp' | 'hwpx' | 'hml') : undefined,
  };
}

function setEditMode(mode: EditorEditMode): void {
  editMode = mode;
  inputHandler?.setEditMode(mode);
  document.documentElement.dataset.editMode = mode;
  document.querySelectorAll('[data-cmd="view:form-mode"]').forEach(el => {
    el.classList.toggle('active', mode === 'form');
  });
  sbMessage().textContent = mode === 'form' ? t('ui.sbMessage.formMode') : t('ui.sbMessage.editMode');
  eventBus.emit('edit-mode-changed', mode);
  eventBus.emit('command-state-changed');
}

const commandServices: CommandServices = {
  eventBus,
  wasm,
  documentState,
  getContext,
  getInputHandler: () => inputHandler,
  getViewportManager: () => canvasView?.getViewportManager() ?? null,
  gotoPage: (globalPage) => canvasView?.gotoPage(globalPage) ?? false,
  refreshDocumentStatus: () => {
    sbMessage().textContent = t('ui.sbMessage.filePages', { p1: wasm.fileName, p2: wasm.pageCount });
  },
  setEditMode,
};

const dispatcher = new CommandDispatcher(registry, commandServices, eventBus);

// 자동화 표면 — 외부 JavaScript 가 커맨드·메뉴를 다루는 자리. 실행은 메뉴·툴바·키보드와 같은
// dispatcher 를 타므로 게이트가 갈리지 않는다. 메뉴 컨테이너는 이 시점에 아직 없을 수 있어
// 함수로 넘긴다.
const automation = new AutomationHost({
  registry,
  dispatcher,
  getContext,
  getMenuContainer: () => document.getElementById('menu-bar'),
});
(window as any).rhwpStudio.automation = automation;

/**
 * 플러그인 allowlist.
 *
 * **프로덕션에서는 비어 있다** — 임의 URL 로드 경로를 만들지 않는다는 계약이고, 여기서 거절하면
 * 호스트가 `PLUGIN_NOT_ALLOWED` 로 답한다. 개발 빌드에만 계약 검증용 시험 플러그인이 있다.
 */
async function resolvePlugin(id: string): Promise<StudioPlugin> {
  // `__RHWP_HWPCTRL__` 이 false 인 빌드에서는 이 분기가 통째로 사라진다 — 청크도, npm 패키지
  // 의존도 남지 않는다. studio 만 떼어 배포하는 구성이다(`RHWP_WITHOUT_HWPCTRL=1`).
  if (__RHWP_HWPCTRL__ && id === 'hwpctrl') {
    // 번들에 있는 이름만 허용한다. 동적 import 라 올리지 않으면 코드도 로드되지 않는다.
    return (await import('@rhwp/hwpctrl/studio-plugin')).hwpctrlStudioPlugin as StudioPlugin;
  }
  if (import.meta.env.DEV && id === 'dev-probe') {
    return (await import('@/plugin/dev-probe-plugin')).devProbePlugin;
  }
  throw new Error(`허용되지 않은 플러그인: ${id}`);
}

const plugins = new PluginHostRegistry({
  wasm,
  automation,
  eventBus,
  getInputHandler: () => inputHandler,
  loadDocument: (bytes, fileName) => loadBytes(bytes, fileName ?? 'document.hwp', null),
  createBlankDocument: () => { void createNewDocument(); },
  resolve: resolvePlugin,
});
(window as any).rhwpStudio.plugins = plugins;

// 모든 내장 커맨드 등록. embed 프로파일에서는 문서 수명주기 커맨드를 등록하지 않는다 —
// registerAll이 메뉴 클릭·단축키·전역 단축키·커맨드 팔레트가 모두 지나는 choke point라
// 이 필터 하나로 충분하다. 파일 수명주기 커맨드에 더해 edit:compare-documents도 거른다:
// 비교 실행이 오른쪽 문서를 현재 에디터에 로드하는, 호스트가 감지할 수 없는 문서 교체
// 진입점이다. shortcut-map의 파일 매핑은 그대로 둔다: 매핑이 남아야 Ctrl+S/Ctrl+P가
// preventDefault로 계속 삼켜져 브라우저 저장/인쇄 대화상자로 빠지지 않는다.
// Ctrl+Shift+S의 셀 블록 문맥 라우터도 Save As가 미등록이면 이벤트만 소비하므로
// table:block-sum으로 폴스루하지 않는다. 미등록 커맨드 dispatch는 무해하게 false를 반환한다.
registry.registerAll(
  chromeMode === 'embed'
    ? fileCommands.filter((cmd) => !EMBED_HIDDEN_FILE_COMMAND_IDS.includes(cmd.id))
    : fileCommands,
);
registry.registerAll(
  chromeMode === 'embed'
    ? editCommands.filter((cmd) => !EMBED_HIDDEN_EDIT_COMMAND_IDS.includes(cmd.id))
    : editCommands,
);
registry.registerAll(viewCommands);
registry.registerAll(formatCommands);
registry.registerAll(insertCommands);
registry.registerAll(tableCommands);
registry.registerAll(pageCommands);
registry.registerAll(toolCommands);
registry.registerAll(gendocCommands);

/**
 * embed 프로파일의 메뉴·도구막대 정리 — index.html은 그대로 두고 부트 시 런타임에
 * 제거한다(기본 full 프로파일의 정적 마크업·테스트에 무회귀). 숨김 커맨드를 참조하는
 * 모든 표면(파일 메뉴 항목, 편집 메뉴의 문서 비교, 도구막대 버튼·split 메뉴 항목)을
 * data-cmd로 일괄 제거한다. 모듈 스크립트는 문서 파스 후 실행되므로 이 시점의 톱레벨
 * DOM 접근은 안전하고, MenuBar는 이후 initialize()에서 정리된 DOM을 읽는다.
 * `#file-input`은 커맨드 표면이 아니라 입력 채널이므로 건드리지 않는다 —
 * setupFileInput이 존재를 전제한다.
 */
function pruneEmbedChrome(): void {
  for (const id of [...EMBED_HIDDEN_FILE_COMMAND_IDS, ...EMBED_HIDDEN_EDIT_COMMAND_IDS]) {
    document.querySelectorAll(`[data-cmd="${id}"]`).forEach((item) => item.remove());
  }
  const dropdown = document.querySelector('.menu-item[data-menu="file"] .menu-dropdown');
  if (!dropdown) return;
  dropdown.querySelectorAll('.md-sub[data-recent]').forEach((sub) => sub.remove());
  // 고아가 된 구분선 정리: 선행 항목이 없거나 구분선끼리 연속이면 제거하고,
  // 말단에 남은 구분선도 제거한다.
  dropdown.querySelectorAll('.md-sep').forEach((sep) => {
    const prev = sep.previousElementSibling;
    if (!prev || prev.classList.contains('md-sep')) sep.remove();
  });
  const last = dropdown.lastElementChild;
  if (last?.classList.contains('md-sep')) last.remove();
}
if (chromeMode === 'embed') pruneEmbedChrome();

if (chromeMode === 'embed') {
  // 문서 로드 전에는 InputHandler가 없어 shortcut-map 경로가 저장·인쇄 단축키를
  // 삼키지 못하고 브라우저 저장/인쇄 대화상자로 빠진다. 초기화를 기다리지 않는
  // 모듈 최상위 등록이라 WASM 로딩 중에도 새지 않고, capture 단계라 다이얼로그
  // 등의 stopPropagation보다 먼저 돌며, preventDefault만 한다 — 대상 커맨드는
  // embed에서 미등록이고, InputHandler 활성 시의 중복 preventDefault는 무해하다.
  document.addEventListener('keydown', (e) => {
    if (isEmbedSwallowedFileShortcut(e)) e.preventDefault();
  }, true);
}

// 상태 바 요소
const sbMessage = () => document.getElementById('sb-message')!;
const sbPage = () => document.getElementById('sb-page')!;
const sbSection = () => document.getElementById('sb-section')!;
const sbZoomVal = () => document.getElementById('sb-zoom-val')!;
let autosaveStatusRestoreTimer: ReturnType<typeof setTimeout> | null = null;
let autosavePreviousMessage: string | null = null;

function autosaveScheduleFromUserSettings(): AutosaveScheduleSettings {
  const settings = userSettings.getAutosaveSettings();
  return {
    recoveryEnabled: settings.recoveryEnabled,
    recoveryIntervalMs: settings.recoveryIntervalMinutes * 60_000,
    idleEnabled: settings.idleSaveEnabled,
    idleDelayMs: settings.idleDelaySeconds * 1_000,
  };
}

function handleAutosaveStatus(status: AutosaveStatus): void {
  const message = document.getElementById('sb-message');
  if (!message) return;
  if (autosaveStatusRestoreTimer) {
    clearTimeout(autosaveStatusRestoreTimer);
    autosaveStatusRestoreTimer = null;
  }

  if (status.state === 'saving') {
    if (autosavePreviousMessage === null) {
      autosavePreviousMessage = message.textContent ?? '';
    }
    message.textContent = '복구용 자동 저장 중...';
    return;
  }

  const restoreTarget = autosavePreviousMessage
    ?? (status.state === 'blocked' ? message.textContent ?? '' : null);
  autosavePreviousMessage = null;
  let nextMessage: string;
  if (status.state === 'saved') {
    nextMessage = `복구용 자동 저장 완료 (${formatBytes(status.byteLength)})`;
  } else if (status.state === 'blocked') {
    // 실패가 아니라 의도된 차단이므로 구분해서 알린다 (#5992).
    nextMessage = '보호 문서는 복구용 자동 저장을 하지 않습니다';
  } else {
    nextMessage = '복구용 자동 저장 실패';
  }
  message.textContent = nextMessage;
  if (restoreTarget !== null && restoreTarget !== nextMessage) {
    autosaveStatusRestoreTimer = setTimeout(() => {
      if (message.textContent === nextMessage) {
        message.textContent = restoreTarget;
      }
      autosaveStatusRestoreTimer = null;
    }, status.state === 'saved' ? 1_600 : 4_000);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib.toFixed(1)} KiB`;
  return `${(kib / 1024).toFixed(1)} MiB`;
}

function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    window.setTimeout(finish, 50);
    requestAnimationFrame(() => requestAnimationFrame(finish));
  });
}

async function updateLoadProgress(percent: number, label: string): Promise<void> {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  sbMessage().textContent = `파일 로딩 ${safePercent}% - ${label}`;
  await waitForNextPaint();
}

/**
 * CanvasKit은 browser CSS font fallback을 사용하지 않는다. 첫 replay의 preflight가 요구한
 * face는 prepareCanvasKitDocument에서 먼저 준비하고, 여기서는 문서 전체 face 및 사용자가
 * 새로 승인한 local face를 보충한 뒤 현재 뷰만 다시 그린다.
 */
function prepareCanvasKitLocalFonts(fontNames: readonly string[] | undefined): void {
  const renderer = canvasView?.getRenderBackend() === 'canvaskit'
    ? rendererSession?.getCanvasKitRenderer() ?? null
    : null;
  if (!renderer || !fontNames?.length) return;
  const requestedFonts = [...fontNames];
  void (async () => {
    await loadStoredLocalFonts();
    await renderer.prepareLocalFonts(requestedFonts);
    if (
      renderer === rendererSession?.getCanvasKitRenderer()
      && canvasView?.getRenderBackend() === 'canvaskit'
    ) {
      // 등록 성공 여부와 관계없이 pending 진단이 끝난 상태를 page snapshot에 반영한다.
      eventBus.emit('document-view-changed');
    }
  })().catch((error) => {
    console.warn('[CanvasKit] 로컬 Typeface 준비 실패, 기본 fallback으로 계속 표시합니다:', error);
  });
}

async function initialize(): Promise<void> {
  const msg = sbMessage();
  try {
    extensionViewerSettings = await loadExtensionViewerSettings();
    if (extensionViewerSettings.disableExternalWebFonts) {
      console.info('[main] 외부 웹폰트 사용 안 함 옵션이 켜져 있습니다.');
    }
    // [genDOC BAC-2067] 함초롬 2종(21MB)을 기다리지 않는다. 쪽 나눔은 WASM 내장 메트릭(HCR Batang/Dotum)으로
    // 계산하므로 폰트 파일과 무관하다. WASM 을 먼저 받고(대역폭 경쟁 X) 폰트는 뒤에서 받아 다 오면 다시 그린다.
    msg.textContent = 'WASM 로딩 중...';
    await wasm.initialize();
    void loadWebFonts([], undefined, extensionViewerSettings).then(repaintAfterWebFonts);  // CSS @font-face 등록 + CRITICAL 폰트
    if (import.meta.env.DEV) {
      initRhwpDev(wasm);
    }
    const renderBackendRequest = resolveRenderBackendRequest(window.location.search);
    const canvaskitModeRequest = resolveCanvasKitRenderModeRequest(window.location.search);
    const canvaskitMode = canvaskitModeRequest.mode;
    const canvaskitSurfaceRequest = resolveCanvasKitSurfaceRequest(window.location.search);
    const renderProfile = resolveRenderProfile(window.location.search);
    const diagnosticsBackendRequest: EmbedRendererRuntimeRequestV1['backend'] =
      renderBackendRequest.backend === 'auto'
        ? { ...renderBackendRequest, backend: 'canvas2d' }
        : { ...renderBackendRequest, backend: renderBackendRequest.backend };
    rendererRuntimeRequest = {
      backend: diagnosticsBackendRequest,
      canvaskitMode: canvaskitModeRequest,
      canvaskitSurface: canvaskitSurfaceRequest,
      renderProfile,
    };
    if (renderBackendRequest.unsupportedReason) {
      console.warn(
        `[main] 지원하지 않는 renderer 값입니다: ${renderBackendRequest.requested}; Canvas2D를 사용합니다.`,
      );
    }
    if (canvaskitModeRequest.unsupportedReason) {
      console.warn(
        `[main] 지원하지 않는 CanvasKit mode입니다: ${canvaskitModeRequest.requested}; default를 사용합니다.`,
      );
    }
    renderBackendFallbackReason = renderBackendRequest.unsupportedReason ?? null;
    rendererSession = new RendererSession(
      renderBackendRequest,
      canvaskitModeRequest,
      canvaskitSurfaceRequest,
      renderProfile,
      async (mode, surface) => {
        msg.textContent = 'CanvasKit 로딩 중...';
        const { CanvasKitLayerRenderer } = await import('@/view/canvaskit-renderer');
        return CanvasKitLayerRenderer.create(mode, surface, {
          requirePreparedFontFamilies: renderBackendRequest.backend === 'auto',
        });
      },
      {
        transformCanvasKitPreflight(report) {
          const plan = resolveCanvasKitFontPlan(
            report.requiredFontFamilies,
            extensionViewerSettings,
          );
          const blockers = plan.unavailableFonts.map(font => `fontUnavailable:${font}`);
          return withCanvasKitSurfaceBlockers(
            report,
            blockers,
          );
        },
        async prepareCanvasKitDocument(renderer, report) {
          if (hasHostFontProvider()) {
            const documentGeneration = wasm.documentGeneration;
            const generation = getHostFontState().generation;
            await prepareHostFontCatalog();
            if (generation !== getHostFontState().generation || documentGeneration !== wasm.documentGeneration) return;
            const records = new Map<string, LocalFontRecord>();
            for (let page = 0; page < wasm.pageCount; page++) {
              for (const record of collectHostFontRequests(wasm.getPageLayerTreeObject(page, renderProfile))) {
                records.set(localFontFaceKey(record), record);
              }
            }
            await renderer.prepareHostFonts([...records.values()]);
          }
          // Explicit CanvasKit has no document-wide auto-selection preflight.
          if (!report) return;
          const plan = resolveCanvasKitFontPlan(
            report.requiredFontFamilies,
            extensionViewerSettings,
          );
          if (plan.unavailableFonts.length > 0) {
            throw new Error(`CanvasKit font family가 준비되지 않았습니다: ${plan.unavailableFonts.join(', ')}`);
          }
          try {
            // 저장된 Local Font Access 권한이 있으면 첫 replay부터 원 face의 SFNT bytes를
            // CanvasKit에 전달한다. CSS local()에서 EBDT face가 두부로 바뀌는 경로를 타지 않는다.
            await loadStoredLocalFonts();
            await renderer.prepareLocalFonts(report.requiredFontFamilies);
          } catch (error) {
            // 로컬 권한이 만료됐거나 face 읽기에 실패해도 portable bundled face로 계속 연다.
            console.warn(
              '[CanvasKit] 저장된 로컬 Typeface 사전 준비 실패, bundled fallback으로 계속합니다:',
              error,
            );
          }
          await renderer.prepareBundledFonts(plan.sources);
        },
      },
    );
    msg.textContent = 'HWP 파일을 선택해주세요.';

    const container = document.getElementById('scroll-container')!;
    canvasView = new CanvasView(
      container,
      wasm,
      eventBus,
      rendererSession,
    );
    await startDevelopmentRenderRuntime();

    // [#3313] 외부 연결 그림(HWP3 pic_type=0)의 비동기 주입이 첫 렌더 이후에 끝나면
    // 화면이 이전 프레임(그림 없는 상태)에 머무른다. 주입 완료 시 뷰 문서를 다시
    // 로드해 페이지 트리를 재구성한다 — dirty 마킹 없는 뷰 전용 갱신.
    wasm.onExternalImagesInjected = () => {
      void canvasView?.loadDocument();
    };

    // 눈금자 초기화
    ruler = new Ruler(
      document.getElementById('h-ruler') as HTMLCanvasElement,
      document.getElementById('v-ruler') as HTMLCanvasElement,
      container,
      eventBus,
      wasm,
      canvasView.getVirtualScroll(),
      canvasView.getViewportManager(),
    );

    inputHandler = new InputHandler(
      container, wasm, eventBus,
      canvasView.getVirtualScroll(),
      canvasView.getViewportManager(),
    );
    inputHandler.setEditMode(editMode);
    documentAgent?.dispose();
    documentAgent = new DocumentAgentController({
      wasm,
      input: inputHandler,
      eventBus,
      isDirty: () => documentState.isDirty(),
      render: () => canvasView!.refreshDocumentAgentMutation(),
    });

    // 눈금자 핀 드래그 커밋 — 종류(문단 서식/쪽 여백)에 따라 InputHandler 호출은 다르지만
    // 진입점은 하나다. 콜백 두 개로 나뉘어 있었을 때 한쪽만 executeOperation 커밋 경로를
    // 타고 다른 쪽은 wasm을 직접 호출하는 어긋남이 실제로 발생했었다 — 쪽 여백 핀 드래그가
    // 모델은 바꿨지만 CanvasView를 재플로우시키지 못한 사례. 여기서 그 어긋남을 구조적으로
    // 막는다: 두 갈래 모두 이 한 함수 안에서, 같은 InputHandler 커밋 원리(executeOperation)
    // 를 거친다.
    ruler.onCommitPin = (commit) => {
      if (!inputHandler) return;
      if (commit.kind === 'paraProps') {
        inputHandler.applyParaPropsAtCursor(commit.props);
        return;
      }
      inputHandler.executeOperation({
        kind: 'snapshot',
        operationType: 'pageMargin',
        operation: (wasm) => {
          wasm.setPageMargin(commit.pageIdx, commit.marginKind, commit.hwpunit);
          return inputHandler!.getCursorPosition();
        },
      });
    };

    // [#4180] 저장 시점 캐럿 스탬핑 — 셀/글상자 캐럿은 현행 캐럿 필드(list_id 를
    // 구역 인덱스로 쓰는 rhwp 관례)로 표현 불가 → 호스트 문단 시작으로 강등.
    wasm.onBeforeExport = () => {
      const p = inputHandler?.getCursorPosition();
      if (!p) return;
      wasm.setCaretPosition(
        p.sectionIndex,
        p.parentParaIndex ?? p.paragraphIndex,
        p.parentParaIndex !== undefined ? 0 : p.charOffset,
      );
    };

    toolbar = new Toolbar(document.getElementById('style-bar')!, wasm, eventBus, dispatcher);
    toolbar.setEnabled(false);

    // InputHandler에 커맨드 디스패처 및 컨텍스트 메뉴 주입
    inputHandler.setDispatcher(dispatcher);
    inputHandler.setContextMenu(new ContextMenu(dispatcher, registry));
    inputHandler.setCommandPalette(new CommandPalette(registry, dispatcher));
    inputHandler.setCellSelectionRenderer(
      new CellSelectionRenderer(
        container,
        canvasView.getVirtualScroll(),
        (phase) => eventBus.emit('cell-selection-phase-changed', phase),
      ),
    );
    inputHandler.setTableObjectRenderer(
      new TableObjectRenderer(container, canvasView.getVirtualScroll()),
    );
    inputHandler.setTableResizeRenderer(
      new TableResizeRenderer(container, canvasView.getVirtualScroll()),
    );
    inputHandler.setPictureObjectRenderer(
      new TableObjectRenderer(container, canvasView.getVirtualScroll(), true),
    );

    new MenuBar(document.getElementById('menu-bar')!, eventBus, dispatcher, registry, {
      onMenuOpen: (menuName) => {
        if (menuName === 'file') void renderRecentSubmenu();
      },
    });

    // 툴바 내 data-cmd 버튼 클릭 → 커맨드 디스패치
    document.querySelectorAll('.tb-btn[data-cmd]').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const cmd = (btn as HTMLElement).dataset.cmd;
        if (cmd) dispatcher.dispatch(cmd, { anchorEl: btn as HTMLElement });
      });
      btn.addEventListener('click', (event) => {
        if ((event as MouseEvent).detail !== 0) return;
        const cmd = (btn as HTMLElement).dataset.cmd;
        if (cmd) dispatcher.dispatch(cmd, { anchorEl: btn as HTMLElement });
      });
    });

    document.querySelectorAll('.tb-split').forEach(split => {
      const arrow = split.querySelector<HTMLButtonElement>('.tb-split-arrow');
      const menu = split.querySelector<HTMLElement>('.tb-split-menu');
      if (arrow) {
        arrow.setAttribute('aria-haspopup', 'menu');
        arrow.setAttribute('aria-expanded', 'false');
        arrow.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          closeToolbarSplitMenus(document, split);
          const open = !split.classList.contains('open');
          setToolbarSplitOpen(split, open, {
            focus: open && (e as MouseEvent).detail === 0 ? 'first' : undefined,
          });
        });
        arrow.addEventListener('keydown', (event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          closeToolbarSplitMenus(document, split);
          setToolbarSplitOpen(split, true, {
            focus: event.key === 'ArrowDown' ? 'first' : 'last',
          });
        });
      }
      split.querySelectorAll('.tb-split-item[data-cmd]').forEach(item => {
        item.addEventListener('click', (e) => {
          e.preventDefault();
          setToolbarSplitOpen(split, false, { returnFocus: (e as MouseEvent).detail === 0 });
          const cmd = (item as HTMLElement).dataset.cmd;
          if (cmd) dispatcher.dispatch(cmd, { anchorEl: item as HTMLElement });
        });
      });
      menu?.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setToolbarSplitOpen(split, false, { returnFocus: true });
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          moveToolbarSplitFocus(split, target, event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          const items = toolbarSplitItems(split);
          (event.key === 'Home' ? items[0] : items.at(-1))?.focus({ preventScroll: true });
        }
      });
    });
    // 외부 클릭 시 스플릿 메뉴 닫기
    document.addEventListener('mousedown', () => {
      closeToolbarSplitMenus(document);
    });

    // #780: 도구 모음/서식 도구 모음 영역 mousedown 시 focus 이동 방지
    // — 편집 영역의 텍스트 선택(cursor.anchor)이 보존되어야 서식 적용이 동작함
    for (const id of ['icon-toolbar', 'style-bar']) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('mousedown', (e) => {
        if ((e.target as HTMLElement).tagName !== 'INPUT' && (e.target as HTMLElement).tagName !== 'SELECT') {
          e.preventDefault();
        }
      });
    }

    setupFileInput();
    setupZoomControls();
    setupEventListeners();
    setupModalFocusRestore();
    setupGlobalShortcuts();
    // 시작 진입점은 순서를 지켜야 한다 — ?url= 로드와 자동저장 복구가 문서를 열 기회를
    // 먼저 갖고, 아무도 열지 않았을 때만 빈 문서를 연다.
    void (async () => {
      await loadFromUrlParam();
      // embed 프로파일: 자동저장 복구 다이얼로그의 드래프트 복원도 호스트가 감지할 수
      // 없는 문서 교체 경로이므로 띄우지 않는다 (드래프트 기록 자체는 유지).
      if (chromeMode !== 'embed' && !isGenDocHostMode()) await offerAutosaveRecoveryIfIdle();
      await openBlankDocumentIfIdle();
    })();
    // embed 프로파일: PWA launch queue로 문서를 넘겨받는 진입도 문서 교체 경로이므로
    // 설치하지 않는다.
    if (chromeMode !== 'embed') {
      installPwaFileHandling(window as FileHandlingWindowLike, {
        openDocumentBytes(payload) {
          eventBus.emit('open-document-bytes', payload);
        },
        notifyUnsupportedFile(fileName) {
          showLoadError(new Error(`지원하지 않는 파일 형식입니다: ${fileName}. HWP/HWPX/HML 파일만 지원합니다.`));
        },
        notifyError(error) {
          showLoadErrorUnlessCancelled(error);
        },
        notifyMultipleFiles(count) {
          console.warn(`[pwa-file-handling] 여러 파일(${count}개)이 전달되어 첫 번째 파일만 엽니다.`);
        },
      });
    }

    // E2E 테스트용 전역 노출 (개발 모드 전용)
    if (import.meta.env.DEV) {
      if (new URLSearchParams(window.location.search).get('scrollProbe') === '1') {
        const { installPageScrollProbe } = await import('./dev/page-scroll-probe');
        installPageScrollProbe(canvasView, ruler, wasm, eventBus, async path => {
          const response = await fetch(`/samples/${encodeURI(path)}`);
          if (!response.ok) throw new Error(`fixture ${response.status}: ${path}`);
          await loadBytes(new Uint8Array(await response.arrayBuffer()), path.split('/').pop()!, null,
            performance.now(), { skipRecent: true, suppressDialogs: true });
        });
      }
      (window as any).__inputHandler = inputHandler;
      (window as any).__canvasView = canvasView;
      (window as any).__renderBackend = null;
      (window as any).__renderBackendRequest = renderBackendRequest;
      (window as any).__rendererRuntimeRequest = rendererRuntimeRequest;
      (window as any).__renderBackendFallbackReason = renderBackendFallbackReason;
      (window as any).__canvaskitRenderMode = canvaskitMode;
      (window as any).__canvaskitSurfaceRequest = canvaskitSurfaceRequest;
      (window as any).__renderProfile = renderProfile;
    }
    rendererInitialized = true;
  } catch (error) {
    rendererInitializationError = error instanceof Error ? error.message : String(error);
    msg.textContent = `WASM 초기화 실패: ${error}`;
    console.error('[main] WASM 초기화 실패:', error);
  }
}

/** 마지막 모달 종료 뒤 활성 편집기의 키보드 진입점을 textarea로 되돌린다 (#3414). */
function setupModalFocusRestore(): void {
  document.addEventListener(MODAL_DIALOG_CLOSED_EVENT, () => {
    if (inputHandler?.isActive()) inputHandler.focus();
  });
}

/** 포커스 주인과 무관하게 문서를 움직여야 하는 키 — 편집기 경로로 넘긴다. */
const DOCUMENT_NAVIGATION_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End']);
const GLOBAL_VIEW_SHORTCUTS = new Set([
  'view:zoom-in',
  'view:zoom-out',
  'view:zoom-100',
  'view:toolbox-basic',
]);

/**
 * 전역 단축키 핸들러 — InputHandler.active 여부와 무관하게 동작해야 하는 단축키.
 * 예: 문서 미로드 상태에서도 Alt+N(새 문서), Ctrl+O(열기) 등.
 */
function setupGlobalShortcuts(): void {
  document.addEventListener('keydown', (e) => {
    // 네이티브 입력 및 contentEditable 내부의 키는 해당 요소가 소유한다.
    if (isTextEditingTarget(e.target)) return;

    // PgUp/PgDn·Home/End 는 문서를 보며 움직이는 키다. 툴바 버튼·서식 콤보를 한 번
    // 누르면 포커스가 편집기 textarea 를 떠나 InputHandler 가 키를 받지 못하고, 스크롤
    // 컨테이너도 포커스 대상이 아니라 브라우저 기본 동작조차 없어 통째로 무동작이 된다.
    // 편집기가 활성이면 keydown 을 그대로 편집기 경로에 넘겨, 포커스가 어디에 있든 같은
    // 분기·같은 결과(캐럿 이동 + 화면 이동)를 준다 — 여기에 로직을 복제하지 않는다.
    // (글자 편집 요소가 target 이면 위에서 이미 return 하므로 이중 실행되지 않고,
    //  모달이 떠 있으면 Dialog 의 capture 핸들러가 먼저 전파를 끊는다.)
    // select 등 이 키를 자체 소비하는 위젯보다 문서 이동을 우선한다 — studio 에서
    // chrome 위젯은 스쳐 가는 대상이고 사용자가 보고 있는 것은 문서다.
    if (DOCUMENT_NAVIGATION_KEYS.has(e.key) && !e.altKey) {
      if (inputHandler?.isActive()) {
        inputHandler.handleDocumentNavigationKey(e);
        return;
      }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        // 문서는 떠 있지만 편집기가 활성이 아닌 보기 상태 — 화면만 옮긴다.
        e.preventDefault();
        canvasView?.scrollByPage(e.key === 'PageUp' ? -1 : 1);
        return;
      }
    }
    // 배율·도구 상자 키는 편집 textarea에서는 InputHandler가 소유하고, 그 밖의 포커스에서는
    // 이 전역 경로가 같은 커맨드를 한 번만 실행한다. 브라우저 기본 페이지 줌은 막는다.
    const globalShortcutId = matchShortcut(e, defaultShortcuts);
    if (globalShortcutId && GLOBAL_VIEW_SHORTCUTS.has(globalShortcutId)) {
      e.preventDefault();
      dispatcher.dispatch(globalShortcutId);
      return;
    }
    // textarea가 아닌 곳에 포커스가 빠진 활성 편집기는 자체 keydown을 받지 못한다.
    // 이때 undo/redo만 dispatcher로 보완한다. textarea가 target이면 위에서 이미 return하므로
    // InputHandler와 이중 실행되지 않으며, 다른 단축키의 기존 전역 소유 범위도 넓히지 않는다.
    if (inputHandler?.isActive()) {
      const commandId = matchShortcut(e, defaultShortcuts);
      if (commandId === 'edit:undo' || commandId === 'edit:redo') {
        const result = dispatcher.dispatchWithResult(commandId);
        if (result.ok || result.reason === 'threw') e.preventDefault();
      } else if (commandId === 'edit:select-all') {
        handleDocumentSelectAllShortcut(
          e,
          document.querySelector('.modal-overlay'),
          () => { dispatcher.dispatchWithResult(commandId); },
          () => { inputHandler?.focus(); },
        );
      }
      return;
    }

    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    // Alt+N / Alt+ㅜ → 새 문서 (문서 미로드 상태에서도 동작)
    if (e.altKey && !ctrlOrMeta && !e.shiftKey) {
      if (e.key === 'n' || e.key === 'N' || e.key === 'ㅜ') {
        e.preventDefault();
        dispatcher.dispatch('file:new-doc');
        return;
      }
    }
    // Ctrl/Cmd+O → 열기 (문서 미로드 상태에서도 동작)
    if (ctrlOrMeta && !e.altKey && !e.shiftKey) {
      if (e.key === 'o' || e.key === 'O' || e.key === 'ㅐ') {
        e.preventDefault();
        dispatcher.dispatch('file:open');
        return;
      }
    }
  }, false);
}

function setupFileInput(): void {
  const fileInput = document.getElementById('file-input') as HTMLInputElement;

  fileInput.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const skipUnsavedGuard = input.dataset.skipUnsavedGuard === 'true';
    delete input.dataset.skipUnsavedGuard;
    const file = input.files?.[0];
    if (!file) return;
    if (!isSupportedDocumentFileName(file.name)) {
      alert('HWP/HWPX/HML 파일만 지원합니다.');
      fileInput.value = '';
      return;
    }
    await loadFile(file, { skipUnsavedGuard });
    fileInput.value = '';
  });

  // 문서 전체에서 브라우저 기본 드롭 동작 방지 (파일 열기/다운로드 방지)
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  // 드래그 앤 드롭 지원 (scroll-container 영역)
  const container = document.getElementById('scroll-container')!;
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    container.classList.add('drag-over');
  });
  container.addEventListener('dragleave', () => {
    container.classList.remove('drag-over');
  });
  container.addEventListener('drop', async (e) => {
    e.preventDefault();
    container.classList.remove('drag-over');
    const file = e.dataTransfer?.files[0];
    if (!file) return;
    const dropName = file.name.toLowerCase();
    const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'];
    const isImage = imageExts.some(ext => dropName.endsWith(ext));
    const isDoc = isSupportedDocumentFileName(dropName);
    // embed 프로파일: 문서 드롭은 호스트가 감지할 수 없는 문서 교체 경로이므로 무시한다.
    // 이미지 드롭은 수명주기가 아니라 편집 기능이라 그대로 둔다.
    if (chromeMode === 'embed' && isDoc) return;
    if (!isImage && !isDoc) {
      alert('HWP/HWPX/HML 파일 또는 이미지 파일만 지원합니다.');
      return;
    }

    if (isImage) {
      // [#1439] 이미지 드롭은 로컬 파일을 읽어 편집 중인 문서에 끼워 넣는 편집 동작이므로
      // 명시 동의를 유지한다. 문서 드롭은 열기 동작이라 확인 없이 바로 연다.
      if (!await showDropConfirmDialog(file.name)) return;
      if (!inputHandler || wasm.pageCount === 0) return;
      const data = new Uint8Array(await file.arrayBuffer());
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const img = new Image();
      const url = URL.createObjectURL(file);
      try {
        img.src = url;
        await img.decode();
        const result = inputHandler.insertDroppedImageAtClientPoint(
          data,
          ext,
          img.naturalWidth,
          img.naturalHeight,
          file.name,
          e.clientX,
          e.clientY,
        );
        if (!result.ok) {
          showToast({
            message: `그림 삽입에 실패했습니다.\n${result.error ?? '삽입 위치 또는 이미지 정보를 확인할 수 없습니다.'}`,
            durationMs: 6000,
          });
        }
      } catch {
        console.warn('[drop] 이미지 디코딩 실패:', file.name);
        showToast({
          message: '그림을 삽입할 수 없습니다.\n브라우저가 이 이미지 파일을 읽지 못했습니다.',
          durationMs: 6000,
        });
      } finally {
        URL.revokeObjectURL(url);
      }
      return;
    }

    // HWP/HWPX/HML — 드롭 열기는 확인 대화상자 없이 바로 연다. 드롭 자체가 명시적인
    // 사용자 제스처이고, 파일을 열 때마다 확인을 받으면 열기 흐름이 끊긴다.
    // Finder/Explorer drop에서는 File System Access handle을 capture하지
    // 않는다. macOS Chromium에서 encrypted HWPX drag/drop 시 해당 IPC가 renderer를 종료시키는
    // 사례가 있어, 열기에 충분한 File bytes만 사용한다. 저장은 이후 save-as 경로로 진행한다.
    await loadFile(file);
  });
}

function setupZoomControls(): void {
  if (!canvasView) return;
  const vm = canvasView.getViewportManager();
  const zoomIn = document.getElementById('sb-zoom-in') as HTMLButtonElement;
  const zoomOut = document.getElementById('sb-zoom-out') as HTMLButtonElement;
  const zoomRange = document.getElementById('sb-zoom-range') as HTMLInputElement;
  const platform = detectPlatformKind();

  zoomIn.title = zoomPercentShortcutTitle('zoomIn', 'Ctrl++', platform);
  zoomOut.title = zoomPercentShortcutTitle('zoomOut', 'Ctrl+-', platform);
  zoomIn.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-in');
  });
  zoomOut.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-out');
  });
  zoomRange.addEventListener('input', () => {
    const percent = zoomSliderPositionToPercent(Number(zoomRange.value));
    zoomRange.value = String(percentToZoomSliderPosition(percent));
    zoomRange.setAttribute('aria-valuetext', `${percent}%`);
    vm.setZoom(percent / 100);
  });
  zoomRange.addEventListener('keydown', (event) => {
    const current = Math.round(vm.getZoom() * 100);
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current - 1;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = current + 1;
        break;
      case 'PageDown':
        next = current - 10;
        break;
      case 'PageUp':
        next = current + 10;
        break;
      case 'Home':
        next = 10;
        break;
      case 'End':
        next = 500;
        break;
      default:
        return;
    }
    event.preventDefault();
    vm.setZoom(next / 100);
  });

  // 폭 맞춤·쪽 맞춤은 메뉴/단축키와 같은 커맨드를 탄다 — 계산과 저장 자리가 하나여야 한다.
  document.getElementById('sb-zoom-fit-width')!.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-fit-width');
  });
  document.getElementById('sb-zoom-fit')!.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-fit-page');
  });

  // 한컴 상황 선처럼 돋보기와 배율 표시 전체가 하나의 대화상자 진입점이다.
  document.getElementById('sb-zoom-display')!.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-dialog');
  });
}

let totalSections = 1;
let currentDocumentFonts: string[] = [];
/** [genDOC BAC-2067] 문서 열기는 폰트를 이만큼만 기다린다. 캐시가 있으면 이 안에 끝나 깜빡임이 없고,
 *  없으면 대체 글꼴로 먼저 보여 준 뒤 폰트가 오면 repaintAfterWebFonts 가 다시 그린다. */
const DOC_FONT_WAIT_MS = 800;

let documentLoading = false;
let repaintAfterLoad = false;

/** 폰트가 늦게 도착했을 때 — Rust layout 은 그대로 두고 캔버스 측정 글자만 다시 재서 보이는 쪽을 다시 그린다.
 *  문서를 여는 중이면 미룬다: 다시 그리기가 renderer 선택 epoch 를 올려 canvasView.loadDocument 가 쪽 목록 없이 끝난다(빈 화면). */
function repaintAfterWebFonts(): void {
  if (documentLoading) { repaintAfterLoad = true; return; }
  if (!canvasView || wasm.pageCount === 0) return;
  wasm.invalidateCanvasMetricFonts();
  eventBus.emit('document-view-changed');
}
let lastAppliedLocalFontGeneration: string | null = null;

function setupEventListeners(): void {
  sbPage().addEventListener('click', () => {
    dispatcher.dispatch('edit:goto');
  });

  eventBus.on('current-page-changed', (page, _total) => {
    const pageIdx = page as number;
    // 쪽 정보 한 번으로 쪽번호와 구역을 함께 갱신한다.
    let pageInfo: PageInfo | null = null;
    if (wasm.pageCount > 0) {
      try {
        pageInfo = wasm.getPageInfo(pageIdx);
      } catch { /* 무시 */ }
    }
    // 현재 쪽은 문서가 매기는 쪽번호를 쓴다 — 한글과 같은 규칙이다 (#5749).
    sbPage().textContent = formatPageIndicator({
      pageIndex: pageIdx,
      totalPages: _total as number,
      documentPageNumber: pageInfo?.pageNumber,
    });
    if (pageInfo) {
      sbSection().textContent = t('ui.sbSection.text', { p1: pageInfo.sectionIndex + 1, p2: totalSections });
    }
  });

  // 맞춤 선택은 배율 수치가 아니라 규칙이므로 그 자체를 저장한다 — 휠·가로바·수치 배율은
  // 뷰포트가 'none' 을 알려 저장된 맞춤을 푼다.
  eventBus.on('zoom-fit-mode-changed', (mode) => {
    userSettings.setZoomFitMode(normalizeZoomFitMode(mode));
  });

  eventBus.on('zoom-level-display', (zoom) => {
    const percent = Math.round((zoom as number) * 100);
    sbZoomVal().textContent = `${percent}%`;
    const range = document.getElementById('sb-zoom-range') as HTMLInputElement | null;
    if (range) {
      range.value = String(percentToZoomSliderPosition(percent));
      range.setAttribute('aria-valuetext', `${percent}%`);
    }
  });

  // 삽입/수정 모드 토글
  eventBus.on('insert-mode-changed', (insertMode) => {
    document.getElementById('sb-mode')!.textContent = (insertMode as boolean) ? t('ui.sbMode.label') : t('ui.sbMode.label.overwrite');
  });

  eventBus.on('cell-selection-phase-changed', (nextPhase) => {
    const selectionStatus = document.getElementById('sb-cell-selection')!;
    const phase = nextPhase as CellSelectionPhase | null;
    selectionStatus.hidden = phase === null;
    const nextLabel = phase === null ? '' : cellSelectionPhaseLabel(phase);
    // zoom·방향키로 동일 단계를 다시 그릴 때 live region을 반복 발화하지 않는다.
    if (selectionStatus.textContent !== nextLabel) selectionStatus.textContent = nextLabel;
  });

  eventBus.on('document-mutated', (reason) => {
    documentState.markDirty(typeof reason === 'string' ? reason : 'document-mutated');
  });

  eventBus.on('document-changed', (reason) => {
    documentState.markDirty(typeof reason === 'string' ? reason : 'document-changed');
  });

  eventBus.on('renderer-selection-changed', (payload) => {
    const diagnostics = payload as RendererSessionDiagnostics;
    renderBackendFallbackReason = diagnostics.fallbackReason;
    if (import.meta.env.DEV) {
      (window as any).__renderBackend = diagnostics.effectiveBackend;
      (window as any).__renderBackendFallbackReason = diagnostics.fallbackReason;
      (window as any).__rendererSelection = diagnostics;
    }
  });

  onHostFontsChanged(() => {
    if (!canvasView || wasm.pageCount === 0) return;
    wasm.invalidateCanvasMetricFonts();
    void canvasView.refreshFontResources().catch(error => {
      console.warn('[HostFonts] View refresh failed:', error);
    });
  });

  eventBus.on('local-fonts-changed', () => {
    if (!canvasView || wasm.pageCount === 0) return;
    const state = getLocalFontState();
    const generation = `${state.detectedAt ?? 'none'}:${state.source ?? 'none'}:${state.count}`;
    if (generation === lastAppliedLocalFontGeneration) return;
    lastAppliedLocalFontGeneration = generation;
    wasm.invalidateCanvasMetricFonts();

    if (canvasView.getRenderBackend() === 'canvaskit') {
      // CanvasKit은 browser CSS를 쓰지 않으므로 local SFNT 준비가 끝난 뒤 helper가 한 번 갱신한다.
      prepareCanvasKitLocalFonts(currentDocumentFonts);
      return;
    }
    // Canvas2D는 Rust layout과 문서를 다시 열지 않고 현재 보이는 view만 새 family chain으로 그린다.
    eventBus.emit('document-view-changed');
  });

  document.fonts.addEventListener('loadingdone', repaintAfterWebFonts);

  eventBus.on('document-dirty-changed', () => {
    eventBus.emit('command-state-changed');
  });

  // [genDOC patch 0019 / FE-505·FE-504] dirty/변경 신호를 부모(genDOC 호스트)로 브리지한다(임베드 시에만).
  // - gendoc:rhwp:dirty  : 권위 있는 dirty 상태. 로드/저장 시 markClean → dirty:false 가 전달돼
  //                        호스트가 autosave 타이머를 취소하고 '저장됨' 상태로 되돌린다.
  // - gendoc:rhwp:changed: 편집 1회 펄스. 호스트가 "마지막 입력 후 N초" 디바운스를 재무장하는 데 쓴다
  //                        (dirty-changed 는 전이 시 1회만 emit 되므로 디바운스용으로 부족).
  if (__genDocEmbed) {
    eventBus.on('document-dirty-changed', (change) => {
      const dirty = !!(change as { dirty?: boolean } | undefined)?.dirty;
      try {
        window.parent.postMessage({ type: 'gendoc:rhwp:dirty', dirty }, '*');
      } catch {
        /* 호스트 없음 — 무시 */
      }
    });
    const postGenDocChanged = (): void => {
      try {
        window.parent.postMessage({ type: 'gendoc:rhwp:changed' }, '*');
      } catch {
        /* 호스트 없음 — 무시 */
      }
    };
    eventBus.on('document-changed', postGenDocChanged);
    eventBus.on('document-mutated', postGenDocChanged);
  }

  eventBus.on('autosave-settings-changed', () => {
    autosaveManager.updateSchedule(autosaveScheduleFromUserSettings());
  });

  // 필드 정보 표시
  const sbField = document.getElementById('sb-field');
  eventBus.on('field-info-changed', (info) => {
    if (!sbField) return;
    const fi = info as { fieldId: number; fieldType: string; guideName?: string } | null;
    if (fi) {
      const label = fi.guideName || `#${fi.fieldId}`;
      sbField.textContent = `[누름틀] ${label}`;
      sbField.style.display = '';
    } else {
      sbField.textContent = '';
      sbField.style.display = 'none';
    }
  });

  // 개체 선택 시 회전/대칭 버튼 그룹 표시/숨김
  const rotateGroup = document.querySelector('.tb-rotate-group') as HTMLElement | null;
  let noteToolbarActive = false;
  let headerFooterToolbarActive = false;
  let pictureObjectSelected = false;
  const syncRotateGroup = (): void => {
    if (rotateGroup) {
      rotateGroup.hidden = !pictureObjectSelected || noteToolbarActive || headerFooterToolbarActive;
    }
  };
  if (rotateGroup) {
    eventBus.on('picture-object-selection-changed', (selected) => {
      pictureObjectSelected = selected as boolean;
      syncRotateGroup();
    });
  }

  // 머리말/꼬리말 편집 모드 시 도구상자 전환 + 본문 dimming
  const hfGroup = document.querySelector('.tb-headerfooter-group') as HTMLElement | null;
  const hfLabel = hfGroup?.querySelector('.tb-hf-label') as HTMLElement | null;
  const noteGroup = document.querySelector('.tb-note-group') as HTMLElement | null;
  const defaultTbGroups = document.querySelectorAll('#icon-toolbar .tb-scroll-track > .tb-group:not(.tb-headerfooter-group):not(.tb-note-group):not(.tb-rotate-group), #icon-toolbar .tb-scroll-track > .tb-sep');
  const scrollContainer = document.getElementById('scroll-container');
  const styleBar = document.getElementById('style-bar');

  const hfLiveStatus = document.getElementById('hf-edit-status-live');
  eventBus.on('headerFooterModeChanged', (payload) => {
    const state = parseHeaderFooterModeChanged(payload);
    const isActive = state !== 'none';
    headerFooterToolbarActive = isActive;
    iconToolbarScroller?.resetToStart();
    // 도구상자 전환
    if (hfGroup) {
      hfGroup.hidden = !isActive;
    }
    if (hfLabel) {
      const kind = state === 'none' ? '' : state.mode === 'header' ? t('ui.tbHfLabel.header') : t('ui.tbHfLabel.footer');
      const target = state === 'none' ? '' : headerFooterApplyToLabel(state.applyTo);
      hfLabel.textContent = state === 'none' ? '' : t('ui.tbHfLabel.editing', { p1: kind, p2: target });
      hfLabel.dataset.mode = state === 'none' ? '' : state.mode;
      hfLabel.dataset.applyTo = state === 'none' ? '' : String(state.applyTo);
      if (hfLiveStatus) {
        hfLiveStatus.textContent = state === 'none'
          ? t('ui.hfLiveStatus.ended')
          : t('ui.hfLiveStatus.editing', { p1: kind, p2: target, p3: state.sectionIdx + 1 });
      }
    }
    defaultTbGroups.forEach((el) => {
      (el as HTMLElement).hidden = isActive;
    });
    syncRotateGroup();
    // 서식 도구 모음은 머리말/꼬리말 편집 시에도 유지 (문단/글자 모양 설정 필요)
    // 본문 dimming
    if (scrollContainer) {
      if (isActive) {
        scrollContainer.classList.add('hf-editing');
      } else {
        scrollContainer.classList.remove('hf-editing');
      }
    }
  });

  eventBus.on('footnoteModeChanged', (active) => {
    const isActive = active as boolean;
    noteToolbarActive = isActive;
    iconToolbarScroller?.resetToStart();
    if (noteGroup) {
      noteGroup.hidden = !isActive;
    }
    defaultTbGroups.forEach((el) => {
      (el as HTMLElement).hidden = isActive;
    });
    syncRotateGroup();
  });
}

/**
 * 저장된 쪽 맞춤/폭 맞춤을 새로 연 문서에 되돌린다.
 *
 * 저장값은 배율 수치가 아니라 맞춤 규칙이라, 쪽 크기가 다른 문서에서도 그 문서의 쪽으로
 * 다시 계산한다. 수치 배율('none')이면 지금 배율을 건드리지 않는다.
 *
 * 되돌릴 맞춤은 문서를 열기 **전에** 읽어 인자로 받는다 — 좁은 창의 자동 폭 맞춤처럼
 * 로드 중에 배율을 정하는 경로가 저장값을 먼저 'none' 으로 지워 버리기 때문이다.
 */
function applySavedZoomFitMode(mode: ZoomFitMode): void {
  if (mode === 'none') return;
  const vm = canvasView?.getViewportManager();
  const container = document.getElementById('scroll-container');
  if (!vm || !container || wasm.pageCount === 0) return;
  try {
    // getPageInfo 의 width/height 는 이미 px 단위 (96dpi 기준)
    const pageInfo = wasm.getPageInfo(0);
    const zoom = resolveZoomFitZoom(mode, {
      containerWidth: container.clientWidth,
      containerHeight: container.clientHeight,
      pageWidth: pageInfo.width,
      pageHeight: pageInfo.height,
      arrangement: userSettings.getViewSettings().pageArrangement,
    });
    if (zoom !== null) vm.setZoom(zoom, CENTER_ZOOM_ANCHOR, mode);
  } catch (error) {
    console.warn('[main] 저장된 맞춤 배율 복원 실패:', error);
  }
}

/** 문서 초기화 공통 시퀀스 (loadFile, createNewDocument 양쪽에서 사용) */
function applySavedTextMarkSettings(): void {
  const view = userSettings.getViewSettings();
  wasm.setShowControlCodes(view.showControlCodes);
  wasm.setShowParagraphMarks(view.showParagraphMarks);
  syncTextMarkMenu(view.showControlCodes, view.showParagraphMarks);
  // #2204: 짤림보기(잘림 보기) 저장 설정 복원. clipView=켜짐 => clip 미적용(clipEnabled=false).
  const clipEnabled = !view.clipView;
  wasm.setClipEnabled(clipEnabled);
  syncClipMenu(clipEnabled);
}

async function initializeDocument(
  docInfo: DocumentInfo,
  displayName: string,
  options: { suppressDialogs?: boolean } = {},
): Promise<void> {
  const msg = sbMessage();
  documentLoading = true;
  try {
    setDocumentFontSubstitutions(docInfo.fontSubstitutions);
    currentDocumentFonts = [...(docInfo.fontsUsed ?? [])];
    lastAppliedLocalFontGeneration = null;
    console.log('[initDoc] 1. 폰트 로딩 시작');
    await updateLoadProgress(55, '폰트 준비 중...');
    if (docInfo.fontsUsed?.length) {
      let waiting = true;
      const fontsLoaded = loadWebFonts(docInfo.fontsUsed, (loaded, total) => {
        if (!waiting) return;
        const fontPercent = total > 0 ? 55 + Math.round((loaded / total) * 20) : 65;
        msg.textContent = `파일 로딩 ${fontPercent}% - 폰트 로딩 중... (${loaded}/${total})`;
      }, extensionViewerSettings);
      const timedOut = await Promise.race([
        fontsLoaded.then(() => false),
        new Promise<boolean>(resolve => setTimeout(() => resolve(true), DOC_FONT_WAIT_MS)),
      ]);
      waiting = false;
      if (timedOut) void fontsLoaded.then(repaintAfterWebFonts);
    }
    console.log('[initDoc] 2. 폰트 로딩 완료');
    // 저장 snapshot은 권한 prompt 없이 읽을 수 있다. Canvas2D 첫 paint의 family 해소가
    // 이미 승인된 exact local face를 놓치지 않도록 문서 view보다 먼저 준비한다 (#4739).
    await loadStoredLocalFonts();
    await updateLoadProgress(75, '문서 상태 적용 중...');
    totalSections = docInfo.sectionCount ?? 1;
    sbSection().textContent = t('ui.sbSection.text', { p1: 1, p2: totalSections });
    applySavedTextMarkSettings();
    console.log('[initDoc] 3. inputHandler deactivate');
    inputHandler?.deactivate();
    console.log('[initDoc] 4. canvasView loadDocument');
    await updateLoadProgress(82, '페이지 렌더 준비 중...');
    const savedZoomFitMode = userSettings.getViewSettings().zoomFitMode;
    await canvasView?.loadDocument();
    // 쪽 크기를 알 수 있는 첫 시점이다 — 저장된 맞춤은 이 문서의 쪽으로 다시 계산한다.
    applySavedZoomFitMode(savedZoomFitMode);
    prepareCanvasKitLocalFonts(docInfo.fontsUsed);
    console.log('[initDoc] 5. toolbar setEnabled');
    await updateLoadProgress(90, '도구 모음 준비 중...');
    toolbar?.setEnabled(true);
    console.log('[initDoc] 6. toolbar initFontDropdown + initStyleDropdown');
    toolbar?.initFontDropdown(docInfo.fontsUsed);
    toolbar?.initStyleDropdown();
    console.log('[initDoc] 7. 사전 검증 및 로컬 글꼴 확인');
    await updateLoadProgress(94, '문서 검증 및 글꼴 확인 중...');

    // #177: HWPX 비표준 lineseg 감지 (진단 로그).
    // #2527: 자동 보정(reflowLinesegs)이 빈-lineseg 문서에서 글리프 좌표를 붕괴시켜
    // 글자가 대량으로 겹치므로, 모달을 띄우지 않고 항상 '그대로 보기'로 연다.
    // reflow 근본 수정 후 모달/자동 보정 재도입을 검토한다.
    try {
      if (wasm.getSourceFormat() === 'hwpx') {
        const report = wasm.getValidationWarnings();
        if (report.count > 0) {
          console.log(`[validation] ${report.count} warnings — 그대로 보기 (#2527)`, report.summary);
        }
      } else if (wasm.getSourceFormat() === 'hml') {
        const metadata = wasm.getHmlOpenMetadata();
        if (metadata) showHmlImportWarning(metadata);
      }
    } catch (e) {
      console.warn('[validation] 감지 실패 (치명적이지 않음):', e);
    }

    if (!options.suppressDialogs) {
      await promptLocalFontsIfNeeded(docInfo, displayName);
    }

    // 로컬 글꼴 감지 결과가 뷰를 갱신한 뒤에 캐럿을 연결해야 입력 포커스가 재설정과 경합하지 않는다.
    console.log('[initDoc] 8. inputHandler activateWithCaretPosition');
    await updateLoadProgress(96, '편집 상태 초기화 중...');
    inputHandler?.activateWithCaretPosition();
    // 최종 단계 뒤에는 비동기 작업이 없으므로 100% progress paint를 기다리지 않는다.
    msg.textContent = displayName;
    console.log('[initDoc] 9. 완료');

    // #2527: 자동 보정을 하지 않으므로 로드 직후 문서는 항상 clean.
    documentState.markClean('document-initialized');
  } catch (error) {
    console.error('[initDoc] 오류:', error);
    if (window.innerWidth < 768) alert(`초기화 오류: ${error}`);
  } finally {
    documentLoading = false;
    if (repaintAfterLoad) {
      repaintAfterLoad = false;
      repaintAfterWebFonts();
    }
  }
}

async function promptLocalFontsIfNeeded(docInfo: DocumentInfo, displayName: string): Promise<void> {
  if (!docInfo.fontsUsed?.length) return;

  // 문서를 열 때마다 로컬 글꼴 감지 안내 모달을 띄우면 열람 흐름이 끊긴다. 저장된 감지 결과가
  // 있으면 그대로 재사용하고, 없으면 대체 글꼴로 조용히 표시한다. 수동 감지는 옵션 대화상자의
  // '로컬 글꼴 감지하기'로 계속 실행할 수 있다.
  try {
    if (!getLocalFontState().loaded) await loadStoredLocalFonts();
    const report = analyzeDocumentFonts(docInfo.fontsUsed);
    if (!report.shouldPromptLocalAccess) return;
    console.log(
      `[local-fonts] 감지 안내 모달 생략 — 대체 글꼴로 표시 (확인 필요 ${report.summary.needsLocalCheck}개, 문서 ${displayName})`,
    );
  } catch (error) {
    console.warn('[local-fonts] 저장된 감지 결과 로드 실패 (치명적이지 않음):', error);
  }
}

/**
 * 사용자가 암호 입력 대화상자에서 취소한 경우다. 일반 파싱 실패와 달리 오류 토스트나
 * 최근 문서·자동저장 변경을 만들지 않는다 (#3474).
 */
class DocumentOpenCancelledError extends Error {
  constructor() {
    super('문서 열기가 취소되었습니다.');
    this.name = 'DocumentOpenCancelledError';
  }
}

const PASSWORD_REQUIRED_MESSAGE = '비밀번호가 필요한 암호 문서';
const PASSWORD_REJECTED_MESSAGE = '비밀번호가 일치하지 않거나 암호화 데이터가 손상되었습니다';

function isDocumentOpenCancelled(error: unknown): error is DocumentOpenCancelledError {
  return error instanceof DocumentOpenCancelledError;
}

function isPasswordRequiredError(error: unknown): boolean {
  return String(error).includes(PASSWORD_REQUIRED_MESSAGE);
}

function isPasswordRejectedError(error: unknown): boolean {
  return String(error).includes(PASSWORD_REJECTED_MESSAGE);
}

function passwordOpenFailure(error: unknown): Error {
  const message = String(error);
  if (message.includes('지원하지 않는 암호화 방식')) {
    return new Error('지원하지 않는 암호화 방식의 문서입니다. 지원되는 HWP3/HWP5 암호 문서만 열 수 있습니다.');
  }
  if (message.includes('DRM')) {
    return new Error('DRM으로 보호된 문서는 지원하지 않습니다.');
  }
  // 입력값이 포함될 수 있는 원본 오류는 사용자 화면이나 콘솔에 전달하지 않는다. 현재
  // 암호화 포맷은 오입력과 암호문 훼손을 암호학적으로 판별할 수 없으므로 안전한 일반
  // 안내로 축약한다.
  return new Error('암호화된 문서를 열 수 없습니다. 문서가 손상되었는지 확인하세요.');
}

/**
 * 일반 열기를 먼저 시도하고, 지원되는 HWP3/HWP5 암호 문서가 감지된 경우에만 암호
 * 입력 UI로 전환한다. 암호 문자열은 이 함수의 단일 시도 범위를 벗어나 보관하지 않는다.
 */
async function openPasswordProtectedDocument(data: Uint8Array, fileName: string): Promise<void> {
  let retryMessage: string | undefined;

  while (true) {
    let password = await showHwpPasswordDialog(fileName, retryMessage);
    if (password === null) throw new DocumentOpenCancelledError();

    try {
      wasm.loadDocumentWithPassword(data, password, fileName);
      return;
    } catch (error) {
      // CFB 암호문은 인증 태그가 없으므로 오입력과 암호화 데이터 손상을 완전히 구분할 수
      // 없다. 두 경우만 재입력 상태로 안내하고, 지원하지 않는 암호화/DRM 등은 원래의
      // 명시적 거부 오류를 유지한다.
      if (isPasswordRejectedError(error)) {
        retryMessage = '암호가 일치하지 않거나 문서가 손상되었습니다. 다시 입력하세요.';
        continue;
      }
      throw passwordOpenFailure(error);
    } finally {
      // JavaScript 문자열을 확실히 zeroize할 수는 없지만, 대화상자 DOM과 이 지역 참조는
      // 시도 직후 해제한다. 최근 문서·URL·저장소·문서 메타데이터에는 전달하지 않는다.
      password = '';
    }
  }
}

async function loadDocumentForOpen(data: Uint8Array, fileName: string): Promise<DocumentInfo> {
  try {
    return wasm.loadDocument(data, fileName);
  } catch (error) {
    if (!isPasswordRequiredError(error)) throw error;
    await openPasswordProtectedDocument(data, fileName);
    return wasm.getDocumentInfo();
  }
}

/**
 * 문서 열기가 실패하면 빈 쪽 상태로 남는다. WASM이 아직 이전 문서를 쥐고 있으면 그 뷰를
 * 되살려, 열기 실패가 이미 열어 둔 문서를 잃는 일로 번지지 않게 한다.
 */
function restoreViewAfterFailedOpen(): void {
  if (!canvasView || wasm.pageCount === 0) return;
  void canvasView.loadDocument().catch((error) => {
    console.warn('[main] 열기 실패 후 이전 문서 뷰 복구 실패:', error);
  });
}

function showLoadErrorUnlessCancelled(error: unknown): void {
  if (isDocumentOpenCancelled(error)) {
    sbMessage().textContent = '문서 열기를 취소했습니다.';
    restoreViewAfterFailedOpen();
    return;
  }
  showLoadError(error);
}

async function loadFile(
  file: File,
  options: { skipUnsavedGuard?: boolean; fileHandle?: FileSystemFileHandleLike | null } = {},
): Promise<boolean> {
  try {
    if (!await canReplaceCurrentDocument(options.skipUnsavedGuard)) return false;
    // 대기 커서는 저장 여부 확인(모달) 다음부터 — 사용자가 답해야 하는 동안은 평소 커서다.
    return await withBusyCursor(document.documentElement, async () => {
      const startTime = performance.now();
      await updateLoadProgress(0, '파일 읽는 중...');
      const data = new Uint8Array(await file.arrayBuffer());
      await updateLoadProgress(15, '파일 읽기 완료');
      await loadBytes(data, file.name, options.fileHandle ?? null, startTime, { dataReadProgressShown: true });
      return true;
    });
  } catch (error) {
    showLoadErrorUnlessCancelled(error);
    return false;
  }
}

function prepareCanvasRendererDocument(): void {
  canvasView?.prepareDocumentLoad();
}

async function loadBytes(
  data: Uint8Array,
  fileName: string,
  fileHandle: typeof wasm.currentFileHandle,
  startTime = performance.now(),
  options: { dataReadProgressShown?: boolean; skipRecent?: boolean; suppressDialogs?: boolean } = {},
): Promise<void> {
  // 바이트로 여는 모든 경로(파일 열기 · ?url= · 자동저장 복구 · 호스트 API)의 공통 깔때기다.
  // 파싱·쪽 계산 동안 빈 화면만 보이므로 여기서 대기 커서를 든다.
  await withBusyCursor(document.documentElement, async () => {
    // 파싱 전에 먼저 빈 쪽 상태로 만든다 — 이전 문서를 붙잡고 있다가 한 번에 갈아치우면
    // 화면이 튀어 보인다. 파싱이 실패하면 아래 catch가 이전 문서 뷰를 되살린다.
    canvasView?.showBlankPage();
    if (!options.dataReadProgressShown) {
      await updateLoadProgress(0, '문서 데이터 준비 중...');
    }
    await updateLoadProgress(25, '문서 파싱 및 쪽 계산 중...');
    const docInfo = await loadDocumentForOpen(data, fileName);
    prepareCanvasRendererDocument();
    // 문서가 갈렸다 — 빌린 핸들을 쥔 플러그인에 새 lease 를 준다. 알리지 않으면 그쪽만 옛
    // 문서를 계속 만진다(세대 검사가 잡아 DOCUMENT_RELEASED 로 끊긴다).
    plugins.notifyDocumentSwap();
    // [#7194] 같은 사실을 앱 안쪽에도 알린다. 종전에는 문서 교체 신호가
    // `open-document-bytes` 이벤트뿐이었는데, 그 이벤트를 거치는 열기 경로는 여섯 중
    // 하나(`open-document-bytes` 핸들러)뿐이다 — 드롭·파일 input·`?url=`·자동저장 복구·
    // 호스트 API 는 이 깔때기를 직접 부른다. 그래서 표 resize 런타임 캐시가 이전 문서의
    // 칸 좌표를 그대로 들고 살아남았다(`cachedTableRef` 는 `{sec, ppi, ci}` 라 문서가
    // 바뀌어도 신선도 검사를 통과한다 — 3184241).
    eventBus.emit('document-swapped');
    await updateLoadProgress(45, '자동 저장 준비 중...');
    forgetConvertedHmlSaveHandle(fileHandle);
    wasm.currentFileHandle = fileHandle;

    // 최근 문서 기록 — 문서 로드 성공 직후, 폰트/모달 등 블로킹 UI 단계 이전에 기록한다.
    // 핸들이 있으면 라이브 재열기용으로 함께 기록하고, 없으면(드롭/input/URL 로드)
    // 메타-only 로 기록한다 — 목록에는 남기되 자동 재열기는 핸들 있는 항목만 가능하다.
    // 자동저장 복구본은 options.skipRecent 로 제외.
    if (!options.skipRecent) {
      recentSubmenuExpanded = false;
      void addRecentDoc({
        fileName: wasm.fileName,
        sourceFormat: wasm.getSourceFormat(),
        handle: fileHandle,
      }).catch((err) => console.warn('[recent] 최근 문서 기록 실패:', err));
    }

    await autosaveManager.beginDocument(
      { fileName: wasm.fileName, sourceFormat: wasm.getSourceFormat() },
      { discardPreviousDraft: true },
    );
    await updateLoadProgress(50, '문서 초기화 중...');
    const elapsed = performance.now() - startTime;
    await initializeDocument(docInfo, t('ui.sbMessage.filePagesTimed', { p1: fileName, p2: docInfo.pageCount, p3: elapsed.toFixed(1) }), {
      suppressDialogs: options.suppressDialogs,
    });
  });
}

const RECENT_SUBMENU_COLLAPSED_LIMIT = 8;
let recentSubmenuExpanded = false;

/** 파일 메뉴 "최근 문서" 서브패널을 최신 목록으로 다시 렌더한다(메뉴 open 시 호출). */
async function renderRecentSubmenu(): Promise<void> {
  const panel = document.getElementById('recent-docs-panel');
  if (!panel) return;

  let recents;
  try {
    recents = await listRecentDocs();
  } catch (err) {
    console.warn('[recent] 최근 문서 조회 실패:', err);
    return;
  }

  const makeItem = (opts: {
    label: string;
    cmd?: string;
    id?: string;
    right?: string;
    disabled?: boolean;
    title?: string;
    onClick?: () => void;
  }): HTMLElement => {
    const item = document.createElement('div');
    item.className = opts.disabled ? 'md-item disabled' : 'md-item';
    if (opts.cmd) item.dataset.cmd = opts.cmd;
    if (opts.id) item.dataset.id = opts.id;
    if (opts.title) item.title = opts.title;
    const icon = document.createElement('span');
    icon.className = 'md-icon';
    const label = document.createElement('span');
    label.className = 'md-label';
    label.textContent = opts.label;
    item.append(icon, label);
    if (opts.right) {
      const right = document.createElement('span');
      right.className = 'md-shortcut';
      right.textContent = opts.right;
      item.append(right);
    }
    if (opts.onClick) {
      item.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        opts.onClick?.();
      });
    }
    return item;
  };

  const frag = document.createDocumentFragment();
  if (recents.length === 0) {
    frag.append(makeItem({ label: t('menu.file.label.x46b91c'), disabled: true }));
  } else {
    const visibleRecents = recentSubmenuExpanded
      ? recents
      : recents.slice(0, RECENT_SUBMENU_COLLAPSED_LIMIT);
    for (const doc of visibleRecents) {
      frag.append(
        makeItem({
          label: doc.fileName,
          cmd: 'file:open-recent',
          id: doc.id,
          right: doc.sourceFormat.toUpperCase(),
          title: doc.fileName,
        }),
      );
    }
    if (!recentSubmenuExpanded && recents.length > RECENT_SUBMENU_COLLAPSED_LIMIT) {
      frag.append(makeItem({
        label: `최근 문서 더보기 (${recents.length - RECENT_SUBMENU_COLLAPSED_LIMIT}개)`,
        onClick: () => {
          recentSubmenuExpanded = true;
          void renderRecentSubmenu();
        },
      }));
    }
    const sep = document.createElement('div');
    sep.className = 'md-sep';
    frag.append(sep);
    frag.append(makeItem({ label: '최근 문서 목록 지우기', cmd: 'file:clear-recent' }));
  }

  panel.replaceChildren(frag);
  // 목록이 비면 서브메뉴 자체를 비활성(hover 열림 차단). updateMenuStates가
  // 렌더 이전(스테일) 내용으로 판정하므로 여기서 직접 갱신한다.
  panel.closest('.md-sub')?.classList.toggle('disabled', recents.length === 0);
}

function shouldSkipInitialAutosaveRecovery(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has('url');
}

async function offerAutosaveRecoveryIfIdle(): Promise<void> {
  if (shouldSkipInitialAutosaveRecovery()) return;

  try {
    const drafts = (await listAutosaveDrafts()).filter((draft) => draft.data.byteLength > 0);
    if (drafts.length === 0) return;
    if (wasm.pageCount > 0 || documentState.isDirty()) return;

    const choice = await showAutosaveRecoveryDialog(drafts);
    if (choice.action === 'later') return;
    if (choice.action === 'delete-all') {
      await clearAutosaveDrafts();
      showToast({ message: '복구 후보를 삭제했습니다.', durationMs: 2200 });
      return;
    }

    const draft = drafts.find((item) => item.id === choice.draftId);
    if (!draft) return;
    try {
      await restoreAutosaveDraft(draft);
    } catch (error) {
      showLoadErrorUnlessCancelled(error);
    }
  } catch (error) {
    console.warn('[autosave] 복구 후보 확인 실패:', error);
  }
}

async function restoreAutosaveDraft(draft: AutosaveDraft): Promise<void> {
  const fileName = recoveryFileName(draft.fileName);
  await loadBytes(new Uint8Array(draft.data), fileName, null, performance.now(), { skipRecent: true });
  await deleteAutosaveDraft(draft.id);
  documentState.markDirty('autosave-recovered');
  showToast({
    message: `"${fileName}" 복구본을 열었습니다.\n원본 파일은 자동으로 덮어쓰지 않습니다.`,
    durationMs: 5000,
  });
}


async function createNewDocument(): Promise<void> {
  const msg = sbMessage();
  try {
    await withBusyCursor(document.documentElement, async () => {
      msg.textContent = '새 문서 생성 중...';
      const docInfo = wasm.createNewDocument();
      prepareCanvasRendererDocument();
      plugins.notifyDocumentSwap();
      await autosaveManager.beginDocument(
        { fileName: wasm.fileName, sourceFormat: wasm.getSourceFormat() },
        { discardPreviousDraft: true },
      );
      await initializeDocument(docInfo, t('ui.sbMessage.newDocPages', { p1: docInfo.pageCount }));
    });
  } catch (error) {
    msg.textContent = `새 문서 생성 실패: ${error}`;
    console.error('[main] 새 문서 생성 실패:', error);
  }
}

/**
 * WASM 초기화 뒤 아무 문서도 열리지 않았으면 빈 문서를 열어 바로 편집할 수 있게 한다.
 * 회색 작업 영역만 남은 시작 화면은 편집기가 준비되지 않은 것처럼 보인다.
 * 문서를 넘겨받는 진입점(?url=, 자동저장 복구, PWA launch queue)이 이미 문서를 열었으면
 * 건드리지 않는다. embed 프로파일은 호스트가 문서 교체를 통제하므로 제외한다.
 */
async function openBlankDocumentIfIdle(): Promise<void> {
  if (chromeMode === 'embed') return;
  // [genDOC v0.8.7] host 모드도 호스트가 loadFile/newDocument 로 문서를 넣는다 — 빈 문서를 먼저 열면
  // 호스트 loadFile 과 initializeDocument 가 겹칠 수 있다.
  if (isGenDocHostMode()) return;
  if (wasm.pageCount > 0 || documentState.isDirty()) return;
  await createNewDocument();
}

async function canReplaceCurrentDocument(skipUnsavedGuard?: boolean): Promise<boolean> {
  return skipUnsavedGuard === true || await confirmSaveBeforeReplacingDocument(commandServices, {
    // embed: unsaved guard의 '저장'은 registry를 우회한 직접 호출이라 커맨드 필터로는
    // 닫히지 않고, 로컬 저장은 호스트 저장소에 반영되지 않은 채 dirty만 해제한다 —
    // 다이얼로그에서 로컬 저장 선택지를 막고, 버릴지/취소할지는 사용자가 고른다.
    allowLocalSave: chromeMode !== 'embed',
  });
}

// 커맨드에서 새 문서 생성 호출
eventBus.on('create-new-document', (payload) => {
  void (async () => {
    const options = payload as { skipUnsavedGuard?: boolean } | undefined;
    if (!await canReplaceCurrentDocument(options?.skipUnsavedGuard)) return;
    await createNewDocument();
  })();
});
eventBus.on('open-document-bytes', async (payload) => {
  const data = payload as {
    bytes: Uint8Array;
    fileName: string;
    fileHandle: typeof wasm.currentFileHandle;
    skipUnsavedGuard?: boolean;
    /** 문서 비교 등: 로드 완료를 기다리는 쪽과 짝을 맞출 때만 전달 */
    requestId?: string;
  };
  const notifyDone = (ok: boolean, error?: string) => {
    if (!data.requestId) return;
    eventBus.emit('open-document-bytes:done', { requestId: data.requestId, ok, error });
  };
  try {
    if (!await canReplaceCurrentDocument(data.skipUnsavedGuard)) {
      notifyDone(false, '문서 열기가 취소되었습니다.');
      return;
    }
    await loadBytes(data.bytes, data.fileName, data.fileHandle);
    notifyDone(true);
  } catch (error) {
    // #265: WASM 파서 에러 (예: HWP 3.0 미지원) 를 사용자에게 전파
    showLoadErrorUnlessCancelled(error);
    const msg = isDocumentOpenCancelled(error)
      ? '문서 열기가 취소되었습니다.'
      : error instanceof Error ? error.message : String(error);
    notifyDone(false, msg);
  }
});

// 수식 더블클릭 → 수식 편집 대화상자
eventBus.on('equation-edit-request', () => {
  dispatcher.dispatch('insert:equation-edit');
});

// [#4694] 차트 더블클릭 → 차트 데이터 편집 대화상자
eventBus.on('chart-data-edit-request', () => {
  dispatcher.dispatch('insert:chart-data-edit');
});

/**
 * URL 파라미터(?url=)로 전달된 HWP 파일을 자동 로드한다.
 * Chrome 확장 프로그램에서 뷰어 탭을 열 때 사용.
 */
async function loadFromUrlParam(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const fileUrl = params.get('url');
  if (!fileUrl) return;

  const fileName = params.get('filename') || fileUrl.split('/').pop()?.split('?')[0] || 'document.hwp';
  const msg = sbMessage();

  try {
    msg.textContent = '파일 로딩 중...';
    console.log(`[loadFromUrlParam] ${fileUrl}`);

    let response: Response;

    // Chrome 확장 환경: Service Worker를 통한 CORS 우회 fetch
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        response = await fetch(fileUrl);
      } catch {
        // 직접 fetch 실패 시 Service Worker 프록시
        const result = await chrome.runtime.sendMessage({ type: 'fetch-file', url: fileUrl });
        if (result.error) throw new Error(result.error);
        const data = new Uint8Array(result.data);
        assertRemoteDocumentBytes(data);
        await loadBytes(data, fileName, null);
        return;
      }
    } else {
      response = await fetch(fileUrl);
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    const contentType = response.headers.get('content-type');
    const buffer = await response.arrayBuffer();
    const data = new Uint8Array(buffer);
    assertRemoteDocumentBytes(data, contentType);
    await loadBytes(data, fileName, null);
  } catch (error) {
    if (isDocumentOpenCancelled(error)) {
      showLoadErrorUnlessCancelled(error);
      return;
    }
    // 로컬 file:// 로드 실패 + "파일 URL 액세스 허용" 미허용 → 전용 안내 (#1131)
    if (fileUrl.startsWith('file:') && typeof chrome !== 'undefined') {
      const allowed = await isFileSchemeAccessAllowed();
      if (allowed === false) {
        showFileUrlAccessGuidance();
        return;
      }
    }
    showLoadErrorUnlessCancelled(error);
  }
}

/**
 * 확장 프로그램의 "파일 URL에 대한 액세스 허용" 권한 상태를 조회한다 (#1131).
 *
 * 확장 페이지에서만 의미가 있다. API 부재(비-확장 환경 등) 시 판정 불가로
 * `null` 을 반환하여 호출부가 기존 동작(일반 에러)으로 폴백하도록 한다.
 *
 * @returns 허용=true, 미허용=false, 판정 불가=null
 */
async function isFileSchemeAccessAllowed(): Promise<boolean | null> {
  const ext = (typeof chrome !== 'undefined' ? chrome.extension : undefined) as
    | { isAllowedFileSchemeAccess?: () => Promise<boolean> }
    | undefined;
  if (!ext?.isAllowedFileSchemeAccess) return null;
  try {
    return await ext.isAllowedFileSchemeAccess();
  } catch {
    return null;
  }
}

/**
 * 로컬 file:// 문서를 열 때 "파일 URL 액세스 허용" 권한이 꺼져 있어 로드가
 * 실패한 경우, 일반 "Failed to fetch" 대신 원인과 해결 방법을 안내한다 (#1131).
 *
 * 설정 화면(chrome://extensions/?id=...)은 일반 링크로는 열리지 않으므로
 * 확장 컨텍스트의 chrome.tabs.create 로 연다.
 */
function showFileUrlAccessGuidance(): void {
  const errMsg = '로컬 파일을 열려면 확장 프로그램의 "파일 URL에 대한 액세스 허용"을 켜야 합니다.\n설정에서 권한을 허용한 뒤 파일을 다시 열어 주세요.';
  const sb = sbMessage();
  if (sb) sb.textContent = '파일 로드 실패: 파일 URL 액세스 권한이 필요합니다.';
  console.error('[main] file:// 로드 실패 — 파일 URL 액세스 미허용 (#1131)');
  showToast({
    message: errMsg,
    durationMs: 0, // 사용자가 읽고 직접 닫기
    confirmLabel: '확인',
    action: {
      label: '설정 열기',
      onClick: () => {
        if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.id) {
          chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
        }
      },
    },
  });
}

/**
 * 파일 로드 실패 시 사용자에게 에러를 명확히 알린다 (#265).
 *
 * 상태 표시줄은 22px 한 줄로 긴 에러 메시지가 ellipsis 로 잘리므로,
 * 우상단 토스트 (긴 메시지 줄바꿈 지원 · 사용자 닫기 · action 링크) 를
 * 병행 사용한다.
 */
function showLoadError(error: unknown): void {
  const raw = String(error).replace(/^Error:\s*/, '');
  const errMsg = `파일 로드 실패: ${raw}`;
  const sb = sbMessage();
  if (sb) sb.textContent = errMsg;
  console.error('[main] 파일 로드 실패:', error);
  restoreViewAfterFailedOpen();
  showToast({
    message: errMsg,
    durationMs: 0, // 에러는 자동 페이드 없음 — 사용자가 읽고 닫기
    confirmLabel: '확인',
  });
}


// ── [genDOC host integration] 호스트 확장 RPC ──────────────────────────────
// 옛 main.ts `window 'message'` 핸들러의 genDOC case들(patch 0002~0043·0048)을 그대로 옮겼다.
// v0.8.7부터 메시지 수신은 embed/runtime.ts(옛 rhwp-request 형식은 handleLegacy)가 맡고,
// upstream router가 모르는 method만 여기로 온다(rpc-router.ts `handlers.gendoc`).
// case 본문의 `reply(result, error)` 계약은 옛 핸들러와 같다 — 첫 reply가 응답이 된다.
function isGenDocHostMode(): boolean {
  try {
    return window.parent !== window
      && new URLSearchParams(window.location.search).get('host') === 'gendoc';
  } catch {
    return false;
  }
}

// ── [genDOC patch 0018 / BAC-2208] 여러 칸 한 번에 쓰기 ─────────────────────────
// 칸 하나를 쓸 때마다 엔진이 구역 전체를 다시 조판하고(rebuild_section + paginate) 화면을 다시 그려,
// 39쪽 양식(7551)은 칸당 0.15~0.19초가 들었다(1,605칸 ≈ 10분). 여기서는 칸 목록을 엔진 배치
// (beginBatch~endBatch, 조판 1회) 안에서 쓰고 화면은 한 번만 다시 그린다.
// 칸 하나의 쓰기 순서는 칸별 경로와 같다: insert = 호스트 insertCellTextNormalized(src/lib/rhwp-cell-insert.ts)
// + 'insertTextInCellAt' 의 검정·비굵게 정규화, append = appendCellParagraphNormalized + 'appendTextParagraphInCell'.
// 결과 applied=false 는 아무것도 바꾸기 전에 실패했다는 뜻이다 — 호스트가 그 칸만 칸별 경로로 다시 쓴다.
type GenDocCellWriteResult = { ok: boolean; applied: boolean; end?: { cellParaIndex: number; charOffset: number }; error?: string };

function genDocCellText(sec: number, pp: number, ci: number, cell: number, cp: number): string {
  return wasm.getTextInCell(sec, pp, ci, cell, cp, 0, 100000) ?? '';
}

// 칸별 'insertTextInCellAt' 의 삽입 뒤 정규화와 같다: 그 문단 전체를 검정·비굵게(+fontSize).
function genDocNormalizeCellPara(sec: number, pp: number, ci: number, cell: number, cp: number, fontSize?: number): void {
  try {
    const len = genDocCellText(sec, pp, ci, cell, cp).length;
    if (len === 0) return;
    const props: Record<string, unknown> = { textColor: '#000000', bold: false };
    if (typeof fontSize === 'number' && fontSize > 0) props.fontSize = fontSize;
    wasm.applyCharFormatInCell(sec, pp, ci, cell, cp, 0, len, JSON.stringify(props));
  } catch { /* 칸별 경로도 정규화 실패를 삼킨다 */ }
}

// 호스트 makeUpright 와 같다: 넣은 범위만 기울임을 푼다.
function genDocUprightCellRange(sec: number, pp: number, ci: number, cell: number, cp: number, from: number, to: number): void {
  if (to <= from) return;
  try { wasm.applyCharFormatInCell(sec, pp, ci, cell, cp, from, to, JSON.stringify({ italic: false })); } catch { /* 서식 보정 실패는 채움에 영향 없음 */ }
}

function genDocWriteCellOp(op: any): GenDocCellWriteResult {
  const sec = Number(op?.sec ?? 0);
  const pp = Number(op?.parentPara ?? 0);
  const ci = Number(op?.ctrlIdx ?? 0);
  const cell = Number(op?.cellIdx ?? 0);
  const text = String(op?.text ?? '');
  const fontSize = typeof op?.fontSize === 'number' && op.fontSize > 0 ? op.fontSize : undefined;
  const chars = Array.from(text);
  let applied = false;
  try {
    if (op?.kind === 'insert') {
      if (/[\r\n]/.test(text)) return { ok: false, applied, error: 'multiline' };
      const cp = Number(op?.cellParaIdx ?? 0);
      const startOffset = Number(op?.charOffset ?? 0);
      const replace = Boolean(op?.replace);
      // 칸별 경로의 위치 검증(getCursorRectInCell)은 조판이 필요해 배치 안에서는 범위 검사로 대신한다.
      const cpc = wasm.getCellParagraphCount(sec, pp, ci, cell);
      if (!(cp >= 0 && cp < cpc)) return { ok: false, applied, error: 'cellPara' };
      const cur = genDocCellText(sec, pp, ci, cell, cp);
      if (!(startOffset >= 0 && startOffset <= Array.from(cur).length)) return { ok: false, applied, error: 'offset' };
      applied = true;
      let off = startOffset;
      if (replace) {
        try { if (cur.length > 0) wasm.deleteTextInCell(sec, pp, ci, cell, cp, 0, cur.length); } catch { /* 칸별 경로와 같이 삽입은 진행 */ }
        off = 0;
      }
      const from = off;
      if (fontSize && chars.length > 1) {
        wasm.insertTextInCell(sec, pp, ci, cell, cp, off, chars[0]);
        genDocNormalizeCellPara(sec, pp, ci, cell, cp, fontSize);
        off += 1;
        const rest = chars.slice(1).join('');
        wasm.insertTextInCell(sec, pp, ci, cell, cp, off, rest);
        genDocNormalizeCellPara(sec, pp, ci, cell, cp);
        off += chars.length - 1;
      } else {
        // 이어 붙이는 한 글자는 앞 글자 크기를 물려받는다(호스트 insertCellTextNormalized 와 같음).
        const inherit = chars.length === 1 && startOffset > 0 && !replace;
        if (text) wasm.insertTextInCell(sec, pp, ci, cell, cp, off, text);
        genDocNormalizeCellPara(sec, pp, ci, cell, cp, inherit ? undefined : fontSize);
        off += chars.length;
      }
      if (chars.length > 0) genDocUprightCellRange(sec, pp, ci, cell, cp, from, off);
      return { ok: true, applied, end: { cellParaIndex: cp, charOffset: off } };
    }
    if (op?.kind === 'append') {
      if (/[\r\n]/.test(text)) return { ok: false, applied, error: 'multiline' };
      const split = Boolean(fontSize) && chars.length > 1;
      const first = split ? chars[0] : text;
      const parsed = JSON.parse(wasm.appendTextParagraphInCell(sec, pp, ci, cell, first)) as { cellParaIndex?: number };
      const cp = Number(parsed?.cellParaIndex ?? -1);
      if (cp < 0) return { ok: false, applied, error: 'append' };
      applied = true;
      // 칸별 'appendTextParagraphInCell' 과 같다: 새 문단만 검정·비굵게(+fontSize), 가운데·오른쪽 정렬은 양쪽으로.
      if (first.length > 0) {
        try {
          const props: Record<string, unknown> = { textColor: '#000000', bold: false };
          if (fontSize) props.fontSize = fontSize;
          wasm.applyCharFormatInCell(sec, pp, ci, cell, cp, 0, first.length, JSON.stringify(props));
        } catch { /* 서식 정규화 실패는 삽입 결과에 영향 없음 */ }
        try {
          const align = (wasm.getCellParaPropertiesAt(sec, pp, ci, cell, cp) as { alignment?: string })?.alignment;
          if (align === 'center' || align === 'right') {
            wasm.applyParaFormatInCell(sec, pp, ci, cell, cp, JSON.stringify({ alignment: 'justify' }));
          }
        } catch { /* 정렬 정규화 실패는 삽입 결과에 영향 없음 */ }
      }
      let end = text.length;
      if (split) {
        const off = chars[0].length;
        const rest = chars.slice(1).join('');
        wasm.insertTextInCell(sec, pp, ci, cell, cp, off, rest);
        genDocNormalizeCellPara(sec, pp, ci, cell, cp);
        end = off + Array.from(rest).length;
      }
      if (chars.length > 0) genDocUprightCellRange(sec, pp, ci, cell, cp, 0, end);
      return { ok: true, applied, end: { cellParaIndex: cp, charOffset: end } };
    }
    return { ok: false, applied, error: 'kind' };
  } catch (e: any) {
    return { ok: false, applied, error: e?.message || String(e) };
  }
}

function genDocRpc(method: string, params: any): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const reply = (result?: any, error?: string) => {
      if (settled) return;
      settled = true;
      if (error) reject(new Error(error)); else resolve(result);
    };
    (async () => {
    switch (method) {
      // [genDOC patch 0018 / BAC-2240] 뮤테이션 이벤트 켜기/끄기.
      case 'coeditMutationEvents':
        __genDocMutationEvents = Boolean(params?.on);
        reply({ on: __genDocMutationEvents, seq: __genDocMutationSeq });
        break;
      // [genDOC patch 0018 / BAC-2240] 본문 모델: 구역별 문단 글자 + 글자 모양 run(의미 속성) + 문단 정렬/줄 간격 + 편집 번호.
      // charShapeId 는 사람마다 새로 만들어지는 순서가 달라 공유 키로 못 쓴다 → 의미 속성으로 보낸다.
      // 같은 규칙의 Node 구현: genDOC src/lib/realtime/rhwpEnginePortNode.ts (테스트용). 둘을 같이 고친다.
      case 'coeditModel': {
        await initPromise;
        const propsById = new Map<number, Record<string, unknown>>();
        const sections = [];
        for (let sec = 0; sec < wasm.getSectionCount(); sec += 1) {
          const paras = [];
          for (let para = 0; para < wasm.getParagraphCount(sec); para += 1) {
            const len = wasm.getParagraphLength(sec, para);
            const text = len > 0 ? wasm.getTextRange(sec, para, 0, len) : '';
            const runs = (len > 0 ? wasm.getCharShapeRuns(sec, para, 0, len) : []).map((r) => {
              let props = propsById.get(r.charShapeId);
              if (!props) {
                const p = wasm.getCharPropertiesAt(sec, para, r.startOffset);
                props = { b: p.bold, i: p.italic, u: p.underline, s: p.strikethrough, sz: p.fontSize, c: p.textColor, f: p.fontFamily };
                propsById.set(r.charShapeId, props);
              }
              return { start: r.startOffset, end: r.endOffset, props };
            });
            const pp = wasm.getParaPropertiesAt(sec, para) as unknown as Record<string, unknown>;
            // 줄 간격은 비율(Percent)일 때만 — 고정 값은 읽기 단위와 쓰기 단위가 달라 왕복이 안 된다.
            const pinfo = pp.lineSpacingType === 'Percent'
              ? { pa: pp.alignment, pl: Math.round(Number(pp.lineSpacing)), pt: 'Percent' }
              : { pa: pp.alignment };
            paras.push({ text, runs, para: pinfo });
          }
          sections.push({ paras });
        }
        reply({ sections, seq: __genDocMutationSeq, composing: __genDocComposing });
        break;
      }
      // [genDOC patch 0018 / BAC-2240] 원격 변경 넣기. expectSeq 가 지금 편집 번호와 다르면(그 사이 사용자가 입력) 거절.
      // 허용 호출만 실행하고, 글꼴 이름은 글꼴 id 로 바꾼다. 이벤트·번호는 올리지 않는다.
      case 'coeditCall': {
        await initPromise;
        if (__genDocComposing || Number(params?.expectSeq) !== __genDocMutationSeq) {
          reply({ ok: false, stale: true, busy: __genDocComposing, seq: __genDocMutationSeq });
          break;
        }
        const allowed = new Set(['deleteRange', 'insertText', 'splitParagraph', 'applyCharFormat', 'applyParaFormat']);
        const calls = (Array.isArray(params?.calls) ? params.calls : []) as Array<{ m: string; a: unknown[] }>;
        let ok = true;
        __genDocApplyingRemote = true;
        try {
          for (const call of calls) {
            if (!allowed.has(call.m) || !Array.isArray(call.a)) { ok = false; continue; }
            let args = call.a;
            if (call.m === 'applyCharFormat') {
              const props = JSON.parse(String(args[4] ?? '{}'));
              if (typeof props.fontFamily === 'string') {
                props.fontId = wasm.findOrCreateFontId(props.fontFamily);
                delete props.fontFamily;
              }
              args = [...args.slice(0, 4), JSON.stringify(props)];
            }
            try {
              (wasm as unknown as Record<string, (...a: unknown[]) => unknown>)[call.m](...args);
            } catch (e) {
              ok = false;
              console.warn('[genDOC coeditCall]', call.m, e);
            }
          }
        } finally {
          __genDocApplyingRemote = false;
        }
        eventBus.emit('document-changed');
        reply({ ok, seq: __genDocMutationSeq });
        break;
      }
      // [genDOC host integration] 빈 새 문서 생성 (호스트의 "새 문서" 진입점).
      case 'newDocument':
        await initPromise;
        if (!await canReplaceCurrentDocument(Boolean(params?.skipUnsavedGuard))) {
          reply(undefined, '문서 생성이 취소되었습니다.');
          break;
        }
        await createNewDocument();
        reply({ pageCount: wasm.pageCount });
        break;
      // [genDOC host integration] AI 어댑터: 커서 주변 문맥 읽기 + 커서에 삽입.
      case 'getContextText': {
        await initPromise;
        try {
          const pos = wasm.getCaretPosition();
          if (!pos) { reply({ text: '' }); break; }
          const t = wasm.getTextRange(pos.sectionIndex, pos.paragraphIndex, 0, 4000);
          reply({ text: t ?? '' });
        } catch {
          reply({ text: '' });
        }
        break;
      }
      case 'insertText':
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        inputHandler.insertPlainTextAtCursor(String(params?.text ?? ''));
        reply({ ok: true });
        break;
      // [genDOC host integration] 현재 선택 영역의 평문 (임원진 토의 대상). 선택 없으면 ''.
      // [genDOC BAC-506] 표 셀 선택도 인식: ① 셀 범위 선택 모드 → 셀별 텍스트(같은 행=탭, 행 간=개행),
      // ② 셀 내부 텍스트 선택 → copySelectionInCell, ③ 본문 선택 → 기존 copySelection 그대로.
      // 응답 shape({text})는 유지 — 호스트(unwrapEngineText)는 JSON·평문 모두 언랩한다.
      case 'getSelectionText': {
        await initPromise;
        try {
          const cellModeText = inputHandler?.getCellSelectionPlainText() ?? '';
          if (cellModeText) { reply({ text: cellModeText }); break; }
          const sel = inputHandler?.getSelection();
          if (!sel) { reply({ text: '' }); break; }
          const { start, end } = sel;
          if (start.parentParaIndex !== undefined) {
            const sameTable = end.parentParaIndex === start.parentParaIndex
              && end.controlIndex === start.controlIndex;
            if (sameTable && end.cellIndex === start.cellIndex) {
              // 같은 셀 안의 텍스트 선택(드래그의 기본 동작 — 드래그는 셀을 벗어나지 않는다)
              const t = wasm.copySelectionInCell(
                start.sectionIndex, start.parentParaIndex, start.controlIndex!, start.cellIndex!,
                start.cellParaIndex ?? 0, start.charOffset,
                end.cellParaIndex ?? 0, end.charOffset,
              );
              reply({ text: t ?? '' });
              break;
            }
            if (sameTable && start.cellIndex !== undefined && end.cellIndex !== undefined) {
              // 같은 표의 셀 횡단 선택(키보드 확장 등): 셀별 전체 텍스트를 탭으로 연결
              const cells: string[] = [];
              for (let cidx = start.cellIndex; cidx <= end.cellIndex; cidx++) {
                cells.push(inputHandler!.getCellPlainText(
                  start.sectionIndex, start.parentParaIndex, start.controlIndex!, cidx,
                ));
              }
              reply({ text: cells.filter(Boolean).join('\t') });
              break;
            }
            reply({ text: '' });
            break;
          }
          const t = wasm.copySelection(
            start.sectionIndex, start.paragraphIndex, start.charOffset,
            end.paragraphIndex, end.charOffset,
          );
          reply({ text: t ?? '' });
        } catch {
          reply({ text: '' });
        }
        break;
      }
      // [genDOC BAC-414] 현재 선택 영역의 위치(start/end DocumentPosition). 채택 시 그 범위를 교체하기
      // 위해 호스트(AI 챗·임원진 토의)가 *생성 시점*에 미리 잡아둔다. 선택 없으면 null.
      case 'getSelectionRange': {
        await initPromise;
        try {
          const sel = inputHandler?.getSelection();
          reply({ range: sel ?? null });
        } catch {
          reply({ range: null });
        }
        break;
      }
      // [genDOC BAC-414] 주어진 범위(start..end)를 새 평문으로 *교체*한다(기존 내용 삭제 후 삽입).
      // 채택 시점에 엔진 선택이 풀려 있어도 append되지 않게, 저장해둔 범위로 결정적으로 교체한다.
      case 'replaceRange': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const r = params?.range as { start?: any; end?: any } | undefined;
        const ok = r?.start && r?.end
          ? inputHandler.replaceRangeWithText(r.start, r.end, String(params?.text ?? ''))
          : (inputHandler.insertPlainTextAtCursor(String(params?.text ?? '')), true);
        reply({ ok });
        break;
      }
      // [genDOC BAC-433] 주어진 범위(start..end)를 편집 없이 선택·스크롤한다. AI 검토 카드의
      // "본문에서 보기"가 제안 대상 위치를 본문에서 하이라이트하는 용도. range는 findText 매치로 구성.
      case 'selectRange': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const sr = params?.range as { start?: any; end?: any } | undefined;
        const ok = sr?.start && sr?.end ? inputHandler.selectRange(sr.start, sr.end) : false;
        reply({ ok });
        break;
      }
      // [genDOC FE-609] 코멘트 앵커 하이라이트(노란 상시 오버레이) 목록 교체. items 는 호스트가
      // snippet 을 findText 로 재앵커한 매치 좌표 {id, sec, para, charOffset, length, cellContext?}.
      // [genDOC BAC-701] 출처 인용 클릭 링크 목록 등록/교체. 항목은 findText 매치 좌표 + url.
      // [genDOC BAC-701/patch 0036] 본문 텍스트 범위에 실제 HWP 하이퍼링크 필드 삽입 —
      // 저장된 .hwp 를 한컴에서 열어도 클릭 가능한 필드가 남는다(FIELD_BEGIN/END 쌍).
      case 'applyHyperlinkRange': {
        await initPromise;
        try {
          const url = String(params?.url ?? '');
          if (!/^https?:\/\//.test(url)) { reply({ ok: false }); break; }
          // [v0.8.7] upstream 하이퍼링크 필드 API(#7318, insertHyperlinkEx)로 대체 — patch 0039 Rust 부분 삭제.
          wasm.insertHyperlink(
            { section: Number(params?.sec ?? 0), para: Number(params?.para ?? 0), cellPath: [] },
            Number(params?.startChar ?? 0),
            Number(params?.endChar ?? 0),
            url,
          );
          reply({ ok: true });
        } catch (e: any) {
          reply({ ok: false, error: e?.message || String(e) });
        }
        break;
      }
      // [genDOC BAC-701/patch 0036] 등록된 출처 링크의 페이지 좌표 사각형 — PDF 링크 주석용.
      case 'getCitationLinkRects': {
        await initPromise;
        if (!inputHandler) { reply({ links: [] }); break; }
        try {
          reply({ links: inputHandler.getCitationLinkRects() });
        } catch {
          reply({ links: [] });
        }
        break;
      }
      case 'setCitationLinks': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const linkItems = Array.isArray(params?.items) ? params.items : [];
        reply({ ok: true, count: inputHandler.setCitationLinks(linkItems) });
        break;
      }
      case 'setCommentHighlights': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const items = Array.isArray(params?.items) ? params.items : [];
        reply({ ok: true, count: inputHandler.setCommentHighlights(items) });
        break;
      }
      // [genDOC FE-609] 코멘트 카드 클릭 → 해당 하이라이트로 스크롤 + 플래시. 하이라이트가
      // 없으면(좌표 무효 등) ok:false — 호스트가 findText 재앵커 폴백을 탄다.
      case 'focusCommentHighlight': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        reply({ ok: inputHandler.focusCommentHighlight(String(params?.id ?? '')) });
        break;
      }
      // [genDOC BAC-840] 검토(첨삭) 앵커 하이라이트(코멘트와 독립된 인디고 오버레이) 목록 교체.
      // items 는 호스트가 snippet 을 findText 로 재앵커한 매치 좌표 {id, sec, para, charOffset, length, color?, cellContext?}.
      case 'setReviewHighlights': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const items = Array.isArray(params?.items) ? params.items : [];
        reply({ ok: true, count: inputHandler.setReviewHighlights(items) });
        break;
      }
      // [genDOC BAC-840] 검토 카드 클릭 → 해당 하이라이트로 스크롤 + 플래시. 없으면 ok:false.
      case 'focusReviewHighlight': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        reply({ ok: inputHandler.focusReviewHighlight(String(params?.id ?? '')) });
        break;
      }
      // [genDOC FE-598/721] 주어진 본문/표 셀 위치의 캐럿을 viewport 좌표로 반환(편집/스크롤 없음).
      // 호스트가 원격 협업자 커서를 iframe 위에 계정별 색 오버레이로 그리는 용도.
      case 'getCaretClientRect': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const cp = params?.pos as {
          sec?: number; para?: number; charOffset?: number;
          sectionIndex?: number; paragraphIndex?: number;
          parentPara?: number; parentParaIndex?: number;
          ctrlIdx?: number; controlIndex?: number;
          cellIdx?: number; cellIndex?: number;
          cellParaIdx?: number; cellParaIndex?: number;
        } | undefined;
        const sec = cp?.sectionIndex ?? cp?.sec;
        const parentPara = cp?.parentParaIndex ?? cp?.parentPara;
        const ctrlIdx = cp?.controlIndex ?? cp?.ctrlIdx;
        const cellIdx = cp?.cellIndex ?? cp?.cellIdx;
        const cellParaIdx = cp?.cellParaIndex ?? cp?.cellParaIdx ?? 0;
        const rect =
          sec !== undefined && parentPara !== undefined && ctrlIdx !== undefined && cellIdx !== undefined
            ? inputHandler.getCaretClientRectInCell(sec, parentPara, ctrlIdx, cellIdx, cellParaIdx, cp?.charOffset ?? 0)
            : sec !== undefined && (cp?.paragraphIndex ?? cp?.para) !== undefined
              ? inputHandler.getCaretClientRect(sec, (cp?.paragraphIndex ?? cp?.para)!, cp?.charOffset ?? 0)
              : null;
        reply({ rect });
        break;
      }
      // [genDOC FE-721] 원격 협업자 선택 범위를 줄별 viewport rect 로 반환(편집/스크롤 없음).
      // 호스트는 이 rect 들을 iframe 위 오버레이로 그려 여러 줄 드래그 선택까지 표시한다.
      case 'getSelectionClientRects': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const sr = params?.range as { start?: any; end?: any } | undefined;
        const rects = sr?.start && sr?.end
          ? inputHandler.getSelectionClientRects(sr.start, sr.end)
          : [];
        reply({ rects });
        break;
      }
      // [genDOC FE-600] 현재 캐럿 위치(collapsed 포함) 반환 — 원격 협업자 커서 송신용.
      case 'getCaretPosition': {
        await initPromise;
        if (!inputHandler) { reply({ pos: null }); break; }
        reply({ pos: inputHandler.getCaretPosition() });
        break;
      }
      // [genDOC BAC-448] 주어진 범위(start..end)의 글자 서식만 변경한다(텍스트 불변).
      // AI 채움·교체의 인라인 트랙체인지 표시용(기존=빨강+취소선, 신규=초록). props 는
      // applyCharFormat 스키마({ textColor, strikethrough, ... }). 객체/문자열 모두 허용.
      case 'formatRange': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const fr = params?.range as { start?: any; end?: any } | undefined;
        const props = typeof params?.props === 'string' ? params.props : JSON.stringify(params?.props ?? {});
        const ok = fr?.start && fr?.end ? inputHandler.formatRange(fr.start, fr.end, props) : false;
        reply({ ok });
        break;
      }
      // [genDOC BAC-460] 표 셀로 스크롤(편집 없이). AI 검토 "본문에서 보기"가 표 셀 제안을 클릭한 경우.
      case 'scrollToCell': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const ok = inputHandler.scrollToCell(
          Number(params?.sec ?? 0),
          Number(params?.parentPara ?? 0),
          Number(params?.ctrlIdx ?? 0),
          Number(params?.cellIdx ?? 0),
          Number(params?.cellPara ?? 0),
          Number(params?.charOffset ?? 0),
        );
        reply({ ok });
        break;
      }
      // [genDOC BAC-460+] 표 셀 내부 범위의 글자 서식만 변경(텍스트 불변) — 셀 인라인 트랙체인지.
      case 'formatRangeInCell': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const r = params?.range as { startCellPara?: number; startOffset?: number; endCellPara?: number; endOffset?: number } | undefined;
        const props = typeof params?.props === 'string' ? params.props : JSON.stringify(params?.props ?? {});
        const ok = inputHandler.formatRangeInCell(
          Number(params?.sec ?? 0), Number(params?.parentPara ?? 0), Number(params?.ctrlIdx ?? 0), Number(params?.cellIdx ?? 0),
          Number(r?.startCellPara ?? 0), Number(r?.startOffset ?? 0), Number(r?.endCellPara ?? 0), Number(r?.endOffset ?? 0), props,
        );
        reply({ ok });
        break;
      }
      // [genDOC BAC-460+] 표 셀 내부 범위 텍스트 삭제 — 셀 인라인 미리보기 확정/취소 시.
      case 'deleteRangeInCell': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const ok = inputHandler.deleteRangeInCell(
          Number(params?.sec ?? 0), Number(params?.parentPara ?? 0), Number(params?.ctrlIdx ?? 0), Number(params?.cellIdx ?? 0),
          Number(params?.cellPara ?? 0), Number(params?.startOffset ?? 0), Number(params?.length ?? 0),
        );
        reply({ ok });
        break;
      }
      // [genDOC BAC-460+] 스크롤 위치 읽기/복원 — 편집 후 reflow의 맨위 리셋 상쇄(변경/유지 후 뷰 고정).
      case 'getScrollTop': {
        await initPromise;
        reply({ scrollTop: inputHandler ? inputHandler.getScrollTop() : 0 });
        break;
      }
      case 'setScrollTop': {
        await initPromise;
        if (inputHandler) inputHandler.setScrollTop(Number(params?.y ?? 0));
        reply({ ok: true });
        break;
      }
      // [genDOC BAC-507] 현재 커서(본문) 위치에 rows×cols 표 삽입. 성공 시 표 좌표와 셀 그리드
      // (cellIdx↔row/col)를 반환 — 호스트가 insertTextInCellAt(cellfill)로 값을 채운다.
      // 표 셀 안 커서 등 삽입 불가면 {ok:false} — 호스트는 텍스트 블록 인터림으로 폴백.
      case 'insertTable': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const tRows = Math.max(1, Math.min(64, Math.trunc(Number(params?.rows ?? 0)) || 0));
        const tCols = Math.max(1, Math.min(16, Math.trunc(Number(params?.cols ?? 0)) || 0));
        const tableRef = inputHandler.insertTableAtCursor(tRows, tCols);
        reply(tableRef ? { ok: true, ...tableRef } : { ok: false });
        break;
      }
      // [genDOC host integration] 위치지정 자동채움: 양식 제목을 검색해 그 위치에 섹션 본문을 넣는다.
      // findText → 매치 목록(본문/셀 위치), insertTextAt → 본문 문단 지정 위치에 삽입(재렌더+undo 경유).
      case 'findText': {
        await initPromise;
        try {
          // WasmBridge.searchAllText 는 이미 SearchHit[] 로 파싱해 반환한다(문자열 아님).
          const matches = wasm.searchAllText(
            String(params?.query ?? ''),
            Boolean(params?.caseSensitive),
            params?.includeCells !== false,
          );
          reply({ matches });
        } catch {
          reply({ matches: [] });
        }
        break;
      }
      case 'insertTextAt': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const end = inputHandler.insertTextAtPosition(
          Number(params?.sec ?? 0),
          Number(params?.para ?? 0),
          Number(params?.charOffset ?? 0),
          String(params?.text ?? ''),
          // [genDOC patch 0031] 삽입 텍스트 크기(1/100pt) — 문서 본문체 통일용. 미지정 시 기존 정책.
          typeof params?.fontSize === 'number' ? params.fontSize : undefined,
          // [genDOC patch 0043 / BAC-865 ①] true면 그 본문 문단을 비우고 채운다(양식 시드 마커 제거).
          Boolean(params?.replace),
        );
        // end=삽입 끝 위치(호스트 스트리밍 연속 삽입용), null이면 위치 무효.
        reply({ ok: !!end, end });
        break;
      }
      // [genDOC patch 0031] 본문 대표 글자 크기 통계(읽기 전용) — autoDraft 가 삽입 크기를 정할 때 씀.
      case 'getBodyFontSizeStats': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        try {
          reply(inputHandler.getBodyFontSizeStats());
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC host integration] 양식 골격 스캔(form-driven 채움): 본문 문단 + 표 셀(빈 셀 포함)을
      // 좌표·텍스트와 함께 한 번에 읽는다. 호스트가 라벨/안내를 보고 칸별 내용을 생성해 제자리에 채운다.
      case 'getFormSkeleton': {
        await initPromise;
        try {
          const regions: any[] = [];
          const secCount = wasm.getSectionCount();
          for (let s = 0; s < secCount; s++) {
            const pCount = wasm.getParagraphCount(s);
            for (let p = 0; p < pCount; p++) {
              // 이 문단의 표 컨트롤 탐지(ctrlIdx 0..4 probe — 비표/범위초과는 throw).
              for (let c = 0; c < 5; c++) {
                // WasmBridge.getTableDimensions 는 이미 객체로 파싱해 반환(비표면 throw).
                let dims: { rowCount: number; colCount: number; cellCount: number };
                try {
                  dims = wasm.getTableDimensions(s, p, c);
                } catch {
                  continue;
                }
                if (!dims || typeof dims.cellCount !== 'number') continue;
                const cells: any[] = [];
                for (let ci = 0; ci < dims.cellCount; ci++) {
                  let row = -1, col = -1, rowSpan = 1, colSpan = 1, hasObject = false;
                  try {
                    const info = wasm.getCellInfo(s, p, c, ci); // 이미 파싱된 CellInfo
                    row = info.row; col = info.col;
                    rowSpan = (info as { rowSpan?: number }).rowSpan ?? 1; // [genDOC BAC-434] 병합폭 — grid 열/행 정렬용(병합 행에서 열인덱스 시프트 보정)
                    colSpan = (info as { colSpan?: number }).colSpan ?? 1;
                    hasObject = (info as { hasObject?: boolean }).hasObject === true; // 셀 내 개체(텍스트박스 등)
                  } catch { /* 좌표 못 읽으면 -1 */ }
                  let cpc = 0;
                  try { cpc = wasm.getCellParagraphCount(s, p, c, ci); } catch { /* 0 */ }
                  let text = '';
                  for (let cp = 0; cp < cpc; cp++) {
                    try { text += (wasm.getTextInCell(s, p, c, ci, cp, 0, 400) ?? '') + (cp < cpc - 1 ? '\n' : ''); } catch { /* skip */ }
                  }
                  // 첫 글자 색 — 검정=라벨/헤더(유지), 파랑/초록/빨강=예시 placeholder(교체 대상).
                  // [genDOC patch 0043 / BAC-865] 기울임도 함께 노출한다 — 양식 설계자는 placeholder 에
                  // 파란색과 기울임을 같이 준다. 둘을 합치면 "채울 칸" 판별이 추론이 아니라 원본 데이터가 된다.
                  let color = '', italic = false;
                  try {
                    const cprops = wasm.getCellCharPropertiesAt(s, p, c, ci, 0, 0);
                    color = (cprops.textColor ?? '').toLowerCase();
                    italic = cprops.italic === true;
                  } catch { /* 서식 못 읽으면 빈 값 */ }
                  // [genDOC] 중첩 표 탐색: 셀 안에 표(개체)가 있으면 그 안쪽 표의 셀들을
                  // path 좌표와 함께 평면화해 노출한다(요약표·산출물 값칸이 여기 잡힘).
                  // 깊이 1단계(=path 길이 2)까지만 — PSST 양식은 그 이상 중첩되지 않는다.
                  const nested: any[] = [];
                  if (hasObject) {
                    for (let outerCp = 0; outerCp < cpc; outerCp++) {
                      for (let innerCtrl = 0; innerCtrl < 5; innerCtrl++) {
                        const pathJson = JSON.stringify([
                          { controlIndex: c, cellIndex: ci, cellParaIndex: outerCp },
                          { controlIndex: innerCtrl, cellIndex: 0, cellParaIndex: 0 },
                        ]);
                        let innerDims: { rowCount: number; colCount: number; cellCount: number } | null = null;
                        try { innerDims = wasm.getTableDimensionsByPath(s, p, pathJson); } catch { continue; }
                        if (!innerDims || typeof innerDims.cellCount !== 'number') continue;
                        for (let ici = 0; ici < innerDims.cellCount; ici++) {
                          const cellPathJson = JSON.stringify([
                            { controlIndex: c, cellIndex: ci, cellParaIndex: outerCp },
                            { controlIndex: innerCtrl, cellIndex: ici, cellParaIndex: 0 },
                          ]);
                          let irow = -1, icol = -1, irowSpan = 1, icolSpan = 1, iHasObject = false;
                          try {
                            const info = wasm.getCellInfoByPath(s, p, cellPathJson);
                            irow = (info as { row: number }).row;
                            icol = (info as { col: number }).col;
                            irowSpan = (info as { rowSpan?: number }).rowSpan ?? 1; // [genDOC BAC-434] 병합폭
                            icolSpan = (info as { colSpan?: number }).colSpan ?? 1;
                            iHasObject = (info as { hasObject?: boolean }).hasObject === true;
                          } catch { /* skip */ }
                          let icpc = 0;
                          try { icpc = wasm.getCellParagraphCountByPath(s, p, cellPathJson); } catch { /* 0 */ }
                          let itext = '';
                          for (let cp = 0; cp < icpc; cp++) {
                            const cpPath = JSON.stringify([
                              { controlIndex: c, cellIndex: ci, cellParaIndex: outerCp },
                              { controlIndex: innerCtrl, cellIndex: ici, cellParaIndex: cp },
                            ]);
                            try { itext += (wasm.getTextInCellByPath(s, p, cpPath, 0, 400) ?? '') + (cp < icpc - 1 ? '\n' : ''); } catch { /* skip */ }
                          }
                          nested.push({
                            cellIdx: ici, row: irow, col: icol, rowSpan: irowSpan, colSpan: icolSpan, paraCount: icpc,
                            text: itext.trim(), hasObject: iHasObject,
                            // 평면화된 path: [(c,ci,outerCp),(innerCtrl,ici,0)] — autoDraft 가 그대로 RPC에 넘김.
                            path: [
                              { controlIndex: c, cellIndex: ci, cellParaIndex: outerCp },
                              { controlIndex: innerCtrl, cellIndex: ici, cellParaIndex: 0 },
                            ],
                          });
                        }
                      }
                    }
                  }
                  // [genDOC patch 0020 / BAC-2287] rawText: trim 전 글자. coedit 이 엔진 위치(글자 오프셋)를 계산할 때만 쓴다 —
                  // text 는 trim 돼 앞 공백이 있는 칸에서 위치가 한 칸 밀렸다. autoDraft 등은 기존 text 를 그대로 쓴다.
                  cells.push({ cellIdx: ci, row, col, rowSpan, colSpan, paraCount: cpc, text: text.trim(), rawText: text, hasObject, color, italic, nested: nested.length ? nested : undefined });
                }
                regions.push({ kind: 'table', sec: s, para: p, ctrlIdx: c, rows: dims.rowCount, cols: dims.colCount, cells });
              }
              // 본문 문단 텍스트(맥락·앵커용).
              const rawText = wasm.getTextRange(s, p, 0, 400) ?? ''; // [genDOC patch 0020] trim 전(coedit 위치용)
              const text = rawText.trim();
              // [genDOC patch 0043 / BAC-865] 본문 문단도 첫 글자 서식을 노출한다. 양식의 placeholder 는
              // 전부 파란색(#0000ff)+기울임이고 실제 라벨·안내문은 검정이라, 이게 "여기 채우세요"의
              // 원본 표식이다. 서술 항목(문제인식·실현가능성·성장전략·팀구성)은 표가 아니라 본문
              // 문단이라 셀 색만 노출해서는 작성 표면의 다수가 판별 불가로 남는다.
              let bColor = '', bItalic = false;
              try {
                const bprops = wasm.getCharPropertiesAt(s, p, 0);
                bColor = (bprops.textColor ?? '').toLowerCase();
                bItalic = bprops.italic === true;
              } catch { /* 서식 못 읽으면 빈 값 */ }
              regions.push({ kind: 'body', sec: s, para: p, text, rawText, color: bColor, italic: bItalic });
            }
          }
          reply({ regions });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC patch 0034] 셀 문단 텍스트를 문단 단위 배열로 반환. getFormSkeleton 의 cell.text 는
      // 문단들을 "\n" join + trim 한 것이라 문단 내부 줄바꿈과 문단 경계가 구분되지 않고 앞뒤 빈
      // 문단이 소실된다 — 체크박스 in-place 토글·footer 날짜/서명 삽입처럼 cellParaIdx 를 정확히
      // 겨냥해야 하는 편집을 위해 문단별 원문을 그대로 준다.
      case 'getCellParagraphTexts': {
        await initPromise;
        try {
          const s = Number(params?.sec ?? 0);
          const p = Number(params?.parentPara ?? 0);
          const c = Number(params?.ctrlIdx ?? 0);
          const ci = Number(params?.cellIdx ?? 0);
          const count = wasm.getCellParagraphCount(s, p, c, ci);
          const texts: string[] = [];
          for (let cp = 0; cp < count; cp++) {
            let t = '';
            try { t = wasm.getTextInCell(s, p, c, ci, cp, 0, 4000) ?? ''; } catch { /* 빈 문단 */ }
            texts.push(t);
          }
          reply({ texts });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC QA 10/28 IBK] 본문 문단마다 컨트롤(그림·도형·글상자·표·필드·각주·메모 등) 수 — 읽기 전용.
      // 호스트가 빈 문단을 지우기 전에 개체가 붙은 문단을 건너뛰는 데 쓴다. 못 읽은 문단은 null(호스트는 지우지 않는다).
      // [genDOC QA 10/28 IBK] 쪽 한도 맞추기 — 자동 초안이 넣은 도식 그림만 지운다. 그림 description 의 [dgm:<id>] 마커로
      // 찾으므로 양식에 원래 있던 그림·개체는 건드리지 않는다. 본문 문단의 그림 컨트롤만 본다(표 칸 안 그림 제외).
      case 'deleteDiagramPictures': {
        await initPromise;
        const s = Number(params?.sec ?? 0);
        const ids: string[] = Array.isArray(params?.ids) ? params.ids.map(String).filter(Boolean) : [];
        const deleted: Array<{ id: string; para: number }> = [];
        try {
          const total = Number((wasm as any).getParagraphCount(s));
          for (let p = total - 1; p >= 0 && ids.length; p--) {
            let n = 0;
            try { n = JSON.parse((wasm as any).doc?.getControlTextPositions(s, p) ?? '[]').length; } catch { n = 0; }
            for (let ci = n - 1; ci >= 0; ci--) {
              let desc = '';
              try { desc = String(((wasm as any).getPictureProperties(s, p, ci) as any)?.description ?? ''); } catch { continue; }
              const id = ids.find((x) => desc.includes(`[dgm:${x}]`));
              if (!id) continue;
              const r = (wasm as any).deletePictureControl(s, p, ci);
              if (r?.ok) deleted.push({ id, para: p });
            }
          }
          reply({ deleted });
        } catch (e: any) {
          reply({ deleted, error: e?.message || String(e) });
        }
        break;
      }
      case 'getParagraphControlCounts': {
        await initPromise;
        const s = Number(params?.sec ?? 0);
        const paras: number[] = Array.isArray(params?.paras) ? params.paras.map(Number) : [];
        let total = -1;
        try { total = Number((wasm as any).getParagraphCount(s)); } catch { total = -1; }
        const counts = paras.map((p) => {
          if (!(total >= 0) || !Number.isInteger(p) || p < 0 || p >= total) return null;
          try {
            const raw = (wasm as any).doc?.getControlTextPositions(s, p);
            const arr = typeof raw === 'string' ? JSON.parse(raw) : null;
            return Array.isArray(arr) ? arr.length : null;
          } catch { return null; }
        });
        reply({ counts });
        break;
      }
      // [genDOC host integration] 표 셀 안 지정 위치에 평문 삽입(+셀 글자서식 정규화). 끝 위치 반환.
      case 'insertTextInCellAt': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const endCell = inputHandler.insertTextInCellAtPosition(
          Number(params?.sec ?? 0),
          Number(params?.parentPara ?? 0),
          Number(params?.ctrlIdx ?? 0),
          Number(params?.cellIdx ?? 0),
          Number(params?.cellParaIdx ?? 0),
          Number(params?.charOffset ?? 0),
          String(params?.text ?? ''),
          Boolean(params?.replace), // true면 그 셀 문단 하나의 기존 예시 텍스트를 지우고 채운다
          // [genDOC patch 0031] 셀 텍스트 크기 통일(1/100pt). 셀 폭 reflow 버그가 고쳐져 안전.
          typeof params?.fontSize === 'number' ? params.fontSize : undefined,
          // [genDOC patch 0043 / BAC-865 ②] true면 셀 전체(모든 문단)를 비우고 채운다.
          Boolean(params?.replaceAll),
        );
        reply({ ok: !!endCell, end: endCell });
        break;
      }
      // [genDOC patch 0033] 셀 끝에 새 문단으로 텍스트 추가 — 셀 안 개체(글상자 등) 앵커 보존.
      // insertTextInCellAt 은 기존 문단 문자 흐름에 삽입해 treat_as_char 앵커가 밀리는 문제가
      // 있어(요약표 안내 박스 밀림), 개체가 든 셀 채움은 이 RPC 를 쓴다. 새 문단만 검정·비굵게·
      // (지정 시) fontSize 로 정규화 — 기존 문단/개체 서식 무변경.
      case 'appendTextParagraphInCell': {
        await initPromise;
        try {
          const sec = Number(params?.sec ?? 0);
          const parentPara = Number(params?.parentPara ?? 0);
          const ctrlIdx = Number(params?.ctrlIdx ?? 0);
          const cellIdx = Number(params?.cellIdx ?? 0);
          const text = String(params?.text ?? '');
          const raw = wasm.appendTextParagraphInCell(sec, parentPara, ctrlIdx, cellIdx, text);
          const parsed = JSON.parse(raw) as { cellParaIndex?: number };
          const newIdx = Number(parsed?.cellParaIndex ?? -1);
          if (newIdx >= 0 && text.length > 0) {
            try {
              const props: Record<string, unknown> = { textColor: '#000000', bold: false };
              if (typeof params?.fontSize === 'number' && params.fontSize > 0) props.fontSize = params.fontSize;
              wasm.applyCharFormatInCell(sec, parentPara, ctrlIdx, cellIdx, newIdx, 0, text.length, JSON.stringify(props));
            } catch { /* 서식 정규화 실패는 삽입 결과에 영향 없음 */ }
            // [genDOC QA 10/22] 새 문단은 셀 첫 문단의 문단 모양을 물려받는다(patch 0001). 첫 문단이 가운데 정렬된
            // 안내 상자 줄이면(모두의창업 1R Q1~Q4 답 칸) 답 문장이 가운데로 정렬됐다. 가운데·오른쪽이면 양쪽 정렬로 둔다.
            try {
              const align = (wasm.getCellParaPropertiesAt(sec, parentPara, ctrlIdx, cellIdx, newIdx) as { alignment?: string })?.alignment;
              if (align === 'center' || align === 'right') {
                wasm.applyParaFormatInCell(sec, parentPara, ctrlIdx, cellIdx, newIdx, JSON.stringify({ alignment: 'justify' }));
              }
            } catch { /* 정렬 정규화 실패는 삽입 결과에 영향 없음 */ }
          }
          eventBus.emit('document-changed');
          reply({ ok: newIdx >= 0, cellParaIndex: newIdx });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC patch 0018 / BAC-2208] 여러 칸 한 번에 쓰기 — 엔진 배치 1회 + 다시 그리기 1회. 위 genDocWriteCellOp 참조.
      case 'writeCellsBatch': {
        await initPromise;
        const ops: any[] = Array.isArray(params?.ops) ? params.ops : [];
        const results: GenDocCellWriteResult[] = [];
        let batchError: string | undefined;
        try {
          wasm.runInBatch(() => {
            for (const op of ops) results.push(genDocWriteCellOp(op));
          });
        } catch (e: any) {
          // 칸 쓰기는 genDocWriteCellOp 이 각자 잡으므로 여기 오는 건 endBatch(조판) 실패다 — 쓰기는 이미 들어갔다.
          batchError = e?.message || String(e);
        }
        if (results.some((r) => r.applied)) {
          eventBus.emit('document-changed');
          // 칸별 경로처럼 마지막으로 쓴 칸으로 캐럿을 옮겨 화면이 쓰는 자리를 따라가게 한다.
          for (let i = ops.length - 1; i >= 0; i--) {
            const r = results[i];
            if (!r?.ok || !r.end) continue;
            const o = ops[i];
            try {
              inputHandler?.scrollToCell(Number(o.sec ?? 0), Number(o.parentPara ?? 0), Number(o.ctrlIdx ?? 0), Number(o.cellIdx ?? 0), r.end.cellParaIndex, r.end.charOffset);
            } catch { /* 스크롤 실패는 쓰기 결과에 영향 없음 */ }
            break;
          }
        }
        reply({ results, ...(batchError ? { batchError } : {}) });
        break;
      }
      // [genDOC patch 0017 / FE-1652] 셀 안 문단 지우기 — fromPara 부터 count 개. 문단 경계를 지우는 RPC 가
      // 없어(deleteRangeInCell 은 한 문단 안만) 초안을 다시 만들 때 짧아진 답 뒤에 빈 문단이 남았다.
      // 뒤에서부터 글을 비우고 앞 문단에 병합(셀 안 Backspace)한다. 중첩 표가 든 문단과 셀 첫 문단은
      // 지우지 않고 건너뛴다 — 호출자가 잘못 짚어도 양식 상자를 지우지 않게.
      case 'deleteCellParagraphs': {
        await initPromise;
        try {
          const sec = Number(params?.sec ?? 0);
          const parentPara = Number(params?.parentPara ?? 0);
          const ctrlIdx = Number(params?.ctrlIdx ?? 0);
          const cellIdx = Number(params?.cellIdx ?? 0);
          const fromPara = Math.max(1, Math.trunc(Number(params?.fromPara ?? 0)));
          const count = Math.max(0, Math.trunc(Number(params?.count ?? 0)));
          const total = wasm.getCellParagraphCount(sec, parentPara, ctrlIdx, cellIdx);
          let removed = 0;
          for (let cp = Math.min(total, fromPara + count) - 1; cp >= fromPara; cp--) {
            // 중첩 표(작성 요령 상자 등)가 든 문단은 건너뛴다. 길이(getCellParagraphLength)는 개체를 세지 않아 표로 확인한다.
            let hasTable = false;
            for (let k = 0; k < 5 && !hasTable; k++) {
              const pathJson = JSON.stringify([
                { controlIndex: ctrlIdx, cellIndex: cellIdx, cellParaIndex: cp },
                { controlIndex: k, cellIndex: 0, cellParaIndex: 0 },
              ]);
              try { hasTable = typeof wasm.getTableDimensionsByPath(sec, parentPara, pathJson)?.cellCount === 'number'; } catch { /* 표 아님 */ }
            }
            if (hasTable) continue;
            const len = wasm.getCellParagraphLength(sec, parentPara, ctrlIdx, cellIdx, cp);
            if (len > 0) wasm.deleteTextInCell(sec, parentPara, ctrlIdx, cellIdx, cp, 0, len);
            wasm.mergeParagraphInCell(sec, parentPara, ctrlIdx, cellIdx, cp);
            removed++;
          }
          if (removed > 0) eventBus.emit('document-changed');
          reply({ ok: true, removed });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC patch 0024 / FE-1737 후속] 중첩 표 통째 삭제 — path 는 getFormSkeleton nested[].path 그대로(중첩 칸 경로).
      // 마지막 원소의 controlIndex 가 그 칸이 든 표의 (칸 문단 안) 컨트롤 번호, 앞 원소들이 그 표를 품은 칸의 경로다.
      // 엔진에 이미 있는 deleteCellTableControlByPath 를 호스트 RPC 로 연다. 「제출 시 삭제」 안내 상자(작성 요령·세부 가이드) 틀이
      // 글만 비우면 쪽을 먹고 남았다. 호출자(autoDraft)가 안내 상자인지 판정한다.
      case 'deleteNestedTable': {
        await initPromise;
        try {
          const s = Number(params?.sec ?? 0);
          const parentPara = Number(params?.parentPara ?? 0);
          const path: Array<{ controlIndex: number; cellIndex: number; cellParaIndex: number }> = Array.isArray(params?.path) ? params.path : [];
          if (path.length < 2) { reply(undefined, 'path 는 중첩 칸 경로(2단 이상)여야 합니다'); break; }
          const parent = path.slice(0, -1);
          const inner = Number(path[path.length - 1].controlIndex);
          const r = JSON.parse(String((wasm as any).doc.deleteCellTableControlByPath(s, parentPara, JSON.stringify(parent), inner)));
          if (r?.ok) eventBus.emit('document-changed');
          reply({ ok: r?.ok === true });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC host integration] 중첩 표(요약표·산출물의 안쪽 표) 셀에 평문 삽입.
      // path는 [{controlIndex, cellIndex, cellParaIndex}, ...] 형식의 평면 경로(getFormSkeleton의 nested[].path 그대로).
      // cursor를 통하지 않고 엔진 직호출 — 깊은 중첩에 cursor DocumentPosition 한 단계 한계가 있기 때문.
      // 서식 정규화(색·굵기)는 path 기반 API가 없어 생략(셀 기본 서식 상속).
      case 'insertTextInCellAtByPath': {
        await initPromise;
        try {
          const sec = Number(params?.sec ?? 0);
          const parentPara = Number(params?.parentPara ?? 0);
          const path = params?.path;
          const text = String(params?.text ?? '');
          const replace = Boolean(params?.replace);
          const replaceAll = Boolean(params?.replaceAll);
          if (!Array.isArray(path) || path.length === 0) { reply(undefined, '경로가 비어있습니다'); break; }
          let pathJson = JSON.stringify(path);
          // [genDOC patch 0043 / BAC-865 ②] replaceAll: 셀 전체를 비운다. path 기반에는 범위 삭제
          // API 가 없어(deleteRangeInCellByPath 부재) 뒤 문단부터 앞으로 병합해 한 문단으로 접은 뒤
          // (merge = 그 문단 제거 + 앞 문단에 이어붙임) 남은 한 문단을 지운다. 빈 문단을 남기지
          // 않아야 셀 높이가 늘어나 레이아웃이 밀리는 일이 없다. 실패는 바깥 catch 로 정직하게 보고.
          if (replaceAll) {
            const cpc = wasm.getCellParagraphCountByPath(sec, parentPara, pathJson);
            for (let cp = cpc - 1; cp >= 1; cp--) {
              const mergePath = path.map((e: any, i: number) => (
                i === path.length - 1 ? { ...e, cellParaIndex: cp } : e
              ));
              wasm.mergeParagraphInCellByPath(sec, parentPara, JSON.stringify(mergePath));
            }
            // 병합 후엔 0번 문단만 남는다 — 이후 삭제·삽입·서식은 그 문단을 겨냥해야 한다.
            path[path.length - 1] = { ...path[path.length - 1], cellParaIndex: 0 };
            pathJson = JSON.stringify(path);
            const len = wasm.getCellParagraphLengthByPath(sec, parentPara, pathJson);
            if (len > 0) wasm.deleteTextInCellByPath(sec, parentPara, pathJson, 0, len);
          }
          // 마지막 path 엔트리의 cellParaIndex의 문단 길이를 가져와 삭제 범위로 사용.
          else if (replace) {
            try {
              const len = wasm.getCellParagraphLengthByPath(sec, parentPara, pathJson);
              if (len > 0) wasm.deleteTextInCellByPath(sec, parentPara, pathJson, 0, len);
            } catch { /* 삭제 실패해도 삽입은 진행 */ }
          }
          wasm.insertTextInCellByPath(sec, parentPara, pathJson, 0, text);
          // [genDOC Task #485/BAC-440] 일반 셀 삽입(insertTextInCellAtPosition)과 동일하게
          // 검정·비굵게 정규화 — placeholder 빨강 상속 방지.
          // [genDOC patch 0031] 호스트가 fontSize 를 지정하면 크기도 통일(byPath 는 셀 폭 reflow 기존 지원).
          try {
            const len = wasm.getCellParagraphLengthByPath(sec, parentPara, pathJson);
            if (len > 0) {
              // [genDOC patch 0048] BAC-1618 — 안내문(파랑+기울임)을 지우고 채우면 기울임이 남는다. 일반 셀은
              // 호스트(rhwp-cell-insert.ts)가 formatRangeInCell 로 푸는데 by-path 서식 RPC 는 없어 여기서 함께 푼다.
              const props: Record<string, unknown> = { textColor: '#000000', bold: false, italic: false };
              if (typeof params?.fontSize === 'number' && params.fontSize > 0) props.fontSize = params.fontSize;
              wasm.applyCharFormatInCellByPath(
                sec, parentPara, pathJson, 0, len,
                JSON.stringify(props),
              );
            }
          } catch { /* 서식 정규화 실패는 삽입 결과에 영향 없음 */ }
          eventBus.emit('document-changed');
          reply({ ok: true });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      }
      // [genDOC host integration] 부모가 프로그래매틱하게 save 트리거 (BAC-323 단계 6b).
      // 기존 save는 사용자 Ctrl+S로만 발동. autoDraft 완료 후 자동 저장이 필요해 RPC로 노출.
      // dispatcher의 file:save 커맨드는 host 모드에서 자동으로 `saveCurrentDocumentToGenDocHost`
      // 를 호출 → `gendoc:rhwp:save` 발신 → 부모 PUT → ack가 같은 흐름을 완료시킨다.
      case 'triggerSave':
        await initPromise;
        try {
          dispatcher.dispatch('file:save');
          reply({ ok: true });
        } catch (e: any) {
          reply(undefined, e?.message || String(e));
        }
        break;
      // [genDOC patch 0032 / FE-1893] 작성 요령 상자 일괄 지우기 — 플래그(?guideBoxBulk=1)가 꺼져 있으면 {ok:false,reason:'disabled'}.
      // 확인 대화상자는 명령이 띄운다(params.skipConfirm 으로 생략 가능 — 호스트가 자체 확인창을 쓸 때).
      // [genDOC patch 0034 / FE-1895] 양식 줄 목록 읽기(글·글자색·위치). 읽기 전용이라 플래그와 무관.
      case 'getFormLines': {
        await initPromise;
        try { reply({ lines: buildInventory(wasm as never) }); } catch (e: any) { reply(undefined, e?.message || String(e)); }
        break;
      }
      // [patch 0035] 안내 상자(칸 안 표) 목록 읽기 — 읽기 전용.
      case 'getGuideBoxes': {
        await initPromise;
        try { reply({ boxes: findGuideBoxes(wasm as never) }); } catch (e: any) { reply(undefined, e?.message || String(e)); }
        break;
      }
      // 지울 줄 목록을 받아 한 번의 snapshot 으로 지운다. 플래그(?formCleanup=1)가 꺼져 있으면 {ok:false,reason:'disabled'}.
      case 'deleteFormLines': {
        await initPromise;
        const res = await new Promise<{ ok: boolean; count?: number; reason?: string }>((resolve) => {
          const r = dispatcher.dispatchWithResult('gendoc:form-lines-delete', {
            lines: params?.lines,
            boxes: params?.boxes,
            onDone: (n: number) => resolve({ ok: true, count: n }),
          });
          if (!r.ok) resolve({ ok: false, reason: r.reason });
        });
        reply(res);
        break;
      }
      case 'deleteGuideBoxes': {
        await initPromise;
        const res = await new Promise<{ ok: boolean; count?: number; reason?: string }>((resolve) => {
          const r = dispatcher.dispatchWithResult('gendoc:guide-boxes-delete', {
            skipConfirm: params?.skipConfirm === true,
            onDone: (n: number) => resolve({ ok: true, count: n }),
          });
          if (!r.ok) resolve({ ok: false, reason: r.reason });
        });
        reply(res);
        break;
      }
      // [genDOC patch 0033 / FE-1893] 호스트 목차 이동 뒤 키보드 포커스를 편집기(숨은 textarea)로 옮긴다.
      // 안 옮기면 포커스가 목차 버튼에 남아 바로 입력한 글이 문서에 안 들어간다.
      case 'focusEditor': {
        await initPromise;
        try { window.focus(); inputHandler?.focus(); reply({ ok: Boolean(inputHandler) }); } catch (e: any) { reply(undefined, e?.message || String(e)); }
        break;
      }
      case 'reflowDocument': {
        // BAC-371(genDOC) — 호스트(autoDraft)가 대량 삽입 후 호출. 문서 전체를 강제 재배치(모든
        // 문단 lineseg 재계산 + vpos 0부터 재정렬 + recompose + paginate)해서 페이지 과다분할을 한 번에
        // 보정한다. reflowLinesegs()(휴리스틱 게이트라 이미 lineseg 있는 삽입 문단을 스킵 → 26페이지
        // 잔존)로는 부족해 forceFullRelayout() 으로 교체(patch 0012 엔진 API). 없으면 사용자가
        // 백스페이스+엔터로 수동 정렬해야 함.
        await initPromise;
        const reflowed = wasm.forceFullRelayout();
        canvasView?.loadDocument();
        reply({ reflowed });
        break;
      }
      // [genDOC host integration] 호스트가 base64 인코딩 PNG/JPG/etc 를 커서 위치에 삽입.
      // 한컴 클립보드 paste 경로(pasteImageFile)와 동일한 Undo 스냅샷 + 열 폭 축소 로직.
      case 'insertPicture': {
        await initPromise;
        if (!inputHandler) { reply(undefined, '편집기가 준비되지 않았습니다.'); break; }
        const p = params || {};
        const b64 = String((p as any).base64 ?? '');
        if (!b64) { reply(undefined, 'base64 가 비어있습니다.'); break; }
        let bytes: Uint8Array;
        try {
          const binStr = atob(b64);
          bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        } catch (err: any) {
          reply(undefined, 'base64 디코드 실패: ' + (err?.message || String(err)));
          break;
        }
        const ext = String((p as any).ext ?? 'png');
        const naturalWidth = Number((p as any).naturalWidth) || 560;
        const naturalHeight = Number((p as any).naturalHeight) || 280;
        const description = String((p as any).description ?? '');
        const result = inputHandler.insertPictureProgrammatically(bytes, ext, naturalWidth, naturalHeight, description);
        reply({ ok: !!(result && result.ok), paraIdx: result?.paraIdx, controlIdx: result?.controlIdx });
        break;
      }

      default:
        reply(undefined, `Unknown method: ${method}`);
    }
    })().then(() => reply(undefined), (err: any) => reply(undefined, err?.message || String(err)));
  });
}

const initPromise = initialize();
// 첫 실행이면 스킨 선택을 안내한다 (초기화 성공 후, 임베드 모드 제외).
// initialize() 는 실패해도 내부에서 삼키고 resolve 하므로, 렌더러가 실제로
// 준비된 경우에만 띄운다 — 실패 화면 위에 안내가 겹치고 1회성 플래그가
// 소모되는 것을 막는다.
void initPromise.then(() => {
  if (!rendererInitialized) return;
  maybeShowSkinOnboarding();
});

installEmbedRuntime({
  hostWindow: window,
  parentWindow: window.parent,
  subscribeDocumentChanged: (listener) => eventBus.on('document-agent-changed', listener),
  handlers: {
    async ready() {
      await initPromise;
      return true;
    },
    async loadFile(data, fileName, skipUnsavedGuard, suppressDialogs) {
      await initPromise;
      if (!await canReplaceCurrentDocument(skipUnsavedGuard)) {
        throw new Error('문서 열기가 취소되었습니다.');
      }
      // [genDOC] host 모드 문서는 호스트(계정 DB)가 관리한다 — 브라우저 「최근 문서」에 남기지 않는다(운영 0.7.12 동작).
      await loadBytes(data, fileName, null, undefined, { suppressDialogs, skipRecent: isGenDocHostMode() });
      return { pageCount: wasm.pageCount };
    },
    async pageCount() {
      await initPromise;
      return wasm.pageCount;
    },
    async getRendererDiagnostics(pageIndex) {
      await initPromise;
      const selection = canvasView?.getRendererSessionDiagnostics() ?? null;
      return {
        schemaVersion: 1 as const,
        request: rendererRuntimeRequest,
        initialized: rendererInitialized,
        initializationError: rendererInitializationError,
        effectiveBackend: selection?.effectiveBackend ?? null,
        backendFallbackReason: selection?.fallbackReason ?? renderBackendFallbackReason,
        selection,
        page: {
          index: pageIndex,
          canvaskit: canvasView?.getCanvasKitRenderDiagnostics(pageIndex) ?? null,
        },
      };
    },
    async getFontDecisionTrace(pageIndex, maxCharacters) {
      await initPromise;
      return enrichFontDecisionTrace(
        wasm.getFontDecisionTrace(pageIndex, maxCharacters),
        {
          canvasKitEvidence: record =>
            canvasView?.getCanvasKitFontDecisionEvidence(pageIndex, record) ?? null,
        },
      );
    },
    async getPageSvg(page) {
      await initPromise;
      return wasm.renderPageSvg(page);
    },
    async exportHwp() {
      await initPromise;
      // [genDOC BAC-1856] 셀을 채워 늘어난 표 높이를 저장본에 되쓴다(다시 열 때 저장 조판을 믿는다).
      if (isGenDocHostMode()) wasm.syncGrownTableFrames();
      return wasm.exportHwp();
    },
    async exportHwpx() {
      await initPromise;
      if (isGenDocHostMode()) wasm.syncGrownTableFrames();
      return wasm.exportHwpx();
    },
    async exportHml() {
      await initPromise;
      return wasm.exportHml();
    },
    async getHmlSaveState() {
      await initPromise;
      return wasm.getHmlSaveState();
    },
    async exportHwpVerify() {
      await initPromise;
      return JSON.parse(wasm.exportHwpVerify());
    },
    async notifySaved(fileName) {
      await initPromise;
      return completeHostSave(fileName);
    },
    async getDocumentState() {
      await initPromise;
      if (!documentAgent) throw new Error('Document agent is not initialized');
      return documentAgent.getDocumentState();
    },
    async getSelectionContext() {
      await initPromise;
      if (!documentAgent) throw new Error('Document agent is not initialized');
      return documentAgent.getSelectionContext();
    },
    async applyTextCommand(command) {
      await initPromise;
      if (!documentAgent) throw new Error('Document agent is not initialized');
      return documentAgent.applyTextCommand(command);
    },
    async revertTextCommand(command) {
      await initPromise;
      if (!documentAgent) throw new Error('Document agent is not initialized');
      return documentAgent.revertTextCommand(command);
    },
    async focusTarget(target) {
      await initPromise;
      if (!documentAgent) throw new Error('Document agent is not initialized');
      return documentAgent.focusTarget(target);
    },

    // ── 브리지 확장 (P4) — 자동화·플러그인·창 제어 ─────────
    // 부모가 보내는 것은 데이터뿐이다. 함수를 받는 표면(확장 커맨드 등록)은 iframe 안의
    // 플러그인만 쓸 수 있고, 그래서 RPC 에 없다.
    async automationList() { await initPromise; return automation.listCommands(); },
    async automationMenuModel() { await initPromise; return automation.getMenuModel(); },
    async automationIsEnabled(id) { await initPromise; return automation.isEnabled(id); },
    async automationExecute(id, params, options) {
      await initPromise;
      return automation.execute(id, params, options);
    },
    async automationContext() { await initPromise; return automation.getContext(); },
    async pluginList() { await initPromise; return plugins.list(); },
    async pluginLoad(id) { await initPromise; return plugins.load(id); },
    async pluginUnload(id) { await initPromise; await plugins.unload(id); return { ok: true }; },
    async pluginInvoke(id, method, args) { await initPromise; return plugins.invoke(id, method, args); },
    async chromeGet() { return getChromeVisibility(); },
    async chromeSet(next) { return setChromeVisibility(next as Partial<ChromeVisibility>); },
    gendoc: genDocRpc,
  },
});
