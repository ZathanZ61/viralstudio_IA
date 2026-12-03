@echo off
chcp 65001 >nul
title ViralStudio AI
cd /d "%~dp0"
echo.
echo  ==============================
echo    ViralStudio AI
echo  ==============================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [!] O Node.js nao foi encontrado.
  echo      Instale com:  winget install OpenJS.NodeJS.LTS
  echo      ou baixe em https://nodejs.org  e rode este arquivo de novo.
  echo.
  pause
  exit /b 1
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  if not exist "bin\ffmpeg.exe" (
    echo  [!] FFmpeg nao encontrado. Voce pode usar o app, mas NAO conseguira exportar videos.
    echo      Instale com:  winget install Gyan.FFmpeg
    echo      Depois feche esta janela e abra o INICIAR.bat novamente.
    echo.
  )
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo  Arquivo .env criado. Voce pode configurar as chaves de IA depois, dentro do app.
  echo.
)

set PORT_APP=3000
echo  Abrindo http://localhost:%PORT_APP%  (feche esta janela para encerrar o app)
echo.
start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:%PORT_APP%"
node server/index.js
echo.
echo  O servidor foi encerrado. Se apareceu um erro acima, copie a mensagem.
pause
