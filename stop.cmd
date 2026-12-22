@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File ".\scripts\station.ps1" stop
if errorlevel 1 pause
