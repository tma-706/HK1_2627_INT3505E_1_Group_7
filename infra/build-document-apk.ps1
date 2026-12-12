param([Parameter(Mandatory=$true)][string]$LanIp,[ValidateSet('debug','release')][string]$Variant='release',[string]$ToolsRoot='G:\Android',[ValidateSet('arm64-v8a','armeabi-v7a','x86_64')][string]$Architecture='arm64-v8a',[switch]$SkipPrebuild)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($LanIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw 'Cần IPv4 LAN hợp lệ.' }
if (-not (Test-Path -LiteralPath (Join-Path $root '.local/tls/gateway-ca.crt'))) { throw 'Chạy start-document-demo.ps1 trước để tạo CA.' }
$tools=[IO.Path]::GetFullPath($ToolsRoot).TrimEnd('\')
$jdk=Join-Path $tools 'jdk-17'
$sdk=Join-Path $tools 'sdk'
if(-not (Test-Path -LiteralPath (Join-Path $jdk 'bin\java.exe')) -or -not (Test-Path -LiteralPath (Join-Path $sdk 'build-tools\37.0.0\aapt2.exe'))){throw 'Run infra/setup-android-portable.ps1 first. Portable JDK/SDK is incomplete.'}
$names=@('JAVA_HOME','ANDROID_HOME','ANDROID_USER_HOME','GRADLE_USER_HOME','TEMP','TMP','PATH','NODE_OPTIONS','DEBUG','EXPO_PUBLIC_GATEWAY_URL','LF_MOBILE_INTEGRATION','LF_ANDROID_GATEWAY_CA','CMAKE_BUILD_PARALLEL_LEVEL')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
$process=[Diagnostics.Process]::GetCurrentProcess()
$originalPriority=$process.PriorityClass
$originalAffinity=$process.ProcessorAffinity
$pushed=$false
try {
  $env:JAVA_HOME=$jdk;$env:ANDROID_HOME=$sdk
  $env:ANDROID_USER_HOME=Join-Path $tools 'android-home'
  $env:GRADLE_USER_HOME=Join-Path $tools 'gradle-cache'
  $env:TEMP=Join-Path $tools 'temp';$env:TMP=$env:TEMP
  $env:PATH=(Join-Path $jdk 'bin')+';'+(Join-Path $sdk 'platform-tools')+';'+$saved.PATH
  $env:NODE_OPTIONS=($saved.NODE_OPTIONS+' --max-old-space-size=1536').Trim()
  $env:DEBUG=$null
  $env:CMAKE_BUILD_PARALLEL_LEVEL='1'
  $env:EXPO_PUBLIC_GATEWAY_URL="https://${LanIp}:8443"
  $env:LF_MOBILE_INTEGRATION='1'
  $env:LF_ANDROID_GATEWAY_CA='../../.local/tls/gateway-ca.crt'
  foreach($folder in @('android-home','gradle-cache','temp','logs')){New-Item -ItemType Directory -Path (Join-Path $tools $folder) -Force|Out-Null}
  try {
    $process.PriorityClass='BelowNormal'
    $mask=$originalAffinity.ToInt64() -band 3
    if($mask -gt 0){$process.ProcessorAffinity=[IntPtr]$mask}
  } catch { Write-Warning 'Cannot lower process priority/affinity; Gradle worker limits still apply.' }
  Push-Location (Join-Path $root 'apps/mobile');$pushed=$true
  if($SkipPrebuild){
    $gradle=Join-Path (Get-Location) 'android/app/build.gradle'
    $network=Join-Path (Get-Location) 'android/app/src/main/res/xml/integration_network_security.xml'
    if(-not (Test-Path -LiteralPath $gradle) -or -not (Test-Path -LiteralPath $network) -or
       (Get-Content -LiteralPath $gradle -Raw) -notmatch "applicationId 'vn\.campus\.lostfound\.integration'" -or
       (Get-Content -LiteralPath $network -Raw) -notmatch ([regex]::Escape('>'+$LanIp+'</domain>'))){throw 'SkipPrebuild requires an existing Integration native project for the same gateway host.'}
  }else{
    & npx.cmd expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw 'Prebuild Android thất bại.' }
  }
  $properties=Join-Path (Get-Location) 'android/local.properties'
  $lines=if(Test-Path -LiteralPath $properties){@(Get-Content -LiteralPath $properties|Where-Object {$_ -notmatch '^sdk\.dir='})}else{@()}
  [IO.File]::WriteAllLines($properties,@($lines)+@('sdk.dir='+$sdk.Replace('\','/')),[Text.UTF8Encoding]::new($false))
  $nativeInit=Join-Path $tools 'single-thread-native.gradle'
  $nativeSettings=@'
gradle.beforeProject { project ->
    ['com.android.application', 'com.android.library'].each { pluginId ->
        project.plugins.withId(pluginId) {
            project.extensions.getByName('androidComponents').finalizeDsl { dsl ->
                dsl.defaultConfig.externalNativeBuild.cmake.arguments.addAll([
                    '-DCMAKE_JOB_POOLS=lf_compile=1;lf_link=1',
                    '-DCMAKE_JOB_POOL_COMPILE=lf_compile',
                    '-DCMAKE_JOB_POOL_LINK=lf_link',
                    '-DCMAKE_OBJECT_PATH_MAX=240'
                ])
            }
        }
    }
}
'@
  [IO.File]::WriteAllText($nativeInit,$nativeSettings,[Text.UTF8Encoding]::new($false))
  Push-Location android
  try {
    $task=if($Variant -eq 'release'){':app:assembleRelease'}else{':app:assembleDebug'}
    & .\gradlew.bat $task --no-daemon --no-parallel --max-workers=1 --priority low --init-script $nativeInit `
      "-PreactNativeArchitectures=$Architecture" '-Pkotlin.compiler.execution.strategy=in-process' `
      '-Dorg.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8' `
      '-Dorg.gradle.java.installations.auto-download=false' "-Dorg.gradle.java.installations.paths=$jdk"
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build thất bại. Kiểm tra JDK/SDK và log phía trên.' }
  } finally { Pop-Location }
  $apk=Join-Path (Get-Location) "android/app/build/outputs/apk/$Variant/app-$Variant.apk"
  if (-not (Test-Path -LiteralPath $apk)) { throw 'Không tìm thấy APK đầu ra.' }
  $output=Join-Path $root '.local/document-demo'
  New-Item -ItemType Directory -Path $output -Force|Out-Null
  Copy-Item -LiteralPath $apk -Destination (Join-Path $output "campus-documents-$Variant.apk")
  Write-Host "APK: $output\campus-documents-$Variant.apk"
} finally {
  if($pushed){Pop-Location}
  foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
  try {$process.ProcessorAffinity=$originalAffinity;$process.PriorityClass=$originalPriority}catch{}
}
