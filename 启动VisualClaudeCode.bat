@echo off
chcp 936 >nul
title Visual Claude Code 启动器

rem 改版实例固定跑在 3002，只监听本机，与原版 cloudcli 的 3001 并存
set SERVER_PORT=3002
cd /d "D:\Desktop\fight\Visual Claude Code"

if not exist "dist-server\server\index.js" (
  echo 缺少构建产物，请先执行: npm run build
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 缺少依赖，请先执行: npm install
  pause
  exit /b 1
)

echo 正在启动 Visual Claude Code ...
echo 地址: http://127.0.0.1:3002
echo 关闭这个窗口即停止服务
echo.

node dist-server\server\index.js

echo.
echo 服务已停止，按任意键关闭窗口
pause >nul
