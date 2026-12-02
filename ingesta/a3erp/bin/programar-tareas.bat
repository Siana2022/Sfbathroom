@echo off
REM ============================================================
REM  Crea (o reemplaza) las tareas programadas de la ingesta.
REM  Ejecutar como ADMINISTRADOR (boton derecho > Ejecutar como admin).
REM
REM   - Ingesta INCREMENTAL : cada 30 minutos (sube lo nuevo)
REM   - Ingesta GRANDE DIARIA: todos los dias 22:00 (reconciliacion
REM                            completa + maestros; deja todo cuadrado)
REM
REM  La antigua tarea SEMANAL ya no hace falta: la diaria hace lo
REM  grande cada dia. Este script la borra si existe.
REM ============================================================
setlocal
set "DIR=%~dp0"

set "TAREA_INCREMENTAL=sfbathroom-Ingesta-Incremental"
set "TAREA_DIARIA=sfbathroom-Ingesta-Diaria"
set "TAREA_SEMANAL=sfbathroom-Ingesta-Semanal"

echo Creando tarea INCREMENTAL (%TAREA_INCREMENTAL%) -^> cada 30 minutos ...
schtasks /Create /TN "%TAREA_INCREMENTAL%" /TR "\"%DIR%ingesta-incremental.bat\"" /SC MINUTE /MO 30 /F

echo Creando tarea GRANDE DIARIA (%TAREA_DIARIA%) -^> todos los dias 22:00 ...
schtasks /Create /TN "%TAREA_DIARIA%" /TR "\"%DIR%ingesta-diaria.bat\"" /SC DAILY /ST 22:00 /F

echo Retirando la antigua tarea SEMANAL (%TAREA_SEMANAL%) si existe ...
schtasks /Delete /TN "%TAREA_SEMANAL%" /F 2>nul

echo.
echo Tareas registradas. Comprobacion:
schtasks /Query /TN "%TAREA_INCREMENTAL%"
schtasks /Query /TN "%TAREA_DIARIA%"

echo.
echo Para lanzar una prueba AHORA mismo (sin esperar a la hora):
echo    schtasks /Run /TN "%TAREA_INCREMENTAL%"
echo    schtasks /Run /TN "%TAREA_DIARIA%"
echo Para borrarlas:
echo    schtasks /Delete /TN "%TAREA_INCREMENTAL%" /F
echo    schtasks /Delete /TN "%TAREA_DIARIA%" /F
endlocal
pause
