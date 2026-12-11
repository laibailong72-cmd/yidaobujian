param([switch]$CheckOnly,[switch]$Offline)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$repo=Split-Path -Parent $PSScriptRoot
$runtime=Join-Path $repo 'desktop\runtime'
$downloadCache=Join-Path $repo 'desktop\cache\setup'
$node=Join-Path $runtime 'node.exe'
if($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem){throw 'Requires 64-bit Windows 10/11. Browser extension can be installed separately.'}
if($CheckOnly){if(-not(Test-Path -LiteralPath $node)){throw 'Run install.cmd first.'}; & $node (Join-Path $PSScriptRoot 'doctor.cjs');exit $LASTEXITCODE}
New-Item -ItemType Directory -Path $runtime,$downloadCache -Force | Out-Null
$env:TEMP=$downloadCache;$env:TMP=$downloadCache;$env:npm_config_cache=Join-Path $downloadCache 'npm'
function Get-VerifiedFile([string]$url,[string]$target,[string]$hash){
 if(Test-Path -LiteralPath $target){if((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $hash){return}}
 if($Offline){throw ('Missing verified download in offline mode: '+$target)}
 Write-Host ('Downloading '+$url)
 $partial=$target+'.partial'
 Invoke-WebRequest -Uri $url -OutFile $partial -UseBasicParsing -TimeoutSec 900
 if((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $hash){throw ('SHA256 mismatch: '+$url)}
 Move-Item -LiteralPath $partial -Destination $target -Force
}
$nodeVersion='24.24.0'
$nodeArchive=Join-Path $downloadCache ('node-v'+$nodeVersion+'-win-x64.zip')
$nodeReady=$false
if(Test-Path -LiteralPath $node){try{$nodeReady=((& $node -p 'process.versions.node').Trim() -eq $nodeVersion)}catch{}}
if(-not $nodeReady){
 Get-VerifiedFile ('https://nodejs.org/dist/v'+$nodeVersion+'/node-v'+$nodeVersion+'-win-x64.zip') $nodeArchive '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
 $unpack=Join-Path $downloadCache 'node-unpacked'
 Expand-Archive -LiteralPath $nodeArchive -DestinationPath $unpack -Force
 Copy-Item -Path (Join-Path $unpack ('node-v'+$nodeVersion+'-win-x64\*')) -Destination $runtime -Recurse -Force
}
$env:PATH=$runtime+';'+$env:PATH
$ffmpeg=Join-Path $runtime 'ffmpeg.exe';$ffprobe=Join-Path $runtime 'ffprobe.exe'
$ffReady=$false
if((Test-Path -LiteralPath $ffmpeg) -and (Test-Path -LiteralPath $ffprobe)){
 & $ffmpeg -version 2>$null | Out-Null;$f1=$LASTEXITCODE
 & $ffprobe -version 2>$null | Out-Null;$ffReady=($f1 -eq 0 -and $LASTEXITCODE -eq 0)
}
if(-not $ffReady){
 $base='https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
 $hashFile=Join-Path $downloadCache 'ffmpeg-release.sha256'
 if(-not $Offline){Invoke-WebRequest -Uri ($base+'.sha256') -OutFile $hashFile -UseBasicParsing -TimeoutSec 60}
 if(-not(Test-Path -LiteralPath $hashFile)){throw 'Missing FFmpeg checksum. Connect to the Internet for the first install.'}
 $hash=[regex]::Match((Get-Content -LiteralPath $hashFile -Raw),'[a-fA-F0-9]{64}').Value
 if(-not $hash){throw 'Invalid FFmpeg checksum response.'}
 $archive=Join-Path $downloadCache 'ffmpeg-release-essentials.zip'
 Get-VerifiedFile $base $archive $hash
 $unpack=Join-Path $downloadCache 'ffmpeg-unpacked'
 Expand-Archive -LiteralPath $archive -DestinationPath $unpack -Force
 $bins=@(Get-ChildItem -LiteralPath $unpack -Filter ffmpeg.exe -Recurse -File)
 if($bins.Count -ne 1){throw 'Unexpected FFmpeg archive layout.'}
 Copy-Item -LiteralPath $bins[0].FullName -Destination $ffmpeg -Force
 Copy-Item -LiteralPath (Join-Path $bins[0].DirectoryName 'ffprobe.exe') -Destination $ffprobe -Force
 $upstream=Split-Path -Parent $bins[0].DirectoryName
 $notices=Join-Path $runtime 'ffmpeg-notices';New-Item -ItemType Directory -Path $notices -Force | Out-Null
 Get-ChildItem -LiteralPath $upstream -File | Where-Object {$_.Name -match 'LICENSE|COPYING|README'} | Copy-Item -Destination $notices -Force
}
$dependency=Join-Path $repo 'node_modules\playwright-core\package.json'
$pwReady=$false
if(Test-Path -LiteralPath $dependency){$pwReady=((Get-Content -LiteralPath $dependency -Raw|ConvertFrom-Json).version -eq '1.64.0')}
if(-not $pwReady){
 if($Offline){throw 'Missing playwright-core. Connect for first install.'}
 $npm=Join-Path $runtime 'node_modules\npm\bin\npm-cli.js'
 Push-Location $repo
 try{
  if(Test-Path -LiteralPath (Join-Path $repo 'package-lock.json')){& $node $npm ci --omit=dev --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org}
  else{& $node $npm install --omit=dev --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org}
  if($LASTEXITCODE -ne 0){throw 'npm dependency installation failed.'}
 }finally{Pop-Location}
}
& $node (Join-Path $PSScriptRoot 'doctor.cjs')
if($LASTEXITCODE -ne 0){throw 'Setup completed partially. Read the check above (Edge may be missing).'}
Write-Host 'Ready. Double-click start.cmd to open the app.'
