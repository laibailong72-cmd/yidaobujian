param(
    [ValidateSet('videos','images','hook','music','folder','output','subtitles','text')][string]$Kind='videos',
    [string]$InitialPath,
    [switch]$Single
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$selected = @()
$install = Split-Path -Parent $PSScriptRoot
$outputFolder = Join-Path $install 'outputs'
$initialDirectory = $install
if ($Kind -eq 'output' -and (Test-Path -LiteralPath $outputFolder -PathType Container)) {
    $initialDirectory = $outputFolder
}
if ($InitialPath) {
    if (Test-Path -LiteralPath $InitialPath -PathType Container) {
        $initialDirectory = $InitialPath
    } else {
        $parent = Split-Path -LiteralPath $InitialPath
        if ($parent -and (Test-Path -LiteralPath $parent -PathType Container)) {
            $initialDirectory = $parent
        }
    }
}
$owner = New-Object System.Windows.Forms.Form
$owner.Text = 'yidaobujian file picker'
$owner.TopMost = $true
$owner.ShowInTaskbar = $true
$owner.Width = 360
$owner.Height = 90
$owner.FormBorderStyle = 'FixedToolWindow'
$owner.StartPosition = 'CenterScreen'
$owner.Show()
$owner.Activate()
try {
    if ($Kind -eq 'folder' -or $Kind -eq 'output') {
        Add-Type -Path (Join-Path $PSScriptRoot 'folder-dialog.cs')
        $folder = [一刀不剪FolderDialog]::Pick($owner.Handle, 'yidaobujian：选择文件夹', $initialDirectory)
        if ($folder) { $selected = @($folder) }
    } else {
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Title = 'yidaobujian：选择素材'
        $dialog.InitialDirectory = $initialDirectory
        $dialog.Multiselect = -not $Single -and ($Kind -eq 'videos' -or $Kind -eq 'images')
        $dialog.Filter = '视频文件|*.mp4;*.mov;*.m4v;*.mkv;*.avi;*.webm'
        if ($Kind -eq 'images') { $dialog.Filter = '商品图片|*.png;*.jpg;*.jpeg;*.webp;*.bmp' }
        if ($Kind -eq 'subtitles') { $dialog.Filter = 'SRT 字幕|*.srt' }
        if ($Kind -eq 'text') { $dialog.Filter = '字幕或文案|*.srt;*.vtt;*.txt' }
        if ($Kind -eq 'music') { $dialog.Filter = '音乐|*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg' }
        if ($dialog.ShowDialog($owner) -eq 'OK') { $selected = @($dialog.FileNames) }
    }
    ConvertTo-Json -InputObject @($selected) -Compress
} finally {
    if ($dialog) { $dialog.Dispose() }
    $owner.Dispose()
}
