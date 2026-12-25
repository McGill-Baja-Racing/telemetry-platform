@echo off
where git >nul 2>&1 || (echo Git is missing, or not on the PATH. Install it from https://git-scm.com/downloads/win with the default choices, then try again.& pause & exit /b 1)
rem Git runs the script with its own shell, wherever it is installed. All on one line: Update
rem replaces this file, and Windows must not read on in the new one.
git -C "%~dp0." -c alias.laptop="!sh laptop/laptop.sh" laptop %* || pause & exit /b
