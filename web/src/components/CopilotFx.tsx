/**
 * Copilot 的小动效：
 * - ThinkingBubble：思考时轮播俏皮的「工作过程」（捣鼓中…摸鱼中…），按问题内容和思考模式挑词。
 * - TypeText：AI 回复的打字机效果，点击可跳过；系统「减弱动态效果」时直接显示全文。
 * - ModeSwitch：快速 / 均衡 / 深度 三档思考模式。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThinkMode } from '../../../shared/types';

export const MODES: { id: ThinkMode; label: string; icon: string; hint: string }[] = [
  { id: 'fast', label: '快速', icon: 'bolt', hint: '直接给结论，回得最快' },
  { id: 'balanced', label: '均衡', icon: 'balance', hint: '默认，兼顾速度和质量' },
  { id: 'deep', label: '深度', icon: 'psychology', hint: '多想一步，回答更完整，稍慢' },
];

const MODE_KEY = 'lifeos.thinkMode';

export function useThinkMode(): [ThinkMode, (m: ThinkMode) => void] {
  const [mode, setMode] = useState<ThinkMode>(() => {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'fast' || v === 'deep' ? v : 'balanced';
  });
  const set = (m: ThinkMode) => {
    setMode(m);
    localStorage.setItem(MODE_KEY, m);
  };
  return [mode, set];
}

export function ModeSwitch({ mode, onChange, disabled }: { mode: ThinkMode; onChange(m: ThinkMode): void; disabled?: boolean }) {
  return (
    <div className="m3-mode-switch" role="radiogroup" aria-label="思考模式" data-mode={mode}>
      <span className="m3-mode-thumb" aria-hidden="true" />
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mode === m.id}
          title={m.hint}
          disabled={disabled}
          className="m3-mode-btn"
          onClick={() => onChange(m.id)}
        >
          <span className="material-symbols-rounded" aria-hidden="true">{m.icon}</span>
          {m.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- 思考中的工作过程 ---------- */

const OPENERS: Record<ThinkMode, string[]> = {
  fast: ['收到，马上！', '冲了冲了…', '火速处理中…'],
  balanced: ['收到～', '让我看看…', '在想了在想了…'],
  deep: ['好问题，让我好好想想…', '进入沉思模式…', '戴上思考帽…'],
};

const GENERAL = [
  '捣鼓中…',
  '摸鱼中…（才没有）',
  '翻箱倒柜中…',
  '敲键盘中…',
  '组织语言中…',
  '假装很忙中…',
  '泡杯茶先…',
  '对一下答案…',
  '把思路捋直中…',
  '和服务器唠嗑中…',
];

const BY_MODE: Record<ThinkMode, string[]> = {
  fast: ['一秒搞定中…', '抄近道中…', '跑步前进中…'],
  balanced: ['斟酌用词中…', '再确认一下…'],
  deep: ['掐指一算…', '多想一步…', '反复推敲中…', '换个角度想想…', '查漏补缺中…', '画思维导图中…', '深呼吸，继续想…'],
};

const TOPICS: { test: RegExp; lines: string[] }[] = [
  { test: /插件|小组件|做个|做一个|造一个|记录器|打卡|工具/, lines: ['画草图中…', '拼积木中…', '给按钮上色中…', '搭小组件中…', '挑图标中…'] },
  { test: /课|上课|课表|教室|节|老师|考试|复习|学分|绩点|成绩/, lines: ['翻课表中…', '数节次中…', '找教室中…', '对校历中…', '问问教务处…'] },
  { test: /记|元|块|花|账|钱|饭|买|消费|支出|预算/, lines: ['拨算盘中…', '数钢镚中…', '记小本本中…', '对账单中…'] },
  { test: /待办|提醒|ddl|DDL|截止|作业|报告|任务|安排|计划/, lines: ['贴便利贴中…', '排优先级中…', '列清单中…', '催 DDL 中…'] },
  { test: /跑|体育|运动|锻炼|喝水|饮水|睡/, lines: ['热身中…', '数步数中…', '补充水分中…'] },
  { test: /食堂|吃|饿|外卖|午饭|晚饭|早饭/, lines: ['研究菜单中…', '闻饭香中…'] },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 生成一串不重复的工作过程：开场白 → 与话题相关的 → 模式特色 → 通用 */
export function workLines(message: string, mode: ThinkMode): string[] {
  const topic = TOPICS.filter((t) => t.test.test(message)).flatMap((t) => t.lines);
  const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];
  const rest = shuffle([...shuffle(topic).slice(0, 3), ...shuffle(BY_MODE[mode]).slice(0, mode === 'deep' ? 4 : 2), ...shuffle(GENERAL).slice(0, 5)]);
  // 话题词尽量排前面，让人觉得它真的在干活
  rest.sort((a, b) => Number(topic.includes(b)) - Number(topic.includes(a)));
  return [pick(OPENERS[mode]), ...new Set(rest)];
}

