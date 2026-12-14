@echo off
title Finis - 本地服务
cd /d "%~dp0"

where node >nul 2>nul
if not errorlevel 1 goto ok
echo [错误] 未检测到 Node.js，请先到 https://nodejs.org 安装。
pause
exit /b 1
:ok

echo ============================================
echo   Finis 启动中...
echo   稍等几秒会自动打开浏览器
echo   若没自动打开，请手动访问下面的地址
echo   http://localhost:5173/
echo   关闭本窗口即停止服务
echo ============================================

start "" /b cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:5173/"

call npm run dev

echo.
echo 服务已停止。
pause
