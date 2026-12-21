# 반응형 기기·물리 크기 조사 (2026-12-17)

Responsive Lab(`apps/gallery/responsive/`)의 등록 기기 프리셋과 Material 3 폭 구간을 정리한 근거 노트. 현재 프리셋 수는 §2 통계에, 데이터 원본은 `apps/gallery/responsive/devices.json`에 있다.

## 1. 방법

- **물리 사양**(화면 대각선 인치, 패널 픽셀, 해상도)은 제조사 공식 사양을 우선했다.
- **CSS 뷰포트**는 물리 픽셀을 DPR로 나눈 값이다. 폴더블은 삼성 RTL 실제 기기에서 측정한 Android dp를 공개한 Window Insets를 우선했고, 없으면 Breakpane·1440px·iHateBugs 같은 공개 프로필/목록과 교차 확인했다.
- CSS 뷰포트는 정수로 반올림했다. Android Chrome·One UI는 반올림이 ±1px 다를 수 있고, 화면 확대 설정, 브라우저 주소창·상태 바·제스처 바, 멀티윈도우에 따라 `window.innerWidth`/`innerHeight`는 달라진다. 표의 CSS 값은 **풀스크린 기준 기기 프리셋**이다.
- PPI는 `sqrt(패널 가로² + 패널 세로²) / 인치`로 계산한 근사치다. 제조사 공표 PPI와 1~5 정도 다를 수 있다(반올림·둥근 모서리·표시 영역 차이).
- 추정치는 표와 데이터에 `estimate`로 표시했다. 특히 Z Flip4/5/6의 커버 스크린은 공개 실측이 없거나 위젯 중심이라 가정을 명시했다.

## 2. Material 3 폭 구간

레이아웃은 물리 인치가 아니라 CSS px 폭을 본다. Material 3의 다섯 구간을 기준선으로 쓴다.

| 구간 | 폭 (CSS px) | 대표 기기 |
|---|---|---|
| Compact | 0–599 | 휴대폰 세로, 폴더블 커버 |
| Medium | 600–839 | 태블릿 세로, 펼친 폴더블 세로(대부분) |
| Expanded | 840–1199 | 태블릿 가로, 펼친 폴더블 가로, 작은 데스크톱 |
| Large | 1200–1599 | 데스크톱, 큰 태블릿 |
| Extra-large | 1600+ | 데스크톱, 울트라와이드 |

출처: Material 3 Breakpoints(`https://m3.material.io/foundations/layout/breakpoints`), Android window size classes(`https://developer.android.com/develop/ui/views/layout/use-window-size-classes`).

### 현재 데이터 통계

<!-- AUTO:STATS:START -->
- 데이터 원본: `apps/gallery/responsive/devices.json` (2026-12-17 기준)
- 프리셋 52개: Galaxy Z Fold 10개, Galaxy Z Flip 10개, 모바일 9개, 태블릿 5개, PC · 노트북 11개, 경계 · 스트레스 7개
- Material 3 폭 구간 5개, 대상 페이지 10개, 출처 8개
- 웹 대상 아님: Galaxy Z Flip4 커버(위젯)
<!-- AUTO:STATS:END -->

## 3. Galaxy Z Fold (2023–2026)

<!-- AUTO:FOLD:START -->
| 모델 | 화면 | 인치 | 패널 px | DPR | CSS 뷰포트 | PPI(계산) | 근거 |
| --- | --- | ---: | --- | ---: | --- | ---: | --- |
| Galaxy Z Fold5 (2023) | 커버 | 6.2″ | 904×2316 | 2.625× | 344×882 | 401 | 실측 dp · Window Insets |
| Galaxy Z Fold5 (2023) | 메인 | 7.6″ | 1812×2176 | 2.625× | 690×829 | 373 | 실측 dp · Window Insets |
| Galaxy Z Fold6 (2024) | 커버 | 6.3″ | 968×2376 | 2.625× | 369×905 | 407 | 실측 dp · Window Insets |
| Galaxy Z Fold6 (2024) | 메인 | 7.6″ | 1856×2160 | 2.625× | 707×823 | 375 | 실측 dp · Window Insets |
| Galaxy Z Fold7 (2025) | 커버 | 6.5″ | 1080×2520 | 2.625× | 412×960 | 422 | 실측 dp · Window Insets |
| Galaxy Z Fold7 (2025) | 메인 | 8″ | 1968×2184 | 2.625× | 750×832 | 367 | 실측 dp · Window Insets |
| Galaxy Z Fold8 (2026) | 커버 | 5.5″ | 1248×1972 | 2.625× | 475×751 | 424 | 실측 dp · Window Insets |
| Galaxy Z Fold8 (2026) | 메인 | 7.6″ | 2448×1848 | 2.625× | 933×704 | 404 | 실측 dp · Window Insets |
| Galaxy Z Fold8 Ultra (2026) | 커버 | 6.5″ | 1080×2520 | 3× | 360×840 | 422 | 실측 dp · Window Insets |
| Galaxy Z Fold8 Ultra (2026) | 메인 | 8″ | 2256×2504 | 3× | 752×835 | 421 | 실측 dp · Window Insets |
<!-- AUTO:FOLD:END -->