const INTERVAL: Record<ThinkMode, number> = { fast: 1100, balanced: 1600, deep: 2100 };

export function ThinkingBubble({ message, mode }: { message: string; mode: ThinkMode }) {
  const lines = useMemo(() => workLines(message, mode), [message, mode]);
  const [i, setI] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => setI((v) => (v + 1) % lines.length), INTERVAL[mode]);
    return () => window.clearInterval(t);
  }, [lines, mode]);

  useEffect(() => {
    const start = performance.now();
    const t = window.setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 500);
    return () => window.clearInterval(t);
  }, []);

  const label = MODES.find((m) => m.id === mode)!;
  return (
    <div className="m3-bubble-ai m3-thinking" data-mode={mode} role="status" aria-live="polite" aria-label={`${label.label}模式思考中`}>
      <span className="m3-thinking-orb" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="m3-thinking-line" aria-hidden="true">
        {/* key 变化触发进出场动画 */}
        <span key={i} className="m3-thinking-text">
          {lines[i]}
        </span>
      </span>
      {elapsed >= 2 ? (
        <span className="m3-thinking-time" aria-hidden="true">
          {elapsed}s
        </span>
      ) : null}
    </div>
  );
}

/* ---------- 打字机 ---------- */

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** 每个字的基础间隔；标点多停一下，像人在打字。长回复会自动加速，总时长不超过 maxMs */
const CHAR_MS: Record<ThinkMode, number> = { fast: 16, balanced: 26, deep: 30 };
const MAX_MS: Record<ThinkMode, number> = { fast: 900, balanced: 2200, deep: 3200 };
const PAUSE = /[，。！？；：、,.!?;:\n]/;

export function TypeText({
  text,
  mode = 'balanced',
  animate,
  streaming = false,
  onDone,
  onProgress,
}: {
  text: string;
  mode?: ThinkMode;
  animate: boolean;
  /** 文字还在流式增长：追上了就等，不算打完 */
  streaming?: boolean;
  onDone?(): void;
  onProgress?(): void;
}) {
  const chars = useMemo(() => Array.from(text), [text]);
  const [n, setN] = useState(animate && !reduceMotion() ? 0 : chars.length);
  const [skipped, setSkipped] = useState(false);
  const doneRef = useRef(false);
  const cbs = useRef({ onDone, onProgress });
  cbs.current = { onDone, onProgress };

  useEffect(() => {
    if (skipped && n < chars.length) {
      setN(chars.length);
      return;
    }
    if (n >= chars.length) {
      if (!streaming && !doneRef.current) {
        doneRef.current = true;
        cbs.current.onDone?.();
      }
      return;
    }
    // 积压越多打得越快：流式时不会被网络甩开，收尾时剩余部分不超过 MAX_MS
    const backlog = chars.length - n;
    const base = CHAR_MS[mode];
    const c = chars[n - 1];
    let delay = (c && PAUSE.test(c) ? base * 5 : base) / (1 + backlog / 24);
    if (!streaming) delay = Math.min(delay, MAX_MS[mode] / backlog);
    // 很快的时候一次多吐几个字，避免定时器跟不上
    const step = delay < 8 ? Math.ceil(8 / Math.max(delay, 0.5)) : 1;
    const t = window.setTimeout(() => {
      setN((v) => Math.min(chars.length, v + step));
      cbs.current.onProgress?.();
    }, Math.max(delay, 8));
    return () => window.clearTimeout(t);
  }, [n, chars, mode, streaming, skipped]);

  const typing = n < chars.length || streaming;
  return (
    <span
      className={typing ? 'm3-type is-typing' : 'm3-type'}
      onClick={typing ? () => setSkipped(true) : undefined}
      title={typing ? '点击直接显示全文' : undefined}
    >
      {/* 读屏直接读全文，不跟着一个字一个字念 */}
      <span className="m3-sr-only">{text}</span>
      <span aria-hidden="true">
        {chars.slice(0, n).join('')}
        {typing ? <span className="m3-caret" /> : null}
      </span>
    </span>
  );
}
