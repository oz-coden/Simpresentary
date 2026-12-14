# Run from a trusted Git checkout with PowerShell 7.3+.
param([string]$NativeZip, [switch]$OfflineNative, [switch]$SkipBrowser)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($PSVersionTable.PSVersion -lt [version]'7.3') { throw 'PowerShell 7.3+ required' }
Set-Location (Join-Path $PSScriptRoot '..')
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node.split('.')[0]") -notin @('win32-x64-24','win32-x64-26')) { throw 'Use Windows x64 Node.js 24 or 26' }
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
if ($OfflineNative -and $NativeZip) { throw 'Choose an existing native installation or a ZIP' }
if ($NativeZip -and (Test-Path -LiteralPath $dest)) { throw "Move the previous $dest aside before installing a ZIP" }
if (!$OfflineNative -and !(Test-Path -LiteralPath $dest)) {
  $stage = Join-Path (Split-Path $dest) ([guid]::NewGuid().ToString())
  New-Item -ItemType Directory $stage | Out-Null
  try {
    if ($NativeZip) {
      $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $NativeZip).Path)
      try {
        if ($zip.Entries.Count -ne 2) { throw 'Expected only manifest.json and ntfs.node' }
        foreach ($name in @('manifest.json','ntfs.node')) {
          $entry = $zip.GetEntry($name)
          if (!$entry -or $entry.Length -gt 16MB) { throw "Invalid native ZIP entry $name" }
          [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $stage $name))
        }
      } finally { $zip.Dispose() }
    } else {
      if (!(Get-Command gh -ErrorAction SilentlyContinue)) {
        throw 'Download win32-x64.zip from the successful push run at this HEAD and pass -NativeZip PATH (docs/windows.md)'
      }
      $run = gh run list -R $repo --workflow verify.yml --event push --commit $head --status success --limit 1 --json databaseId --jq '.[0].databaseId'
      if (!$run) { throw 'No successful push run for this HEAD' }
      gh run download $run -R $repo -n win32-x64 -D $stage
    }
    Confirm-SimpresentaryArtifact $stage
    [IO.Directory]::Move((Resolve-Path $stage).Path, (Join-Path $PWD $dest))
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
  }
}
Confirm-SimpresentaryArtifact $dest
npm.cmd ci --ignore-scripts
npm.cmd run build
node packages/tools/dist/cli.js inspect --project examples/phase4/project.json --json | Out-Null
if ($SkipBrowser) {
  Write-Warning 'Headless rendering and browser tests require a separate Chromium setup.'
} else {
  if (!$env:SIMPRESENTARY_CHROMIUM) {
    if (!$env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT) { $env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT = '120000' }
    try {
      node node_modules/playwright/cli.js install chromium --no-shell
    } catch {
      throw 'Chromium download failed. Check TLS/proxy settings or set SIMPRESENTARY_CHROMIUM. See docs/windows.md. Local presentation is available with -SkipBrowser.'
    }
  }
  node --input-type=module -e "import {launchBrowser} from './packages/tools/dist/index.js'; const browser=await launchBrowser(); console.log('Chromium',browser.version()); await browser.close()"
  node packages/tools/dist/cli.js validate --project examples/phase4/project.json --json
}
