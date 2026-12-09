@echo off
REM ============================================================
REM  Ingesta A3ERP - trabajo GRANDE DIARIO
REM  Maestros + reconciliacion COMPLETA (todo el historico) de
REM  las 3 empresas en serie. Deja la app cuadrada cada dia.
REM  El incremental de cada 30 min sube lo nuevo entre medias.
REM  Programado para las 22:00, todos los dias.
REM ============================================================
setlocal enableextensions enabledelayedexpansion
cd /d "%~dp0.."

if not exist logs mkdir logs

for /f %%i in ('node -e "process.stdout.write(new Date().toISOString().slice(0,10))"') do set "HOY=%%i"
set "LOG=logs\ingesta-diaria-%HOY%.log"
set "FALLOS="

echo. >> "%LOG%"
echo ============================================================ >> "%LOG%"
echo [%DATE% %TIME%] INICIO ingesta GRANDE DIARIA (SF, FUX, DOT) >> "%LOG%"

call :correr SF  maestros:sf
call :correr SF  reconciliacion
call :correr SF  pedidos:sf
call :correr SF  lineas:sf
call :correr SF  ofertas:sf
call :correr SF  clientes:sf
call :correr SF  cobros:sf
call :correr FUX maestros:fux
call :correr FUX reconciliacion:fux
call :correr FUX pedidos:fux
call :correr FUX lineas:fux
call :correr FUX ofertas:fux
call :correr FUX clientes:fux
call :correr FUX cobros:fux
call :correr DOT maestros:dot
call :correr DOT reconciliacion:dot
call :correr DOT pedidos:dot
call :correr DOT lineas:dot
call :correr DOT ofertas:dot
call :correr DOT clientes:dot
call :correr DOT cobros:dot

if defined FALLOS (
  echo [%DATE% %TIME%] FALLARON:!FALLOS! >> "%LOG%"
  call node --env-file=.env src/notificar.mjs --modo grande --ok false --empresa "!FALLOS!" --detalle "Fallo la ingesta GRANDE DIARIA en:!FALLOS!. Revisar logs\ingesta-diaria-%HOY%.log en el PC."
) else (
  echo [%DATE% %TIME%] OK: las 3 empresas reconciliadas sin errores. >> "%LOG%"
)

echo [%DATE% %TIME%] FIN ingesta GRANDE DIARIA. >> "%LOG%"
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
