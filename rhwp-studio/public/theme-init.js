// 다크테마·도구 상자 FOUC(Flash of Unstyled Content) 방지 — 페이지 렌더 전에 즉시 적용한다.
//
// 브라우저 확장 CSP(`script-src 'self' 'wasm-unsafe-eval'`)는 인라인 스크립트를 금지하므로,
// 이 로직은 인라인이 아니라 외부 파일로 두고 index.html <head> 최상단에서
// `<script src="/theme-init.js">`(동기)로 로드한다 (#1444). module/defer 를 쓰면 번들 이후
// 실행되어 FOUC 방지 효과를 잃으므로 동기 로드를 유지한다.
(() => {
  const root = document.documentElement;
  // genDOC: 다크 모드 없음 — 항상 light. 저장된 dark/system 도 light 로 덮어 번들 런타임(user-settings)이
  // 같은 값을 읽게 한다. 메뉴에서 다시 고르더라도 다음 로드 때 light 로 돌아온다.
  const mode = 'light';
  let skin = 'default';
  try {
    const settings = JSON.parse(localStorage.getItem('rhwp-settings') || '{}');
    if (settings && typeof settings === 'object') {
      settings.theme = Object.assign({}, settings.theme, { mode });
      localStorage.setItem('rhwp-settings', JSON.stringify(settings));
      var storedSkin = settings.theme.skin;
      // 스킨 목록은 core/user-settings.ts 의 THEME_SKINS 와 함께 갱신한다.
      if (storedSkin === 'flat' || storedSkin === 'oldschool') skin = storedSkin;
    }
  } catch {
    /* 저장소 접근 불가(시크릿 모드 등): 기본 light 로 진행 */
  }
  if (skin !== 'default') root.dataset.themeSkin = skin;
  const effective = 'light';
  const scheme = `only ${effective}`;
  root.dataset.themeMode = mode;
  root.dataset.themeEffective = effective;
  root.style.colorScheme = scheme;
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) colorSchemeMeta.setAttribute('content', scheme);
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) themeColorMeta.setAttribute('content', effective === 'dark' ? '#2b3037' : '#f5f5f5');

  // 도구 상자(기본/서식) 숨김도 같은 시점에 찍는다 — 숨기기로 저장해 두면 첫 페인트부터
  // 숨긴 상태로 그려져 도구 모음이 잠깐 보였다 사라지지 않는다.
  // 속성·기본값은 src/view/toolbox-visibility.ts, 규칙은 src/style.css 와 함께 갱신한다.
  let toolbarBasic = true;
  let toolbarFormat = true;
  try {
    const settings = JSON.parse(localStorage.getItem('rhwp-settings') || '{}');
    const view = (settings && settings.view) || {};
    if (view.toolbarBasic === false) toolbarBasic = false;
    if (view.toolbarFormat === false) toolbarFormat = false;
  } catch {
    toolbarBasic = true;
    toolbarFormat = true;
  }
  root.dataset.toolboxBasic = toolbarBasic ? 'shown' : 'hidden';
  root.dataset.toolboxFormat = toolbarFormat ? 'shown' : 'hidden';
})();
