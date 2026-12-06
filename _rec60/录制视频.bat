@echo off
chcp 65001 >nul
setlocal
title rec60 谱面视频渲染

set "HERE=%~dp0"
for %%I in ("%HERE%..") do set "PROJECT=%%~fI"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   [错误] 没找到 Node.js，请先安装 https://nodejs.org/
  echo.
  pause
  exit /b 1
)

echo.
echo   ==========================================
echo    rec60 · 谱面视频渲染
echo   ==========================================
echo    配置文件 : %HERE%config.json
echo.
echo   [1/2] 正在生成第一帧预览...
set "PREVIEW=%PROJECT%\Videos\_预览-%RANDOM%%RANDOM%.png"
node "%HERE%render.mjs" --project "%PROJECT%" --config "%HERE%config.json" --preview --preview-out "%PREVIEW%"
if errorlevel 1 (
  echo.
  echo   [失败] 预览生成失败，请对照上面的报错修改 config.json。
  pause
  exit /b 1
)

start "" "%PREVIEW%"
echo.
echo   已打开预览图 : %PREVIEW%
echo   确认构图、面板、分辨率无误后再开始录制。
echo.
set "OK="
set /p "OK=确认开始录制吗? [Y/N] : "
if /i not "%OK%"=="Y" (
  echo.
  echo   已取消，可修改 config.json 后重新双击。
  pause
  exit /b 0
)

echo.
echo   [2/2] 开始录制，请勿关闭窗口...
echo.
node "%HERE%render.mjs" --project "%PROJECT%" --config "%HERE%config.json"
set "CODE=%ERRORLEVEL%"

echo.
if not "%CODE%"=="0" (
  echo   [失败] 退出码 %CODE%
) else (
  echo   [完成] 视频在 %PROJECT%\Videos\
  start "" "%PROJECT%\Videos"
)
echo.
pause
