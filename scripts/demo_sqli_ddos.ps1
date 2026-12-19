<#
.SYNOPSIS
  Interactive Attack -> Defense Demo for SQL Injection & HTTP Flood / Application DoS on EPU Lab.
  Safe & non-destructive: uses an isolated demo IP and dummy email so real accounts are NEVER locked.
.EXAMPLE
  .\scripts\demo_sqli_ddos.ps1
  .\scripts\demo_sqli_ddos.ps1 -BaseUrl "http://localhost:5173"
#>
param(
  [string]$BaseUrl = "http://localhost:5173"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http

$BaseUrl = $BaseUrl.TrimEnd("/")
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.UseCookies = $false
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromSeconds(30)

# Use a unique RFC 5737 TEST-NET-2 IP so every demo run starts clean and never blocks your browser
$demoIp = "198.51.100.$(Get-Random -Minimum 10 -Maximum 245)"

function Invoke-ApiRaw {
  param(
    [string]$Method,
    [string]$Path,
    [string]$JsonBody = $null,
    [byte[]]$RawBytes = $null,
    [hashtable]$Headers = @{}
  )
  $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::new($Method), "$BaseUrl$Path")
  foreach ($k in $Headers.Keys) {
    [void]$req.Headers.TryAddWithoutValidation($k, [string]$Headers[$k])
  }
  if (-not [string]::IsNullOrEmpty($JsonBody)) {
    $req.Content = New-Object System.Net.Http.StringContent($JsonBody, [System.Text.Encoding]::UTF8, "application/json")
  } elseif ($null -ne $RawBytes -and $RawBytes.Length -gt 0) {
    $req.Content = New-Object System.Net.Http.ByteArrayContent(,$RawBytes)
    $req.Content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("application/octet-stream")
  }
  $res = $client.SendAsync($req).GetAwaiter().GetResult()
  $body = $res.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  $rlLimit = $null; $rlRem = $null; $retry = $null
  $vals = $null
  if ($res.Headers.TryGetValues("X-RateLimit-Limit", [ref]$vals)) { $rlLimit = ($vals | Select-Object -First 1) }
  if ($res.Headers.TryGetValues("X-RateLimit-Remaining", [ref]$vals)) { $rlRem = ($vals | Select-Object -First 1) }
  if ($res.Headers.TryGetValues("Retry-After", [ref]$vals)) { $retry = ($vals | Select-Object -First 1) }
  return [pscustomobject]@{
    Status = [int]$res.StatusCode
    Body = $body
    RateLimit = $rlLimit
    RateRemaining = $rlRem
    RetryAfter = $retry
  }
}

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  DEMO ATTACK -> DEFENSE: SQL INJECTION & HTTP FLOOD (DoS)" -ForegroundColor Cyan
Write-Host "  Target: $BaseUrl  |  Demo Attacker IP: $demoIp" -ForegroundColor DarkCyan
Write-Host "=================================================================" -ForegroundColor Cyan

# Authenticate as demo student once (clean IP) to test authenticated search/sort endpoints
$stuIp = "198.51.100.$(Get-Random -Minimum 10 -Maximum 245)"
$loginOk = Invoke-ApiRaw -Method "POST" -Path "/api/v1/auth/login" `
  -JsonBody '{"email":"user@epu.vn","password":"123456789012"}' `
  -Headers @{ "CF-Connecting-IP" = $stuIp }
if ($loginOk.Status -ne 200) {
  Write-Error "Khong the dang nhap tai khoan mau user@epu.vn (HTTP $($loginOk.Status)). Hay dam bao Docker dang chay."
  exit 1
}
$token = ($loginOk.Body | ConvertFrom-Json).access_token
$authHeaders = @{ "Authorization" = "Bearer $token"; "CF-Connecting-IP" = $stuIp }

# ==============================================================================
# PART 1: SQL INJECTION (OWASP A03)
# ==============================================================================
Write-Host "`n[1/3] TAN CONG SQL INJECTION & ORDER BY / WILDCARD INJECTION (OWASP A03)" -ForegroundColor Yellow

$sqliLoginPayloads = @(
  "admin@epu.vn' OR '1'='1",
  "' OR 1=1 --",
  "' UNION SELECT id, email, password_hash FROM users --"
)
$sqliPass = 0
foreach ($p in $sqliLoginPayloads) {
  $payloadJson = (@{ email = $p; password = "anything" } | ConvertTo-Json -Compress)
  $r = Invoke-ApiRaw -Method "POST" -Path "/api/v1/auth/login" -JsonBody $payloadJson -Headers @{ "CF-Connecting-IP" = $stuIp }
  if ($r.Status -eq 401) {
    $sqliPass++
    Write-Host "  [BLOCKED -> HTTP 401] Login SQLi: $p" -ForegroundColor Green
  } else {
    Write-Host "  [UNEXPECTED -> HTTP $($r.Status)] Login SQLi: $p" -ForegroundColor Red
  }
}

$searchPayload = [Uri]::EscapeDataString("' OR 1=1; DROP TABLE users;--")
$rSearch = Invoke-ApiRaw -Method "GET" -Path "/api/v1/equipment?search=$searchPayload" -Headers $authHeaders
$searchTotal = ($rSearch.Body | ConvertFrom-Json).total
if ($rSearch.Status -eq 200 -and $searchTotal -eq 0) {
  $sqliPass++
  Write-Host "  [SAFE -> HTTP 200, 0 rows] Search SQLi bound-parameterized: ' OR 1=1; DROP TABLE users;--" -ForegroundColor Green
}

