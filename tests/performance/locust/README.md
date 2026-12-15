# Test Performance Sprint 3

Open index.html from the extracted bundle. summary.csv combines ten measurements. Each locust-* folder contains the runner environment, commit, image IDs and the individual HTML, JSON and CSV results. Database counters cover the entire container lifetime up to the end of the test, including preparation. Resource samples are taken about every 15 seconds, including setup and drain. A missing measurement is not a zero error rate.

## Conditions

GitHub Actions runs one smoke job and five independent jobs on Ubuntu 24.04 hosted runners. Each of the five runs a main profile and then a short check with fresh volumes. Locust and services share the same machine. The isolated loopback stack runs Nginx HTTPS, Core, Worker, PostgreSQL 17 and SeaweedFS. Google, mailbox and document processing are synthetic. Matching, OCR and Android rendering are outside the measurement.

- Load increases from 0 to 75 users in 30 seconds, then holds for 330 seconds.
- Stress starts at 75, rises to 125, 175 and 250 over 20, 20 and 30 seconds and holds for 70, 70 and 150 seconds respectively.
- Spike starts at 75 for 30 seconds, rises to 400 in 10 seconds, holds for 45 seconds, drops to 75 in 10 seconds and observes recovery for 85 seconds. Score three Core API error rates independently by request start stage for requests completed during measurement. Before (reference) and after (recovery) each require less than 1%. During (ramp up, hold at 400 and ramp down pooled by request count) requires less than 2%. A missing phase fails. The overall rate is descriptive.
- Soak holds 50 for 420 seconds. This is a short stability check.
- Load, Soak and Stress require strictly less than 1% failed Core API requests across the full measurement, including ramps. Compare before rounding. Missing data, missed concurrency, missing required successful journeys and runner errors still invalidate a run.
- Breaking Point starts at 50 VU and steps up to 1,000 VU. Hold 1,000 for 35 seconds with successful Core responses, then ramp down to 50 over 20 seconds and measure recovery for 100 seconds (480 seconds total). CI checks Core, PostgreSQL, Nginx and Worker for stops or restarts. Both peak and recovery require the target roles and at least 50 Core requests started and completed in that stage. Only recovery requires an error rate strictly below 1%. The overall error percentage is descriptive.
- Discovery 1 and 3 only browse and search. Check 5, 10 and 25 run the mixed workload. These 120-second checks retain the zero-error rule.

Mixed workload uses six discovery users, two publishers, one claimant and one post author per ten users. A remaining five use 2/1/1/1 to keep claim pairs together. The fixture creates 200 pairs with 160 posts each plus search fixtures. Publishers alternate Lost and Found posts with one in five document posts. Handover uses identify, agreeToReturn and confirmReceipt. The conversation becomes read-only after completion.

## Metrics

Use completed rows with phase=measurement and surface=api. The denominator is the actual measurement duration including ramps. Total req/s includes failed responses. OK/s counts requests meeting expectations, including intentional 404 checks. Error rate divides failed Core requests by all Core requests. Summary p50/p95 are nearest ranks from all successful Core durations pooled across endpoints. Per-operation percentiles in report.html include failures. FLOW counts represent complete business journeys. They are not HTTP requests.

## Local reproduction

Use Docker Compose v2 or later with Linux containers, Node 22, Python 3.13 in a virtual environment, Git and Bash with OpenSSL. Run from the repo root with ports 8443, 8444 and 8025 free. Use a fresh output path for each run.

    python -m pip install -r tests/performance/locust/requirements.txt
    python -m unittest discover -s tests/performance/locust
    python tests/performance/locust/run.py check-5 .local/check-5
    python tests/performance/locust/run.py all .local/main
    python tests/performance/locust/run.py baseline .local/short
    python tests/performance/locust/recompute.py .local/main

The local wrapper runs smoke checks before starting measurements. CI runs smoke independently to preserve the other results when a scenario fails. To recompute all completed measurements in a downloaded bundle, use python recompute.py . in its extracted folder. Use the SHA from commit.txt to check out the measured revision.
