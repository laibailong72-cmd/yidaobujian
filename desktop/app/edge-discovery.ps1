$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$found = [Collections.Generic.List[string]]::new()
function Add-Candidate([string]$value) {
    if ($value) {
        $value = [Environment]::ExpandEnvironmentVariables($value.Trim())
        if ($value -match '^"([^"]+)"') { $value = $matches[1] }
        $value = $value -replace ',\s*-?\d+\s*$', ''
        if ($value -match '(?i)msedge\.exe$') { $found.Add($value) }
        else {
            $parent = Split-Path -Path $value -Parent
            if ($parent) { $found.Add((Join-Path $parent 'App\msedge.exe')); $found.Add((Join-Path $parent 'Application\msedge.exe')) }
        }
    }
}
foreach ($hive in @([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryHive]::LocalMachine)) {
    foreach ($view in @([Microsoft.Win32.RegistryView]::Registry64,[Microsoft.Win32.RegistryView]::Registry32)) {
        $base=$null;$key=$null
        try {
            $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey($hive,$view)
            $key=$base.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe')
            if($key){Add-Candidate ([string]$key.GetValue(''))}
        } finally {if($key){$key.Dispose()};if($base){$base.Dispose()}}
    }
}
Get-Process -Name msedge | ForEach-Object { Add-Candidate $_.Path }
$shell=New-Object -ComObject WScript.Shell
$folders=@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('CommonDesktopDirectory'),[Environment]::GetFolderPath('StartMenu'),[Environment]::GetFolderPath('CommonStartMenu'))
foreach($folder in $folders){
    if(!(Test-Path -LiteralPath $folder)){continue}
    Get-ChildItem -LiteralPath $folder -Filter '*Edge*.lnk' -File -Recurse | Select-Object -First 30 | ForEach-Object {
        try { Add-Candidate ($shell.CreateShortcut($_.FullName).TargetPath) } catch {}
    }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($found | Select-Object -Unique) -Compress))
