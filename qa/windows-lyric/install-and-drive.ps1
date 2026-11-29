param([Parameter(Mandatory)][string]$Work, [Parameter(Mandatory)][string]$Evidence)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64') { throw 'Use a disposable Windows x64 runner.' }
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($Work))
if ($drive.DriveFormat -ne 'NTFS') { throw "Unexpected filesystem: $($drive.DriveFormat)" }

$installer = @(Get-ChildItem release -File -Filter '*-windows-x64-setup.exe')
if ($installer.Count -ne 1) { throw 'Expected one Studio x64 installer.' }
$install = Join-Path $Work 'app'
$app = Join-Path $install 'in-C.exe'
$asar = Join-Path $install 'resources/app.asar'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\688deee1-5ba1-5c47-a4bc-a2f716bb9772'
if (Test-Path $uninstallKey) { throw 'An existing Studio registration was found.' }
function File-Hash($File) { (Get-FileHash $File -Algorithm SHA256).Hash.ToLowerInvariant() }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$receipt = @{ installer = $installer[0].Name; installerSha256 = File-Hash $installer[0].FullName
    executable = $app; version = $version; filesystem = $drive.DriveFormat; architecture = $env:RUNNER_ARCH }
try {
    $setup = Start-Process $installer[0].FullName -ArgumentList @('/S', '/currentuser', "/D=$install") -Wait -PassThru
    $receipt.installExitCode = $setup.ExitCode
    if ($setup.ExitCode -ne 0 -or !(Test-Path $app) -or !(Test-Path $uninstallKey)) { throw 'Studio install failed.' }
    $receipt.appAsarSha256 = File-Hash $asar
    $receipt.executableSha256 = File-Hash $app
    $receipt.displayVersion = (Get-ItemProperty $uninstallKey).DisplayVersion
    if ($receipt.displayVersion -ne $version -or $receipt.appAsarSha256 -ne (File-Hash 'release/win-unpacked/resources/app.asar')) {
        throw 'The installed app differs from the fixed candidate build.'
    }
    node qa/windows-lyric/drive-lyrics.cjs $app $Work $Evidence $receipt.appAsarSha256
    $receipt.qaExitCode = $LASTEXITCODE
    if ($LASTEXITCODE -ne 0) { throw "Lyric QA exited $LASTEXITCODE." }
} finally {
    $uninstaller = @(Get-ChildItem $install -Filter 'Uninstall*.exe' -File -ErrorAction SilentlyContinue)
    if ($uninstaller.Count -eq 1) {
        $removed = Start-Process $uninstaller[0].FullName -ArgumentList @('/S', '/currentuser') -Wait -PassThru
        $receipt.uninstallExitCode = $removed.ExitCode
        $receipt.installationClean = (!(Test-Path $app) -and !(Test-Path $uninstallKey))
    }
    $receipt.remainingProfiles = @(Get-ChildItem -LiteralPath $Work -Directory -Filter 'profile-*').Count
    $receipt | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 (Join-Path $Evidence 'installation.json')
}
if ($receipt.uninstallExitCode -ne 0 -or !$receipt.installationClean -or $receipt.remainingProfiles) {
    throw 'The isolated installation or QA profiles were not removed.'
}
