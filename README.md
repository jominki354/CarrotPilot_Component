# CarrotPilot Component

CarrotPilot의 디자인 토큰, 공용 컴포넌트와 모의 데이터 기반 웹 템플릿입니다.

[갤러리](https://jominki354.github.io/CarrotPilot_Component/) · [컴포넌트 실습](https://jominki354.github.io/CarrotPilot_Component/apps/gallery/catalog.html) · [템플릿](https://jominki354.github.io/CarrotPilot_Component/apps/gallery/templates/) · [반응형 미리보기](https://jominki354.github.io/CarrotPilot_Component/apps/gallery/responsive/)

## 로컬 실행

Node.js 24 · pnpm 10.26.0

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm serve
```

[로컬 갤러리](http://127.0.0.1:4173/) · Chrome 검증 `pnpm verify:site`

## 배포

GitHub Actions가 `main` 변경 시 또는 수동 실행 시 빌드와 검증을 거쳐 `site/`를 GitHub Pages에 배포합니다.
