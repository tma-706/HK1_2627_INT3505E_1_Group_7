param([Parameter(Mandatory=$true)][string]$LanIp,[ValidateSet('debug','release')][string]$Variant='release')
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($LanIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw 'Cần IPv4 LAN hợp lệ.' }
if (-not (Test-Path -LiteralPath (Join-Path $root '.local/tls/gateway-ca.crt'))) { throw 'Chạy start-document-demo.ps1 trước để tạo CA.' }
$env:EXPO_PUBLIC_GATEWAY_URL="https://${LanIp}:8443"
$env:LF_MOBILE_INTEGRATION='1'
$env:LF_ANDROID_GATEWAY_CA='../../.local/tls/gateway-ca.crt'
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME=Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
if (-not (Test-Path -LiteralPath $env:ANDROID_HOME)) { throw 'Chưa có Android SDK. Cài Android Studio/SDK và JDK phù hợp theo handout.' }
Push-Location (Join-Path $root 'apps/mobile')
try {
  & npx.cmd expo prebuild --platform android --no-install
  if ($LASTEXITCODE -ne 0) { throw 'Prebuild Android thất bại.' }
  Push-Location android
  try {
    $task=if($Variant -eq 'release'){'assembleRelease'}else{'assembleDebug'}
    & .\gradlew.bat $task
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build thất bại. Kiểm tra JDK/SDK và log phía trên.' }
  } finally { Pop-Location }
  $apk=Join-Path (Get-Location) "android/app/build/outputs/apk/$Variant/app-$Variant.apk"
  if (-not (Test-Path -LiteralPath $apk)) { throw 'Không tìm thấy APK đầu ra.' }
  $output=Join-Path $root '.local/document-demo'
  New-Item -ItemType Directory -Path $output -Force|Out-Null
  Copy-Item -LiteralPath $apk -Destination (Join-Path $output "campus-documents-$Variant.apk")
  Write-Host "APK: $output\campus-documents-$Variant.apk"
} finally { Pop-Location }
