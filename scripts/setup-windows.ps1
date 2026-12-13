# Run from a trusted checkout with PowerShell 7.3+ and an authenticated GitHub CLI.
param([switch]$OfflineNative)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($PSVersionTable.PSVersion -lt [version]'7.3') { throw 'PowerShell 7.3+ required' }
Set-Location (Join-Path $PSScriptRoot '..')
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node.split('.')[0]") -ne 'win32-x64-24') { throw 'Use Windows x64 Node.js 24' }
$repo = 'oz-coden/Simpresentary'
$head = git rev-parse HEAD
$source = 'packages/tools/native/ntfs.cc'
$dest = 'packages/tools/native/win32-x64'
function Confirm-SimpresentaryArtifact([string]$Directory) {
  $m = Get-Content -LiteralPath (Join-Path $Directory 'manifest.json') -Raw | ConvertFrom-Json
  $digest = (Get-FileHash -LiteralPath (Join-Path $Directory 'ntfs.node') -Algorithm SHA256).Hash
  if ($m.commit -ne $head -or $m.napi -ne 8 -or $m.node -ne '24.22.3' -or $m.source -ne (Get-FileHash $source).Hash -or $m.binary -ne $digest) {
    throw 'Wrong commit, ABI, build version or SHA-256. Check the successful push run for this HEAD.'
  }
  Write-Host "Verified $head $digest"
}
if (!$OfflineNative -and !(Test-Path -LiteralPath $dest)) {
  $run = gh run list -R $repo --workflow verify.yml --event push --commit $head --status success --limit 1 --json databaseId --jq '.[0].databaseId'
  if (!$run) { throw 'No successful push run for this HEAD' }
  $stage = Join-Path (Split-Path $dest) ([guid]::NewGuid().ToString())
  New-Item -ItemType Directory $stage | Out-Null
  try {
    gh run download $run -R $repo -n win32-x64 -D $stage
    Confirm-SimpresentaryArtifact $stage
    [IO.Directory]::Move((Resolve-Path $stage).Path, (Join-Path $PWD $dest))
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
  }
}
Confirm-SimpresentaryArtifact $dest
npm.cmd ci --ignore-scripts
npx.cmd --no-install playwright install chromium
npm.cmd run build
node packages/tools/dist/cli.js validate --project examples/phase4/project.json --json
