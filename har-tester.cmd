@echo off
rem Drag a .har file onto this file (or run: har-tester.cmd path\to\file.har)
cd /d "%~dp0"
if "%~1"=="" (
  echo Drag a .har file onto har-tester.cmd, or run: har-tester.cmd "path\to\file.har"
  pause
  exit /b 2
)
if not exist node_modules\playwright (
  echo First run: installing...
  call npm.cmd install || goto :fail
  call npx.cmd playwright install chromium || goto :fail
)
node bin\har-tester.js %*
echo.
pause
exit /b %errorlevel%
:fail
echo Install failed - check your internet connection and that Node.js is installed.
pause
exit /b 2