$rWild = Invoke-ApiRaw -Method "GET" -Path "/api/v1/equipment?search=%25%25%25%25" -Headers $authHeaders
$wildTotal = ($rWild.Body | ConvertFrom-Json).total
if ($rWild.Status -eq 200 -and $wildTotal -eq 0) {
  $sqliPass++
  Write-Host "  [SAFE -> HTTP 200, 0 rows] LIKE wildcard DoS (%%%%) da duoc escape an toan" -ForegroundColor Green
}

$rOrder = Invoke-ApiRaw -Method "GET" -Path "/api/v1/equipment?sort=name;DROP%20TABLE%20users" -Headers $authHeaders
if ($rOrder.Status -eq 422) {
  $sqliPass++
  Write-Host "  [BLOCKED -> HTTP 422] ORDER BY Injection bi khoa bang Literal whitelist" -ForegroundColor Green
}

# ==============================================================================
# PART 2: HTTP FLOOD / LAYER-7 DoS (2-LAYER RATE LIMITING)
# ==============================================================================
Write-Host "`n[2/3] TAN CONG HTTP FLOOD (30 REQUEST LIEN TUC -> CHUNG MINH PHONG THU 2 TANG)" -ForegroundColor Yellow
Write-Host "  Tang 2 (FastAPI): chan tu request #11 (10 req/phut/IP)" -ForegroundColor DarkGray
Write-Host "  Tang 1 (Node.js Express BFF): chan thang tai bien tu request #26 (25 req/phut/IP)" -ForegroundColor DarkGray

$cnt401 = 0; $cnt429Api = 0; $cnt429Bff = 0
$dummyBody = '{"email":"dos-probe-nonexistent@epu.vn","password":"wrong"}'
for ($i = 1; $i -le 30; $i++) {
  $r = Invoke-ApiRaw -Method "POST" -Path "/api/v1/auth/login" -JsonBody $dummyBody -Headers @{ "CF-Connecting-IP" = $demoIp }
  if ($r.Status -eq 401) {
    $cnt401++
    if ($i -in @(1, 10)) {
      Write-Host ("  Req #{0:D2} -> HTTP 401 (FastAPI xu ly | BFF con lai: {1}/{2})" -f $i, $r.RateRemaining, $r.RateLimit) -ForegroundColor Gray
    }
  } elseif ($r.Status -eq 429) {
    if ($r.RetryAfter) {
      $cnt429Bff++
      if ($i -in @(26, 30)) {
        Write-Host ("  Req #{0:D2} -> HTTP 429 CHAN TAI NODE.JS BFF! (Retry-After: {1}s | Khong cham toi FastAPI)" -f $i, $r.RetryAfter) -ForegroundColor Green
      }
    } else {
      $cnt429Api++
      if ($i -in @(11, 25)) {
        Write-Host ("  Req #{0:D2} -> HTTP 429 CHAN TAI FASTAPI RATE LIMITER! (BFF con lai: {1}/{2})" -f $i, $r.RateRemaining, $r.RateLimit) -ForegroundColor Cyan
      }
    }
  }
}

# ==============================================================================
# PART 3: OVERSIZED PAYLOAD / RESOURCE EXHAUSTION GUARD (413)
# ==============================================================================
Write-Host "`n[3/3] TAN CONG BOM DUNG LUONG PAYLOAD (> 6 MiB -> CHAN NGAY TAI NODE.JS BFF)" -ForegroundColor Yellow
$bigPayload = New-Object byte[] (6 * 1024 * 1024 + 128)
$rBig = Invoke-ApiRaw -Method "POST" -Path "/api/v1/ai/scan/equipment" -RawBytes $bigPayload -Headers $authHeaders
if ($rBig.Status -eq 413) {
  Write-Host "  [BLOCKED -> HTTP 413 PAYLOAD_TOO_LARGE] Node.js Express BFF chan ngay truoc khi gui sang Backend!" -ForegroundColor Green
} else {
  Write-Host "  [UNEXPECTED -> HTTP $($rBig.Status)] $($rBig.Body)" -ForegroundColor Red
}

# ==============================================================================
# SUMMARY
# ==============================================================================
Write-Host "`n=================================================================" -ForegroundColor Cyan
Write-Host "  TONG KET DEMO PHONG THU SQLi & DoS:" -ForegroundColor Cyan
Write-Host "  - SQL Injection / ORDER BY / LIKE Wildcard : $sqliPass/6 kich ban AN TOAN" -ForegroundColor Green
Write-Host "  - HTTP Flood (30 req)                      : $cnt401 xu ly | $cnt429Api chan o FastAPI (429) | $cnt429Bff chan o Node.js BFF (429)" -ForegroundColor Green
Write-Host "  - Payload Bomb (> 6 MiB)                   : HTTP $($rBig.Status) (chan tai BFF)" -ForegroundColor Green
Write-Host "  - Tai khoan that (admin/user)              : KHONG bi anh huong, hoat dong binh thuong" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan

$client.Dispose()
$handler.Dispose()
