# Run once on a trusted build host with VS 2022 C++ and the Windows SDK.
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or (node -p process.arch) -ne 'x64') { throw 'Windows x64 required' }
Set-Location (Join-Path $PSScriptRoot '..')
$base = (Resolve-Path packages/tools/native).Path
$out = Join-Path $base 'win32-x64'
$source = Join-Path $base 'ntfs.cc'
$vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'MSVC x64 required' }
Import-Module "$vs\Common7\Tools\Microsoft.VisualStudio.DevShell.dll"
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64'
$version = '24.22.3'
$url = "https://nodejs.org/dist/v$version"
$sha = (Invoke-WebRequest -Uri "$url/SHASUMS256.txt").Content
if ($sha -is [byte[]]) { $sha = [Text.Encoding]::UTF8.GetString($sha) }
New-Item -Force -ItemType Directory $out | Out-Null
$temp = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
$commit = git rev-parse HEAD
Push-Location $temp
try {
  $archive = "node-v$version-headers.tar.gz"
  foreach ($path in @($archive,'win-x64/node.lib')) {
    $name = Split-Path $path -Leaf
    Invoke-WebRequest -Uri "$url/$path" -OutFile $name
    $hash = (Get-FileHash $name).Hash
    if ($sha -notmatch "(?im)^$hash\s+$([regex]::Escape($path))\s*$") { throw "Digest mismatch $name" }
  }
  tar -xf $archive
  if ($LASTEXITCODE) { throw 'header extraction failed' }
  cl.exe /LD /O2 /MT /EHsc /std:c++17 /DNAPI_VERSION=8 /D_WIN32_WINNT=0x0A00 "/Inode-v$version/include/node" $source node.lib advapi32.lib /link /OUT:ntfs.node
  if ($LASTEXITCODE) { throw 'native build failed' }
  Copy-Item ntfs.node $out -Force
  $manifest = [ordered]@{ commit=$commit; node=$version; napi=8; msvc=$env:VCToolsVersion; sdk=$env:WindowsSDKVersion; source=(Get-FileHash $source).Hash.ToLowerInvariant(); binary=(Get-FileHash ntfs.node).Hash.ToLowerInvariant() }
  $manifest | ConvertTo-Json | Set-Content "$out/manifest.json" -Encoding utf8NoBOM
  $manifest | ConvertTo-Json
} finally {
  Pop-Location
  Remove-Item -Recurse -Force $temp
}
