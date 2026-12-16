[CmdletBinding()]
param(
    [ValidateSet('xpu', 'cpu', 'cu126')]
    [string]$Backend = 'xpu',
    [string]$Python
)

$ErrorActionPreference = 'Stop'
if (-not $Python) {
    $installedPython = Join-Path $env:LOCALAPPDATA 'Programs/Python/Python314/python.exe'
    $Python = if (Test-Path -LiteralPath $installedPython) { $installedPython } else { 'python' }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$kernelRoot = Join-Path $PSScriptRoot '.venv'
$kernelPython = Join-Path $kernelRoot 'Scripts/python.exe'
$env:PIP_CACHE_DIR = Join-Path $repoRoot '.local/siglip2/pip-cache'

if (-not (Test-Path -LiteralPath $kernelPython)) {
    & $Python -c 'import sys; sys.exit(sys.version_info[:2] != (3, 14))'
    if ($LASTEXITCODE -ne 0) { throw 'Use -Python to select Python 3.14.' }
    & $Python -m venv $kernelRoot
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the notebook environment.' }
}

& $kernelPython -c 'import sys; sys.exit(sys.version_info[:2] != (3, 14))'
if ($LASTEXITCODE -ne 0) { throw 'The existing .venv must use Python 3.14.' }

$torchIndex = "https://download.pytorch.org/whl/$Backend"
& $kernelPython -m pip install --index-url $torchIndex --extra-index-url https://pypi.org/simple "torch==2.12.1+$Backend" "torchvision==0.27.1+$Backend"
if ($LASTEXITCODE -ne 0) { throw "Could not install the PyTorch $Backend wheels." }

& $kernelPython -m pip install -r (Join-Path $PSScriptRoot 'requirements-siglip2.txt')
if ($LASTEXITCODE -ne 0) { throw 'Could not install notebook dependencies.' }

& $kernelPython -m pip check
if ($LASTEXITCODE -ne 0) { throw 'Notebook dependencies failed pip check.' }

& $kernelPython -m ipykernel install --sys-prefix --name lost-found-siglip2 --display-name 'Python 3.14 - Lost & Found SigLIP2'
if ($LASTEXITCODE -ne 0) { throw 'Could not register the notebook kernel.' }
