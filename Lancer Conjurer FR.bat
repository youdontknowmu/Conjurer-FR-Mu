@echo off
title Conjurer FR
cd /d "%~dp0"
rem Mise a jour (ignoree en cas de souci : la version actuelle demarre quand meme)
if exist .git git pull --ff-only
rem Dependances : premiere fois, ou apres une mise a jour qui en ajoute
call npm.cmd install --no-audit --no-fund
rem Port fixe (ignore un PORT reste defini dans la session)
set PORT=4300
rem Ouvre le navigateur quand le serveur a eu le temps de demarrer
start "" cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:4300/app/"
call npm.cmd run dev
pause
