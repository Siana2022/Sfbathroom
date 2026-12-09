@echo off
REM ============================================================
REM  Ingesta A3ERP - modo INCREMENTAL (ventana corta: ~3 dias)
REM  Solo ventas de las 3 empresas. Pensado para correr cada
REM  30 minutos: sube lo nuevo o lo corregido de los ultimos
REM  dias y refresca la vista de la app. Es seguro repetirlo:
REM  cargar_ventas reemplaza el rango, no duplica. NO carga
REM  maestros (eso lo hace la diaria).
REM ============================================================
setlocal enableextensions enabledelayedexpansion
cd /d "%~dp0.."

if not exist logs mkdir logs

for /f %%i in ('node -e "process.stdout.write(new Date().toISOString().slice(0,10))"') do set "HOY=%%i"
set "LOG=logs\ingesta-incremental-%HOY%.log"
set "FALLOS="

echo. >> "%LOG%"
echo ------------------------------------------------------------ >> "%LOG%"
echo [%DATE% %TIME%] INICIO incremental (SF, FUX, DOT) >> "%LOG%"

call :correr SF  incremental:sf
call :correr SF  pedidos3:sf
call :correr SF  lineas3:sf
call :correr SF  ofertas:dias
call :correr FUX incremental:fux
call :correr FUX pedidos3:fux
call :correr FUX lineas3:fux
call :correr FUX ofertas:dias
call :correr DOT incremental:dot
call :correr DOT pedidos3:dot
call :correr DOT lineas3:dot
call :correr DOT ofertas:dias

if defined FALLOS (
  echo [%DATE% %TIME%] FALLARON:!FALLOS! >> "%LOG%"
  call node --env-file=.env src/notificar.mjs --modo incremental --ok false --empresa "!FALLOS!" --detalle "Fallo la ingesta INCREMENTAL en:!FALLOS!. Revisar logs\ingesta-incremental-%HOY%.log en el PC."
) else (
  echo [%DATE% %TIME%] OK: las 3 empresas al dia. >> "%LOG%"
)

echo [%DATE% %TIME%] FIN incremental. >> "%LOG%"
endlocal
exit /b 0

:correr
echo. >> "%LOG%"
echo ----- [%DATE% %TIME%] empresa=%1 modo=%2 ----- >> "%LOG%"
call npm run %2 >> "%LOG%" 2>&1
if errorlevel 1 (
  set "FALLOS=!FALLOS! %1"
  echo [%DATE% %TIME%] ERROR en %1 (%2) >> "%LOG%"
) else (
  echo [%DATE% %TIME%] %1 OK >> "%LOG%"
)
exit /b 0
