param([Parameter(Mandatory=$true)][string]$LanIp,[switch]$Build,[switch]$PrepareOnly)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $root
$address = $null
if (-not [Net.IPAddress]::TryParse($LanIp,[ref]$address) -or $address.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or $LanIp -eq '0.0.0.0') {
  throw 'LanIp phải là địa chỉ IPv4 LAN của máy tính, ví dụ 192.168.1.20.'
}
$env:COMPOSE_PROJECT_NAME = 'campus-document-demo'
$env:LF_HTTPS_BIND_IP = $LanIp
$env:LF_PUBLIC_GATEWAY_ORIGIN = "https://${LanIp}:8443"
$env:LF_S3_PUBLIC_ENDPOINT = "https://${LanIp}:8444"
$env:LF_TLS_LAN_IP = $LanIp
New-Item -ItemType Directory -Path '.local/document-demo' -Force | Out-Null
$envFile = Join-Path $root '.local/document-demo/secrets.env'
if (-not (Test-Path -LiteralPath $envFile)) {
  function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
  }
  # Keys are local, ignored by Git, and never printed to the console.
  $text = "LF_IDENTITY_OUTBOX_KEY=$(New-Secret)`nLF_INTERNAL_SERVICE_TOKEN=$(New-Secret)`n"
  [IO.File]::WriteAllText($envFile,$text,[Text.UTF8Encoding]::new($false))
}
$bash = Join-Path $env:ProgramFiles 'Git/bin/bash.exe'
$env:MSYS_NO_PATHCONV = '1'
if (-not (Test-Path -LiteralPath $bash)) { throw 'Cần Git Bash để sinh HTTPS certificate.' }
& $bash infra/nginx/generate-local-tls.sh
if ($LASTEXITCODE -ne 0) { throw 'Không tạo được TLS certificate.' }
$composeArgs = @('compose','--env-file',$envFile,'-f','compose.yaml','-f','compose.core.yaml','-f','compose.test-mail.yaml','-f','compose.documents.yaml')
& docker @composeArgs config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Compose configuration không hợp lệ.' }
if ($PrepareOnly) { Write-Host 'Đã tạo TLS, khóa local và kiểm tra Compose; chưa khởi động service.'; return }
if ($Build) { & docker @composeArgs up -d --build nginx media-edge worker mailbox } else { & docker @composeArgs up -d nginx media-edge worker mailbox }
if ($LASTEXITCODE -ne 0) { throw 'Chưa khởi động được stack. Kiểm tra Docker Desktop và docker compose logs.' }
Write-Host "Gateway cho điện thoại: $env:LF_PUBLIC_GATEWAY_ORIGIN"
Write-Host "Mailbox local: http://127.0.0.1:8025 (email xác minh khi đăng ký tài khoản thử)."
Write-Host 'Hướng dẫn APK: docs/document-integration-handout.md'
