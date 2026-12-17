@echo off
setlocal
cd /d "%~dp0"
python -B scripts\serve_asuna.py --atelier %*
if errorlevel 1 pause
