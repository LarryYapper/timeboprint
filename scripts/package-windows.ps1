param(
  [string]$Version = '1.0.0',
  [switch]$SkipInstaller
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $repoRoot 'timeboprint'
$desktopProj = Join-Path $repoRoot 'desktop\windows\TimeboPrint.Desktop\TimeboPrint.Desktop.csproj'
$distRoot = Join-Path $repoRoot 'dist'
$stageDir = Join-Path $distRoot 'TimeboPrint-Windows-x64'
$zipPath = Join-Path $distRoot 'TimeboPrint-Windows-x64.zip'

Write-Host "==> Building TimeboPrint web bundle..."
Push-Location $webDir
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
}

if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

Write-Host "==> Publishing Windows Desktop shell ($Version)..."
dotnet publish $desktopProj `
  -c Release `
  -r win-x64 `
  --self-contained true `
  -p:PublishSingleFile=true `
  -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:Version=$Version `
  -o $stageDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }

Write-Host "==> Staging bundled Node runtime and server files..."
$nodeCmd = (Get-Command node -ErrorAction Stop).Source
$runtimeDir = Join-Path $stageDir 'runtime'
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
Copy-Item -Path $nodeCmd -Destination (Join-Path $runtimeDir 'node.exe') -Force

$appStage = Join-Path $stageDir 'app'
New-Item -ItemType Directory -Force -Path $appStage | Out-Null
Copy-Item -Path (Join-Path $webDir 'package.json') -Destination (Join-Path $appStage 'package.json') -Force
Copy-Item -Path (Join-Path $webDir 'dist') -Destination (Join-Path $appStage 'dist') -Recurse -Force
Copy-Item -Path (Join-Path $webDir 'server') -Destination (Join-Path $appStage 'server') -Recurse -Force
Copy-Item -Path (Join-Path $webDir 'shared') -Destination (Join-Path $appStage 'shared') -Recurse -Force

# Strip test files from shipped runtime bundle
Get-ChildItem -Path $appStage -Recurse -Filter '*.test.ts' | Remove-Item -Force

if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Write-Host "==> Creating portable archive $zipPath..."
Compress-Archive -Path "$stageDir\*" -DestinationPath $zipPath -CompressionLevel Optimal

if (-not $SkipInstaller) {
  $iscc = (Get-Command iscc -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
  if (-not $iscc) {
    $candidate = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
    if (Test-Path $candidate) { $iscc = $candidate }
  }
  if ($iscc) {
    Write-Host "==> Compiling Inno Setup installer..."
    & $iscc "/DMyAppVersion=$Version" (Join-Path $repoRoot 'scripts\windows\TimeboPrint.iss')
    if ($LASTEXITCODE -ne 0) { throw "ISCC failed with exit code $LASTEXITCODE" }
  } else {
    Write-Warning "Inno Setup (iscc) not found locally; skipped .exe compilation (portable zip created)."
  }
}

Write-Host "==> Done! Artifacts in $distRoot"
