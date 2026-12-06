/**
 * Campus Copilot 思考动画的计算部分：状态机 + 每帧几何。
 * 和 React 无关，由 ThinkingMark.tsx 调用；单独放一个文件，Vite 热更新时组件文件只导出组件。
 * 放到 web/src/ai/thinkingEngine.ts。
 */

/** 收到 done 后，检索阶段至少要持续的秒数。 */
export const MIN_SEARCH = 0.9;

type PhaseId = 'gather' | 'search' | 'merge' | 'done';
const DUR: Record<PhaseId, number> = { gather: 0.7, search: Infinity, merge: 1.1, done: 1.0 };

export const DIRS: [number, number, number][] = [
  [0.95, -0.25, 0.3],
  [-0.9, 0.1, 0.4],
  [0.05, 0.95, -0.3],
  [-0.45, -0.8, -0.4],
  [0.35, -0.85, -0.4],
];
const ANSWER_DIR: [number, number, number] = [0.6, 0.75, 0.3];
const TILT = 0.6;
const TAU = Math.PI * 2;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeBack = (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
export const n2 = (v: number) => v.toFixed(2);

/** 动画参数：0 = 收起，1 = 图标姿态。 */
export interface Pose {
  angle: number;
  board: number;
  len: number[];
  arrow: number;
  ripple: number; // 0 表示没有光环
  origin: number;
  scan: number; // 正在“查找”的向量序号，-1 表示没有
}

const iconPose = (): Pose => ({ angle: 0, board: 1, len: [1, 1, 1, 1, 1], arrow: 1, ripple: 0, origin: 1, scan: -1 });

/** 把一帧的参数算成 SVG 属性。坐标系为 100×100，原点在 (50, 50)。 */
export function computeFrame(p: Pose) {
  const cb = Math.cos(TILT);
  const sb = Math.sin(TILT);
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const P = (x: number, y: number, z: number): [number, number, number] => {
    const x1 = x * ca + z * sa;
    const z1 = -x * sa + z * ca;
    return [50 + x1, 50 - (y * cb - z1 * sb), y * sb + z1 * cb];
  };
  const along = (d: [number, number, number], L: number) => {
    const n = Math.hypot(d[0], d[1], d[2]);
    return P((d[0] / n) * L, (d[1] / n) * L, (d[2] / n) * L);
  };

  // 帽顶：透视的圆角正方形
  const R = 33 * p.board;
  const pts = [0, 1, 2, 3].map((k) => P(R * Math.cos((k * Math.PI) / 2), 0, R * Math.sin((k * Math.PI) / 2)));
  let board = '';
  for (let i = 0; i < 4; i++) {
    const A = pts[(i + 3) % 4];
    const C = pts[i];
    const N = pts[(i + 1) % 4];
    const la = Math.hypot(A[0] - C[0], A[1] - C[1]) || 1;
    const ln = Math.hypot(N[0] - C[0], N[1] - C[1]) || 1;
    const r = 5.7 * p.board;
    const ra = Math.min(r, la / 2);
    const rn = Math.min(r, ln / 2);
    board +=
      (i ? 'L' : 'M') +
      `${n2(C[0] + ((A[0] - C[0]) / la) * ra)} ${n2(C[1] + ((A[1] - C[1]) / la) * ra)} ` +
      `Q${n2(C[0])} ${n2(C[1])} ${n2(C[0] + ((N[0] - C[0]) / ln) * rn)} ${n2(C[1] + ((N[1] - C[1]) / ln) * rn)} `;
  }
  board += 'Z';

  const spokes = DIRS.map((d, j) => {
    const base = j < 2 ? 30 : 27;
    const L = Math.max(0.01, base * p.len[j]);
    const e = along(d, L);
    const depth = (e[2] / L + 1) / 2;
    const hot = p.scan === j ? 1 : 0;
    return {
      x: e[0],
      y: e[1],
      opacity: p.len[j] < 0.02 ? 0 : Math.min(1, 0.6 + 0.4 * depth + 0.3 * hot),
      r: (j < 2 ? 3.3 : 2.5) * (0.85 + 0.3 * depth) * (1 + 0.45 * hot) * Math.min(1, p.len[j] * 3),
    };
  });

  // 答案箭头：一个闭合轮廓（箭杆 + 箭头）
  const T = along(ANSWER_DIR, Math.max(0.01, 37 * p.arrow));
  const dx = T[0] - 50;
  const dy = T[1] - 50;
  const l = Math.hypot(dx, dy) || 0.01;
  const ux = dx / l;
  const uy = dy / l;
  const nx = -uy;
  const ny = ux;
  const hl = Math.min(10.5, l * 0.6);
  const hw = hl * 1.19;
  const w2 = 2.4 * Math.min(1, p.arrow * 2.5);
  const bx = T[0] - ux * hl;
  const by = T[1] - uy * hl;
  const arrow =
    `M${n2(50 + nx * w2)} ${n2(50 + ny * w2)} L${n2(bx + nx * w2)} ${n2(by + ny * w2)} ` +
    `L${n2(bx + (nx * hw) / 2)} ${n2(by + (ny * hw) / 2)} L${n2(T[0])} ${n2(T[1])} ` +
    `L${n2(bx - (nx * hw) / 2)} ${n2(by - (ny * hw) / 2)} L${n2(bx - nx * w2)} ${n2(by - ny * w2)} ` +
    `L${n2(50 - nx * w2)} ${n2(50 - ny * w2)} A2.4 2.4 0 0 1 ${n2(50 + nx * w2)} ${n2(50 + ny * w2)} Z`;

  return {
    board,
    boardOpacity: 0.35 + 0.65 * p.board,
    spokes,
    arrow,
    arrowVisible: p.arrow > 0.03,
    tipX: T[0],
    tipY: T[1],
    rippleR: 6 + 12 * p.ripple,
    rippleOpacity: p.ripple > 0 ? 0.7 * (1 - p.ripple) : 0,
    originR: 4 * p.origin,
  };
}

/**
 * 状态机。和 React 无关，方便单独测试。
 * 每帧调用 step(dt, wantDone)，返回 'answered' 表示这一帧箭头刚好长满。
 */
export function createEngine(reducedMotion: boolean, startDone: boolean) {
  let phase: PhaseId = startDone ? 'done' : 'gather';
  let pt = startDone ? DUR.done : 0;
  let t = 0;
  let a0 = 0;
  let lock = 0;
  const pose = iconPose();
  let from = iconPose();

  const enter = (next: PhaseId) => {
    phase = next;
    pt = 0;
    if (next === 'gather') from = { ...pose, len: pose.len.slice() };
    if (next === 'merge') {
      a0 = pose.angle;
      lock = reducedMotion ? 0 : Math.ceil((pose.angle + 1.4) / TAU) * TAU;
    }
  };

  return {
    get phase() {
      return phase;
    },
    pose,
    /** 正在播放时返回 true；定格后返回 false，可以停掉 requestAnimationFrame。 */
    get running() {
      return !(phase === 'done' && pt >= DUR.done);
    },
    restart() {
      enter('gather');
    },
    step(dt: number, wantDone: boolean): 'answered' | null {
      t += dt;
      pt += dt;
      let event: 'answered' | null = null;
      if (phase === 'gather') {
        const c = easeInOut(clamp(pt / 0.4));
        pose.board = from.board * (1 - c);
        pose.arrow = from.arrow * (1 - c);
        for (let i = 0; i < 5; i++) pose.len[i] = from.len[i] * (1 - c);
        pose.origin = 1 + 0.4 * Math.sin(Math.PI * clamp(pt / DUR.gather));
        pose.ripple = 0;
        pose.scan = -1;
        if (pt >= DUR.gather) enter('search');
      } else if (phase === 'search') {
        pose.board = easeOut(clamp(pt / 0.55));
        for (let i = 0; i < 5; i++) {
          pose.len[i] = easeBack(clamp((pt - 0.1 - i * 0.12) / 0.5)) * (0.8 + 0.2 * Math.sin(t * 2.6 + i * 1.3));
        }
        pose.scan = pt > 0.8 ? Math.floor(t * 3.2) % 5 : -1;
        pose.arrow = 0;
        pose.origin = 1;
        if (!reducedMotion) pose.angle += dt * 1.25;
        if (wantDone && pt >= MIN_SEARCH) enter('merge');
      } else if (phase === 'merge') {
        const m = easeInOut(clamp(pt / DUR.merge));
        pose.angle = a0 + (lock - a0) * m;
        pose.board = 1;
        pose.scan = -1;
        for (let i = 0; i < 5; i++) pose.len[i] += (1 - pose.len[i]) * Math.min(1, dt * 6);
        pose.arrow = easeBack(clamp((pt - 0.45) / 0.6));
        if (pt >= DUR.merge) {
          enter('done');
          event = 'answered';
        }
      }
      if (phase === 'done') {
        pose.angle = 0;
        pose.board = 1;
        pose.arrow = 1;
        pose.origin = 1;
        pose.scan = -1;
        for (let i = 0; i < 5; i++) pose.len[i] = 1;
        pose.ripple = pt < DUR.done ? Math.max(0.0001, easeOut(clamp(pt / DUR.done))) : 0;
      }
      return event;
    },
  };
}
