import { ChevronDown, FolderOpen, History, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { CoastLanding, useCoast } from '@/modules/coast';
import { useTheme } from '@/shared/context/ThemeContext';
import type { Project, ProjectSession } from '@/shared/types';

type SimpleLandingProps = {
  project: Project;
  onNavigate?: (sessionId: string) => void;
};

const MAX_RECENT_SESSIONS = 6;

function read_session_title(session: ProjectSession): string {
  return session.title || session.summary || session.name || '未命名会话';
}

function read_session_time(session: ProjectSession): string {
  const raw = session.lastActivity || session.updated_at || session.createdAt || session.created_at;
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Used by ChatInterface to start a blank conversation or resume a recent one. */
export default function SimpleLanding({ project, onNavigate }: SimpleLandingProps) {
  const coast = useCoast();
  const { isDarkMode } = useTheme();
  const sessions = (project.sessions ?? []).slice(0, MAX_RECENT_SESSIONS);
  // 最近会话下拉是否展开；由受控 open + 文档级监听统一处理点击外部与 Esc 关闭。
  const [recentsOpen, setRecentsOpen] = useState(false);
  const recentsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!recentsOpen) return undefined;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (target instanceof Node && recentsRef.current && !recentsRef.current.contains(target)) {
        setRecentsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const details = recentsRef.current;
      const focusInside = Boolean(details && document.activeElement && details.contains(document.activeElement));
      setRecentsOpen(false);
      if (focusInside) {
        // 焦点原本在菜单内时还回摘要按钮，键盘用户可以继续操作。
        details?.querySelector<HTMLElement>('summary')?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [recentsOpen]);

  if (coast.preferences.enabled) {
    return (
      <CoastLanding coast={coast} dark={isDarkMode}>
        <div>
          <h1>今天，从哪里开始？</h1>
          <p className="coast-project"><FolderOpen size={16} /><span>{project.displayName}</span></p>
          {sessions.length > 0 && (
            <details ref={recentsRef} className="coast-recents" open={recentsOpen}>
              <summary
                onClick={(event) => {
                  // 阻止 <details> 的原生切换，改由受控状态统一驱动展开/收起。
                  event.preventDefault();
                  setRecentsOpen(open => !open);
                }}
              >
                <History size={14} />最近会话<ChevronDown size={14} />
              </summary>
              <div className="coast-history">
                {sessions.map(session => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => {
                      setRecentsOpen(false);
                      onNavigate?.(session.id);
                    }}
                  >
                    <span className="truncate">{read_session_title(session)}</span>
                    <small>{read_session_time(session)}</small>
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      </CoastLanding>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6">
      <div className="w-full max-w-2xl py-10">
        <div className="text-center">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            新对话
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            说说你想做什么
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            这是 {project.displayName} 里的新对话，输入一句话就能开始
          </p>
        </div>

        {sessions.length > 0 ? (
          <div className="mt-10">
            <div className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              继续之前的对话
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {sessions.map((session) => {
                const time = read_session_time(session);
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onNavigate?.(session.id)}
                    className="group flex min-w-0 items-start gap-2.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 text-left backdrop-blur-sm transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-[0_8px_24px_-12px_hsl(var(--primary)/0.45)]"
                  >
                    <MessageSquare className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground transition-all duration-200 group-hover:scale-110 group-hover:text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">
                        {read_session_title(session)}
                      </span>
                      {time && (
                        <span className="mt-0.5 block text-xs text-muted-foreground">{time}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="mt-10 text-center text-sm text-muted-foreground">
            直接在下面的输入框里说你想做什么。
          </p>
        )}
      </div>
    </div>
  );
}
