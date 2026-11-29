param([Parameter(Mandatory)][string]$Evidence)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64') {
    throw 'The language capability probe requires a disposable Windows x64 Actions runner.'
}

$capability = 'Language.Basic~~~ko-KR~0.0.1.0'
$record = @{
    capability = $capability
    interactive = [Environment]::UserInteractive
    sessionId = (Get-Process -Id $PID).SessionId
    osVersion = [Environment]::OSVersion.Version.ToString()
    image = $env:ImageOS
    after = 'unknown'
}
$recordPath = Join-Path $Evidence 'ime-provision.json'
function Save-Probe {
    $record | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 $recordPath
}

try {
    $record.before = [string](Get-WindowsCapability -Online -Name $capability).State
    Save-Probe
    if ($record.before -ne 'Installed') {
        $added = Add-WindowsCapability -Online -Name $capability -LogPath (Join-Path $Evidence 'ime-dism.log')
        $record.restartNeeded = [bool]$added.RestartNeeded
    }
} catch {
    $record.provisionError = $_.Exception.Message
    $record.errorId = $_.FullyQualifiedErrorId
} finally {
    $record.after = [string](Get-WindowsCapability -Online -Name $capability).State
    Save-Probe
}

if ($record.after -eq 'Installed' -and !$record.restartNeeded -and $record.interactive) {
    $languages = Get-WinUserLanguageList
    if ($languages.LanguageTag -notcontains 'ko-KR') {
        $languages.Add('ko-KR')
        Set-WinUserLanguageList -LanguageList $languages -Force
    }
    $record.inputMethods = @((Get-WinUserLanguageList) | ForEach-Object {
        @{ language = $_.LanguageTag; tips = @($_.InputMethodTips) }
    })
    Save-Probe
}
Get-Content $recordPath
