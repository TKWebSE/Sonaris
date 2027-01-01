@echo off
cd /d "%~dp0.."
node scripts/launch.js
if errorlevel 1 pause
