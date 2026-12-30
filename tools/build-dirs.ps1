# Run from the repository root with psutil 7.1.3 and PyInstaller 6.17.0 installed.
param([string]$Python = 'python')
& $Python -m PyInstaller --noconfirm --onedir --log-level WARN --distpath app/vendor --workpath .tools/build --specpath .tools --collect-data psutil --copy-metadata psutil tools/project_dirs.py
if ($LASTEXITCODE) { throw 'Failed to package project_dirs' }
