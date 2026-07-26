# Keeps the TimeboPrint Vite dev server running at http://127.0.0.1:5173 at all times.
# Started at logon by the "TimeboPrintServer" scheduled task (via start-timeboprint.vbs).
# If the dev server ever exits/crashes, this loop restarts it after a short delay.

$ErrorActionPreference = 'Continue'
$appDir = 'C:\Users\filip\Desktop\Repositories\TimeboPrint\timeboprint'
$npm    = 'C:\Program Files\nodejs\npm.cmd'
$log    = Join-Path $appDir 'server.log'

Set-Location $appDir

while ($true) {
    "[{0}] starting dev server..." -f (Get-Date -Format s) | Out-File -FilePath $log -Append -Encoding utf8
    & $npm run dev *>> $log
    "[{0}] dev server exited (code $LASTEXITCODE); restarting in 3s" -f (Get-Date -Format s) | Out-File -FilePath $log -Append -Encoding utf8
    Start-Sleep -Seconds 3
}
