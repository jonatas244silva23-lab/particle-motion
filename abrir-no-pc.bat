@echo off
title PARTICLE MOTION
cd /d %~dp0
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale em https://nodejs.org e tente de novo.
  pause
  exit /b
)
echo Abrindo PARTICLE MOTION em http://localhost:3000 ...
start "" http://localhost:3000
node backend\server.js
pause