메모:

- Fold8 Ultra는 공개 프로필 일부가 2.625×를 가정해 커버 412×960, 메인 859×954로 계산하지만, 삼성 RTL 실측은 커버 480dpi(3×), 메인 480dpi로 각각 360×840, 752×835다. 이 노트는 실측을 채택했다.
- Fold8은 내부 화면이 4:3으로 바뀌어 가로 기본 933×704가 Expanded(≥840)에 들어간다. Fold5~7 펼침 메인은 690~750px로 Medium이다.
- Fold8 커버는 5.5인치로 작아졌지만 10:16 비율 덕에 CSS 폭은 475px로 이전 Fold 커버(344~412px)보다 넓다.

## 4. Galaxy Z Flip (2022–2026)

<!-- AUTO:FLIP:START -->
| 모델 | 화면 | 인치 | 패널 px | DPR | CSS 뷰포트 | PPI(계산) | 근거 |
| --- | --- | ---: | --- | ---: | --- | ---: | --- |
| Galaxy Z Flip4 (2022) | 메인 | 6.7″ | 1080×2640 | 3× | 360×880 | 426 | 실측 dp · Window Insets |
| Galaxy Z Flip4 (2022) | 커버(위젯) | 1.9″ | 260×512 | 2× | 130×256 | 302 | 추정 · 삼성 사양 |
| Galaxy Z Flip5 (2023) | 메인 | 6.7″ | 1080×2640 | 3× | 360×880 | 426 | 실측 dp · Window Insets |
| Galaxy Z Flip5 (2023) | 커버 | 3.4″ | 720×748 | 2.625× | 274×285 | 305 | 추정 · iHateBugs |
| Galaxy Z Flip6 (2024) | 메인 | 6.7″ | 1080×2640 | 3× | 360×880 | 426 | 실측 dp · Window Insets |
| Galaxy Z Flip6 (2024) | 커버 | 3.4″ | 720×748 | 2.625× | 274×285 | 305 | 추정 · iHateBugs |
| Galaxy Z Flip7 (2025) | 메인 | 6.9″ | 1080×2520 | 3× | 360×840 | 397 | 실측 dp · Window Insets |
| Galaxy Z Flip7 (2025) | 커버 | 4.1″ | 948×1048 | 2.625× | 361×399 | 345 | 실측 dp · Window Insets |
| Galaxy Z Flip8 (2026) | 메인 | 6.9″ | 1080×2520 | 3× | 360×840 | 397 | 실측 dp · Window Insets |
| Galaxy Z Flip8 (2026) | 커버 | 4.1″ | 948×1048 | 2.375× | 399×441 | 345 | 실측 dp · Window Insets |
<!-- AUTO:FLIP:END -->

메모:

- 같은 기기에서 커버와 메인 DPR이 다르다. Flip7은 커버 2.625×·메인 3×, Flip8은 커버 2.375×·메인 3×다.
- Flip4~6 메인은 360×880으로 동일하고, Flip7·8 메인은 360×840이다.
- Flip5·6 커버는 실측 공개 자료가 없어 720×748 패널을 420dpi로 나눈 274×285를 추정치로 둔다. Flip7·8 커버는 실측이 있다.
- 커버가 4.1인치로 커진 Flip7·8은 커버에서도 일반 앱/웹 사용이 가능해 검증 가치가 크다. Flip4 커버는 위젯 전용이라 레이아웃 참고용이다.

## 5. 모바일·태블릿·PC·경계 프리셋

전체 값은 `devices.json`에 있고, 아래 표는 `build-doc.mjs`가 데이터에서 생성한다. 모바일은 소형·노치·대형 폰 폭, 태블릿은 iPad·Galaxy Tab, PC는 MacBook·Windows 노트북·데스크톱·울트라와이드, 경계 그룹은 Material 폭 구간 경계와 320px reflow·200% 확대를 다룬다.

