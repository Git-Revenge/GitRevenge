@echo off
rem Starts Git Revenge from cmd or PowerShell, and returns at once. --version and --help
rem print here instead: the app runs in this window, and is waited for.
if "%~1"=="--version" goto print
if "%~1"=="-v" goto print
if "%~1"=="--help" goto print
if "%~1"=="-h" goto print
start "" "%~dp0..\gitrevenge.exe" %*
exit /b
:print
"%~dp0..\gitrevenge.exe" %*
