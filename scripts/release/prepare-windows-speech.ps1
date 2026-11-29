# Resolve speech PE imports against the pinned payload and compiler-selected
# Microsoft redistributables. Installed System32 C++ runtimes are not evidence.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BundleDirectory,[Parameter(Mandatory=$true)][string]$CMakeCache)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$bundle=(Resolve-Path -LiteralPath $BundleDirectory).Path
$line=@(Get-Content -LiteralPath $CMakeCache | Where-Object { $_ -match '^CMAKE_LINKER:FILEPATH=' })
if ($line.Count -ne 1) { throw 'Missing selected MSVC linker' }
$link=($line[0] -split '=',2)[1] -replace '/','\'
if ($link -notmatch '^(.*)\\VC\\Tools\\MSVC\\([^\\]+)\\bin\\Hostx64\\x64\\link.exe$') { throw 'Expected the selected x64 MSVC toolchain' }
$studio=$Matches[1]; $compiler=$Matches[2]
$dumpbin=Join-Path (Split-Path -Parent $link) 'dumpbin.exe'
$revision=(Get-Content -LiteralPath (Join-Path $studio 'VC/Auxiliary/Build/Microsoft.VCRedistVersion.default.txt') -Raw).Trim()
if ($revision -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid redistributable revision' }
$runtimeFiles=@{}
foreach ($group in Get-ChildItem -LiteralPath (Join-Path $studio "VC/Redist/MSVC/$revision/x64") -Directory) {
 if ($group.Name -notmatch '^Microsoft\.VC\d+\.(CRT|OpenMP)$') { continue }
 foreach ($dll in Get-ChildItem -LiteralPath $group.FullName -File -Filter '*.dll') {
  if ($runtimeFiles.ContainsKey($dll.Name)) { throw 'Ambiguous redistributable' }
  $runtimeFiles[$dll.Name]=$dll.FullName
 }
}
$system=@('kernel32.dll','kernelbase.dll','ntdll.dll','advapi32.dll','shell32.dll','shlwapi.dll','user32.dll','userenv.dll','gdi32.dll','ole32.dll','oleaut32.dll','ws2_32.dll','bcrypt.dll','crypt32.dll','secur32.dll','rpcrt4.dll','msvcrt.dll','ucrtbase.dll','version.dll','winmm.dll','psapi.dll','normaliz.dll','cfgmgr32.dll','dxgi.dll','d3d12.dll','setupapi.dll')
$queue=[Collections.Generic.Queue[string]]::new()
foreach ($entry in @('whisper/whisper-cli.exe','whisper/offgrid-whisper-worker.exe','piper/piper.exe')) { $queue.Enqueue($entry) }
$seen=@{}; $records=[Collections.Generic.List[object]]::new()
while ($queue.Count -gt 0) {
 $name=$queue.Dequeue()
 if ($seen.ContainsKey($name)) { continue }; $seen[$name]=$true
 $file=Join-Path $bundle $name
 $item=Get-Item -LiteralPath $file
 if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked speech runtime' }
 $output=& $dumpbin /nologo /dependents $file 2>&1
 if ($LASTEXITCODE -ne 0) { throw "Cannot inspect $name" }
 $dependencies=@($output | ForEach-Object { if ($_ -match '^\s+([A-Za-z0-9_.-]+\.dll)\s*$') { $Matches[1].ToLowerInvariant() } } | Sort-Object -Unique)
 if (!$dependencies.Count) { throw "Missing PE import information: $name" }
 foreach ($dependency in $dependencies) {
  if ($system -contains $dependency -or $dependency -match '^(api|ext)-ms-win-[a-z0-9-]+\.dll$') { continue }
  $relative=($name -split '/')[0]+'/'+$dependency; $target=Join-Path $bundle $relative
  if ($runtimeFiles.ContainsKey($dependency)) {
   $source=$runtimeFiles[$dependency]
   if (!(Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $source -Destination $target }
   if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $source).Hash) { throw "Wrong compiler redistributable: $dependency" }
  } elseif (!(Test-Path -LiteralPath $target -PathType Leaf)) { throw "Unresolved speech dependency: $name -> $dependency" }
  $queue.Enqueue($relative)
 }
 $records.Add([ordered]@{path=$name;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant();dependencies=$dependencies})
}
$manifest=[ordered]@{schema_version=1;compiler_revision=$compiler;redist_revision=$revision;files=@($records)}
[IO.File]::WriteAllText((Join-Path $bundle 'windows-dependencies.json'),($manifest | ConvertTo-Json -Depth 6)+"`n",[Text.UTF8Encoding]::new($false))
Write-Output "Speech PE dependency closure verified ($($records.Count) modules)"
