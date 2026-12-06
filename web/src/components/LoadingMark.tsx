/**
 * 加载态统一用项目自己的 ThinkingMark（SPEC 第 8 节的 Copilot 标志），不用 spinner。
 * 用于 Suspense fallback、首次拉取数据等需要等待的地方。
 */
import ThinkingMark from '../ai/ThinkingMark';

export interface LoadingMarkProps {
  /** 提示文字，默认「正在加载…」 */
  label?: string;
  /** 标志像素尺寸，默认 48 */
  size?: number;
  className?: string;
}

export default function LoadingMark({ label = '正在加载…', size = 48, className }: LoadingMarkProps) {
  return (
    <div className={className ? `m3-loading ${className}` : 'm3-loading'} role="status" aria-live="polite">
      <ThinkingMark state="thinking" size={size} />
      <span className="m3-loading-text">{label}</span>
    </div>
  );
}
