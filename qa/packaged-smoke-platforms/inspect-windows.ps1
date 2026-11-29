param(
    [Parameter(Mandatory)][int]$Worker,
    [Parameter(Mandatory)][string]$Executable
)
$ErrorActionPreference = 'Stop'
$processes = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $Worker and Name = 'in-C.exe'" |
    Where-Object { $_.ExecutablePath -eq $Executable -and $_.CommandLine -match '--smoke-test(?:\s|$)' })
if ($processes.Count -ne 1) { throw "Expected one packaged smoke child of $Worker. Found $($processes.Count)." }
@{
    pid = $processes[0].ProcessId
    parentPid = $processes[0].ParentProcessId
    application = $processes[0].ExecutablePath
    sessionId = $processes[0].SessionId
} | ConvertTo-Json -Compress
