# Run from PowerShell with Docker Desktop and the local EPU Lab images.
# No Compose service or user database is stopped, seeded or migrated here.
[CmdletBinding()]
param([switch]$WithOcr)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$instance = 'epulab-check-' + [guid]::NewGuid().ToString('N')
$testKey = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$image = 'labchain-backend:dev'
$mounts = @('-v', "${root}/backend:/app:ro", '-v', "${root}/docs/samples:/docs/samples:ro")
if ($WithOcr) {
    $image = 'labchain-backend-ocr:dev'
    docker volume inspect labchain_ocr_models | Out-Null
    if ($LASTEXITCODE) { throw 'Missing local OCR models. Omit -WithOcr or use the configured local model volume.' }
    $mounts += @('-v', 'labchain_ocr_models:/data/ocr:ro', '-e', 'RUN_OCR_TESTS=1')
}
docker image inspect $image | Out-Null
if ($LASTEXITCODE) { throw 'Build the application images before testing.' }
docker run --rm -d --network none --name $instance -e POSTGRES_DB=lab_test -e "POSTGRES_PASSWORD=$testKey" postgres:17-alpine | Out-Null
if ($LASTEXITCODE) { throw 'Could not start temporary PostgreSQL.' }
try {
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        docker exec $instance pg_isready -h 127.0.0.1 -U postgres -d lab_test | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Timed out waiting for temporary PostgreSQL.' }
    $testDb = "postgresql+psycopg://postgres:$testKey@127.0.0.1:5432/lab_test"
    $jwtKey = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    docker run --rm --network "container:$instance" @mounts -e "DATABASE_URL=$testDb" -e "JWT_SECRET=$jwtKey" $image sh -ec 'ruff check --no-cache . && alembic upgrade head && pytest -q -p no:cacheprovider'
    if ($LASTEXITCODE) { throw 'Backend verification failed.' }
} finally {
    docker stop $instance | Out-Null
}
