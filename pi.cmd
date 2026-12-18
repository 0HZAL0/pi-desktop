@echo off
setlocal
set "NODE_BIN=%~dp0node_modules\node-win-x64\bin"
if exist "%~dp0node_modules\node-win-arm64\bin\node.exe" set "NODE_BIN=%~dp0node_modules\node-win-arm64\bin"
set "PATH=%NODE_BIN%;%PATH%"
"%NODE_BIN%\node.exe" "%~dp0node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js" %*
exit /b %errorlevel%
