param(
    [Parameter(Mandatory)][string]$Work,
    [Parameter(Mandatory)][string]$Evidence
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64') { throw 'A disposable Windows x64 runner is required.' }
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($Work))
if ($drive.DriveFormat -ne 'NTFS') { throw "Unexpected filesystem $($drive.DriveFormat)" }

$setup = @(Get-ChildItem release -Filter '*-windows-x64-setup.exe' -File)
if ($setup.Count -ne 1) { throw 'Expected one Windows x64 installer.' }
$install = Join-Path $Work 'installed-app'
$app = Join-Path $install 'in-C.exe'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\688deee1-5ba1-5c47-a4bc-a2f716bb9772'
if (Test-Path $uninstallKey) { throw 'An existing Studio registration was found.' }
$asar = Join-Path $install 'resources/app.asar'
$builtAsar = Join-Path $PWD 'release/win-unpacked/resources/app.asar'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
function File-Hash($File) {
    (Get-FileHash $File -Algorithm SHA256).Hash.ToLowerInvariant()
}

$receipt = @{
    runnerArch = $env:RUNNER_ARCH; filesystem = $drive.DriveFormat
    installer = $setup[0].Name; installerSha256 = (File-Hash $setup[0].FullName)
    executable = $app; candidateVersion = $version
}
try {
    $result = Start-Process $setup[0].FullName -ArgumentList @('/S', '/currentuser', "/D=$install") -Wait -PassThru
    $receipt.installExitCode = $result.ExitCode
    if ($result.ExitCode -ne 0 -or !(Test-Path $app) -or !(Test-Path $uninstallKey)) { throw 'Studio installer did not complete.' }
    $receipt.displayVersion = (Get-ItemProperty $uninstallKey).DisplayVersion
    $receipt.executableSha256 = File-Hash $app
    $receipt.appAsarSha256 = File-Hash $asar
    $receipt.builtAsarSha256 = File-Hash $builtAsar
    if ($receipt.displayVersion -cne $version -or $receipt.appAsarSha256 -cne $receipt.builtAsarSha256) {
        throw 'Installed version or ASAR differs from this build.'
    }
    $env:QA_SCRATCH_DIR = (New-Item -ItemType Directory -Path (Join-Path $Work 'scratch')).FullName
    $env:STUDIO_PACKAGE_QA_EVIDENCE = Join-Path $Evidence 'runs'
    $env:QA_ASAR_SHA256 = $receipt.appAsarSha256
    node qa/packaged-smoke-platforms/smoke.cjs $app $Evidence
    $receipt.smokeExitCode = $LASTEXITCODE
    if ($LASTEXITCODE -ne 0) { throw "Installed smoke exited $LASTEXITCODE." }
} finally {
    $uninstaller = @(Get-ChildItem $install -Filter 'Uninstall*.exe' -File -ErrorAction SilentlyContinue)
    if ($uninstaller.Count -eq 1) {
        $removed = Start-Process $uninstaller[0].FullName -ArgumentList @('/S','/currentuser') -Wait -PassThru
        $receipt.uninstallExitCode = $removed.ExitCode
        $receipt.installationClean = (!(Test-Path $app) -and !(Test-Path $uninstallKey))
    }
    $receipt | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 (Join-Path $Evidence 'installation.json')
}
if ($receipt.uninstallExitCode -ne 0 -or !$receipt.installationClean) { throw 'Isolated installation cleanup failed.' }
