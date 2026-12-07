@echo off
title VisionHR - AI Service & Cloudflare Tunnel
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-ai-tunnel.ps1"
if errorlevel 1 (
    echo.
    echo Da xay ra loi. Nhan phim bat ky de dong...
    pause >nul
)

