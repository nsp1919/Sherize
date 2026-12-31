@echo off
title Human BPO - Worker App
echo Starting Human BPO Worker App...
cd /d "%~dp0human_bpo"
start http://localhost:5175
flutter run -d web-server --web-hostname localhost --web-port 5175
pause
