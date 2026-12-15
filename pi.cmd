@echo off
setlocal
set "PATH=%~dp0node_modules\node-win-x64\bin;%PATH%"
call "%~dp0node_modules\.bin\pi.cmd" %*
exit /b %errorlevel%
