@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules" (
  echo 正在安装依赖...
  call npm install
)

if not exist "dist\index.html" (
  echo 正在构建前端...
  call npm run build
)

echo 启动 韵镜 RhymeLens ...
node server/serve.mjs --open
