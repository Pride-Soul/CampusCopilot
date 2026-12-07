/**
 * 插件 JSON → 卡片（SPEC 11.3、8）。
 * - variant: 'hero' 用 .m3-hero（今日课程主卡），'widget' 用 .m3-widget。
 * - 未知 block type 显示灰色提示而不是报错；连续多个 action_button 横排。
 * - density 按小组件尺寸取舍内容（像手机桌面小组件）：
 *   small = 只留一个核心数字 + 一个快捷按钮；medium = 摘要，列表最多 2 行、表单收成按钮；full = 全部。
 *   有内容被收起时，标题栏可点开详情（onExpand）。
 */
import type { ComponentType, ReactElement } from 'react';
import type { Block, PluginDef } from '../../../shared/types';
import { buildContext } from './template';
import { useBoard } from './board';
import type { BlockProps } from './blocks/types';
import Metric from './blocks/Metric';
import Countdown from './blocks/Countdown';
import Progress from './blocks/Progress';
import List from './blocks/List';
import Form from './blocks/Form';
import Chart from './blocks/Chart';
import ActionButton from './blocks/ActionButton';
import Sketch from './blocks/Sketch';

const BLOCKS: Record<string, ComponentType<BlockProps>> = {
  metric: Metric,
  countdown: Countdown,
  progress: Progress,
  list: List,
  form: Form,
  chart: Chart,
  action_button: ActionButton,
  sketch: Sketch,
};

export type Density = 'small' | 'medium' | 'full';

export interface PluginRendererProps {
  plugin: PluginDef;
  isNew?: boolean;
  variant?: 'hero' | 'widget';
  density?: Density;
  /** 打开完整详情；传了且有内容被收起时，标题栏变成可点的入口 */
  onExpand?: () => void;
  onAction?: (pluginId: string, action: string, params?: Record<string, unknown>) => void;
  /** 主卡专用：整张卡可点开（如完整课表），标题栏右侧显示 openLabel */
  onOpen?: () => void;
  openLabel?: string;
}

const HEADLINE = new Set(['metric', 'countdown', 'progress']);

/** 按密度挑积木；返回挑剩的积木和「是否有内容被收起」 */
function pick(all: Block[], density: Density): { blocks: Block[]; hidden: boolean } {
  if (density === 'full') return { blocks: all, hidden: false };
  if (density === 'small') {
    const out: Block[] = [];
    const i = all.findIndex((b) => HEADLINE.has(b.type));
    if (i >= 0) {
      // 小尺寸只放一个核心数字（环形进度和数字并排会挤）
      out.push(all[i]);
    } else {
      const list = all.find((b) => b.type === 'list');
      if (list) out.push({ ...list, limit: 1 } as Block);
    }
    const button = all.find((b) => b.type === 'action_button');
    if (button) out.push(button);
    return { blocks: out, hidden: out.length < all.length };
  }
  // 中：核心数字/进度都留，外加一块摘要（优先 2 行列表，没有列表才放图表），按钮保留
  let hidden = false;
  let summary = false;
  const preferList = all.some((b) => b.type === 'list');
  const out: Block[] = [];
  for (const b of all) {
    if (b.type === 'form' || b.type === 'sketch') {
      hidden = true;
    } else if (b.type === 'list' || b.type === 'chart') {
      if (summary || (b.type === 'chart' && preferList)) {
        hidden = true;
        continue;
      }
      summary = true;
      if (b.type === 'list') {
        // 列表被截短也算收起了内容，详情里能看全
        hidden = true;
        out.push({ ...b, limit: Math.min(b.limit ?? 5, 2) });
      } else {
        out.push(b);
      }
    } else {
      out.push(b);
    }
  }
  return { blocks: out, hidden };
}

