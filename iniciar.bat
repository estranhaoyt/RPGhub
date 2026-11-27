@echo off
rem Arranca o programa de desktop do Gestor de campanhas de RPG (duplo clique). Na primeira vez instala e compila.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Precisas de instalar o Node.js ^(versao 20 ou superior^): https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo A instalar as dependencias ^(so na primeira vez^)...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
if not exist dist-server\main.js (
  echo A compilar ^(so na primeira vez^)...
  call npm run build
  if errorlevel 1 ( pause & exit /b 1 )
)
call npm run desktop
echo.
echo O programa terminou.
pause
