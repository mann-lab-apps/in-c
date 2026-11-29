param([Parameter(Mandatory)][string]$Evidence)
$ErrorActionPreference = 'Stop'
$record = @{
    sessionId = (Get-Process -Id $PID).SessionId
    userInteractive = [Environment]::UserInteractive
    windowsVersion = [Environment]::OSVersion.Version.ToString()
    inputMethods = @(Get-WinUserLanguageList | Select-Object LanguageTag, InputMethodTips)
    koreanInputProfileAvailable = $false
}
try {
    $korean = Get-WindowsCapability -Online -Name 'Language.Basic~~~ko-KR~0.0.1.0'
    $record.koreanBasicCapability = [string]$korean.State
} catch {
    $record.capabilityQueryError = $_.Exception.Message
}
$record.koreanInputProfileAvailable = @($record.inputMethods | Where-Object {
    $_.LanguageTag -eq 'ko-KR' -and $_.InputMethodTips.Count -gt 0
}).Count -gt 0
$record | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $Evidence 'ime-environment.json')
