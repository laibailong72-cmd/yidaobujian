param([Parameter(Mandatory=$true)][string]$SkillsDirectory)
$ErrorActionPreference='Stop'
$source=Join-Path (Split-Path -Parent $PSScriptRoot) 'skills\yidaobujian'
$target=Join-Path $SkillsDirectory 'yidaobujian'
if(Test-Path -LiteralPath $target){throw 'Skill already exists; inspect or back it up before replacing it.'}
New-Item -ItemType Directory -Path $SkillsDirectory -Force | Out-Null
Copy-Item -LiteralPath $source -Destination $target -Recurse
Write-Host ('Installed skill: '+$target)
Write-Host 'Reload your agent skill list if required by that agent.'
