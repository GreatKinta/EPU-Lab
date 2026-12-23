<#
.SYNOPSIS
  DevSecOps Security Scanner for EPU Lab (runs completely in Docker containers).
  1. SAST (Bandit) on backend Python code
  2. SCA (pip-audit & npm audit) on locked backend/frontend dependencies
  3. OWASP Top 10 automated Attack -> Defense test suite (pytest)
#>

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "`n=== [1/4] SAST: Bandit Python Security Scan ===" -ForegroundColor Cyan
docker run --rm --platform linux/amd64 `
  -v "${RepoRoot}\backend:/app:ro" `
  python:3.12-slim sh -c "pip install -q --no-cache-dir bandit && bandit -r /app/app -ll -ii"
if ($LASTEXITCODE -ne 0) { Write-Error "Bandit found Medium/High issues"; exit $LASTEXITCODE }

Write-Host "`n=== [2/4] SCA: Frontend npm audit (production runtime deps) ===" -ForegroundColor Cyan
docker run --rm --platform linux/amd64 `
  -v "${RepoRoot}\frontend:/src:ro" `
  node:24-bookworm-slim sh -c "mkdir -p /tmp/audit && cp /src/package.json /src/package-lock.json /tmp/audit/ && cd /tmp/audit && npm audit --omit=dev --audit-level=high"
if ($LASTEXITCODE -ne 0) { Write-Error "npm audit found High/Critical vulnerabilities"; exit $LASTEXITCODE }

Write-Host "`n=== [3/4] SCA: Backend pip-audit (Python requirements.lock) ===" -ForegroundColor Cyan
docker run --rm --platform linux/amd64 `
  -v "${RepoRoot}\backend:/app:ro" `
  python:3.12-slim sh -c "pip install -q --no-cache-dir pip-audit && pip-audit -r /app/requirements.lock --progress-spinner off"
if ($LASTEXITCODE -ne 0) {
  Write-Warning "pip-audit reported upstream advisories (review output above)."
}

Write-Host "`n=== [4/4] Automated OWASP Top 10 Attack -> Defense Suite ===" -ForegroundColor Cyan
$envMap = @{}
Get-Content ".env" | ForEach-Object {
  if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)\s*$') { $envMap[$matches[1]] = $matches[2] }
}
$pgUser = $envMap["POSTGRES_USER"]
$pgPass = $envMap["POSTGRES_PASSWORD"]
docker run --rm --platform linux/amd64 --network labchain_default --env-file .env `
  -e "DATABASE_URL=postgresql+psycopg://${pgUser}:${pgPass}@postgres:5432/labchain_test" `
  -e "APP_ENV=test" -e "DEMO_PASSWORD=" -e "OCR_ENABLED=false" `
  -v "${RepoRoot}\backend:/app" `
  labchain-backend:dev sh -c "alembic upgrade head && pytest tests/test_security_owasp.py tests/test_e2ee_privacy.py -v"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nALL SECURITY SCAN STAGES COMPLETED." -ForegroundColor Green
