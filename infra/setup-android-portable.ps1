param([string]$ToolsRoot='G:\Android')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$tools=[IO.Path]::GetFullPath($ToolsRoot).TrimEnd('\')
if($tools -notlike 'G:\*' -or $tools -eq 'G:'){throw 'Choose a dedicated tools directory on G:.'}
function Assert-ToolPath([string]$path) {
  $full=[IO.Path]::GetFullPath($path)
  if(-not $full.StartsWith($tools+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Path is outside the portable tools directory.'}
  return $full
}
foreach($folder in @('downloads','sdk','gradle-cache','android-home','temp','logs')){
  New-Item -ItemType Directory -Path (Join-Path $tools $folder) -Force|Out-Null
}
function Get-OfficialFile([string]$url,[string]$name,[string]$hash,[string]$algorithm,[long]$size){
  if($size -gt 2000000000 -or $size -lt 1){throw 'Unexpected archive size; inspect metadata before proceeding.'}
  $destination=Assert-ToolPath (Join-Path $tools ('downloads\'+$name))
  if(Test-Path -LiteralPath $destination){
    if((Get-FileHash -LiteralPath $destination -Algorithm $algorithm).Hash -eq $hash){return $destination}
    throw 'An existing archive failed checksum verification. Inspect it before retrying.'
  }
  $partial=Assert-ToolPath ($destination+'.partial')
  Write-Host ('Downloading '+$name+' ('+[math]::Round($size/1MB)+' MB)')
  & curl.exe --fail --location --silent --show-error --retry 2 --connect-timeout 20 --max-time 1800 --limit-rate 5M --output $partial $url
  if($LASTEXITCODE -ne 0){throw ('Download failed: '+$name)}
  if((Get-Item -LiteralPath $partial).Length -ne $size -or (Get-FileHash -LiteralPath $partial -Algorithm $algorithm).Hash -ne $hash){throw 'Archive size or checksum mismatch.'}
  Move-Item -LiteralPath $partial -Destination $destination
  return $destination
}
$jdkMetadata=Join-Path $tools 'downloads\jdk17-metadata.json'
if(-not (Test-Path -LiteralPath $jdkMetadata)){
  & curl.exe --fail --location --silent --show-error --output $jdkMetadata 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
  if($LASTEXITCODE -ne 0){throw 'Cannot read official JDK metadata.'}
}
$assets=Get-Content -LiteralPath $jdkMetadata -Raw|ConvertFrom-Json
$jdk=$assets[0].binary.package
if($jdk.link -notlike 'https://github.com/adoptium/temurin17-binaries/releases/download/*' -or $jdk.name -notmatch '^OpenJDK17U-jdk_x64_windows_hotspot_[\w.]+\.zip$'){throw 'Unexpected JDK metadata.'}
$jdkHome=Assert-ToolPath (Join-Path $tools 'jdk-17')
if(-not (Test-Path -LiteralPath (Join-Path $jdkHome 'bin\java.exe'))){
  $archive=Get-OfficialFile $jdk.link $jdk.name $jdk.checksum 'SHA256' $jdk.size
  $stage=Assert-ToolPath (Join-Path $tools 'temp\jdk-stage')
  Expand-Archive -LiteralPath $archive -DestinationPath $stage -Force
  $source=@(Get-ChildItem -LiteralPath $stage -Directory|Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe')})
  if($source.Count -ne 1 -or (Test-Path -LiteralPath $jdkHome)){throw 'Inspect the JDK staging/destination directories.'}
  $sourcePath=Assert-ToolPath $source[0].FullName
  Move-Item -LiteralPath $sourcePath -Destination $jdkHome
}
$sdkHome=Assert-ToolPath (Join-Path $tools 'sdk')
$repository=Join-Path $tools 'downloads\repository2-3.xml'
if(-not (Test-Path -LiteralPath $repository)){
  & curl.exe --fail --location --silent --show-error --output $repository https://dl.google.com/android/repository/repository2-3.xml
  if($LASTEXITCODE -ne 0){throw 'Cannot read official SDK metadata.'}
}
[xml]$repo=Get-Content -LiteralPath $repository -Raw
$cli=$repo.SelectSingleNode("//*[local-name()='remotePackage' and @path='cmdline-tools;latest']")
$windowsArchive=$cli.SelectSingleNode("./*[local-name()='archives']/*[local-name()='archive'][*[local-name()='host-os']='windows']/*[local-name()='complete']")
$cliName=$windowsArchive.SelectSingleNode("./*[local-name()='url']").InnerText
if($cliName -notmatch '^commandlinetools-win-[0-9]+_latest\.zip$'){throw 'Unexpected command line tools archive.'}
$manager=Join-Path $sdkHome 'cmdline-tools\latest\bin\sdkmanager.bat'
if(-not (Test-Path -LiteralPath $manager)){
  $archive=Get-OfficialFile ('https://dl.google.com/android/repository/'+$cliName) $cliName ($windowsArchive.SelectSingleNode("./*[local-name()='checksum']").InnerText) 'SHA1' ([long]$windowsArchive.SelectSingleNode("./*[local-name()='size']").InnerText)
  $stage=Assert-ToolPath (Join-Path $tools 'temp\cmdline-stage')
  Expand-Archive -LiteralPath $archive -DestinationPath $stage -Force
  $source=Assert-ToolPath (Join-Path $stage 'cmdline-tools')
  $destination=Assert-ToolPath (Join-Path $sdkHome 'cmdline-tools\latest')
  New-Item -ItemType Directory -Path (Split-Path $destination) -Force|Out-Null
  if(Test-Path -LiteralPath $destination){throw 'Inspect the existing command line tools destination.'}
  Move-Item -LiteralPath $source -Destination $destination
}
$names=@('JAVA_HOME','ANDROID_HOME','ANDROID_USER_HOME','GRADLE_USER_HOME','TEMP','TMP','PATH','JAVA_OPTS')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
try {
  $env:JAVA_HOME=$jdkHome;$env:ANDROID_HOME=$sdkHome
  $env:ANDROID_USER_HOME=Join-Path $tools 'android-home'
  $env:GRADLE_USER_HOME=Join-Path $tools 'gradle-cache'
  $env:TEMP=Join-Path $tools 'temp';$env:TMP=$env:TEMP
  $env:JAVA_OPTS='-Xmx512m'
  $env:PATH=(Join-Path $jdkHome 'bin')+';'+$saved.PATH
  & (Join-Path $jdkHome 'bin\java.exe') --version
  # API 37 uses the minor-version package name in the official repository.
  $platform=if($repo.SelectSingleNode("//*[local-name()='remotePackage' and @path='platforms;android-37']")){'platforms;android-37'}else{'platforms;android-37.0'}
  $packages=@('platform-tools',$platform,'build-tools;37.0.0','ndk;27.1.12297006','cmake;3.22.1')
  Write-Host ('Installing SDK packages: '+($packages -join ', '))
  $ErrorActionPreference='Continue'
  $androidCli=Join-Path $sdkHome 'cmdline-tools\latest\bin\android.exe'
  if(Test-Path -LiteralPath $androidCli){
    # Current SDK tools use Android CLI paths, avoiding batch-wrapper splitting of semicolons.
    $cliPackages=@($packages|ForEach-Object {$_.Replace(';','/')})
    & $androidCli --no-metrics "--sdk=$sdkHome" sdk install @cliPackages *> (Join-Path $tools 'logs\sdk-install.log')
  } else {
    ('y'+[Environment]::NewLine)*60 | & $manager "--sdk_root=$sdkHome" --licenses *> (Join-Path $tools 'logs\sdk-licenses.log')
    $packageFile=Join-Path $tools 'sdk-packages.txt'
    [IO.File]::WriteAllLines($packageFile,$packages,[Text.UTF8Encoding]::new($false))
    & $manager "--sdk_root=$sdkHome" "--package_file=$packageFile" *> (Join-Path $tools 'logs\sdk-install.log')
  }
  $installExit=$LASTEXITCODE
  $ErrorActionPreference='Stop'
  if($installExit -ne 0){throw 'SDK installation failed. See logs/sdk-install.log.'}
  foreach($required in @('platform-tools\adb.exe','build-tools\37.0.0\aapt2.exe','ndk\27.1.12297006\source.properties','cmake\3.22.1\bin\cmake.exe',($platform.Replace(';','\')+'\android.jar'))){
    if(-not (Test-Path -LiteralPath (Join-Path $sdkHome $required))){throw ('SDK package is missing after installation: '+$required)}
  }
  @{toolsRoot=$tools;javaHome=$jdkHome;sdkHome=$sdkHome;packages=$packages;jdkVersion=$assets[0].version.openjdk_version;
    jdkSha256=$jdk.checksum;commandLineToolsArchive=$cliName;machineEnvironmentChanged=$false} |
    ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $tools 'installation.json') -Encoding UTF8
  Write-Host 'Portable Android toolchain is ready. No User/Machine environment variables were changed.'
} finally {
  foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
}
