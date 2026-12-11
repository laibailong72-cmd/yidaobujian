param([string]$Destination,[string]$SourceRoot,[switch]$DownloadOnly)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if($env:OS -ne 'Windows_NT'){throw 'Desktop installation requires Windows. Load browser-extension manually on other systems.'}
if(-not $Destination){if(Test-Path -LiteralPath 'D:\'){$Destination='D:\Apps\yidaobujian'}else{$Destination=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Apps\yidaobujian'}}
$Destination=[IO.Path]::GetFullPath($Destination)
$marker=Join-Path $Destination '.yidaobujian-install.json'
if((Test-Path -LiteralPath $Destination) -and @(Get-ChildItem -LiteralPath $Destination -Force).Count -gt 0 -and -not(Test-Path -LiteralPath $marker)){throw 'Target is not a managed installation. Choose an empty directory; no files were overwritten.'}
New-Item -ItemType Directory -Path $Destination -Force | Out-Null
$staging=Join-Path $Destination '.setup-download'
if(-not $SourceRoot){
 New-Item -ItemType Directory -Path $staging -Force | Out-Null
 [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
 $zip=Join-Path $staging 'source.zip'
 Invoke-WebRequest -Uri 'https://github.com/laibailong72-cmd/yidaobujian/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing -TimeoutSec 300
 Expand-Archive -LiteralPath $zip -DestinationPath $staging -Force
 $SourceRoot=Join-Path $staging 'yidaobujian-main'
}
$SourceRoot=[IO.Path]::GetFullPath($SourceRoot)
if($SourceRoot -eq $Destination){throw 'Source and destination must differ. For an existing checkout run scripts/install.ps1 directly.'}
if(-not(Test-Path -LiteralPath (Join-Path $SourceRoot 'scripts\install.ps1'))){throw 'Source archive is incomplete.'}
# Only tracked project files are distributed; never overwrite local runtime or user state.
function Copy-Project([string]$from,[string]$to){
 New-Item -ItemType Directory -Path $to -Force | Out-Null
 foreach($item in Get-ChildItem -LiteralPath $from -Force){
  if($item.Name -in @('.git','node_modules','runtime','cache','work','outputs','.setup-download','.yidaobujian-install.json')){continue}
  $target=Join-Path $to $item.Name
  if($item.PSIsContainer){Copy-Project $item.FullName $target}else{Copy-Item -LiteralPath $item.FullName -Destination $target -Force}
 }
}
Copy-Project $SourceRoot $Destination
@{project='yidaobujian';repository='https://github.com/laibailong72-cmd/yidaobujian';updated=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content -LiteralPath $marker -Encoding UTF8
if(-not $DownloadOnly){& (Join-Path $Destination 'scripts\install.ps1');if($LASTEXITCODE -ne 0){throw 'Runtime setup failed.'}}
Write-Host ('Project directory: '+$Destination)
Write-Host 'Use start.cmd to launch. Load browser-extension manually in Chrome/Edge.'
