import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { cn } from '@/shared/utils';

/**
 * 悬停时缓慢滚动的单行文字。
 *
 * 平时按容器宽度截断；鼠标移上来后如果文字溢出，就按固定速度滚到末尾、停一下，
 * 再滚回来。速度按文字长度换算，长标题也不会滚得太快。
 * 系统开启「减少动态效果」时保持截断，不滚动。
 */

type MarqueeTextProps = {
  text: string;
  className?: string;
  /** 滚动速度，像素每秒。默认偏慢，符合「慢慢露出后面文字」的预期。 */
  speed?: number;
};

export default function MarqueeText({ text, className, speed = 45 }: MarqueeTextProps) {
  const outer_ref = useRef<HTMLDivElement | null>(null);
  const inner_ref = useRef<HTMLSpanElement | null>(null);
  const [scroll_state, set_scroll_state] = useState<{ distance: number; duration: number } | null>(null);

  const handle_mouse_enter = () => {
    const outer = outer_ref.current;
    const inner = inner_ref.current;
    if (!outer || !inner) return;

    const distance = inner.scrollWidth - outer.clientWidth;
    // 文字没溢出就不动
    if (distance <= 2) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // 关键帧里 80% 的时间用于移动，剩下 20% 停在末尾
    const duration = (distance / speed) / 0.8;
    set_scroll_state({ distance, duration });
  };

  const handle_mouse_leave = () => {
    set_scroll_state(null);
  };

  const style = scroll_state
    ? ({
        '--marquee-distance': `-${scroll_state.distance}px`,
        '--marquee-duration': `${scroll_state.duration}s`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      ref={outer_ref}
      className={cn('overflow-hidden', className)}
      onMouseEnter={handle_mouse_enter}
      onMouseLeave={handle_mouse_leave}
    >
      <span
        ref={inner_ref}
        className={cn('inline-block whitespace-nowrap', scroll_state && 'marquee-scroll')}
        style={style}
      >
        {text}
      </span>
    </div>
  );
}
