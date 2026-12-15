@echo off
setlocal
set "PATH=%~dp0node_modules\node-win-x64\bin;%PATH%"
"%~dp0node_modules\node-win-x64\bin\node.exe" "%~dp0node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js" %*
exit /b %errorlevel%
