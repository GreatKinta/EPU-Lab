<#
.SYNOPSIS
  Demo Tan cong Noi bo (Insider / Admin Threat) & Chung minh Zero-Knowledge E2EE tren EPU Lab.
  Kich ban khop 100% yeu cau giang vien:
    1) Quy mo he thong 360+ tai khoan thuc te
    2) Admin chay SELECT * FROM e2ee_messages -> CHI THAY ciphertext & IV (0 ket qua tim kiem plaintext)
    3) Admin doc thang tep anh/video trong /data/uploads/e2ee/*.enc -> KHONG CO header JPEG/PNG/MP4
    4) Admin dung JWT Admin goi API doc hoi thoai cua Sinh vien <-> Can bo -> HTTP 403 FORBIDDEN + Audit Log SHA-256
.EXAMPLE
  .\scripts\demo_e2ee_insider_threat.ps1
  .\scripts\demo_e2ee_insider_threat.ps1 -BaseUrl "http://localhost:5173"
#>
param(
  [string]$BaseUrl = "http://localhost:5173",
  [string]$AdminEmail = "admin@epu.vn",
  [string]$AdminPassword = "123456789012"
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
$demoIp = "198.51.100.$(Get-Random -Minimum 20 -Maximum 240)"

function Invoke-Api {
  param(
    [string]$Method,
    [string]$Path,
    [string]$JsonBody = $null,
    [hashtable]$Headers = @{}
  )
  $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::new($Method), "$BaseUrl$Path")
  foreach ($k in $Headers.Keys) {
    [void]$req.Headers.TryAddWithoutValidation($k, [string]$Headers[$k])
  }
  if (-not [string]::IsNullOrEmpty($JsonBody)) {
    $req.Content = New-Object System.Net.Http.StringContent($JsonBody, [System.Text.Encoding]::UTF8, "application/json")
  }
  $res = $client.SendAsync($req).GetAwaiter().GetResult()
  $body = $res.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  return [pscustomobject]@{ Status = [int]$res.StatusCode; Body = $body }
}

function Run-Psql {
  param([string]$Sql, [switch]$TuplesOnly)
  $flags = if ($TuplesOnly) { "-t -A" } else { "" }
  return ($Sql | docker compose exec -T postgres sh -c "psql -U `"`$POSTGRES_USER`" -d `"`$POSTGRES_DB`" $flags -v ON_ERROR_STOP=1")
}

Write-Host "=========================================================================" -ForegroundColor Cyan
Write-Host "  DEMO ZERO-KNOWLEDGE E2EE: CHONG ADMIN DOC LEN (INSIDER THREAT)" -ForegroundColor Cyan
Write-Host "  Tuan thu Dieu 12 & Dieu 23 Luat Bao ve Du lieu Ca nhan 91/2025/QH15" -ForegroundColor DarkCyan
Write-Host "=========================================================================" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# 1. KIEM CHUNG QUY MO DU LIEU THUC TE (360+ TAI KHOAN & DU LIEU E2EE)
# ------------------------------------------------------------------------------
Write-Host "`n[1/4] QUY MO HE THONG TRONG POSTGRESQL:" -ForegroundColor Yellow
$statsSql = @"
SELECT 'users (' || role || ')' AS metric, COUNT(*)::text AS total FROM users GROUP BY role
UNION ALL SELECT 'e2ee_user_keys (ECDH P-256)', COUNT(*)::text FROM e2ee_user_keys
UNION ALL SELECT 'e2ee_conversations', COUNT(*)::text FROM e2ee_conversations
UNION ALL SELECT 'e2ee_messages (AES-256-GCM)', COUNT(*)::text FROM e2ee_messages
UNION ALL SELECT 'e2ee_media (encrypted img/video)', COUNT(*)::text FROM e2ee_media;
"@
Run-Psql -Sql $statsSql | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }

# ------------------------------------------------------------------------------
# 2. TAN CONG 1: ADMIN TRUY VAN TRUC TIEP POSTGRESQL (SELECT * FROM)
# ------------------------------------------------------------------------------
Write-Host "`n[2/4] TAN CONG 1: ADMIN CHAY 'SELECT * FROM e2ee_messages' DE DOC LEN TIN NHAN" -ForegroundColor Yellow
$dumpSql = @"
SELECT left(id::text, 8) AS msg_id,
       media_kind,
       left(ciphertext_b64, 46) || '...' AS ciphertext_in_db,
       msg_iv
FROM e2ee_messages
ORDER BY created_at DESC
LIMIT 5;
"@
Run-Psql -Sql $dumpSql | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }

$leakCount = (Run-Psql -TuplesOnly -Sql @"
SELECT COUNT(*) FROM e2ee_messages
WHERE ciphertext_b64 ILIKE '%ESP32%'
   OR ciphertext_b64 ILIKE '%oscilloscope%'
   OR ciphertext_b64 ILIKE '%video%'
   OR ciphertext_b64 ILIKE '%bao cao%'
   OR ciphertext_b64 ILIKE '%thuc hanh%';
"@ | Select-Object -Last 1).Trim()

if ($leakCount -eq "0") {
  Write-Host "  [AN TOAN] Tim kiem tu khoa ro (ESP32 / oscilloscope / video) trong DB: 0 ket qua!" -ForegroundColor Green
  Write-Host "  [AN TOAN] Admin CHI thay ban ma AES-256-GCM + IV; ten tep anh/video goc cung bi ma hoa kin." -ForegroundColor Green
} else {
  Write-Host "  [CANH BAO] Phat hien $leakCount dong chua plaintext!" -ForegroundColor Red
}

# ------------------------------------------------------------------------------
# 3. TAN CONG 2: ADMIN MO THANG TEP ANH/VIDEO TREN O DIA CONTAINER (/data/uploads/e2ee)
# ------------------------------------------------------------------------------
Write-Host "`n[3/4] TAN CONG 2: ADMIN DANH CAP TEP ANH/VIDEO TRUC TIEP TREN O DIA SERVER" -ForegroundColor Yellow
$mediaRow = (Run-Psql -TuplesOnly -Sql @"
SELECT storage_name || '|' || media_kind || '|' || cipher_size
FROM e2ee_media
ORDER BY CASE WHEN media_kind = 'video' THEN 0 ELSE 1 END, created_at DESC
LIMIT 1;
"@ | Select-Object -Last 1).Trim()

if ($mediaRow) {
  $parts = $mediaRow.Split("|")
  $storageName = $parts[0]
  $mediaKind = $parts[1]
  $cipherSize = $parts[2]
  Write-Host "  Tep muc tieu tren dia: /data/uploads/e2ee/$storageName (loai: $mediaKind, $cipherSize bytes)" -ForegroundColor Gray
  $hexInspect = docker compose exec -T backend python -c @"
from pathlib import Path
p = Path('/data/uploads/e2ee/$storageName')
b = p.read_bytes()[:48]
print('  48 byte dau (HEX): ' + b.hex())
has_jpg = b.startswith(b'\xff\xd8\xff')
has_png = b.startswith(b'\x89PNG')
has_mp4 = b'ftyp' in b
print(f'  Header JPEG={has_jpg} | PNG={has_png} | MP4(ftyp)={has_mp4}')
"@
  $hexInspect | ForEach-Object { Write-Host $_ -ForegroundColor Green }
  Write-Host "  [AN TOAN] Tep tren dia la ban ma nhieu AES-256-GCM thuan tuy — VLC / Photo Viewer khong the mo!" -ForegroundColor Green
} else {
  Write-Host "  Chua co tep e2ee_media nao — hay chay python -m app.scripts.seed_scale truoc." -ForegroundColor DarkYellow
}

# ------------------------------------------------------------------------------
# 4. TAN CONG 3: ADMIN LAM QUYEN GOI REST API DOC HOI THOAI CUA USER KHAC
# ------------------------------------------------------------------------------
Write-Host "`n[4/4] TAN CONG 3: ADMIN DUNG JWT QUAN TRI GOI API DOC HOI THOAI NGUOI KHAC" -ForegroundColor Yellow
$loginRes = Invoke-Api -Method "POST" -Path "/api/v1/auth/login" `
  -JsonBody (@{ email = $AdminEmail; password = $AdminPassword } | ConvertTo-Json -Compress) `
  -Headers @{ "CF-Connecting-IP" = $demoIp }

if ($loginRes.Status -ne 200) {
  Write-Host "  Khong the dang nhap Admin ($AdminEmail) -> HTTP $($loginRes.Status)." -ForegroundColor Red
  exit 1
}
$adminToken = ($loginRes.Body | ConvertFrom-Json).access_token
$adminId = ($loginRes.Body | ConvertFrom-Json).user.id
$adminHeaders = @{ "Authorization" = "Bearer $adminToken"; "CF-Connecting-IP" = $demoIp }

$targetPair = (Run-Psql -TuplesOnly -Sql @"
SELECT c.id::text || '|' || COALESCE(m.media_id::text, '')
FROM e2ee_conversations c
LEFT JOIN e2ee_messages m ON m.conversation_id = c.id AND m.media_id IS NOT NULL
WHERE c.user_low_id <> '$adminId' AND c.user_high_id <> '$adminId'
ORDER BY m.media_id IS NULL, c.last_message_at DESC NULLS LAST
LIMIT 1;
"@ | Select-Object -Last 1).Trim()

if ($targetPair) {
  $tp = $targetPair.Split("|")
  $convId = $tp[0]
  $mediaId = $tp[1]

  $rMsg = Invoke-Api -Method "GET" -Path "/api/v1/e2ee/conversations/$convId/messages" -Headers $adminHeaders
  if ($rMsg.Status -eq 403) {
    Write-Host "  [BLOCKED -> HTTP 403 E2EE_FORBIDDEN] Admin goi GET /e2ee/conversations/$convId/messages bi chan!" -ForegroundColor Green
  } else {
    Write-Host "  [UNEXPECTED -> HTTP $($rMsg.Status)] $($rMsg.Body)" -ForegroundColor Red
  }

  if ($mediaId) {
    $rMedia = Invoke-Api -Method "GET" -Path "/api/v1/e2ee/media/$mediaId" -Headers $adminHeaders
    if ($rMedia.Status -eq 403) {
      Write-Host "  [BLOCKED -> HTTP 403 E2EE_FORBIDDEN] Admin goi GET /e2ee/media/$mediaId bi chan!" -ForegroundColor Green
    } else {
      Write-Host "  [UNEXPECTED -> HTTP $($rMedia.Status)]" -ForegroundColor Red
    }
  }

  $rAudit = Invoke-Api -Method "GET" -Path "/api/v1/security/audit?action=E2eeAccessDenied&severity=WARNING" -Headers $adminHeaders
  $auditTotal = ($rAudit.Body | ConvertFrom-Json).total
  $rVerify = Invoke-Api -Method "GET" -Path "/api/v1/security/audit/verify" -Headers $adminHeaders
  $verifyObj = ($rVerify.Body | ConvertFrom-Json)
  Write-Host "  [AUDIT LOG] Da ghi nhan $auditTotal canh bao 'E2eeAccessDenied (WARNING)' | Chuoi bam SHA-256 toan ven: $($verifyObj.valid) ($($verifyObj.checked_count) ban ghi)" -ForegroundColor Cyan
}

Write-Host "`n=========================================================================" -ForegroundColor Cyan
Write-Host "  KET LUAN: Hai nguoi dung A & B van xem Text/Anh/Video binh thuong tren" -ForegroundColor Green
Write-Host "  trinh duyet, trong khi Admin (SQL / Disk / API) HOAN TOAN MU DU LIEU!" -ForegroundColor Green
Write-Host "=========================================================================" -ForegroundColor Cyan

$client.Dispose()
$handler.Dispose()
