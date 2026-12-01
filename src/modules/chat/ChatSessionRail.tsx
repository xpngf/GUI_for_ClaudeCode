import { useMemo } from 'react';

import { cn } from '@/shared/utils';
import type { ProjectSession } from '@/shared/types';

/**
 * 对话页左侧中部的会话导航条。
 *
 * 一条带浅底的竖向轨道，里面是最近会话的圆点：悬停时右侧浮出标题，
 * 点击直接跳到对应会话。当前会话用放大的粉色圆点标出。
 * 会话少于两条时整条隐藏。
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
      className="absolute left-2 top-1/2 z-20 hidden -translate-y-1/2 sm:block"
      aria-label="会话导航"
    >
      <div className="flex flex-col items-center gap-1.5 rounded-full border border-border/70 bg-card/80 px-1.5 py-2.5 shadow-md backdrop-blur-sm">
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
              className="group relative flex h-4 w-4 items-center justify-center"
            >
              <span
                className={cn(
                  'rounded-full transition-all duration-200',
                  is_active_session
                    ? 'h-2.5 w-2.5 bg-primary shadow-[0_0_0_3px] shadow-primary/20'
                    : 'h-2 w-2 bg-foreground/30 group-hover:scale-125 group-hover:bg-primary',
                )}
              />
              <span
                className={cn(
                  'pointer-events-none absolute left-full top-1/2 ml-2 -translate-y-1/2 whitespace-nowrap',
                  'rounded-md border border-border/60 bg-popover/95 px-2.5 py-1 text-xs text-foreground',
                  'opacity-0 shadow-lg backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100',
                )}
              >
                {title}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
