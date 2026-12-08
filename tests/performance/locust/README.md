# Campus Lost & Found Locust profiles

## GitHub Actions

The [Core API performance (Locust) workflow](../../../.github/workflows/performance-locust.yml)
runs all five smokes on relevant pull requests to `staging/sprint-2`. Relevant pushes to
`staging/sprint-2` run the same smoke gate, then UC08, mixed and account measurements
sequentially on one isolated stack. Once the workflow is available on the repository's
default branch, **Run workflow** also offers `smoke`, `uc08`, `mixed`, `account` and `full`.
The upload step retains the revision, commands, stack metadata and available reports for
14 days, including failed test runs. An unexpected failure makes the job fail, and the
measurement step still attempts the other selected profiles.

## Local runs

Run from the repository root with Docker Compose, Node 22 or newer, and Python 3.12–3.14. The entry point uses a local Locust runner and HTTPS with the repository gateway CA. Fixture provisioning checks that the configured loopback ports belong to the named `lf-perf-*` Compose project before inserting synthetic data.

## Start an isolated stack

In PowerShell, use a fresh Compose project with free loopback ports. Generate the gateway TLS files with the repository script if needed.

```powershell
if (!(Test-Path .local/tls/gateway-ca.crt) -or !(Test-Path .local/tls/localhost.crt)) {
    bash infra/nginx/generate-local-tls.sh
}
$env:COMPOSE_PROJECT_NAME = 'lf-perf-locust-staging'
$env:LF_HTTPS_PORT = '19443'
$env:LF_MEDIA_HTTPS_PORT = '19444'
$env:LF_MAILBOX_PORT = '19025'
$env:LF_TEST_GATEWAY_URL = "https://127.0.0.1:$env:LF_HTTPS_PORT"
$env:LF_TEST_MEDIA_URL = "https://127.0.0.1:$env:LF_MEDIA_HTTPS_PORT"
$env:LF_TEST_MAILBOX_URL = "http://127.0.0.1:$env:LF_MAILBOX_PORT"
$env:LF_IDENTITY_OUTBOX_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
$compose = @('-f', 'compose.yaml', '-f', 'compose.core.yaml')
docker compose @compose up -d --build --wait --wait-timeout 240 core worker media-edge
docker compose @compose up -d --no-deps --wait --wait-timeout 90 nginx
docker compose @compose ps
```

Core and Worker use the current checkout, including local changes, and share PostgreSQL with the existing migrations. The Worker uses Mailpit for email and the local object store for photo processing. The gateway and object-store edge use the same CA. `LF_TEST_CA` overrides the CA path when using an equivalent isolated setup.

On a checkout with a large working directory, the Core Dockerfile can build from a compact copy of its inputs. Run this before the two `up` commands to reproduce the compact build used for verification. The original Compose files still mount the migrations and Nginx configuration from the checkout.

```powershell
$context = '.local/locust-core-context'
foreach ($path in @('apps/core/src', 'apps/core/Dockerfile', 'apps/core/package.json',
                    'apps/core/package-lock.json', 'apps/core/tsconfig.json', 'packages/post-rules')) {
    $target = Join-Path $context $path
    if (Test-Path $target) { throw "Use a fresh compact build context at $context" }
    New-Item -ItemType Directory -Force (Split-Path -Parent $target) | Out-Null
    Copy-Item -LiteralPath $path -Destination $target -Recurse
}
@'
services:
  core:
    build:
      context: ./.local/locust-core-context
  worker:
    build:
      context: ./.local/locust-core-context
  object-store-init:
    build:
      context: ./.local/locust-core-context
'@ | Set-Content .local/locust-core-build.yaml
$compose += @('-f', '.local/locust-core-build.yaml')
```

If the Windows checkout has CRLF in `infra/media/start.sh`, the Linux object-store image fails before it can provision the bucket. Add this to the compact-build setup before starting Compose to pass an LF copy to the existing Dockerfile.

