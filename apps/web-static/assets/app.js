(() => {
  'use strict';

  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');
  const toastEl = document.getElementById('toast');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ---------------------------------------------------------------------------
  // Applied template data (mock content for visual/product-flow review)
  // ---------------------------------------------------------------------------
  const NAV = [
    { id: 'drive', label: '주행', href: '#/drive' },
    { id: 'logs', label: '로그', href: '#/logs' },
    { id: 'settings', label: '설정', href: '#/settings' },
    { id: 'system', label: '시스템', href: '#/system' },
  ];

  const vehicles = ['Hyundai Sonata 2020-23', 'Kia EV6 2022-23', 'Toyota Camry 2018-20'];

  const trips = [
    {
      id: 't1', type: 'dashcam', date: '오늘 08:12 – 08:15', title: '서울 → 수원', meta: '3개 구간 · 2.8 km · 자동 녹화',
      segments: [
        { id: 's1', time: '08:12:04', dur: '1분', size: '42 MB' },
        { id: 's2', time: '08:13:04', dur: '1분', size: '44 MB' },
        { id: 's3', time: '08:14:04', dur: '1분', size: '43 MB' },
      ],
    },
    {
      id: 't2', type: 'dashcam', date: '어제 19:40 – 19:41', title: '수원 → 서울', meta: '2개 구간 · 1.9 km · 수동 녹화',
      segments: [
        { id: 's4', time: '19:40:12', dur: '35초', size: '24 MB' },
        { id: 's5', time: '19:40:47', dur: '28초', size: '19 MB' },
      ],
    },
    { id: 't3', type: 'screen', date: '오늘 07:55', title: '설정 화면 녹화', meta: '화면녹화 · 0:42 · 18 MB', segments: [] },
    { id: 't4', type: 'screen', date: '어제 21:10', title: '주행 화면 녹화', meta: '화면녹화 · 1:15 · 31 MB', segments: [] },
  ];

  const settingsCats = [
    {
      id: 'atc', name: 'ATC', desc: '자동 회전·속도 제어',
      groups: [
        {
          name: 'ATC · 자동회전',
          items: [
            { id: 'atc_mode', title: '자동 회전 제어', desc: '회전할 때 차선 변경과 속도 제어를 함께 할지 정합니다.', type: 'segment', options: ['사용 안 함', '차선변경', '차선변경 + 속도'], value: '차선변경' },
            { id: 'atc_speed', title: '회전 속도', desc: '회전 구간에서 목표로 할 속도입니다.', type: 'stepper', value: 20, unit: ' km/h', min: 10, max: 40, step: 5 },
          ],
        },
      ],
    },
    {
      id: 'driving', name: '주행 제어', desc: '차선 유지·크루즈·속도',
      groups: [
        {
          name: '차선 유지',
          items: [
            { id: 'lane_assist', title: '차선 유지 보조', desc: '차선 중앙을 유지하도록 조향을 보조합니다.', type: 'switch', value: true },
            { id: 'lane_torque', title: '조향 보조 강도', desc: '차선을 벗어날 때 조향을 보정하는 세기입니다.', type: 'segment', options: ['약', '표준', '강'], value: '표준' },
          ],
        },
        {
          name: '크루즈',
          items: [
            { id: 'cruise_speed', title: '크루즈 최대 속도', desc: '순항 제어에서 허용할 최고 속도입니다.', type: 'stepper', value: 110, unit: ' km/h', min: 60, max: 140, step: 5 },
            { id: 'cruise_gap', title: '차간 거리', desc: '앞차와 유지할 시간 간격입니다.', type: 'segment', options: ['짧게', '표준', '길게'], value: '표준' },
          ],
        },
      ],
    },
    {
      id: 'vehicle', name: '차량·하드웨어', desc: '차량 프로필·하네스·HDA',
      groups: [
        {
          name: '차량',
          items: [
            { id: 'vehicle_profile', title: '차량 프로필', desc: '현재 선택한 차량입니다. 앱 바의 차량 버튼에서 바꿀 수 있습니다.', type: 'link', value: 'Hyundai Sonata 2020-23' },
            { id: 'hda_mode', title: 'HDA 설정', desc: '차량의 HDA(고속도로 주행 보조) 방식입니다.', type: 'segment', options: ['HDA1', 'HDA2'], value: 'HDA2' },
          ],
        },
      ],
    },
    {
      id: 'display', name: '화면·디스플레이', desc: '화면 구성·테마·사운드·언어',
      groups: [
        {
          name: '화면',
          items: [
            { id: 'theme', title: '테마', desc: '시스템 설정을 따르거나 라이트/다크로 고정합니다.', type: 'segment', options: ['시스템', '라이트', '다크'], value: '시스템' },
            { id: 'start_page', title: '시작 화면', desc: '인트로 완료 후 처음 열 화면입니다.', type: 'segment', options: ['주행', '로그'], value: '주행' },
          ],
        },
        {
          name: '소리·표시',
          items: [
            { id: 'sound', title: '웹 사운드', desc: '버튼·알림 효과음을 재생합니다.', type: 'switch', value: true },
            { id: 'lang', title: '웹 UI 언어', desc: '웹 화면에 표시할 언어입니다.', type: 'segment', options: ['한국어', 'English', '简体中文'], value: '한국어' },
          ],
        },
      ],
    },
    {
      id: 'device', name: '기기·웹', desc: '기기 정보·네트워크·기기 언어',
      groups: [
        {
          name: '기기',
          items: [
            { id: 'device_lang', title: '기기 언어', desc: '차량·기기 펌웨어에 적용할 언어입니다.', type: 'segment', options: ['한국어', 'English'], value: '한국어' },
            { id: 'wifi', title: 'Wi-Fi·테더링', desc: '기기가 연결할 네트워크입니다.', type: 'link', value: 'Carrot-5G (연결됨)' },
          ],
        },
      ],
    },
    {
      id: 'advanced', name: '고급 설정', desc: '시스템 파라미터·개발자·성능',
      groups: [
        {
          name: '시스템',
          items: [
            { id: 'dev_mode', title: '개발자 모드', desc: '진단·디버그 항목을 표시합니다.', type: 'switch', value: false },
            { id: 'log_level', title: '로그 수준', desc: '진단 로그의 상세 수준입니다.', type: 'segment', options: ['간단', '표준', '상세'], value: '표준' },
          ],
        },
      ],
    },
  ];

  const favorites = ['cruise_gap', 'theme', 'atc_mode'];

  const systemTasks = [
    { id: 'update', name: '업데이트', status: 'v0.9.2 · 최신', desc: '릴리스 확인과 Git 브랜치 관리' },
    { id: 'models', name: '모델·eGPU', status: 'eGPU 연결됨', desc: '모델 라이브러리와 재컴파일' },
    { id: 'backup', name: '백업·복원', status: '어제 21:10', desc: '설정 파일·QR 백업과 복원' },
    { id: 'diagnostics', name: '진단·연결', status: '정상', desc: 'Bluetooth·SSH·토큰·기기 정보' },
    { id: 'terminal', name: '터미널·지원', status: '', desc: '터미널, 원격 지원, 복구 주소' },
    { id: 'danger', name: '초기화·위험 작업', status: '5개', desc: '재부팅·삭제·제거는 확인 후 실행' },
  ];

  // ---------------------------------------------------------------------------
  // State + derived indexes
  // ---------------------------------------------------------------------------
  const state = {
    vision: false,
    layout: 'single',
    panels: { navi: false, insights: false, hud: true },
    sound: true,
    recording: false,
    display: '정상',
    vehicle: vehicles[0],
    logsFilter: 'all',
    selecting: false,
    selectedSegments: new Set(),
    currentTrip: null,
    replayTab: 'Events',
    values: {},
    overlay: null,
    overlayOpts: null,
    lastHash: '',
  };

  const itemIndex = new Map();
  settingsCats.forEach((cat) => {
    cat.groups.forEach((group) => {
      group.items.forEach((it) => {
        itemIndex.set(it.id, { it, cat, group: group.name });
        if (it.type !== 'link') state.values[it.id] = it.value;
      });
    });
  });

  const THEME_KEY = 'cw-web-theme';
  const PREFS_KEY = 'cw-web-prefs-v1';

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        vision: state.vision,
        vehicle: state.vehicle,
        layout: state.layout,
        panels: state.panels,
        sound: state.sound,
        display: state.display,
        values: state.values,
      }));
    } catch {}
  }

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (['시스템', '라이트', '다크'].includes(savedTheme)) state.values.theme = savedTheme;
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const prefs = JSON.parse(raw);
      if (prefs && typeof prefs === 'object') {
        if (typeof prefs.vision === 'boolean') state.vision = prefs.vision;
        if (vehicles.includes(prefs.vehicle)) state.vehicle = prefs.vehicle;
        if (['single', 'split-h', 'split-v'].includes(prefs.layout)) state.layout = prefs.layout;
        if (prefs.panels && typeof prefs.panels === 'object') {
          state.panels.navi = Boolean(prefs.panels.navi);
          state.panels.insights = Boolean(prefs.panels.insights);
          state.panels.hud = prefs.panels.hud !== false;
        }
        if (typeof prefs.sound === 'boolean') state.sound = prefs.sound;
        if (['정상', '밝게', '어둡게'].includes(prefs.display)) state.display = prefs.display;
        if (prefs.values && typeof prefs.values === 'object') {
          Object.keys(state.values).forEach((k) => {
            if (Object.prototype.hasOwnProperty.call(prefs.values, k) && typeof prefs.values[k] === typeof state.values[k]) state.values[k] = prefs.values[k];
          });
        }
      }
    }
  } catch {}

  function resolveTheme(choice) {
    if (choice === '라이트') return 'light';
    if (choice === '다크') return 'dark';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme(choice) {
    state.values.theme = choice;
    try { localStorage.setItem(THEME_KEY, choice); } catch {}
    savePrefs();
    const resolved = resolveTheme(choice);
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', getComputedStyle(document.body).backgroundColor);
    return resolved;
  }

  const searchIndex = [];
  NAV.forEach((n) => searchIndex.push({ label: n.label, sub: '목적지', href: n.href }));
  settingsCats.forEach((cat) => {
    searchIndex.push({ label: cat.name, sub: '설정 카테고리', href: `#/settings/${cat.id}` });
    cat.groups.forEach((group) => {
      group.items.forEach((it) => {
        searchIndex.push({ label: it.title, sub: `설정 · ${cat.name} › ${group.name}`, href: `#/settings/${cat.id}?focus=${it.id}` });
      });
    });
  });
  systemTasks.forEach((t) => searchIndex.push({ label: t.name, sub: '시스템', href: `#/system/${t.id}` }));
  trips.forEach((t) => searchIndex.push({ label: t.title, sub: `로그 · ${t.type === 'dashcam' ? '대시캠' : '화면녹화'}`, href: `#/logs/trips/${t.id}` }));
  searchIndex.push({ label: '6999 복구', sub: '복구 화면', href: '#/recovery' });

  let toastTimer = 0;

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
  }

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [p = '', qs = ''] = raw.split('?');
    return { segs: p.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs) };
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function valueText(it) {
    const v = state.values[it.id];
    if (it.id === 'vehicle_profile') return state.vehicle;
    if (it.type === 'link') return it.value;
    if (it.type === 'switch') return v ? '켜짐' : '꺼짐';
    if (it.type === 'stepper') return `${v}${it.unit || ''}`;
    return String(v);
  }

  function defaultValueText(it) {
    if (it.type === 'switch') return it.value ? '켜짐' : '꺼짐';
    if (it.type === 'stepper') return `${it.value}${it.unit || ''}`;
    return String(it.value);
  }

  function controlHtml(it) {
    const v = state.values[it.id];
    if (it.type === 'switch') {
      return `<button type="button" class="tpl-btn tpl-btn--sm" role="switch" aria-checked="${v ? 'true' : 'false'}" data-action="toggle-switch" data-item="${it.id}">${v ? '켜짐' : '꺼짐'}</button>`;
    }
    if (it.type === 'segment') {
      return `<div class="tpl-seg" role="group" aria-label="${esc(it.title)}">${it.options.map((o) => `<button type="button" aria-pressed="${v === o}" data-action="set-seg" data-item="${it.id}" data-value="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    }
    if (it.type === 'stepper') {
      return `<div class="tpl-stepper"><button type="button" class="tpl-btn tpl-btn--sm" data-action="step" data-item="${it.id}" data-dir="-1" aria-label="${esc(it.title)} 감소">−</button><span class="tpl-mono">${esc(valueText(it))}</span><button type="button" class="tpl-btn tpl-btn--sm" data-action="step" data-item="${it.id}" data-dir="1" aria-label="${esc(it.title)} 증가">+</button></div>`;
    }
    return `<span class="tpl-mono">${esc(valueText(it))}</span>`;
  }

  function setRowHtml(it) {
    const detailLabel = it.type === 'link' ? '열기' : '자세히';
    return `<div class="set-row" id="row-${it.id}">
      <div><div class="set-row__title">${esc(it.title)}</div><div class="row-desc">${esc(it.desc)}</div></div>
      <div class="set-row__side">${controlHtml(it)}<button type="button" class="tpl-btn tpl-btn--sm" data-action="open-item" data-item="${it.id}">${detailLabel}</button></div>
    </div>`;
  }

  function notFound(message, href) {
    return `<div class="tpl-empty"><p>${esc(message)}</p><a class="tpl-btn" href="${href}">돌아가기</a></div>`;
  }

  function themeToggleLabel() {
    return document.documentElement.dataset.theme === 'light' ? '다크 모드로 보기' : '라이트 모드로 보기';
  }

  function themeToggleIcon() {
    const isLight = document.documentElement.dataset.theme === 'light';
    return isLight
      ? '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 9.6A5.2 5.2 0 0 1 6.4 2.8 5.2 5.2 0 1 0 13.2 9.6Z"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"/></svg>';
  }

  function thumbHtml(trip, large = false) {
    const isDash = trip.type === 'dashcam';
    const video = isDash ? ' tpl-thumb--video' : '';
    const icon = isDash
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="6" width="12" height="12" rx="1.5"/><path d="m15.5 10.5 5-2.8v8.6l-5-2.8"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/></svg>';
    if (large) {
      const cls = `tpl-thumb tpl-thumb--lg${video}`;
      const label = isDash ? '주행 영상 미리보기' : '화면 녹화 미리보기';
      return `<div class="${cls}" role="img" aria-label="${label}">${icon}<span class="tpl-thumb__label" aria-hidden="true">${isDash ? '주행 영상' : '화면 녹화'}</span></div>`;
    }
    return `<span class="tpl-thumb${video}" aria-hidden="true">${icon}</span>`;
  }

  // ---------------------------------------------------------------------------
  // App shell
  // ---------------------------------------------------------------------------
  function shellHtml(active, content) {
    const rail = NAV.map((n) => `<a href="${n.href}" ${n.id === active ? 'aria-current="page"' : ''}>${esc(n.label)}</a>`).join('');
    const themeLabel = themeToggleLabel();
    return `
      <header class="appbar">
        <a class="brand" href="#/drive"><img class="brand__mark" src="../../packages/brand/assets/mark/carrot-emblem-square.svg" alt="Carrot Web" width="32" height="32" /></a>
        <button type="button" class="vehicle-chip" data-action="open-vehicle" aria-label="차량 선택: ${esc(state.vehicle)}" title="${esc(state.vehicle)}"><span class="vehicle-chip__full">${esc(state.vehicle)}</span><span class="vehicle-chip__short">차량</span></button>
        ${state.recording ? '<span class="rec" aria-label="화면녹화 중"><span class="rec__dot" aria-hidden="true"></span>REC</span>' : ''}
        <span class="appbar__spacer"></span>
        <button type="button" class="appbar__btn appbar__search" data-action="open-search">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>
          <span class="appbar__btn-text">검색</span><kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <button type="button" class="appbar__btn" data-action="open-notifications">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11V7a4 4 0 0 1 8 0v4l1.2 1.5H2.8L4 11Z"/><path d="M6.5 13.5a1.5 1.5 0 0 0 3 0"/></svg>
          <span class="appbar__btn-text">알림</span><span class="nav-badge">2</span>
        </button>
        <button type="button" class="appbar__btn appbar__theme" data-action="toggle-theme" aria-label="${themeLabel}" title="${themeLabel}">${themeToggleIcon()}</button>
      </header>
      <div class="shell">
        <nav class="rail" aria-label="주요 목적지">${rail}</nav>
        <main class="main" id="main" tabindex="-1">${content}</main>
      </div>
      <nav class="bottomnav" aria-label="주요 목적지 (모바일)">${rail}</nav>`;
  }

  function panelNames() {
    const names = [];
    if (state.panels.navi) names.push('Carrot Navi');
    if (state.panels.insights) names.push('Drive Insights');
    return names;
  }

  function stagePanelHtml(name) {
    if (name === 'Carrot Navi') return '<div class="stage__panel"><strong>Carrot Navi</strong><span>경로 안내 · 지도 준비됨</span></div>';
    if (name === 'Drive Insights') return '<div class="stage__panel"><strong>Drive Insights</strong><span>주행 요약 · 이벤트 0</span></div>';
    return `<div class="stage__panel"><strong>${esc(name)}</strong><span>보조 패널</span></div>`;
  }

  function stageHtml(source) {
    const isReplay = source === 'replay';
    const visionOn = state.vision && !isReplay;
    const stateLabel = isReplay ? '리플레이' : visionOn ? '비전 활성' : '비전 대기';
    const stateDetail = isReplay ? '저장된 주행' : state.recording ? 'REC 녹화 중' : '대기';
    const hud = state.panels.hud
      ? `<span class="stage__hud-group"><strong>08:12</strong><span class="stage__dim">서울 · 오프로드</span></span>
         <span class="stage__hud-group"><span class="stage__pill" data-on="${visionOn}"><span class="stage__pill-dot" aria-hidden="true"></span>${stateLabel}</span><span class="stage__dim">${stateDetail}</span></span>
         <span class="stage__hud-group"><strong>0</strong><span class="stage__dim">km/h · 0 °C</span></span>`
      : `<span class="stage__dim">HUD 숨김</span><span class="stage__hud-group"><strong>0</strong><span class="stage__dim">km/h</span></span>`;

    const lanes = visionOn
      ? `<svg class="stage__lanes" viewBox="0 0 640 300" preserveAspectRatio="none" aria-hidden="true">
          <path d="M300 300 C310 205 320 105 322 0" fill="none" stroke="var(--cw-hud-lane)" stroke-width="2.5" vector-effect="non-scaling-stroke" />
          <path d="M340 300 C330 205 320 105 318 0" fill="none" stroke="var(--cw-hud-lane)" stroke-width="2.5" vector-effect="non-scaling-stroke" />
          <path d="M150 300 C205 210 260 105 294 0" fill="none" stroke="var(--cw-hud-path)" stroke-width="2" stroke-dasharray="7 7" vector-effect="non-scaling-stroke" opacity="0.9" />
          <path d="M490 300 C435 210 380 105 346 0" fill="none" stroke="var(--cw-hud-border)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0.8" />
        </svg>`
      : '';

    const canvas = `<div class="stage__canvas${visionOn ? ' stage__canvas--active' : ''}">
      ${lanes}
      <div class="stage__overlay">
        <span class="stage__eyebrow">${stateLabel}</span>
        <p class="stage__title">${isReplay ? '저장된 주행을 재생합니다' : visionOn ? '차선과 경로를 표시하는 중' : '차선과 경로를 준비합니다'}</p>
        <p class="stage__desc">${isReplay ? '재생 버튼으로 구간을 따라가며 이벤트와 그래프를 확인합니다.' : visionOn ? '차선 유지 92% · 경로 안내 준비됨' : '비전을 시작하면 이 영역에 주행 오버레이가 표시됩니다.'}</p>
        ${isReplay
          ? '<button type="button" class="tpl-btn tpl-btn--primary tpl-btn--lg" data-action="toast" data-msg="재생/일시정지 (시뮬레이션)">재생</button>'
          : `<button type="button" class="tpl-btn tpl-btn--primary tpl-btn--lg" data-action="toggle-vision">${visionOn ? '비전 중지' : '비전 시작'}</button>`}
      </div>
    </div>`;

    const extras = panelNames();
    const panelsHtml = extras.length
      ? extras.map(stagePanelHtml).join('')
      : '<div class="stage__panel stage__panel--empty"><strong>보조 패널 없음</strong><span>화면 구성에서 Carrot Navi 또는 Drive Insights를 켜세요.</span></div>';
    let body;
    if (state.layout === 'split-h') {
      body = `<div class="stage__body stage__body--split-h">${canvas}<div class="stage__panels">${panelsHtml}</div></div>`;
    } else if (state.layout === 'split-v') {
      body = `<div class="stage__body stage__body--split-v">${canvas}<div class="stage__panels">${panelsHtml}</div></div>`;
    } else {
      body = `<div class="stage__body">${canvas}${extras.length ? `<div class="stage__extras">${panelsHtml}</div>` : ''}</div>`;
    }
    const controls = isReplay
      ? '<button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="이전 구간 (시뮬레이션)">이전</button><button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="다음 구간 (시뮬레이션)">다음</button><button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="재생 속도 (시뮬레이션)">1×</button>'
      : `<button type="button" class="tpl-btn tpl-btn--sm" data-action="open-layout">화면 구성</button>
         <button type="button" class="tpl-btn tpl-btn--sm" data-action="toggle-sound" aria-pressed="${state.sound}">소리</button>
         <button type="button" class="tpl-btn tpl-btn--sm" data-action="toggle-record" aria-pressed="${state.recording}">녹화</button>
         <button type="button" class="tpl-btn tpl-btn--sm" data-action="cycle-display">표시: ${esc(state.display)}</button>`;
    return `<section class="stage" aria-label="${isReplay ? '리플레이 무대' : '주행 무대'}">
      <div class="stage__hud">${hud}</div>
      ${body}
      <div class="stage__controls">${controls}</div>
    </section>`;
  }

  function driveHtml() {
    return `<div class="tpl-page-head">
        <div><h1 class="tpl-h1">주행</h1><p class="tpl-lead">${state.vision ? '비전이 차선과 경로를 표시하고 있습니다.' : '비전을 시작하면 차선·경로 안내가 여기에 표시됩니다.'}</p></div>
        <span class="tpl-pill" data-tone="${state.vision ? 'on' : 'off'}"><span class="tpl-pill__dot" aria-hidden="true"></span>${state.vision ? '비전 활성' : '비전 대기'}</span>
      </div>
      ${stageHtml('live')}
      <div class="info-strip" aria-label="주행 상태 요약">
        <div class="info-tile"><span>연결</span><strong>정상</strong><small>eGPU · Jetson Orin</small></div>
        <div class="info-tile"><span>비전</span><strong>${state.vision ? '활성' : '대기'}</strong><small>${state.vision ? '차선 유지 92%' : '시작 전'}</small></div>
        <div class="info-tile"><span>녹화</span><strong>${state.recording ? '진행 중' : '꺼짐'}</strong><small>${state.recording ? '화면녹화 저장 중' : '시작 전'}</small></div>
        <div class="info-tile"><span>표시</span><strong>${esc(state.display)}</strong><small>${state.sound ? '소리 켜짐' : '소리 꺼짐'}</small></div>
      </div>`;
  }

  function replayHtml(tripId) {
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return notFound('리플레이 대상을 찾을 수 없습니다.', '#/logs');
    const tabs = ['Events', 'Graphs', 'Forward', 'Analysis'];
    let panel = '';
    if (state.replayTab === 'Events') {
      panel = `<div class="tpl-list">
        <div class="tpl-listrow"><span class="tpl-grow"><strong>급제동</strong><span class="tpl-meta">08:13:22 · −0.38 g</span></span><span class="tpl-listrow__side">구간 2</span></div>
        <div class="tpl-listrow"><span class="tpl-grow"><strong>차선 변경</strong><span class="tpl-meta">08:14:05 · 왼쪽</span></span><span class="tpl-listrow__side">구간 3</span></div>
      </div>`;
    } else if (state.replayTab === 'Graphs') {
      panel = `<div class="chart-row">
        <div class="chart-box"><span class="chart-box__label">속도</span><svg viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,46 24,42 48,38 72,40 96,32 120,30 144,24 168,20 200,14" fill="none" stroke="var(--cw-accent-bg-default)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
        <div class="chart-box"><span class="chart-box__label">조향</span><svg viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,28 24,26 48,30 72,27 96,29 120,25 144,28 168,27 200,28" fill="none" stroke="var(--cw-status-success-fg)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      </div>`;
    } else if (state.replayTab === 'Forward') {
      panel = '<div class="tpl-box" style="min-height:170px;display:grid;place-items:center;color:var(--cw-fg-subtle)">전방 영상</div>';
    } else {
      panel = '<div class="tpl-box"><dl class="tpl-kv"><dt>차선 유지</dt><dd>92%</dd><dt>개입</dt><dd>0</dd><dt>평균</dt><dd>48 km/h</dd></dl></div>';
    }
    return `<a class="back-link" href="#/logs/trips/${trip.id}">← 로그</a>
      <h1 class="tpl-h1">리플레이</h1>
      <p class="page-meta">${esc(trip.title)} · ${esc(trip.date)}</p>
      ${stageHtml('replay')}
      <div class="replay-tabs-wrap">
        <div class="tpl-tabs" role="tablist" aria-label="리플레이 보기">
          ${tabs.map((t) => `<button type="button" role="tab" aria-selected="${state.replayTab === t}" data-action="set-replay-tab" data-tab="${t}">${t}</button>`).join('')}
        </div>
        <div class="replay-panel" role="tabpanel">${panel}</div>
      </div>`;
  }

  function logsHtml(filter) {
    state.logsFilter = ['all', 'dashcam', 'screen'].includes(filter) ? filter : 'all';
    const list = trips.filter((t) => state.logsFilter === 'all' || t.type === state.logsFilter);
    const typeLabel = { dashcam: '대시캠', screen: '화면녹화' };
    const rows = list.map((t) => `<a class="tpl-listrow" href="#/logs/trips/${t.id}">
      ${thumbHtml(t)}
      <span class="tpl-grow"><strong>${esc(t.title)}</strong><span class="tpl-meta">${esc(t.date)} · ${esc(t.meta)}</span></span>
      <span class="tpl-listrow__side">${typeLabel[t.type]}</span>
      <span class="row-chev" aria-hidden="true"></span>
    </a>`).join('');
    return `<div class="tpl-page-head">
        <div><h1 class="tpl-h1">로그</h1><p class="tpl-lead">주행 영상과 화면 녹화를 확인하고 재생·전송합니다.</p></div>
        <button type="button" class="tpl-btn${state.recording ? '' : ' tpl-btn--primary'}" data-action="toggle-record">${state.recording ? '녹화 중지' : '녹화 시작'}</button>
      </div>
      <div class="tpl-toolbar tpl-toolbar--sub">
        <div class="tpl-seg" role="group" aria-label="기록 종류">
          ${[['all', '전체'], ['dashcam', '대시캠'], ['screen', '화면녹화']].map(([k, l]) => `<button type="button" aria-pressed="${state.logsFilter === k}" data-action="set-log-filter" data-filter="${k}">${l}</button>`).join('')}
        </div>
        <span class="tpl-meta">${list.length}개 기록</span>
      </div>
      <div class="tpl-list">${rows || '<p class="tpl-empty">기록이 없습니다.</p>'}</div>`;
  }

  function tripHtml(tripId) {
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return notFound('기록을 찾을 수 없습니다.', '#/logs');
    const isDash = trip.type === 'dashcam';
    let body = '';
    if (isDash) {
      const selectedCount = trip.segments.filter((s) => state.selectedSegments.has(s.id)).length;
      body = `<div class="tpl-toolbar tpl-toolbar--sub" style="margin-top:var(--cw-space-6)">
          <h2 class="tpl-h2" style="margin:0">구간 ${trip.segments.length}</h2>
          <button type="button" class="tpl-btn tpl-btn--sm" data-action="toggle-select">${state.selecting ? '선택 취소' : '선택'}</button>
        </div>
        <div class="tpl-list">${trip.segments.map((s) => `<div class="seg-row">
          ${state.selecting ? `<input type="checkbox" aria-label="구간 ${esc(s.time)} 선택" data-action="toggle-seg" data-seg="${s.id}" ${state.selectedSegments.has(s.id) ? 'checked' : ''} />` : ''}
          <span class="tpl-grow"><strong>구간 ${s.time.slice(0, 5)}</strong><span class="tpl-meta"> · ${esc(s.time)} · ${esc(s.dur)} · ${esc(s.size)}</span></span>
          <button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="구간 재생 (시뮬레이션)">재생</button>
          <button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="구간 다운로드 (시뮬레이션)">다운로드</button>
        </div>`).join('')}</div>
        ${state.selecting ? `<div class="selection-bar"><span class="tpl-meta">${selectedCount}개 선택</span>
          <button type="button" class="tpl-btn tpl-btn--sm" data-action="open-send" data-trip="${trip.id}" ${selectedCount ? '' : 'disabled'}>전송</button>
          <button type="button" class="tpl-btn tpl-btn--sm" data-action="toast" data-msg="선택 구간 다운로드 (시뮬레이션)" ${selectedCount ? '' : 'disabled'}>다운로드</button>
        </div>` : ''}`;
    } else {
      const parts = trip.meta.split(' · ');
      body = `<h2 class="tpl-h2">파일 정보</h2>
        <div class="tpl-box"><dl class="tpl-kv"><dt>종류</dt><dd>화면녹화</dd><dt>길이</dt><dd>${esc(parts[1] || '0:42')}</dd><dt>크기</dt><dd>${esc(parts[2] || '18 MB')}</dd><dt>형식</dt><dd>WebM</dd></dl></div>`;
    }
    return `<a class="back-link" href="#/logs">← 로그</a>
      <div class="tpl-page-head">
        <div><h1 class="tpl-h1">${esc(trip.title)}</h1><p class="tpl-lead">${esc(trip.date)} · ${esc(trip.meta)}</p></div>
        <span class="tpl-pill">${isDash ? '대시캠' : '화면녹화'}</span>
      </div>
      <div class="tpl-box tpl-player">
        ${thumbHtml(trip, true)}
        <div class="tpl-btn-row">
          ${isDash ? `<a class="tpl-btn tpl-btn--primary" href="#/drive/replay/${trip.id}">리플레이</a>` : ''}
          <button type="button" class="tpl-btn" data-action="open-send" data-trip="${trip.id}">전송</button>
          <button type="button" class="tpl-btn" data-action="toast" data-msg="다운로드 시작 (시뮬레이션)">다운로드</button>
          <button type="button" class="tpl-btn tpl-btn--danger" data-action="confirm-delete" data-trip="${trip.id}">삭제</button>
        </div>
      </div>
      ${body}`;
  }

  function settingsHomeHtml() {
    const cats = settingsCats.map((cat) => {
      const count = cat.groups.reduce((n, group) => n + group.items.length, 0);
      return `<a class="tpl-listrow" href="#/settings/${cat.id}">
        <span class="tpl-grow"><strong>${esc(cat.name)}</strong><span class="row-desc">${esc(cat.desc)}</span></span>
        <span class="tpl-listrow__side">${count}개 항목</span>
        <span class="row-chev" aria-hidden="true"></span>
      </a>`;
    }).join('');
    return `<div class="tpl-page-head">
        <div><h1 class="tpl-h1">설정</h1><p class="tpl-lead">차량·주행·화면·기기를 설정합니다. 자주 쓰는 항목은 즐겨찾기에서 바로 엽니다.</p></div>
        <button type="button" class="tpl-btn tpl-btn--sm" data-action="open-favorites">즐겨찾기</button>
      </div>
      <div class="tpl-list">${cats}</div>`;
  }

  function settingsCategoryHtml(catId) {
    const cat = settingsCats.find((c) => c.id === catId);
    if (!cat) return notFound('설정 카테고리를 찾을 수 없습니다.', '#/settings');
    const nav = `<a class="cat-nav__home" href="#/settings">← 설정</a>` + settingsCats.map((c) => `<a href="#/settings/${c.id}" ${c.id === cat.id ? 'aria-current="page"' : ''}>${esc(c.name)}</a>`).join('');
    const groups = cat.groups.map((g) => `<section>
        <h2 class="tpl-h2">${esc(g.name)}</h2>
        <div class="tpl-list">${g.items.map((it) => setRowHtml(it)).join('')}</div>
      </section>`).join('');
    return `<div class="settings-split">
      <nav class="cat-nav" aria-label="설정 카테고리">${nav}</nav>
      <div class="cat-page">
        <a class="back-link narrow-only" href="#/settings">← 설정</a>
        <div class="tpl-page-head">
          <div><h1 class="tpl-h1">${esc(cat.name)}</h1><p class="tpl-lead">${esc(cat.desc)}</p></div>
        </div>
        ${groups}
      </div>
    </div>`;
  }

  function systemHomeHtml() {
    const rows = systemTasks.map((t) => `<a class="tpl-listrow" href="#/system/${t.id}">
      <span class="tpl-grow"><strong>${esc(t.name)}</strong>${t.desc ? `<span class="row-desc">${esc(t.desc)}</span>` : ''}</span>
      <span class="tpl-listrow__side">${esc(t.status)}</span>
      <span class="row-chev" aria-hidden="true"></span>
    </a>`).join('');
    return `<div class="tpl-page-head">
        <div><h1 class="tpl-h1">시스템</h1><p class="tpl-lead">업데이트, 백업, 진단과 위험 작업을 한곳에서 관리합니다.</p></div>
      </div>
      <div class="tpl-list">${rows}</div>`;
  }

  function systemTaskHtml(taskId) {
    const task = systemTasks.find((t) => t.id === taskId);
    if (!task) return notFound('시스템 작업을 찾을 수 없습니다.', '#/system');
    const back = '<a class="back-link" href="#/system">← 시스템</a>';
    const sim = (label, msg, cls = 'tpl-btn') => `<button type="button" class="${cls}" data-action="simulate" data-msg="${esc(msg)}">${esc(label)}</button>`;
    const ask = (label, title, body, msg, cls = 'tpl-btn') => `<button type="button" class="${cls}" data-action="confirm-danger" data-title="${esc(title)}" data-body="${esc(body)}" data-msg="${esc(msg)}">${esc(label)}</button>`;
    let inner = '';
    if (task.id === 'update') {
      inner = `${back}<h1 class="tpl-h1">업데이트</h1>
        <p class="page-meta">v0.9.2 · main · a1b2c3d</p>
        <div class="tpl-btn-row">${sim('업데이트 확인', '업데이트 확인 (시뮬레이션)', 'tpl-btn tpl-btn--primary')}${sim('업데이트 설치', '업데이트 설치 (시뮬레이션)')}</div>
        <details class="tpl-details"><summary>고급 Git</summary>
          <div class="tpl-btn-row">${sim('git pull', 'git pull (시뮬레이션)', 'tpl-btn tpl-btn--sm')}${sim('브랜치 변경', '브랜치 변경 (시뮬레이션)', 'tpl-btn tpl-btn--sm')}${ask('reset repo', '저장소 초기화', '로컬 변경을 버리고 원격 저장소 상태로 되돌립니다.', '저장소 초기화 (시뮬레이션)', 'tpl-btn tpl-btn--sm')}</div>
        </details>`;
    } else if (task.id === 'models') {
      inner = `${back}<h1 class="tpl-h1">모델·eGPU</h1>
        <p class="page-meta">eGPU 연결됨 · Jetson Orin · 모델 4</p>
        <div class="tpl-list">
          <div class="tpl-listrow"><span class="tpl-grow"><strong>HGNR v3</strong><span class="row-desc">eGPU · TensorRT</span></span><span class="tpl-listrow__side">사용 중</span></div>
          <div class="tpl-listrow"><span class="tpl-grow"><strong>ONNX 차선</strong><span class="row-desc">Jetson</span></span><span class="tpl-listrow__side">사용 중</span></div>
        </div>
        <div class="tpl-btn-row" style="margin-top:var(--cw-space-4)">${sim('모델 라이브러리', '모델 라이브러리 (시뮬레이션)')}${ask('재컴파일', '모델 재컴파일', '모델을 다시 컴파일합니다. 몇 분이 걸립니다.', '모델 재컴파일 (시뮬레이션)')}${ask('eGPU 재시작', 'eGPU 재시작', 'eGPU 프로세스를 재시작합니다.', 'eGPU 재시작 (시뮬레이션)')}</div>`;
    } else if (task.id === 'backup') {
      const rows = [
        ['파일로 백업', '설정 값을 JSON 파일로 내려받습니다.', '백업', '파일 백업 (시뮬레이션)'],
        ['파일에서 복원', '백업 파일을 선택해 적용합니다.', '복원', '파일 선택 (시뮬레이션)'],
        ['QR 백업·복원', '다른 기기와 QR 코드로 주고받습니다.', '열기', 'QR 백업/복원 (시뮬레이션)'],
        ['값 복사·보기', '현재 설정 값을 텍스트로 확인합니다.', '보기', '백업 값 보기 (시뮬레이션)'],
      ];
      inner = `${back}<h1 class="tpl-h1">백업·복원</h1>
        <p class="page-meta">마지막 백업 어제 21:10</p>
        <div class="tpl-list">${rows.map(([name, desc, btn, msg]) => `<div class="tpl-listrow"><span class="tpl-grow"><strong>${name}</strong><span class="row-desc">${desc}</span></span>${sim(btn, msg, 'tpl-btn tpl-btn--sm')}</div>`).join('')}</div>`;
    } else if (task.id === 'diagnostics') {
      const rows = [['Bluetooth', '리모컨·입력 기기', '정상'], ['ChatGPT 도우미', '설정 질문 도우미', '연결됨'], ['SSH 키', '원격 접속 공개 키', '1개'], ['Mapbox 토큰', '지도 타일 토큰', '설정됨'], ['시스템 콘솔', '진단 명령 콘솔', ''], ['tmux 캡처', '터미널 세션 캡처', ''], ['기기 정보', '모델·시리얼·인증', '']];
      inner = `${back}<h1 class="tpl-h1">진단·연결</h1>
        <div class="tpl-list">${rows.map(([name, desc, status]) => `<button type="button" class="tpl-listrow" data-action="simulate" data-msg="${esc(name)} (시뮬레이션)"><span class="tpl-grow"><strong>${name}</strong><span class="row-desc">${desc}</span></span>${status ? `<span class="tpl-listrow__side">${status}</span>` : ''}</button>`).join('')}</div>`;
    } else if (task.id === 'terminal') {
      inner = `${back}<h1 class="tpl-h1">터미널·지원</h1>
        <p class="page-meta">전체 화면 작업 영역</p>
        <div class="terminal-box" role="img" aria-label="터미널 예시 화면">carrot@device:~$ _</div>
        <div class="tpl-btn-row" style="margin-top:var(--cw-space-4)">${sim('원격 지원 시작', '원격 지원 세션 (시뮬레이션)')}${sim('6999 복구 주소 복사', '주소 복사 (시뮬레이션)')}<a class="tpl-btn" href="#/recovery">6999 복구 화면</a></div>`;
    } else if (task.id === 'danger') {
      const rows = [
        ['재부팅', '기기를 다시 시작합니다.'],
        ['전원 끄기', '기기 전원을 내립니다.'],
        ['Rebuild All', '빌드·모델·의존성을 다시 빌드합니다.'],
        ['모든 영상·로그 삭제', '저장된 영상과 로그를 모두 삭제합니다.'],
        ['Openpilot 제거', 'Openpilot과 설정을 제거합니다.'],
      ];
      inner = `${back}<h1 class="tpl-h1">초기화·위험 작업</h1>
        <div class="tpl-list">${rows.map(([name, desc]) => `<div class="tpl-listrow danger-action"><span class="tpl-grow"><strong>${name}</strong><span class="row-desc">${desc}</span></span>${ask('실행', name, `${desc} 되돌릴 수 없습니다.`, `${name} (시뮬레이션)`, 'tpl-btn tpl-btn--sm tpl-btn--danger')}</div>`).join('')}</div>`;
    }
    return inner;
  }

  function recoveryHtml() {
    return `<div class="recovery-brand">
        <img src="../../packages/brand/assets/mark/carrot-emblem-square.svg" alt="" width="28" height="28" />
        <span>Carrot Recovery</span>
        <span class="tpl-pill">6999</span>
      </div>
      <h1 class="tpl-h1 tpl-h1--lg">Carrot 복구</h1>
      <p class="recovery-lead">7000 서비스가 응답하지 않습니다. 정상 릴리스로 되돌리면 서비스를 다시 시작합니다.</p>
      <div class="tpl-box"><dl class="tpl-kv">
        <dt>서버</dt><dd>응답 없음</dd>
        <dt>정상 릴리스</dt><dd>v0.9.1</dd>
        <dt>현재</dt><dd>v0.9.2</dd>
        <dt>네트워크</dt><dd>192.0.2.24</dd>
      </dl></div>
      <button type="button" class="tpl-btn tpl-btn--primary tpl-btn--lg recovery-primary" data-action="confirm-danger" data-title="복구 시작" data-body="v0.9.1로 되돌리고 7000 서비스를 다시 시작합니다." data-msg="복구 시작 (시뮬레이션)">복구 시작</button>
      <div class="recovery-actions">
        <button type="button" class="tpl-btn" data-action="simulate" data-msg="진단 다운로드 (시뮬레이션)">진단</button>
        <button type="button" class="tpl-btn" data-action="simulate" data-msg="터미널 (시뮬레이션)">터미널</button>
        <button type="button" class="tpl-btn" data-action="simulate" data-msg="지원 연결 (시뮬레이션)">지원</button>
      </div>
      <p class="recovery-note">복구는 6999 독립 서비스에서 실행됩니다. 7000이 응답하지 않아도 진단과 되돌리기가 동작합니다.</p>`;
  }

  function dialogHtml(title, bodyHtml, footHtml = '') {
    return `<div class="dlg__head"><h2 class="dlg__title" id="overlayTitle">${esc(title)}</h2><button type="button" class="dlg__close" data-action="close-overlay" aria-label="닫기" title="닫기"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg></button></div>
      <div class="dlg__body">${bodyHtml}</div>
      ${footHtml ? `<div class="dlg__foot">${footHtml}</div>` : ''}`;
  }

  function cmdResultsHtml(q) {
    const items = q
      ? searchIndex.filter((e) => `${e.label} ${e.sub}`.toLowerCase().includes(q))
      : searchIndex.filter((e) => e.sub === '목적지' || e.sub === '설정 카테고리').slice(0, 8);
    if (!items.length) return '<p class="tpl-empty">결과 없음</p>';
    return items.slice(0, 12).map((e) => `<a class="tpl-listrow" href="${e.href}">
      <span class="tpl-grow"><strong>${esc(e.label)}</strong><span class="tpl-meta">${esc(e.sub)}</span></span>
    </a>`).join('');
  }

  function renderOverlay() {
    const name = state.overlay;
    const o = state.overlayOpts || {};
    let html = '';
    if (name === 'layout') {
      const layouts = [['single', '단일 무대'], ['split-h', '가로 2분할'], ['split-v', '세로 2분할']];
      const panels = [['navi', 'Carrot Navi'], ['insights', 'Drive Insights'], ['hud', 'HUD']];
      html = dialogHtml('화면 구성', `
        <div><span class="tpl-label">레이아웃</span><div class="radio-pill" role="group" aria-label="레이아웃">
          ${layouts.map(([k, l]) => `<label><input type="radio" name="tplLayout" value="${k}" data-action="set-layout" ${state.layout === k ? 'checked' : ''}/>${l}</label>`).join('')}
        </div></div>
        <div><span class="tpl-label">보조 패널</span><div class="choice-list">
          ${panels.map(([k, l]) => `<label class="choice"><input type="checkbox" data-action="toggle-panel" data-panel="${k}" ${state.panels[k] ? 'checked' : ''}/><span><strong>${l}</strong></span></label>`).join('')}
        </div></div>`,
        '<button type="button" class="tpl-btn tpl-btn--primary" data-action="close-overlay">완료</button>');
    } else if (name === 'vehicle') {
      html = dialogHtml('차량', `
        <div class="tpl-list">${vehicles.map((v) => `<button type="button" class="tpl-listrow" data-action="set-vehicle" data-vehicle="${esc(v)}"><span class="tpl-grow"><strong>${esc(v)}</strong></span>${v === state.vehicle ? '<span class="tpl-listrow__side">현재</span>' : ''}</button>`).join('')}</div>`);
    } else if (name === 'notifications') {
      html = dialogHtml('알림', `
        <div class="tpl-list">
          <div class="tpl-listrow"><span class="tpl-grow"><strong>업데이트 2개</strong><span class="tpl-meta">어제 21:10</span></span></div>
          <div class="tpl-listrow"><span class="tpl-grow"><strong>백업 완료</strong><span class="tpl-meta">어제 21:12</span></span></div>
        </div>`);
    } else if (name === 'search') {
      html = dialogHtml('검색', `
        <input id="cmdSearch" class="tpl-input" type="search" placeholder="페이지, 설정, 기록" aria-label="검색" autocomplete="off" spellcheck="false" />
        <div id="cmdResults" class="tpl-list">${cmdResultsHtml('')}</div>`);
    } else if (name === 'send') {
      const trip = trips.find((t) => t.id === o.tripId);
      let count = 1;
      if (trip && trip.type === 'dashcam') {
        const selected = trip.segments.filter((s) => state.selectedSegments.has(s.id));
        count = state.selecting && selected.length ? selected.length : trip.segments.length;
      }
      const targets = ['로컬 폴더', 'USB 드라이브', 'Carrot Cloud'];
      html = dialogHtml('전송', `
        <div class="choice-list">${targets.map((t, i) => `<label class="choice"><input type="radio" name="tplSendTarget" value="${esc(t)}" ${i === 0 ? 'checked' : ''}/><span><strong>${esc(t)}</strong></span></label>`).join('')}</div>`,
        `<button type="button" class="tpl-btn" data-action="close-overlay">취소</button><button type="button" class="tpl-btn tpl-btn--primary" data-action="confirm-send" data-count="${count}">전송</button>`);
    } else if (name === 'favorites') {
      const rows = favorites.map((id) => {
        const ent = itemIndex.get(id);
        if (!ent) return '';
        return `<a class="tpl-listrow" href="#/settings/${ent.cat.id}?focus=${ent.it.id}"><span class="tpl-grow"><strong>${esc(ent.it.title)}</strong><span class="tpl-meta">${esc(ent.cat.name)}</span></span><span class="tpl-listrow__side">${esc(valueText(ent.it))}</span></a>`;
      }).join('');
      html = dialogHtml('즐겨찾기', `<div class="tpl-list">${rows}</div>`);
    } else if (name === 'item') {
      const ent = itemIndex.get(o.itemId);
      if (!ent) {
        html = dialogHtml('항목', '<p class="tpl-empty">항목을 찾을 수 없습니다.</p>');
      } else {
        const it = ent.it;
        html = dialogHtml(it.title, `
          <p class="item-desc">${esc(it.desc)}</p>
          <dl class="tpl-kv">
            <dt>현재</dt><dd><span class="tpl-mono">${esc(valueText(it))}</span></dd>
            <dt>기본값</dt><dd><span class="tpl-mono">${esc(defaultValueText(it))}</span></dd>
          </dl>`,
          `${it.type !== 'link' ? `<button type="button" class="tpl-btn" data-action="restore-item" data-item="${it.id}">기본값으로</button>` : ''}<button type="button" class="tpl-btn tpl-btn--primary" data-action="close-overlay">닫기</button>`);
      }
    } else if (name === 'confirm') {
      html = dialogHtml(o.title || '확인', `<p>${esc(o.body || '')}</p>`,
        `<button type="button" class="tpl-btn" data-action="close-overlay">취소</button><button type="button" class="tpl-btn ${o.danger ? 'tpl-btn--danger' : 'tpl-btn--primary'}" data-action="confirm-ok" data-msg="${esc(o.msg || '실행 (시뮬레이션)')}">${esc(o.label || '실행')}</button>`);
    }
    overlay.innerHTML = html;
  }

  function openOverlay(name, opts = {}) {
    state.overlay = name;
    state.overlayOpts = opts;
    overlay.classList.toggle('tpl-dlg--wide', name === 'search');
    renderOverlay();
    if (!overlay.open) {
      history.pushState({ overlay: true }, '');
      overlay.showModal();
    }
    const focusEl = overlay.querySelector('#cmdSearch') || overlay.querySelector('.dlg__body input, .dlg__body button, .dlg__foot button');
    if (focusEl) focusEl.focus();
  }

  function closeOverlayOnly() {
    state.overlay = null;
    state.overlayOpts = null;
    if (overlay.open) overlay.close();
    overlay.innerHTML = '';
  }

  function closeOverlay() {
    if (!state.overlay) return;
    closeOverlayOnly();
    if (history.state && history.state.overlay) history.back();
    toastEl.focus?.();
  }

  // ---------------------------------------------------------------------------
  // Main render
  // ---------------------------------------------------------------------------
  function render(opts = {}) {
    const scrollY = opts.keepScroll ? window.scrollY : 0;
    const { segs, q } = parseHash();
    const first = segs[0] || 'drive';
    state.lastHash = location.hash || '#/drive';

    if (first === 'recovery') {
      document.title = 'Carrot 복구 — 6999';
      app.innerHTML = `<main id="main" class="recovery-wrap" tabindex="-1">${recoveryHtml()}</main>`;
      if (!opts.keepScroll) window.scrollTo(0, 0);
      return;
    }

    let active = NAV.some((n) => n.id === first) ? first : 'drive';
    let content = '';

    if (active === 'drive') {
      if (segs[1] === 'replay' && segs[2]) content = replayHtml(segs[2]);
      else content = driveHtml();
    } else if (active === 'logs') {
      if (segs[1] === 'trips' && segs[2]) {
        if (!opts.keepScroll && state.currentTrip !== segs[2]) {
          state.selecting = false;
          state.selectedSegments.clear();
          state.currentTrip = segs[2];
        }
        content = tripHtml(segs[2]);
      } else {
        content = logsHtml(q.get('filter') || 'all');
      }
    } else if (active === 'settings') {
      if (segs[1]) content = settingsCategoryHtml(segs[1]);
      else content = settingsHomeHtml();
    } else if (active === 'system') {
      if (segs[1]) content = systemTaskHtml(segs[1]);
      else content = systemHomeHtml();
    }
    if (first && first !== 'drive' && !NAV.some((n) => n.id === first)) {
      content = notFound('페이지를 찾을 수 없습니다.', '#/drive');
    }

    const navLabel = NAV.find((n) => n.id === active)?.label || '';
    document.title = `${navLabel} — Carrot Web`;
    app.innerHTML = shellHtml(active, content);
    savePrefs();
    if (opts.keepScroll) {
      window.scrollTo(0, scrollY);
    } else {
      window.scrollTo(0, 0);
      if (active === 'settings' && segs[1] && q.get('focus')) {
        const row = document.getElementById(`row-${q.get('focus')}`);
        if (row) {
          row.classList.add('set-row--focus');
          row.scrollIntoView({ block: 'center' });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    if (action === 'toggle-seg') return;
    switch (action) {
      case 'toggle-vision': state.vision = !state.vision; render({ keepScroll: true }); break;
      case 'toggle-sound': state.sound = !state.sound; render({ keepScroll: true }); break;
      case 'toggle-record':
        state.recording = !state.recording;
        render({ keepScroll: true });
        showToast(state.recording ? '화면녹화 시작 (시뮬레이션)' : '화면녹화 중지 (시뮬레이션)');
        break;
      case 'cycle-display':
        state.display = state.display === '정상' ? '밝게' : state.display === '밝게' ? '어둡게' : '정상';
        render({ keepScroll: true });
        break;
      case 'open-layout': openOverlay('layout'); break;
      case 'open-vehicle': openOverlay('vehicle'); break;
      case 'open-notifications': openOverlay('notifications'); break;
      case 'open-search': openOverlay('search'); break;
      case 'open-favorites': openOverlay('favorites'); break;
      case 'close-overlay': e.preventDefault(); closeOverlay(); break;
      case 'set-vehicle':
        state.vehicle = el.dataset.vehicle;
        closeOverlay();
        render({ keepScroll: true });
        showToast(`차량 변경: ${state.vehicle} (시뮬레이션)`);
        break;
      case 'set-replay-tab': state.replayTab = el.dataset.tab; render({ keepScroll: true }); break;
      case 'set-log-filter': go('#/logs' + (el.dataset.filter === 'all' ? '' : `?filter=${el.dataset.filter}`)); break;
      case 'toggle-select':
        state.selecting = !state.selecting;
        if (!state.selecting) state.selectedSegments.clear();
        render({ keepScroll: true });
        break;
      case 'open-send': openOverlay('send', { tripId: el.dataset.trip }); break;
      case 'confirm-send': {
        const target = overlay.querySelector('input[name="tplSendTarget"]:checked');
        const targetLabel = target ? target.value : '대상';
        const count = el.dataset.count;
        closeOverlay();
        showToast(`전송 시작(시뮬레이션): ${count}개 → ${targetLabel}`);
        break;
      }
      case 'confirm-delete':
        openOverlay('confirm', {
          title: '기록 삭제',
          body: '이 기록과 모든 구간을 기기에서 삭제합니다. 되돌릴 수 없습니다.',
          label: '삭제', msg: '기록 삭제 (시뮬레이션)', danger: true,
        });
        break;
      case 'open-item': openOverlay('item', { itemId: el.dataset.item }); break;
      case 'restore-item': {
        const ent = itemIndex.get(el.dataset.item);
        if (!ent) break;
        state.values[ent.it.id] = ent.it.value;
        renderOverlay();
        render({ keepScroll: true });
        showToast('기본값으로 되돌림 (시뮬레이션)');
        break;
      }
      case 'set-seg':
        state.values[el.dataset.item] = el.dataset.value;
        if (el.dataset.item === 'theme') applyTheme(el.dataset.value);
        render({ keepScroll: true });
        break;
      case 'toggle-theme': {
        applyTheme(document.documentElement.dataset.theme === 'light' ? '다크' : '라이트');
        render({ keepScroll: true });
        break;
      }
      case 'step': {
        const ent = itemIndex.get(el.dataset.item);
        if (!ent) break;
        const it = ent.it;
        const dir = Number(el.dataset.dir);
        let v = (state.values[it.id] ?? it.value) + dir * (it.step || 1);
        if (typeof it.min === 'number') v = Math.max(it.min, v);
        if (typeof it.max === 'number') v = Math.min(it.max, v);
        state.values[it.id] = v;
        render({ keepScroll: true });
        break;
      }
      case 'toggle-switch': {
        const id = el.dataset.item;
        state.values[id] = !state.values[id];
        render({ keepScroll: true });
        break;
      }
      case 'simulate':
      case 'toast': showToast(el.dataset.msg || '시뮬레이션'); break;
      case 'confirm-danger':
        openOverlay('confirm', {
          title: el.dataset.title || '실행 확인',
          body: el.dataset.body || '',
          label: '실행', msg: el.dataset.msg || '실행 (시뮬레이션)', danger: true,
        });
        break;
      case 'confirm-ok': {
        const msg = el.dataset.msg;
        closeOverlay();
        showToast(msg);
        break;
      }
      default: break;
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.action === 'toggle-seg') {
      if (!state.currentTrip) state.currentTrip = (parseHash().segs[2] || null);
      if (el.checked) state.selectedSegments.add(el.dataset.seg);
      else state.selectedSegments.delete(el.dataset.seg);
      render({ keepScroll: true });
      return;
    }
    if (el.dataset.action === 'set-layout') {
      state.layout = el.value;
      render({ keepScroll: true });
      return;
    }
    if (el.dataset.action === 'toggle-panel') {
      state.panels[el.dataset.panel] = el.checked;
      render({ keepScroll: true });
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'cmdSearch') {
      const box = document.getElementById('cmdResults');
      if (box) box.innerHTML = cmdResultsHtml(e.target.value.trim().toLowerCase());
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!state.overlay) openOverlay('search');
    }
  });

  overlay.addEventListener('cancel', (e) => { e.preventDefault(); closeOverlay(); });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeOverlay(); });

  window.addEventListener('hashchange', () => {
    if (state.overlay) closeOverlayOnly();
    render();
  });
  window.addEventListener('popstate', () => {
    if (state.overlay) { closeOverlayOnly(); return; }
    const h = location.hash || '#/drive';
    if (h !== state.lastHash) render();
  });

  const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
  darkMq.addEventListener?.('change', () => {
    if (state.values.theme === '시스템') {
      document.documentElement.dataset.theme = darkMq.matches ? 'dark' : 'light';
      render({ keepScroll: true });
    }
  });

  if (!location.hash) history.replaceState(null, '', '#/drive');
  render();
  const initialThemeMeta = document.querySelector('meta[name="theme-color"]');
  if (initialThemeMeta) initialThemeMeta.setAttribute('content', getComputedStyle(document.body).backgroundColor);
})();
