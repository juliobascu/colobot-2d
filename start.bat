@echo off
cd /d "%~dp0"
echo Abriendo Colobot 2D...
node server.js
if errorlevel 1 (
  echo.
  echo ERROR: Necesitas Node.js instalado.
  echo Descarga: https://nodejs.org/
  pause
)
