import { useBoard } from '../engine/board';

const ICON: Record<string, string> = {
  pc: 'computer',
  mobile: 'smartphone',
  watch: 'watch',
  ai: 'auto_awesome',
  system: 'notifications',
};

/** 全局 Toast：来源图标 + 文字 + 可选的「建议动作」（SPEC 11.5） */
export default function ToastHost() {
  const { toasts, dismissToast, runAction } = useBoard();
  if (!toasts.length) return null;

  return (
    <div className="m3-toast-host" role="status" aria-live="polite">
      {toasts.map((t) => {
        const sug = t.suggestAction;
        return (
          <div key={t.id} className="m3-toast">
            <span className="material-symbols-rounded" aria-hidden="true">
              {ICON[t.source] ?? 'notifications'}
            </span>
            <span className="m3-toast-text">{t.text}</span>
            {sug ? (
              <button
                type="button"
                className="m3-toast-btn"
                onClick={() => {
                  void runAction(sug.pluginId, sug.action).catch(() => {});
                  dismissToast(t.id);
                }}
              >
                {sug.label}
              </button>
            ) : null}
            <button type="button" className="m3-toast-close" onClick={() => dismissToast(t.id)} aria-label="关闭">
              <span className="material-symbols-rounded">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
