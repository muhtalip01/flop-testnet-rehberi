# WSL içindeki Ubuntu'yu açık tutar. Windows, bağlı bir pencere kalmayınca Ubuntu'yu durdurabiliyor; botlar da durur.
# Kurulum : powershell -ExecutionPolicy Bypass -File wsl-ayakta-tut.ps1
# Kaldırma: powershell -ExecutionPolicy Bypass -File wsl-ayakta-tut.ps1 -Kaldir
param([string]$Dagitim = 'Ubuntu-24.04', [string]$GorevAdi = 'FLOP WSL Ayakta Tut (rehber)', [switch]$Kaldir, [switch]$Baslatma)
$ErrorActionPreference = 'Stop'
if ($Kaldir) {
    Stop-ScheduledTask -TaskName $GorevAdi -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $GorevAdi -Confirm:$false
    Write-Host 'Görev kaldırıldı.'
    return
}
if ($Dagitim -notmatch '^[A-Za-z0-9._-]+$') { throw 'Dağıtım adı geçersiz.' }
$liste = (& wsl.exe -l -q) -replace "`0", '' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
if ($liste -notcontains $Dagitim) { throw "WSL içinde $Dagitim bulunamadı. Kurulu olanlar: $($liste -join ', '). -Dagitim ile adını yaz." }
# Gizli bir pencere wsl.exe istemcisini açık tutar. Görev 5 dakikada bir kontrol eder, kapandıysa yeniden açar.
$komut = "CreateObject(""WScript.Shell"").Run ""wsl.exe -d $Dagitim --exec /bin/sleep infinity"", 0, True"
$klasor = Join-Path $env:USERPROFILE '.flop-testnet'
New-Item -ItemType Directory -Force $klasor | Out-Null
$vbs = Join-Path $klasor 'wsl-ayakta-tut.vbs'
Set-Content -Path $vbs -Value $komut -Encoding ASCII
$eylem = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
$tetik = @((New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)))
$ayar = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $GorevAdi -Action $eylem -Trigger $tetik -Settings $ayar -Force | Out-Null
if (-not $Baslatma) { Start-ScheduledTask -TaskName $GorevAdi }
Write-Host "Görev kuruldu: $GorevAdi. $Dagitim artık arka planda açık kalacak."