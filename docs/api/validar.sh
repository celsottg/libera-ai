#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
"${CONTAINER_ENGINE:-docker}" run --rm -v "$PWD:/contrato:ro" -w /contrato \
  docker.io/library/python:3.13-slim sh -ec '
    python -m pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore -q \
      openapi-spec-validator==0.9.0 openapi-schema-validator==0.9.0 jsonschema==4.26.0 PyYAML==6.0.3
    python validar.py'
