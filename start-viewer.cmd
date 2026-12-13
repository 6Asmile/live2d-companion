@echo off
setlocal
cd /d "%~dp0"
python scripts\serve_asuna.py %*
if errorlevel 1 pause
