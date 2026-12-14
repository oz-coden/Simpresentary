# Browser acquisition is isolated from the Node runtime used by the application.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot '..')
if (!$env:SIMPRESENTARY_CHROMIUM) {
  if (!$env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT) { $env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT = '120000' }
  $stage = $null
  try {
    $installer = (Get-Command node.exe).Source
    $browser = node -p "require('playwright').chromium.executablePath()"
    if (!(Test-Path -LiteralPath $browser -PathType Leaf)) {
      if ((node -p "process.versions.node.split('.')[0]") -eq '26') {
        # Use the same pinned toolchain as the native build, without changing PATH.
        Write-Host 'Preparing a temporary Node 24.22.3 for Playwright download only'
        $base = 'https://nodejs.org/dist/v24.22.3'
        $stage = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
        $installer = Join-Path $stage.FullName 'node.exe'
        $sums = (Invoke-WebRequest -Uri "$base/SHASUMS256.txt" -TimeoutSec 60).Content
        if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
        Invoke-WebRequest -Uri "$base/win-x64/node.exe" -OutFile $installer -TimeoutSec 180
        $digest = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
        if ($sums -notmatch "(?im)^$digest\s+win-x64/node\.exe\s*$") { throw 'Node download SHA-256 mismatch' }
      }
      & $installer node_modules/playwright/cli.js install chromium --no-shell
    }
  } catch {
    Write-Warning 'Check TLS/proxy settings or set SIMPRESENTARY_CHROMIUM. See docs/windows.md. Local presentation is available with -SkipBrowser.'
    throw
  } finally {
    if ($stage) { Remove-Item -LiteralPath $stage.FullName -Recurse -Force }
  }
}
Write-Host 'Launching Chromium with the installed runtime'
node --input-type=module -e "import {launchBrowser} from './packages/tools/dist/index.js'; const browser=await launchBrowser(); console.log(process.version, browser.version()); await browser.close()"
node packages/tools/dist/cli.js validate --project examples/phase4/project.json --json