export function PluginRenderer({ plugin, isNew, variant = 'widget', density = 'full', onAction, onExpand, onOpen, openLabel }: PluginRendererProps) {
  const { state, runAction } = useBoard();
  const all = plugin.views?.card?.blocks ?? [];
  const { blocks, hidden } = variant === 'hero' ? { blocks: all, hidden: false } : pick(all, density);
  // 表单被收起时给一个「去填写」的入口
  const form = density !== 'full' ? all.find((b) => b.type === 'form') as Extract<Block, { type: 'form' }> | undefined : undefined;
  const ctx = state ? buildContext(plugin, state) : {};
  const act = (action: string, params?: Record<string, unknown>) => {
    if (onAction) onAction(plugin.id, action, params);
    else void runAction(plugin.id, action, params);
  };

  const body: ReactElement[] = [];
  let buttons: Block[] = [];
  const flush = (key: string) => {
    if (!buttons.length) return;
    body.push(
      <div className="m3-btn-row" key={key}>
        {buttons.map((b, i) => (
          <ActionButton key={i} block={b} ctx={ctx} onAction={act} />
        ))}
      </div>,
    );
    buttons = [];
  };
  const paired = new Set<number>();
  blocks.forEach((block, i) => {
    if (paired.has(i)) return;
    if (block.type === 'action_button') {
      buttons.push(block);
      return;
    }
    flush(`row-${i}`);
    // metric 后面紧跟环形进度：并排成「环 + 数字」
    const next = blocks[i + 1];
    if (block.type === 'metric' && next?.type === 'progress' && next.display === 'ring') {
      paired.add(i + 1);
      body.push(
        <div className="m3-metric-ring" key={i}>
          <Progress block={next} ctx={ctx} onAction={act} />
          <Metric block={block} ctx={ctx} onAction={act} />
        </div>,
      );
      return;
    }
    const C = BLOCKS[block.type];
    body.push(
      C ? (
        <C key={i} block={block} ctx={ctx} onAction={act} />
      ) : (
        <div className="m3-block-unknown" key={i}>
          未知积木：{String((block as { type?: unknown }).type)}
        </div>
      ),
    );
  });
  flush('row-end');
  if (form && onExpand && density === 'medium') {
    body.push(
      <button key="form-entry" type="button" className="m3-widget-entry" onClick={onExpand}>
        <span className="material-symbols-rounded" aria-hidden="true">add</span>
        {form.submitLabel ?? '填写'}
      </button>,
    );
  }
  if (!body.length && density === 'small' && onExpand) {
    body.push(
      <button key="open" type="button" className="m3-widget-entry" onClick={onExpand}>
        打开
      </button>,
    );
  }

  const expandable = Boolean(onExpand) && hidden && variant !== 'hero';
  const cls = [
    variant === 'hero' ? 'm3-hero' : 'm3-widget',
    variant === 'hero' ? '' : `is-${density}`,
    isNew ? 'm3-pop m3-glow' : '',
    onOpen ? 'is-openable' : '',
  ].filter(Boolean).join(' ');
  const head = (
    <>
      <span className="m3-card-icon" aria-hidden="true">
        <span className="material-symbols-rounded">{plugin.icon ?? 'widgets'}</span>
      </span>
      <span className="m3-card-title">{plugin.name}</span>
      {plugin.author === 'ai' ? <span className="m3-ai-tag">AI</span> : null}
      {expandable ? (
        <span className="material-symbols-rounded m3-card-more" aria-hidden="true">chevron_right</span>
      ) : null}
      {onOpen ? (
        <button type="button" className="m3-hero-open" onClick={onOpen}>
          {openLabel ?? '查看全部'}
          <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
        </button>
      ) : null}
    </>
  );
  return (
    <section
      className={cls}
      data-color={plugin.themeColor ?? 'primary'}
      aria-label={plugin.name}
      onClick={onOpen ? (e) => {
        // 卡片空白处也能点开；卡内按钮、输入框照常工作
        if (!(e.target as HTMLElement).closest('button, a, input, textarea, select, label')) onOpen();
      } : undefined}
    >
      {expandable ? (
        <button type="button" className="m3-card-header m3-card-header-btn" onClick={onExpand} aria-label={`打开${plugin.name}详情`}>
          {head}
        </button>
      ) : (
        <header className="m3-card-header">{head}</header>
      )}
      {body}
    </section>
  );
}
