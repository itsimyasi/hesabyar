@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  =============================================
echo   حساب‌یار هوشمند (HesabYar) در حال اجراست...
echo   آدرس وب‌اپ: http://localhost:4000
echo  =============================================
echo.
if not exist "dist\server\index.js" (
  echo  در حال بیلد اولیه برنامه...
  call npm run build
)
start "" http://localhost:4000
call npm start
pause
