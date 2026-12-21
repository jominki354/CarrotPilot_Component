// Vision 예시: 원본 legacy Vision 소스/에셋을 그대로 불러와 화면에 그려지는 그래픽을 모두 렌더합니다.
// - HUD: openpilot .../carrot/web/src/features/drive/contents/vision/hud/* 복사본
// - 도로 오버레이: openpilot .../carrot/web/js/realtime/vision_webgl2.js 복사본(원본 WebGL2 배치 렌더러)
//   + home_drive.js의 원본 PATH_PALETTE 색과 같은 스타일로 합성 경로/차선/도로 경계를 그림
// - 에셋: shared-assets (selfdrive/assets 원본)
import { installCarrotHudOverlay } from "./original/hud/index.js";

const stage = document.getElementById("carrotStage");
const overlay = installCarrotHudOverlay(globalThis, { stage, document });
if (!overlay) throw new Error("Carrot HUD overlay did not mount");

// 정지 예시용 HUD 페이로드 (원본 mapPayload가 그대로 정규화)
overlay.activate();
overlay.update({
  vEgoKph: 52,
  vSetKph: 60,
  tfGap: 2.4,
  gear: "D",
  speedLimitKph: 60,
  isMetric: true,
  evActive: true,
  latActive: true,
  activeLaneLine: true,
  laneModeRequested: true,
  laneModePlanned: true,
  steeringAngleDeg: -4,
  aEgo: 0.2,
  steerOutput: 2,
  leftBlinker: false,
  rightBlinker: false,
  fuelGauge: 0.68,
  tpms: { fl: 36, fr: 36, rl: 35, rr: 35 },
  trafficState: 2,
  networkConnected: true,
  cpuTempC: 47,
});

// home_drive.js의 원본 PATH_PALETTE 값
const PATH_PALETTE = [
  { r: 255, g: 82, b: 82 },
  { r: 255, g: 153, b: 0 },
  { r: 255, g: 214, b: 74 },
  { r: 83, g: 220, b: 118 },
  { r: 78, g: 144, b: 255 },
  { r: 0, g: 0, b: 128 },
  { r: 139, g: 0, b: 255 },
  { r: 191, g: 150, b: 87 },
  { r: 255, g: 255, b: 255 },
  { r: 28, g: 28, b: 28 },
];

const ROAD_GREEN = PATH_PALETTE[3];

function rgba(rgb, alpha) {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

/* 화면에 원근으로 그려지는 합성 도로 모델.
 * t: 0(화면 아래·근거리) → 1(소실점·원거리), u: -1..1(도로 좌우 폭). */
function roadPoint(u, t, width, height) {
  const horizonY = height * 0.43;
  const bottomY = height * 1.02;
  const depth = 1 - t;
  const halfWidth = width * (0.02 + 0.56 * depth ** 1.75);
  const bend = -Math.sin(t * Math.PI * 0.9) * width * 0.085 * (1 - t) ** 1.2;
  const centerX = width * 0.5 + bend;
  return {
    x: centerX + u * halfWidth,
    y: bottomY - (bottomY - horizonY) * t,
  };
}

function sampleLine(u, width, height, from = 0, to = 1, steps = 34) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = from + ((to - from) * i) / steps;
    points.push(roadPoint(u, t, width, height));
  }
  return points;
}

function ribbonPolygon(centerU, halfSpan, width, height, steps = 34) {
  const left = sampleLine(centerU - halfSpan, width, height, 0, 1, steps);
  const right = sampleLine(centerU + halfSpan, width, height, 0, 1, steps);
  return [...left, ...right.reverse()];
}

function drawDashed(renderer, points, style, lineWidth, dashLength, gapLength) {
  const period = dashLength + gapLength;
  if (!(period > 0)) return;
  let carry = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const segLength = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLength <= 1e-6) continue;
    const ux = (b.x - a.x) / segLength;
    const uy = (b.y - a.y) / segLength;
    let pos = 0;
    while (pos < segLength - 1e-6) {
      const inDash = carry < dashLength;
      const remain = (inDash ? dashLength : period) - carry;
      const step = Math.min(Math.max(remain, 1e-6), segLength - pos);
      if (inDash) {
        const p0 = { x: a.x + ux * pos, y: a.y + uy * pos };
        const p1 = { x: a.x + ux * (pos + step), y: a.y + uy * (pos + step) };
        renderer.drawStroke([p0, p1], style, lineWidth, false);
      }
      pos += step;
      carry = (carry + step) % period;
    }
  }
}

const canvas = document.getElementById("visionRoadCanvas");
const roadRenderer = window.CarrotVisionWebGL2?.getRenderer?.(canvas) || null;

function drawRoadOverlay() {
  if (!roadRenderer) return;
  const rect = stage.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  const renderer = roadRenderer;
  if (typeof renderer.beginFrame !== "function" || !renderer.beginFrame(width, height)) return;

  // 1) 도로 경계(원본 geometry renderer와 같은 적색 계열)
  for (const side of [-1, 1]) {
    const edge = sampleLine(side * 1.02, width, height, 0.08, 1, 30);
    renderer.drawStroke(edge, "rgba(255, 78, 59, 0.42)", Math.max(2, width * 0.0022), false);
  }

  // 2) 차선(점선 흰색 4줄)
  for (const u of [-0.66, -0.34, 0.34, 0.66]) {
    drawDashed(
      renderer,
      sampleLine(u, width, height, 0.04, 0.93, 40),
      "rgba(255, 255, 255, 0.82)",
      Math.max(1.4, width * 0.0013),
      Math.max(16, height * 0.026),
      Math.max(14, height * 0.022),
    );
  }

  // 3) 주행 경로 리본(원본 ShowPathColor 3 = 초록, 세로 페이드 그라디언트)
  const pathPolygon = ribbonPolygon(0.02, 0.16, width, height, 34);
  renderer.drawPolygon(pathPolygon, {
    type: "vertical-gradient",
    color: ROAD_GREEN,
    bottomAlpha: 0.4,
    midAlpha: 0.2,
  });
  renderer.drawStroke(sampleLine(0.02, width, height, 0, 1, 34), rgba(ROAD_GREEN, 0.5), Math.max(1.2, width * 0.001), false);

  renderer.endFrame();
}

drawRoadOverlay();
const resizeObserver = new ResizeObserver(() => drawRoadOverlay());
resizeObserver.observe(stage);

// 폰트 로드 후 준비 완료 표시(스크린샷/검증용)
try {
  await document.fonts?.load?.('900 40px "CarrotClusterHud"');
  await document.fonts?.ready;
} catch {
  // 폰트 로드 실패 시 시스템 폴백으로 계속 표시
}
document.documentElement.dataset.ready = "true";
