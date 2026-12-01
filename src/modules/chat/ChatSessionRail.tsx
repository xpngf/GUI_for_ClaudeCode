import { useMemo } from 'react';

import { cn } from '@/shared/utils';
import type { ProjectSession } from '@/shared/types';

/**
 * 对话页左侧中部的会话导航条。
 *
 * 竖排一组小圆点代表最近的会话，鼠标移上去时向右滑出标题，点击直接跳转。
 * 当前会话用粉色的大圆点标出，方便在长对话列表里快速定位。
 * 会话少于两条时整条隐藏，避免占地方。
 */

type ChatSessionRailProps = {
  sessions: ProjectSession[];
  current_session_id: string | null;
  on_navigate: (session_id: string) => void;
};

function read_activity(session: ProjectSession): number {
  const raw = session.lastActivity || session.updated_at || session.createdAt || session.created_at;
  if (!raw) return 0;
  const time = new Date(raw).getTime();
  return Number.isFinite(time) ? time : 0;
}

function read_title(session: ProjectSession): string {
  return session.title || session.summary || session.name || '未命名会话';
}

export default function ChatSessionRail({
  sessions,
  current_session_id,
  on_navigate,
}: ChatSessionRailProps) {
  const recent_sessions = useMemo(
    () => [...sessions].sort((left, right) => read_activity(right) - read_activity(left)).slice(0, 12),
    [sessions],
  );

  if (recent_sessions.length < 2) return null;

  return (
    <div
      className="absolute left-1.5 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-start gap-2 sm:flex"
      aria-label="会话导航"
    >
      {recent_sessions.map((session) => {
        const is_active_session = session.id === current_session_id;
        const title = read_title(session);
        return (
          <button
            key={session.id}
            type="button"
            onClick={() => on_navigate(session.id)}
            title={title}
            aria-current={is_active_session ? 'true' : undefined}
            className="group flex items-center"
          >
            <span
              className={cn(
                'h-1.5 w-1.5 flex-shrink-0 rounded-full transition-all duration-200',
                is_active_session
                  ? 'h-2 w-2 bg-primary shadow-[0_0_0_3px] shadow-primary/20'
                  : 'bg-muted-foreground/40 group-hover:bg-primary group-hover:scale-125',
              )}
            />
            <span
              className={cn(
                'pointer-events-none ml-0 max-w-0 overflow-hidden whitespace-nowrap rounded-md border border-border/60',
                'bg-popover/95 px-0 py-0 text-xs text-foreground opacity-0 shadow-lg backdrop-blur-sm',
                'transition-all duration-200 group-hover:ml-2 group-hover:max-w-[240px] group-hover:px-2.5',
                'group-hover:py-1 group-hover:opacity-100',
              )}
            >
              {title}
            </span>
          </button>
        );
      })}
    </div>
  );
}
