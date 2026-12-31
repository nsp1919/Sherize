@echo off
title BPO Project Services Loader
echo ===================================================
echo Starting BPO Project Components...
echo ===================================================

echo [1/3] Starting Client Portal on Localhost:5174...
start "Client Portal (React)" cmd /k "cd client_portal && npm run dev -- --port 5174 --strictPort"

echo [2/3] Starting Super Admin Portal on Localhost:5176...
start "Super Admin Portal (React)" cmd /k "cd super_admin_portal && npm run dev -- --port 5176 --strictPort"

echo [3/3] Starting Human BPO Main App on Chrome...
start "Human BPO (Flutter Web)" cmd /k "cd human_bpo && start http://localhost:5175 && flutter run -d web-server --web-hostname localhost --web-port 5175"

echo.
echo All components are starting up in separate windows.
echo You can close this window.
pause
