@echo off
setlocal
set "EXE=%~dp0desktop\bin\Release\net8.0-windows10.0.19041.0\BetiMusic.exe"

if not exist "%EXE%" (
  echo BetiMusic.exe belum di-build. Menjalankan build sekarang...
  dotnet build "%~dp0desktop\BetiMusic.csproj" -c Release
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

start "" "%EXE%" %*
exit /b 0
