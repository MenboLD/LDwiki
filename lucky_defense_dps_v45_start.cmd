@echo off
chcp 65001 > nul
cd /d "%~dp0"
start "" http://127.0.0.1:8765/lucky_defense_dps_v45_page.html
py -3 -m http.server 8765 --bind 127.0.0.1
