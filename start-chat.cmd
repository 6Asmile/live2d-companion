@echo off
setlocal
cd /d "%~dp0"
python -B scripts\serve_asuna.py --chat %*
if errorlevel 1 pause
