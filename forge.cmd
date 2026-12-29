@echo off
setlocal EnableExtensions
set "FORGE_SCRIPT=%~dp0forge"

if defined FORGE_BASH (
  if exist "%FORGE_BASH%" (
    set "BASH_EXE=%FORGE_BASH%"
    goto :run
  )
)

for %%P in (
  "%ProgramFiles%\Git\bin\bash.exe"
  "%ProgramFiles(x86)%\Git\bin\bash.exe"
  "%LocalAppData%\Programs\Git\bin\bash.exe"
) do (
  if exist "%%~P" (
    set "BASH_EXE=%%~P"
    goto :run
  )
)

for %%I in (bash.exe) do (
  if not "%%~$PATH:I"=="" call :check_bash "%%~$PATH:I" && goto :run
)

for %%I in (git.exe) do (
  if not "%%~$PATH:I"=="" (
    if exist "%%~dp$PATH:I..\bin\bash.exe" (
      set "BASH_EXE=%%~dp$PATH:I..\bin\bash.exe"
      goto :run
    )
    if exist "%%~dp$PATH:I..\usr\bin\bash.exe" (
      set "BASH_EXE=%%~dp$PATH:I..\usr\bin\bash.exe"
      goto :run
    )
  )
)

echo forge: Git Bash not found. Install Git for Windows or set FORGE_BASH. 1>&2
exit /b 127

:check_bash
set "CAND=%~1"
set "TEST=%CAND:\System32\bash.exe=%"
if not "%TEST%"=="%CAND%" exit /b 1
set "TEST=%CAND:\SysWOW64\bash.exe=%"
if not "%TEST%"=="%CAND%" exit /b 1
set "TEST=%CAND:\WindowsApps\=%"
if not "%TEST%"=="%CAND%" exit /b 1
set "BASH_EXE=%CAND%"
exit /b 0

:run
"%BASH_EXE%" "%FORGE_SCRIPT%" %*
set "CODE=%ERRORLEVEL%"
rem What Git Bash ends with when it could not start itself: bin/forge.js tells the same.
if "%CODE%"=="256" goto :not_started
if "%CODE%"=="-1073741502" goto :not_started
rem A signal ended it: 512 is Ctrl-C, 3840 a TERM.
if "%CODE%"=="512" exit /b 130
if "%CODE%"=="3840" exit /b 143
exit /b %CODE%

:not_started
echo forge: Git Bash could not start, and forge needs it. Codex's sandbox on Windows does not let it: run this outside of the sandbox. 1>&2
exit /b %CODE%
