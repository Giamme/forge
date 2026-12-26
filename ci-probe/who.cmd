whoami /groups | findstr /C:"Mandatory Label" /C:"Administrators"
whoami /priv
python -c "import os; os.symlink('a', 'b')"
python -c "import os; p = os.path.join(os.environ['TEMP'], 'x' * 120, 'y' * 120); os.makedirs(p); open(os.path.join(p, 'z' * 60), 'w')"
powershell -NoProfile -Command "Get-ExecutionPolicy"
exit /b 0
