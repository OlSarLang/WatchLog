@echo off
cd /d "%~dp0"
echo Building the app...
call npm --prefix .. run build
python -m pip install --quiet -r requirements.txt
python app.py
pause
