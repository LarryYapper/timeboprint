# Keeps the TimeboPrint companion server and UI running at http://localhost:5173 at all times.
# Started at logon by the "TimeboPrintServer" scheduled task (via start-timeboprint.vbs).
# If the server ever exits/crashes, this loop restarts it after a short delay.

$ErrorActionPreference = 'Continue'
$repoRoot = Split-Path -Parent $PSScriptRoot
$appDir = Join-Path $repoRoot 'timeboprint'
$node   = 'C:\Program Files\nodejs\node.exe'
$npm    = 'C:\Program Files\nodejs\npm.cmd'
$log    = Join-Path $appDir 'server.log'

Set-Location $appDir
$env:PORT = '5173'

while ($true) {
    if (-not (Test-Path (Join-Path $appDir 'dist\index.html'))) {
        "[{0}] building production bundle..." -f (Get-Date -Format s) | Out-File -FilePath $log -Append -Encoding utf8
        & $npm run build *>> $log
    }
    "[{0}] starting TimeboPrint server on http://localhost:5173..." -f (Get-Date -Format s) | Out-File -FilePath $log -Append -Encoding utf8
    & $node server/index.ts *>> $log
    "[{0}] server exited (code $LASTEXITCODE); restarting in 3s" -f (Get-Date -Format s) | Out-File -FilePath $log -Append -Encoding utf8
    Start-Sleep -Seconds 3
}
