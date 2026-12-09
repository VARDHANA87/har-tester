@echo off
setlocal
rem Drag a .har file onto this file (or run: har-tester.cmd path\to\file.har)
rem Stay in the caller's folder so relative paths like LOGIN.har are found where the user typed them.
set "HT=%~dp0"
if "%~1"=="" (
  echo Drag a .har file onto har-tester.cmd, or run: har-tester.cmd "path\to\file.har"
  pause
  exit /b 2
)
if exist "%HT%node_modules\playwright" goto :browser
echo First run: installing...
pushd "%HT%" || goto :fail
call npm.cmd install
if errorlevel 1 goto :fail
popd
:browser
rem Install Chromium if it is missing, e.g. when an earlier download failed.
if defined CHROMIUM_PATH goto :run
pushd "%HT%" || goto :fail
node -e "require('fs').accessSync(require('playwright').chromium.executablePath())" 2>nul
if errorlevel 1 (
  echo Installing the Chromium browser...
  call npx.cmd playwright install chromium
  if errorlevel 1 goto :fail
)
popd
:run
node "%HT%bin\har-tester.js" %*
set "RC=%errorlevel%"
echo.
pause
exit /b %RC%
:fail
echo Install failed - check your internet connection and that Node.js is installed.
pause
exit /b 2
