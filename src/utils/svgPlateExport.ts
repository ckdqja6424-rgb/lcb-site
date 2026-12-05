// canvas2svg: Canvas 2D API를 흉내 내어 SVG를 만드는 라이브러리.
// 도판 렌더러(renderSiteDiaPlateToCanvas)를 그대로 재사용해 벡터 SVG를 얻는다.
// @ts-ignore - 타입 정의 없음
import C2S from 'canvas2svg';

/** setLineDash / lineDashOffset 를 지원하도록 보강한 SVG 컨텍스트 생성 */
function createSvgContext(width: number, height: number): any {
  const ctx: any = new C2S(width, height);
  let dash: number[] = [];
  const dashStack: number[][] = [];

  ctx.setLineDash = (arr: number[]) => {
    dash = Array.isArray(arr) ? arr.slice() : [];
  };
  ctx.getLineDash = () => dash.slice();

  const origSave = ctx.save.bind(ctx);
  const origRestore = ctx.restore.bind(ctx);
  ctx.save = () => {
    dashStack.push(dash.slice());
    origSave();
  };
  ctx.restore = () => {
    dash = dashStack.pop() || [];
    origRestore();
  };

  const applyDash = () => {
    const el = ctx.__currentElement;
    if (el && el.setAttribute && dash.length) {
      el.setAttribute('stroke-dasharray', dash.join(','));
    }
  };
  const origStroke = ctx.stroke.bind(ctx);
  ctx.stroke = () => {
    origStroke();
    applyDash();
  };
  const origStrokeRect = ctx.strokeRect.bind(ctx);
  ctx.strokeRect = (x: number, y: number, w: number, h: number) => {
    origStrokeRect(x, y, w, h);
    applyDash();
  };
  // canvas2svg는 path의 d 속성을 fill/stroke 때만 쓰므로 clip 전에 직접 반영
  const origClip = ctx.clip.bind(ctx);
  ctx.clip = () => {
    ctx.__applyCurrentDefaultPath();
    origClip();
  };
  return ctx;
}

/**
 * 캔버스 렌더 함수를 받아 SVG 문자열을 만든다.
 * render 는 canvas 와 같은 모양({width, height, getContext})의 객체를 받는다.
 */
export function renderToSvgString(
  width: number,
  height: number,
  render: (canvasLike: HTMLCanvasElement) => void
): string {
  const ctx = createSvgContext(width, height);
  const canvasLike = {
    width,
    height,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  render(canvasLike);
  return ctx.getSerializedSvg(true);
}