<!-- AUTO:OTHER:START -->
| 그룹 | 기기 | 상태 | CSS 뷰포트 | DPR | 패널 px | 화면 | PPI(계산) | 근거 |
| --- | --- | --- | --- | ---: | --- | ---: | ---: | --- |
| 모바일 | iPhone SE (2·3세대) | — | 375×667 | 2× | 750×1334 | 4.7″ | 326 | 공개 프로필 · Breakpane |
| 모바일 | iPhone 13 mini | — | 375×812 | 3× | 1080×2340 | 5.4″ | 477 | 공개 프로필 · Breakpane |
| 모바일 | iPhone 16e | — | 390×844 | 3× | 1170×2532 | 6.1″ | 457 | 공개 프로필 · Breakpane |
| 모바일 | iPhone 16 | — | 393×852 | 3× | 1179×2556 | 6.1″ | 461 | 공개 프로필 · Breakpane |
| 모바일 | iPhone 17 Pro | — | 402×874 | 3× | 1206×2622 | 6.3″ | 458 | 공개 프로필 · Breakpane |
| 모바일 | iPhone Air | — | 420×912 | 3× | 1260×2736 | 6.5″ | 463 | 공개 프로필 · Breakpane |
| 모바일 | iPhone 17 Pro Max | — | 440×956 | 3× | 1320×2868 | 6.9″ | 458 | 공개 프로필 · Breakpane |
| 모바일 | Galaxy S25 | — | 360×780 | 3× | 1080×2340 | 6.2″ | 416 | 공개 프로필 · Breakpane |
| 모바일 | Pixel 8a | — | 412×915 | 2.625× | 1080×2400 | 6.1″ | 431 | 공개 프로필 · Breakpane |
| 태블릿 | iPad mini | — | 744×1133 | 2× | 1488×2266 | 8.3″ | 327 | 공개 프로필 · Breakpane |
| 태블릿 | iPad Air 11" | — | 820×1180 | 2× | 1640×2360 | 10.9″ | 264 | 공개 프로필 · Breakpane |
| 태블릿 | iPad Pro 11" | — | 834×1210 | 2× | 1668×2420 | 11″ | 267 | 공개 프로필 · Breakpane |
| 태블릿 | iPad Pro 13" | — | 1032×1376 | 2× | 2064×2752 | 13″ | 265 | 공개 프로필 · Breakpane |
| 태블릿 | Galaxy Tab S10 Ultra | — | 821×1316 | 2.25× | 1848×2960 | 14.6″ | 239 | 공개 프로필 · iHateBugs |
| PC · 노트북 | 노트북 14인치 FHD | — | 1280×720 | 1.5× | 1920×1080 | 14″ | 157 | 공개 프로필 · Breakpane |
| PC · 노트북 | 노트북 15.6인치 FHD (125%) | — | 1536×864 | 1.25× | 1920×1080 | 15.6″ | 141 | 공개 프로필 · Breakpane |
| PC · 노트북 | 노트북 15.6인치 HD | — | 1366×768 | 1× | 1366×768 | 15.6″ | 100 | 공개 프로필 · Breakpane |
| PC · 노트북 | MacBook Air 13.6" | — | 1470×956 | 2× | 2560×1664 | 13.6″ | 225 | 공개 프로필 · Breakpane |
| PC · 노트북 | MacBook Pro 14" | — | 1512×982 | 2× | 3024×1964 | 14.2″ | 254 | 공개 프로필 · Breakpane |
| PC · 노트북 | MacBook Pro 16" | — | 1728×1117 | 2× | 3456×2234 | 16.2″ | 254 | 공개 프로필 · Breakpane |
| PC · 노트북 | Surface Pro 11 (13") | — | 1440×960 | 2× | 2880×1920 | 13″ | 266 | 공개 프로필 · Breakpane |
| PC · 노트북 | 데스크톱 24인치 FHD | — | 1920×1080 | 1× | 1920×1080 | 24″ | 92 | 공개 프로필 · Breakpane |
| PC · 노트북 | 데스크톱 27인치 QHD | — | 2560×1440 | 1× | 2560×1440 | 27″ | 109 | 공개 프로필 · Breakpane |
| PC · 노트북 | 울트라와이드 34인치 21:9 | — | 3440×1440 | 1× | 3440×1440 | 34″ | 110 | 검증 기준 · Breakpane |
| PC · 노트북 | 데스크톱 32인치 4K (150%) | — | 2560×1440 | 1.5× | 3840×2160 | 32″ | 138 | 검증 기준 · Breakpane |
| 경계 · 스트레스 | 최소 폭 320 | — | 320×568 | 2× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 경계 600 | — | 600×960 | 2× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 경계 840 | — | 840×900 | 2× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 경계 1200 | — | 1200×800 | 1× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 경계 1600 | — | 1600×900 | 1× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 짧은 가로 1024×480 | — | 1024×480 | 1× | — | — | — | 검증 기준 · Material 3 |
| 경계 · 스트레스 | 노트북 1280×800 · 200% 확대 | — | 640×400 | 2× | — | — | — | 검증 기준 · Material 3 |
<!-- AUTO:OTHER:END -->

출처:

- Breakpane device catalog: `https://breakpane.com/en/devices` (2026-10-02~05 확인)
- 1440px Android screen sizes: `https://1440px.com/screen-sizes/android-phones/` (2026-08-07 갱신)
- iHateBugs Samsung viewports: `https://ihatebugs.dev/screen-sizes/samsung`
- iPhone viewport lineup: `https://viewport.al/guides/iphone-viewport-sizes` (2026-11-10 판매 라인업), Breakpane iPhone/Tablet/Laptop 목록
- 제조사 사양: Samsung Newsroom Galaxy Z Fold8·Fold8 Ultra·Flip8 발표(2026-07-22, `https://news.samsung.com/us/samsung-galaxy-z-fold8-ultra-fold8-flip8-foldables-perfected-every-way-of-living/`), Samsung Mobile Press Fold7/Flip7/Fold6/Flip4 사양 페이지, Apple 공개 해상도·화면 크기
- 실측 dp: Window Insets `https://windowinsets.info/galaxy-z-fold5`, `.../galaxy-z-fold6`, `.../galaxy-z-fold7`, `.../galaxy-z-fold8`, `.../galaxy-z-fold8-ultra`, `.../galaxy-z-flip4`, `.../galaxy-z-flip5`, `.../galaxy-z-flip6`, `.../galaxy-z-flip7`, `.../galaxy-z-flip8` (삼성 RTL 측정, 2026-09-25 확인)

## 6. 검증 페이지와 한계

- `apps/gallery/responsive/index.html`: 등록된 모든 대상 페이지 × `devices.json` 프리셋(현재 수치는 §2 통계 참고). 프리셋 선택, 직접 크기, 회전, 미리보기 테마, 100% 보기, 접기/펴기 상태 전환(같은 iframe 리사이즈, 리로드 없음), 가로 넘침 검사, 물리 크기 표, Material 3 기준·출처를 포함한다. 표와 개수는 `devices.json`에서 렌더링한다. 이 노트의 표는 `node apps/gallery/responsive/build-doc.mjs`로 생성하며 `--check`로 드리프트를 검사한다.
- URL 쿼리(`target`, `device`, `w`, `h`, `ptheme`, `rot`)로 상태를 보존하므로 같은 조건을 다시 열거나 Playwright 테스트에 그대로 쓸 수 있다.
- 터치 기기 프리셋은 iframe 안에 `scrollbar-width: none`을 주입해 오버레이 스크롤바를 흉내 낸다. PC·경계 프리셋은 호스트 스크롤바를 유지한다.
- 2026-12-17 자동 스윕: 대상 5개 × 프리셋 52개 = 260조합을 Lab iframe으로 측정했다. Flip4 커버(130×256)를 제외한 255조합(모든 웹 대상 프리셋)에서 `scrollWidth > clientWidth` 넘침이 0이었다. Flip4 커버는 5개 대상 모두에서 56~143px 넘침이 나왔고, 이는 320px 최소 웹 폭 미만인 위젯 전용 참고 화면이라 예상된 결과다. 데이터에 `"web": false`로 표시했다.
- **한계**: iframe은 UA, `hover`/`pointer` 미디어 쿼리, 실제 DPR 렌더링(스크린샷 밀도), iOS Safari/WebKit·MSE, Android WebView, 소프트 키보드·`visualViewport`, `env(safe-area-inset-*)`, 힌지 각도·Device Posture, 실제 GPU/성능을 재현하지 않는다. 이 항목은 Playwright WebKit/Chromium, Android 에뮬레이터·실기기, 사용자 실기기 체크리스트로 확인한다.
- 2026년 신형 기기는 공개된 CSS 값이 출처마다 다르다(특히 Fold8 Ultra, Flip8 커버). 표의 CSS 값은 채택한 근거를 `근거`와 `비고`에 남겼고, 실기기에서 `wm size`/`wm density` 또는 `window.innerWidth`로 재확인하면 된다.
- iPhone Duo(2026 폴더블), Galaxy Z TriFold처럼 공개 자료가 엇갈리거나 실측 CSS 값이 없는 대상은 기본 프리셋에서 제외했다. 필요하면 직접 크기 입력이나 `devices.json` 추가로 다룬다.
