@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo rec60 桥接服务（调试窗口，关掉即停止）
node bridge-server.mjs
pause