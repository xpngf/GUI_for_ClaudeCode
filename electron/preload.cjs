const { contextBridge, ipcRenderer } = require('electron');

function isCloudCliAppOrigin(location) {
  if (location.protocol === 'file:') return true;

  if (location.protocol === 'http:') {
    return location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  }

  return location.protocol === 'https:' && (
    location.hostname === 'cloudcli.ai' || location.hostname.endsWith('.cloudcli.ai')
  );
}

function onDesktopStateUpdated(callback) {
  const listener = (_event, state) => callback(state);
  ipcRenderer.on('cloudcli-desktop:state-updated', listener);
  return () => {
    ipcRenderer.removeListener('cloudcli-desktop:state-updated', listener);
  };
}

// 启动占位页使用 data: URL，也需要暴露重试/诊断这两项限定操作
const isStartupPlaceholder = window.location.protocol === 'data:';

if (isCloudCliAppOrigin(window.location)) {
  contextBridge.exposeInMainWorld('cloudcliDesktopNotifications', {
    getState: () => ipcRenderer.invoke('cloudcli-desktop:get-state'),
    update: (settings) => ipcRenderer.invoke('cloudcli-desktop:update-desktop-notifications', settings),
    onStateUpdated: onDesktopStateUpdated,
  });
}

if (isCloudCliAppOrigin(window.location) || isStartupPlaceholder) {
  // 桌面应用的内置页面（http://127.0.0.1:端口）与启动占位页用它调用系统截图、
  // 服务状态查询、重试与脱敏诊断导出。普通浏览器里没有这个对象。
  contextBridge.exposeInMainWorld('claudeGuiDesktop', {
    captureScreen: () => ipcRenderer.invoke('claude-gui:capture-screen'),
    cancelScreenCapture: () => ipcRenderer.invoke('claude-gui:cancel-screen-capture'),
    getLocalStatus: () => ipcRenderer.invoke('cloudcli-desktop:get-local-status'),
    refreshLocalHealth: () => ipcRenderer.invoke('cloudcli-desktop:refresh-local-health'),
    retryLocalServer: () => ipcRenderer.invoke('cloudcli-desktop:retry-local-server'),
    copyDiagnostics: () => ipcRenderer.invoke('cloudcli-desktop:copy-diagnostics'),
    getDiagnostics: () => ipcRenderer.invoke('cloudcli-desktop:get-desktop-state-diagnostics'),
    updaterGetState: () => ipcRenderer.invoke('cloudcli-desktop:updater-state'),
    updaterCheck: () => ipcRenderer.invoke('cloudcli-desktop:updater-check'),
    updaterDownload: () => ipcRenderer.invoke('cloudcli-desktop:updater-download'),
    updaterCancel: () => ipcRenderer.invoke('cloudcli-desktop:updater-cancel'),
    updaterInstall: () => ipcRenderer.invoke('cloudcli-desktop:updater-install'),
  });
}

if (window.location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('cloudcliDesktop', {
    connectCloud: () => ipcRenderer.invoke('cloudcli-desktop:connect-cloud'),
    disconnectCloud: () => ipcRenderer.invoke('cloudcli-desktop:disconnect-cloud'),
    copyDiagnostics: () => ipcRenderer.invoke('cloudcli-desktop:copy-diagnostics'),
    copyLocalWebUrl: () => ipcRenderer.invoke('cloudcli-desktop:copy-local-web-url'),
    getState: () => ipcRenderer.invoke('cloudcli-desktop:get-state'),
    openCloudDashboard: () => ipcRenderer.invoke('cloudcli-desktop:open-cloud-dashboard'),
    openEnvironment: (environmentId) => ipcRenderer.invoke('cloudcli-desktop:open-environment', environmentId),
    runActiveEnvironmentAction: (action) => ipcRenderer.invoke('cloudcli-desktop:run-active-environment-action', action),
    openLocal: () => ipcRenderer.invoke('cloudcli-desktop:open-local'),
    openLocalWebUi: () => ipcRenderer.invoke('cloudcli-desktop:open-local-web-ui'),
    refreshEnvironments: () => ipcRenderer.invoke('cloudcli-desktop:refresh-environments'),
    refreshActiveTab: () => ipcRenderer.invoke('cloudcli-desktop:reload-active-tab'),
    showEnvironmentPicker: () => ipcRenderer.invoke('cloudcli-desktop:show-environment-picker'),
    showLauncher: () => ipcRenderer.invoke('cloudcli-desktop:show-launcher'),
    showLocalSettings: () => ipcRenderer.invoke('cloudcli-desktop:show-local-settings'),
    showDesktopSettings: () => ipcRenderer.invoke('cloudcli-desktop:show-desktop-settings'),
    closeSettingsWindow: () => ipcRenderer.invoke('cloudcli-desktop:close-settings-window'),
    showActiveEnvironmentActionsMenu: () => ipcRenderer.invoke('cloudcli-desktop:show-active-environment-actions-menu'),
    showEnvironmentActionsMenu: (environmentId) => ipcRenderer.invoke('cloudcli-desktop:show-environment-actions-menu', environmentId),
    switchTab: (tabId) => ipcRenderer.invoke('cloudcli-desktop:switch-tab', tabId),
    closeTab: (tabId) => ipcRenderer.invoke('cloudcli-desktop:close-tab', tabId),
    updateSetting: (key, value) => ipcRenderer.invoke('cloudcli-desktop:update-setting', key, value),
    updaterGetState: () => ipcRenderer.invoke('cloudcli-desktop:updater-state'),
    updaterCheck: () => ipcRenderer.invoke('cloudcli-desktop:updater-check'),
    updaterDownload: () => ipcRenderer.invoke('cloudcli-desktop:updater-download'),
    updaterCancel: () => ipcRenderer.invoke('cloudcli-desktop:updater-cancel'),
    updaterInstall: () => ipcRenderer.invoke('cloudcli-desktop:updater-install'),
    onStateUpdated: onDesktopStateUpdated,
    onLauncherCommand: (callback) => {
      ipcRenderer.on('cloudcli-desktop:launcher-command', (_event, command) => callback(command));
    },
  });
}
