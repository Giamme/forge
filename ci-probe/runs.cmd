cd tests
python -m unittest -v test_harness_processes.WholeRunTests
cd ..\ci-probe
python -m unittest -v probe_person
exit /b %ERRORLEVEL%
