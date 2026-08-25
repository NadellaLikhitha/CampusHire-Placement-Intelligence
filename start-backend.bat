@echo off
cd /d "%~dp0backend"
echo Installing/checking Node.js packages...
npm install
if errorlevel 1 (
    echo.
    echo npm install failed. Check your internet connection and Node.js installation.
    pause
    exit /b 1
)
echo.
echo Starting CampusHire...
npm start
pause
