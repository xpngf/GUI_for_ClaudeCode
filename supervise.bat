@echo off
rem Visual Claude Code supervisor: restart node when it exits, log the exit code
set SERVER_PORT=3002
set HOST=127.0.0.1
set ENABLED_PROVIDERS=claude
cd /d "D:\Desktop\fight\Visual Claude Code"

if not exist logs mkdir logs

:loop
echo [%date% %time%] starting node >> supervisor.log
node dist-server\server\index.js >> logs\server-console.log 2>&1
echo [%date% %time%] node exited code=%errorlevel% >> supervisor.log
rem timeout /t needs a console; ping works even when the script runs hidden
ping -n 4 127.0.0.1 >nul
goto loop
