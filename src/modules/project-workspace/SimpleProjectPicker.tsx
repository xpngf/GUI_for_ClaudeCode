import { useEffect, useMemo, useRef } from 'react';
import { Folder } from 'lucide-react';

import { useProjectSidebarState } from '@/modules/project-workspace/context/ProjectsStateContext';
import type { Project } from '@/shared/types';

/**
 * 简洁模式下的项目入口。
 *
 * 单页隐藏了侧栏，没有项目时不能再让用户「从侧栏选择」。这里自动进入最近有
 * 活动的项目；一个项目都没有时，展示说明和切换模式的入口。
 */

function read_latest_activity(project: Project): number {
  let latest = 0;
  for (const session of project.sessions ?? []) {
    const raw = session.lastActivity || session.updated_at || session.createdAt || session.created_at;
    if (!raw) continue;
    const timestamp = new Date(raw).getTime();
    if (Number.isFinite(timestamp) && timestamp > latest) {
      latest = timestamp;
    }
  }
  return latest;
}

export default function SimpleProjectPicker() {
  const { sidebarSharedProps } = useProjectSidebarState();
  const { projects, onProjectSelect, isLoading } = sidebarSharedProps;
  const auto_selected_ref = useRef(false);

  const sorted_projects = useMemo(
    () => [...projects].sort((left, right) => read_latest_activity(right) - read_latest_activity(left)),
    [projects],
  );

  useEffect(() => {
    if (auto_selected_ref.current || isLoading || sorted_projects.length === 0) {
      return;
    }
    auto_selected_ref.current = true;
    onProjectSelect(sorted_projects[0]);
  }, [isLoading, onProjectSelect, sorted_projects]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-muted-foreground">正在加载项目…</p>
      </div>
    );
  }

  if (sorted_projects.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted/50">
            <Folder className="h-6 w-6 text-muted-foreground" />
          </div>
          <h1 className="text-lg font-semibold text-foreground">还没有项目</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            简洁模式需要一个项目作为对话的工作目录。先在正常或专业模式里新建项目，再切回简洁。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center px-6">
      <div className="w-full max-w-xl">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-foreground">选一个项目开始</h1>
          <p className="mt-2 text-sm text-muted-foreground">正在进入最近使用的项目</p>
        </div>
        <div className="mt-6 grid gap-2">
          {sorted_projects.slice(0, 8).map((project) => (
            <button
              key={project.projectId}
              type="button"
              onClick={() => onProjectSelect(project)}
              className="group flex min-w-0 items-center gap-3 rounded-xl border border-border bg-card/85 px-4 py-3 text-left backdrop-blur-sm transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-[0_8px_24px_-12px_hsl(var(--primary)/0.45)]"
            >
              <Folder className="h-4 w-4 flex-shrink-0 text-muted-foreground transition-all duration-200 group-hover:scale-110 group-hover:text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{project.displayName}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{project.fullPath}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
