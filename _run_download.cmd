@echo off
cd /d "F:\colobot new"
node "_download_colobot_assets.js" > "_download_log.txt" 2>&1
echo EXIT=%ERRORLEVEL%>> "_download_log.txt"
