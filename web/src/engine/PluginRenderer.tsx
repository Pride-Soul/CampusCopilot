/**
 * 插件 JSON → 卡片（SPEC 11.3、8）。
 * - variant: 'hero' 用 .m3-hero（今日课程主卡），'widget' 用 .m3-widget。
 * - 未知 block type 显示灰色提示而不是报错；连续多个 action_button 横排。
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

export interface PluginRendererProps {
  plugin: PluginDef;
  isNew?: boolean;
  variant?: 'hero' | 'widget';
  onAction?: (pluginId: string, action: string, params?: Record<string, unknown>) => void;
}

export function PluginRenderer({ plugin, isNew, variant = 'widget', onAction }: PluginRendererProps) {
  const { state, runAction } = useBoard();
  const blocks = plugin.views?.card?.blocks ?? [];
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

  const cls = [variant === 'hero' ? 'm3-hero' : 'm3-widget', isNew ? 'm3-pop m3-glow' : ''].filter(Boolean).join(' ');
  return (
    <section className={cls} data-color={plugin.themeColor ?? 'primary'} aria-label={plugin.name}>
      <header className="m3-card-header">
        <span className="m3-card-icon" aria-hidden="true">
          <span className="material-symbols-rounded">{plugin.icon ?? 'widgets'}</span>
        </span>
        <span className="m3-card-title">{plugin.name}</span>
        {plugin.author === 'ai' ? <span className="m3-ai-tag">AI</span> : null}
      </header>
      {body}
    </section>
  );
}
