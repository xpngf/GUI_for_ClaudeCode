/**
 * 侧栏文件树与右侧编辑器之间的解耦通道。
 *
 * 侧栏（Sidebar）和编辑区（WorkspaceMain）是同一层下的兄弟组件，打开文件的回调却只存在于
 * 编辑区内部。为了让侧栏能直接打开文件，这里用一个小型自定义事件代替把回调从编辑区
 * 一路提到共同父组件。项目里已有同样的做法（见 shared/authToken.ts）。
 */

export const OPEN_FILE_EVENT = 'visualclaudecode:open-file';

export type OpenFileEventDetail = {
  path: string;
};

/** 由侧栏调用：请求在编辑区打开某个文件 */
export function requestFileOpen(path: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenFileEventDetail>(OPEN_FILE_EVENT, { detail: { path } })
  );
}

/** 由编辑区调用：订阅打开文件的请求，返回取消订阅函数 */
export function subscribeFileOpen(listener: (path: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handler = (event: Event) => {
    const detail = (event as CustomEvent<OpenFileEventDetail>).detail;
    if (detail?.path) listener(detail.path);
  };

  window.addEventListener(OPEN_FILE_EVENT, handler);
  return () => window.removeEventListener(OPEN_FILE_EVENT, handler);
}
