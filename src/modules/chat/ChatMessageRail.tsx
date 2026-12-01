import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';

import { cn } from '@/shared/utils';
import type { ChatMessage } from '@/shared/types';
import { getMessageAnchor } from '@/modules/chat/utils/messageKeys';

/**
 * 对话页右侧中部的消息导航条。
 *
 * 当前会话里的每一轮用户消息对应一个圆点，悬停向左浮出这条消息的开头，
 * 点击跳到那条消息：已经渲染的直接滚动过去，还没渲染出来的交给 revealMessage
 * 先扩大可视窗口再滚动。滚动时自动高亮当前所在的一轮。
 * 少于两轮时隐藏，最多保留最近 40 轮，超出时轨道内部滚动。
 */

type ChatMessageRailProps = {
  messages: ChatMessage[];
  scroll_container_ref: RefObject<HTMLDivElement | null>;
  on_jump: (anchor: string, message: ChatMessage) => void;
  /** 更早的历史还没加载完时，顶部显示一个「…」用于继续往前翻 */
  has_more: boolean;
  on_load_more: () => void;
};

const MAX_DOTS = 40;

function read_preview(message: ChatMessage): string {
  const raw = typeof message.content === 'string' && message.content.trim()
    ? message.content
    : (message.displayText || '');
  return raw.replace(/\s+/g, ' ').trim();
}

export default function ChatMessageRail({ messages, scroll_container_ref, on_jump, has_more, on_load_more }: ChatMessageRailProps) {
  const items = useMemo(
    () => messages
      .filter((message) => message.type === 'user')
      .map((message) => ({
        message,
        anchor: getMessageAnchor(message),
        text: read_preview(message),
      }))
      .filter((item): item is { message: ChatMessage; anchor: string; text: string } =>
        Boolean(item.anchor) && item.text.length > 0)
      .slice(-MAX_DOTS),
    [messages],
  );

  const [active_anchor, set_active_anchor] = useState<string | null>(null);

  useEffect(() => {
    const container = scroll_container_ref.current;
    if (!container || items.length < 2) return undefined;

    const update_active = () => {
      const rect = container.getBoundingClientRect();
      const threshold = rect.top + rect.height * 0.35;
      let current: string | null = null;
      for (const item of items) {
        const element = document.getElementById(`chat-anchor-${item.anchor}`);
        if (!element) continue;
        if (element.getBoundingClientRect().top <= threshold) {
          current = item.anchor;
        }
      }
      if (current) set_active_anchor(current);
    };

    update_active();
    container.addEventListener('scroll', update_active, { passive: true });
    const timer = window.setInterval(update_active, 1200);
    return () => {
      container.removeEventListener('scroll', update_active);
      window.clearInterval(timer);
    };
  }, [items, scroll_container_ref]);

  if (items.length < 2 && !(has_more && items.length >= 1)) return null;

  return (
    <div
      className="absolute right-2 top-1/2 z-20 hidden -translate-y-1/2 sm:block"
      aria-label="消息导航"
    >
      <div className="scrollbar-hide flex max-h-[62vh] flex-col items-center gap-1.5 overflow-y-auto rounded-full border border-border/70 bg-card/80 px-1.5 py-2.5 shadow-md backdrop-blur-sm">
        {has_more && (
          <button
            type="button"
            onClick={on_load_more}
            title="加载更早的对话"
            className="flex h-4 w-4 items-center justify-center text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            …
          </button>
        )}
        {items.map((item) => {
          const is_active_item = item.anchor === active_anchor;
          return (
            <button
              key={item.anchor}
              type="button"
              onClick={() => on_jump(item.anchor, item.message)}
              title={item.text}
              aria-current={is_active_item ? 'true' : undefined}
              className="group relative flex h-4 w-4 items-center justify-center"
            >
              <span
                className={cn(
                  'rounded-full transition-all duration-200',
                  is_active_item
                    ? 'h-2.5 w-2.5 bg-primary shadow-[0_0_0_3px] shadow-primary/20'
                    : 'h-2 w-2 bg-foreground/30 group-hover:scale-125 group-hover:bg-primary',
                )}
              />
              <span
                className={cn(
                  'pointer-events-none absolute right-full top-1/2 mr-2 max-w-[260px] -translate-y-1/2 whitespace-normal',
                  'rounded-md border border-border/60 bg-popover/95 px-2.5 py-1 text-left text-xs leading-snug text-foreground',
                  'opacity-0 shadow-lg backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100',
                )}
              >
                {item.text.slice(0, 90)}
                {item.text.length > 90 ? '…' : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
