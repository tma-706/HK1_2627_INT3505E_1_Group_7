#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
  echo 'Usage: sh infra/cloud/init-env.sh api.example.org media.example.org' >&2
  exit 1
fi

for host in "$1" "$2"; do
  case "$host" in
    *[!a-z0-9.-]*) echo 'Use lowercase DNS hostnames without a port, scheme or path.' >&2; exit 1 ;;
  esac
  if [ "${#host}" -gt 253 ] || \
    ! printf '%s\n' "$host" | LC_ALL=C grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'; then
    echo 'Use lowercase DNS hostnames without a port, scheme or path.' >&2
    exit 1
  fi
done

if [ "$1" = "$2" ]; then
  echo 'Choose different hostnames for the API and media.' >&2
  exit 1
fi

if [ -e .env.cloud ] || [ -L .env.cloud ]; then
  echo '.env.cloud already exists. Keep the secrets associated with the cloud volumes.' >&2
  exit 1
fi

secrets='LF_DB_ADMIN_PASSWORD LF_DB_READER_PASSWORD LF_IDENTITY_DB_PASSWORD
LF_IDENTITY_WORKER_DB_PASSWORD LF_MEDIA_DB_PASSWORD LF_CURSOR_SECRET
LF_S3_ADMIN_ACCESS_KEY LF_S3_ADMIN_SECRET_KEY LF_S3_ACCESS_KEY LF_S3_SECRET_KEY
LF_S3_WORKER_ACCESS_KEY LF_S3_WORKER_SECRET_KEY LF_IDENTITY_OUTBOX_KEY'

env_content=$(printf 'LF_CLOUD_API_HOST=%s\nLF_CLOUD_MEDIA_HOST=%s' "$1" "$2")
for name in $secrets; do
  value=$(openssl rand -hex 32)
  env_content=$(printf '%s\n%s=%s' "$env_content" "$name" "$value")
done

umask 077
set -C
printf '%s\n' "$env_content" > .env.cloud
echo 'Created .env.cloud. Store a secure copy before deployment.'
