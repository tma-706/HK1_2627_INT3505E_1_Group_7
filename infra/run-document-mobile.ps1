param([string]$ToolsRoot='G:\Android',[string]$DeviceId,[switch]$Install)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tools=[IO.Path]::GetFullPath($ToolsRoot).TrimEnd('\')
$adb=Join-Path $tools 'sdk\platform-tools\adb.exe'
if(-not (Test-Path -LiteralPath $adb)){throw 'Run setup-android-portable.ps1 first.'}
$names=@('JAVA_HOME','ANDROID_HOME','ANDROID_USER_HOME','GRADLE_USER_HOME','TEMP','TMP','PATH','NODE_OPTIONS','EXPO_PUBLIC_GATEWAY_URL','LF_MOBILE_INTEGRATION','LF_ANDROID_GATEWAY_CA','REACT_NATIVE_PACKAGER_HOSTNAME')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
$pushed=$false
try {
  $env:JAVA_HOME=Join-Path $tools 'jdk-17'
  $env:ANDROID_HOME=Join-Path $tools 'sdk'
  $env:ANDROID_USER_HOME=Join-Path $tools 'android-home'
  $env:GRADLE_USER_HOME=Join-Path $tools 'gradle-cache'
  $env:TEMP=Join-Path $tools 'temp';$env:TMP=$env:TEMP
  $env:PATH=(Join-Path $env:JAVA_HOME 'bin')+';'+(Join-Path $env:ANDROID_HOME 'platform-tools')+';'+$saved.PATH
  $env:NODE_OPTIONS=($saved.NODE_OPTIONS+' --max-old-space-size=1536').Trim()
  $env:EXPO_PUBLIC_GATEWAY_URL='https://127.0.0.1:8443'
  $env:LF_MOBILE_INTEGRATION='1'
  $env:LF_ANDROID_GATEWAY_CA='../../.local/tls/gateway-ca.crt'
  $env:REACT_NATIVE_PACKAGER_HOSTNAME='127.0.0.1'
  if(Get-NetTCPConnection -State Listen -LocalPort 8081 -ErrorAction SilentlyContinue){throw 'Port 8081 is in use. Stop the existing Metro session before starting this one.'}
  $devices=@(& $adb devices | Select-String '^([^\s]+)\s+device$' | ForEach-Object {$_.Matches[0].Groups[1].Value})
  if(-not $DeviceId){if($devices.Count -ne 1){throw 'Connect and authorize exactly one phone, or pass -DeviceId.'};$DeviceId=$devices[0]}
  if($DeviceId -notin $devices){throw 'The selected phone is not authorized/connected.'}
  foreach($port in @(8443,8444,8081)){
    & $adb -s $DeviceId reverse "tcp:$port" "tcp:$port"
    if($LASTEXITCODE -ne 0){throw 'USB reverse failed.'}
  }
  if($Install){
    $apk=Join-Path $root '.local\document-demo\campus-documents-debug.apk'
    if(-not (Test-Path -LiteralPath $apk)){throw 'Build the debug APK first.'}
    $aapt=Join-Path $env:ANDROID_HOME 'build-tools\37.0.0\aapt2.exe'
    $badging=& $aapt dump badging $apk
    if($LASTEXITCODE -ne 0 -or -not ($badging -match "^package: name='vn\.campus\.lostfound\.integration'")){throw 'Refusing to install an APK outside the Integration package.'}
    & $adb -s $DeviceId install -r $apk
    if($LASTEXITCODE -ne 0){throw 'APK installation failed. Check the phone for an installation approval prompt.'}
  }
  Push-Location (Join-Path $root 'apps/mobile');$pushed=$true
  Write-Host 'USB configured. Start the Integration app on the phone; Metro remains in this terminal.'
  & npx.cmd expo start --localhost --port 8081 --max-workers 1
  if($LASTEXITCODE -ne 0){throw 'Metro did not start. Check whether port 8081 is already in use.'}
} finally {
  if($pushed){Pop-Location}
  foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
}
