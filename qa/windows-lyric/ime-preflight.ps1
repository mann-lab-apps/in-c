param([Parameter(Mandatory)][string]$Evidence, [switch]$Configure)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64') {
    throw 'This probe requires a disposable Windows x64 Actions runner.'
}

$tip = '0412:{A028AE76-01B1-46C2-99C4-ACD9858AE02F}{B5FE1F02-D5F2-4445-9C03-C568F23C99A1}'
$registered = 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\CTF\TIP\{A028AE76-01B1-46C2-99C4-ACD9858AE02F}\LanguageProfile\0x00000412\{B5FE1F02-D5F2-4445-9C03-C568F23C99A1}'
$server = 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Classes\CLSID\{A028AE76-01B1-46C2-99C4-ACD9858AE02F}\InprocServer32'
function Input-Tips {
    @(Get-WinUserLanguageList | ForEach-Object { $_.InputMethodTips } | Where-Object { $_ })
}

$record = @{
    image = $env:ImageOS
    imageVersion = $env:ImageVersion
    sessionId = (Get-Process -Id $PID).SessionId
    interactive = [Environment]::UserInteractive
    tip = $tip
    tipRegistered = Test-Path $registered
    beforeTips = @(Input-Tips)
    comServer = Test-Path $server
    serverExists = $false
    canAttemptNativeInput = $false
}
if ($record.comServer) {
    $serverPath = [Environment]::ExpandEnvironmentVariables((Get-Item $server).GetValue('')).Trim('"')
    $record.serverFile = Split-Path $serverPath -Leaf
    $record.serverExists = Test-Path -LiteralPath $serverPath -PathType Leaf
}
try {
    $record.basicTyping = [string](Get-WindowsCapability -Online -Name 'Language.Basic~~~ko-KR~0.0.1.0').State
} catch {
    $record.capabilityQueryError = $_.Exception.Message
}

if ($Configure -and $record.tipRegistered -and $record.serverExists -and $record.interactive -and $record.sessionId -gt 0) {
    try {
        # Configure only the disposable runner user, keeping its display language.
        $languages = Get-WinUserLanguageList
        if ($languages.LanguageTag -notcontains 'ko-KR') { $languages.Add('ko-KR') }
        $korean = $languages | Where-Object LanguageTag -eq 'ko-KR'
        if ($korean.InputMethodTips -notcontains $tip) { $korean.InputMethodTips.Add($tip) }
        Set-WinUserLanguageList -LanguageList $languages -Force
        Set-WinDefaultInputMethodOverride -InputTip $tip
        $record.afterTips = @(Input-Tips)
        $record.defaultInput = (Get-WinDefaultInputMethodOverride).InputMethodTip
        $record.canAttemptNativeInput = $record.afterTips -contains $tip
    } catch {
        $record.configurationError = $_.Exception.Message
    }
}
$record | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 (Join-Path $Evidence 'ime-preflight.json')
