@echo off
rem Build cv.exe (one-file) from cv.spec and output it to ..\bin\ (external executables live in bin/, not in src/).
rem Do not copy it to ..\src\cv.exe: that file serves old package versions and stays at the one of 1.0.103 (rule R-BIN-07).
rem Requires: pip install pyinstaller pywin32 (cv.py no longer needs the third-party docx2pdf package)
pushd "%~dp0"
python -m PyInstaller cv.spec --noconfirm --clean --distpath ..\bin
popd
pause
