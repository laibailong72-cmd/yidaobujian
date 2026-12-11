param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$cache = Join-Path $root 'cache'
$launchLog = Join-Path $cache 'launcher.log'
$nodePath = Join-Path $root 'runtime\node.exe'
$launchMutex=$null
$mutexHeld=$false
try {
    $digest=[Security.Cryptography.SHA256]::Create()
    try{$mutexKey=[BitConverter]::ToString($digest.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($root).ToLowerInvariant()))).Replace('-','').Substring(0,24)}finally{$digest.Dispose()}
    $launchMutex=[Threading.Mutex]::new($false,('Local\yidaobujian-launch-'+$mutexKey))
    try{$mutexHeld=$launchMutex.WaitOne(30000)}catch [Threading.AbandonedMutexException]{$mutexHeld=$true}
    if(-not $mutexHeld){throw '另一个 yidaobujian 启动窗口正在准备，请稍后重试。'}
    New-Item -ItemType Directory -Path $cache -Force | Out-Null
    $env:TEMP = $cache
    $env:TMP = $cache
    $env:NODE_COMPILE_CACHE = Join-Path $cache 'node-compile'
    $infoPath = Join-Path $cache 'service.json'
    $info = $null
    if (Test-Path -LiteralPath $infoPath) {
        $candidate=$null
        try{$candidate=Get-Content -LiteralPath $infoPath -Raw -Encoding UTF8|ConvertFrom-Json}catch{}
        if($candidate){
            $candidateProcess=Get-Process -Id $candidate.pid -ErrorAction SilentlyContinue
            if ($candidateProcess -and $candidateProcess.ProcessName -ne [IO.Path]::GetFileNameWithoutExtension($nodePath)) {
                $candidateProcess = $null
            }
            if ($candidateProcess) {
                try {
                    $recordedAt = if ($candidate.created) {
                        ([DateTimeOffset]$candidate.created).UtcDateTime
                    } else {
                        (Get-Item -LiteralPath $infoPath).LastWriteTimeUtc.AddSeconds(2)
                    }
                    if ($candidateProcess.StartTime.ToUniversalTime() -gt $recordedAt) {
                        $candidateProcess = $null
                    }
                } catch {}
            }
            $attempts=if($candidateProcess){8}else{0}
            for($attempt=0;$attempt -lt $attempts;$attempt++){
                try{$null=Invoke-RestMethod -Uri ('http://127.0.0.1:'+$candidate.port+'/api/state') -Headers @{'X-Tool-Token'=$candidate.token} -TimeoutSec 2;$info=$candidate;break}catch{}
                if($candidateProcess){Start-Sleep -Milliseconds 300}
            }
            if($candidateProcess -and -not $info){throw 'yidaobujian 后台仍在运行但暂未响应。已阻止重复启动，请稍后重试；若持续出现，请联系维护人员。'}
        }
    }
    if (-not $info) {
        $launched = Start-Process -FilePath $nodePath -PassThru -ArgumentList @('app/server.cjs') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $cache 'service.log') -RedirectStandardError (Join-Path $cache 'service-error.log')
        for ($i=0; $i -lt 60; $i++) {
            Start-Sleep -Milliseconds 200
            if (Test-Path -LiteralPath $infoPath) {
                try {
                    $candidate=Get-Content -LiteralPath $infoPath -Raw -Encoding UTF8 | ConvertFrom-Json
                    if ($candidate.pid -ne $launched.Id) { continue }
                    $null=Invoke-RestMethod -Uri ('http://127.0.0.1:'+$candidate.port+'/api/state') -Headers @{'X-Tool-Token'=$candidate.token} -TimeoutSec 1
                    $info=$candidate
                    break
                } catch {}
            }
        }
    }
    if (-not $info) { throw '后台未能启动，请查看 cache/service-error.log。' }
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $locationJson = & $nodePath (Join-Path $root 'app\edge-path.cjs')
    if ($LASTEXITCODE -ne 0) { throw '未找到可用的 Microsoft Edge，请检查安装位置。' }
    $edge = ($locationJson | ConvertFrom-Json).path
    if (-not $edge -or -not (Test-Path -LiteralPath $edge -PathType Leaf)) { throw '浏览器位置无效，请检查 Edge 安装。' }
    $profile = Join-Path $cache 'interface-profile'
    $browserArgs = @()
    $browserArgs += '--app="' + $info.url + '"'
    $browserArgs += '--user-data-dir="' + $profile + '"'
    $browserArgs += '--no-first-run'
    $browserArgs += '--no-default-browser-check'
    $browserArgs += '--disk-cache-size=33554432'
    Add-Type -AssemblyName System.Windows.Forms
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $windowWidth = [Math]::Min(1500, [Math]::Max(640, $area.Width - 60))
    $windowHeight = [Math]::Min(960, [Math]::Max(480, $area.Height - 60))
    $windowLeft = $area.Left + [Math]::Max(0, [int](($area.Width - $windowWidth) / 2))
    $windowTop = $area.Top + [Math]::Max(0, [int](($area.Height - $windowHeight) / 2))
    $browserArgs += ('--window-size=' + $windowWidth + ',' + $windowHeight)
    $browserArgs += ('--window-position=' + $windowLeft + ',' + $windowTop)
    if ($VerifyOnly) {
        [pscustomobject]@{BackendReady=$true;BrowserExists=(Test-Path -LiteralPath $edge);ArgumentCount=$browserArgs.Count;Profile=$profile} | ConvertTo-Json
        exit 0
    }
    Start-Process -FilePath $edge -ArgumentList $browserArgs -WindowStyle Normal -ErrorAction Stop
    ('启动成功 ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) | Set-Content -LiteralPath $launchLog -Encoding UTF8
} catch {
    $message = '启动失败：' + $_.Exception.Message
    ($message + "`r`n" + $_.ScriptStackTrace) | Set-Content -LiteralPath $launchLog -Encoding UTF8
    if (-not $VerifyOnly) {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($message + "`r`n`r`n日志：" + $launchLog, 'yidaobujian', 'OK', 'Error') | Out-Null
    } else { Write-Error $message }
    exit 1
}
finally {
    if($mutexHeld -and $launchMutex){$launchMutex.ReleaseMutex()}
    if($launchMutex){$launchMutex.Dispose()}
}
