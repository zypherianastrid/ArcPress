@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ==================================================
echo   ArcPress Windows x64 NSIS Installer Builder
echo ==================================================
echo.

if not exist "node_modules" (
  echo [1/3] Installing frontend dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo ERROR: npm install failed.
    exit /b 1
  )
) else (
  echo [1/3] Frontend dependencies already present.
)

echo.
echo [2/3] Building Windows 11 Shell Extension ^(arcpress_shell.dll^)...
pushd "src-tauri\shell-ext"
cargo build --release
if errorlevel 1 (
  popd
  echo ERROR: Shell extension build failed.
  exit /b 1
)
popd

echo.
echo [3/3] Building ArcPress frontend, Rust core, and NSIS installer...
call npx.cmd tauri build --bundles nsis
if errorlevel 1 (
  echo ERROR: Tauri NSIS build failed.
  exit /b 1
)

echo.
echo ==================================================
echo   Build Complete!
echo ==================================================
dir /b "src-tauri\target\release\bundle\nsis\*.exe"
echo Output folder: "%~dp0src-tauri\target\release\bundle\nsis"
exit /b 0
