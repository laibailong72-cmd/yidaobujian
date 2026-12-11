param([Parameter(Mandatory=$true)][string]$EncodedPath)
$ErrorActionPreference = 'Stop'
$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedPath))
if (!(Test-Path -LiteralPath $target)) { throw '文件或目录已移动、删除，或暂时无法访问。' }
if (!(Test-Path -LiteralPath $target -PathType Container)) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $target
    $start.UseShellExecute = $true
    $start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Normal
    [Diagnostics.Process]::Start($start) | Out-Null
    exit 0
}
$expected = [IO.Path]::GetFullPath($target).TrimEnd('\', '/')
$shell = New-Object -ComObject Shell.Application
$shell.Explore($target)
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    foreach ($window in @($shell.Windows())) {
        try {
            $current = [string]$window.Document.Folder.Self.Path
            if ($current -and [IO.Path]::GetFullPath($current).TrimEnd('\', '/') -ieq $expected) {
                $window.Visible = $true
                exit 0
            }
        } catch {}
    }
    Start-Sleep -Milliseconds 200
}
throw ('未确认资源管理器已打开。成品目录：' + $target)
