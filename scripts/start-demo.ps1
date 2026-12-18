param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Backend = Join-Path $ProjectRoot 'backend'
$Python = Join-Path $Backend '.venv\Scripts\python.exe'
$NeedsSetup = -not (Test-Path (Join-Path $ProjectRoot 'node_modules')) -or
              -not (Test-Path $Python) -or
              -not (Test-Path (Join-Path $ProjectRoot '.env')) -or
              -not (Test-Path (Join-Path $Backend '.env'))

if ($NeedsSetup) {
  Write-Host 'First run detected. Installing dependencies and creating local configuration...' -ForegroundColor Cyan
  & (Join-Path $PSScriptRoot 'setup-demo.ps1')
}

if (-not (Test-Path $Python)) { throw 'Backend setup did not complete. Review the setup error above.' }

Set-Location -LiteralPath $ProjectRoot
$env:VITE_LOCAL_GATEWAY = '1'
$env:PARKPREDICT_SERVE_UI = '1'
Write-Host 'Building ParkPredict...'
npm.cmd run build
if ($LASTEXITCODE) { throw 'Frontend build failed.' }
Write-Host 'Open http://127.0.0.1:8000 in your browser. Press Ctrl+C to stop.'
Write-Host 'Sensor diagnostics: http://127.0.0.1:8000/api/iot/health'
& $Python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
if ($LASTEXITCODE) { throw 'Gateway failed to start. Check port 8000.' }
