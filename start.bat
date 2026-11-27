@echo off
cd /d "%~dp0"
rem WorkBuddy 的终端环境会把 Electron 强制成 Node 模式，这里清掉
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
start "" ".\node_modules\electron\dist\electron.exe" .