```powershell
$mediaCtx = New-Item -ItemType Directory -Force .local/locust-media-context
Copy-Item infra/media/Dockerfile $mediaCtx.FullName
$start = (Get-Content infra/media/start.sh -Raw).Replace("`r`n", "`n")
[IO.File]::WriteAllText((Join-Path $mediaCtx.FullName 'start.sh'), $start)
@'
  object-store:
    build:
      context: ./.local/locust-media-context
'@ | Add-Content .local/locust-core-build.yaml
```

## Verify and measure

```powershell
python -m venv .local/locust-venv
$py = '.local/locust-venv/Scripts/python.exe'
& $py -m pip install -r tests/performance/locust/requirements.txt
& $py -m locust -f tests/performance/locust/locustfile.py --list
$runRoot = ".local/locust-evidence/$(Get-Date -Format yyyyMMdd-HHmmss)"
foreach ($profile in @('smoke-uc08','smoke-discovery','smoke-publication','smoke-claim-return','smoke-account')) {
    & $py tests/performance/locust/locustfile.py $profile "$runRoot/$profile"
    if ($LASTEXITCODE -ne 0) { throw "$profile failed. See $runRoot/$profile/summary.json" }
}
& $py tests/performance/locust/locustfile.py uc08 "$runRoot/uc08"
$uc08Exit = $LASTEXITCODE
& $py tests/performance/locust/locustfile.py mixed "$runRoot/mixed"
$mixedExit = $LASTEXITCODE
if ($uc08Exit -ne 0 -or $mixedExit -ne 0) { throw "See the measured reports in $runRoot" }
```

The runner requires a new output directory per invocation. Run measured profiles sequentially on the stack. Use a fresh database when comparing different revisions. The Node arrival-rate suite remains available under `tests/performance/core-api-sprint-1/`.

- `discovery` selects a guest browsing the public Found feed, filtering by keyword, campus date and area, following a cursor and opening a returned item. Smoke also checks the terminal page, rejected cross-query cursor, concealed posts and guest/member parity.
- `publication` selects an authenticated publisher. Lost and Found alternate, with a real upload grant, object-store upload, Worker readiness, publication and owner reads. Append `--update-profile` to exercise the name update on every iteration. Smoke runs both post types and updates the profile on the Found branch.
- `claim-return` selects two VUs, one owner and one claimant. Each attempt consumes one eligible Found post. Both VUs keep their own session and exchange IDs through bounded handoffs. The owner starts return confirmation and the claimant confirms it. Both check read-only chat, including a send that must return the documented conflict.
- `account` selects the supply of unique signups, verification through Mailpit, password reset and sign-in with the new password. The `EMAIL` samples measure request start to visibility in Mailpit. Polling HTTP and end-to-end account journeys have their own rows.
- `uc08` provisions 200 owners with 40 published Lost posts each and spawns 5 VUs/s. It follows two 20-post pages with 3–8 seconds between page actions, checks exact ownership against the per-owner seed IDs and validates cursor ordering and termination. It holds for 600 seconds after all 200 authenticated sessions respond to readiness checks.
- `mixed` spawns 2 VUs/s, then holds for 600 seconds with 30 discovery VUs, 10 publishers and 5 claimants paired with 5 owners. Account creation and password reset have their own profile. The mix, spawn rates and hold times are pilot assumptions.

Profiles and task tags live in `locustfile.py`. The five smoke commands exercise the same task methods as the measured profiles, with branch and contract checks where appropriate.

## Evidence

Each output directory contains `report.html`, `summary.json`, `statistics.csv`, `samples.csv`, `failures.csv` and `concurrency.csv`. The HTML and JSON show role targets and observed ready concurrency, phase durations, operation and journey counts, p95 and failure reasons. Raw samples retain the phase. The per-operation p95 uses the nearest rank of completed samples during measurement. RPS uses the full measurement window and reports Core gateway, media and mailbox HTTP separately. Synthetic journey, readiness and email timing samples contribute no HTTP RPS. In-flight journeys that finish during drain remain visible in raw samples.

The two UC08 HTTP rows are `listMyPosts.firstPage` and `listMyPosts.nextPage`. These timings are for the Core HTTPS API. The Android request-to-display objective needs device evidence from the Android performance harness. [Android harness](../mobile-android/README.md)

Stop the stack after collecting results with `docker compose @compose stop`.
