$ErrorActionPreference = 'Stop'

$RootDir = $PSScriptRoot
if (Test-Path (Join-Path $RootDir 'server\ai\service.py')) {
    $RepoDir = $RootDir
} elseif (Test-Path (Join-Path $RootDir 'visionhr\server\ai\service.py')) {
    $RepoDir = Join-Path $RootDir 'visionhr'
} else {
    $RepoDir = $RootDir
}
$ServerDir = Join-Path $RepoDir 'server'
$CloudflaredExe = Join-Path $RepoDir 'cloudflared.exe'
$LogDir = Join-Path $RootDir 'logs'
$UrlFile = Join-Path $RootDir 'AI_TUNNEL_URL.txt'

$AiOutLog = Join-Path $LogDir 'ai-service.out.log'
$AiErrLog = Join-Path $LogDir 'ai-service.err.log'
$CfOutLog = Join-Path $LogDir 'cloudflared.out.log'
$CfErrLog = Join-Path $LogDir 'cloudflared.err.log'

if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}

if (-not (Test-Path $CloudflaredExe)) {
    Write-Host "[LOI] Khong tim thay file: $CloudflaredExe" -ForegroundColor Red
    Read-Host "Nhan Enter de thoat"
    exit 1
}

function Test-AiHealth {
    try {
        $res = Invoke-RestMethod -Uri 'http://127.0.0.1:8001/health' -TimeoutSec 2
        return ($res -and $res.status -eq 'ok')
    } catch {
        return $false
    }
}

function Read-LogSafe {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return '' }
    try {
        $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
        try {
            $sr = New-Object System.IO.StreamReader($fs)
            return $sr.ReadToEnd()
        } finally {
            $fs.Dispose()
        }
    } catch {
        return ''
    }
}

$aiProc = $null
$cfProc = $null
$startedAiHere = $false

try {
    Clear-Host
    Write-Host "================================================================" -ForegroundColor Cyan
    Write-Host "  VISIONHR - DANG KHOI DONG AI & CLOUDFLARE TUNNEL..." -ForegroundColor Cyan
    Write-Host "================================================================" -ForegroundColor Cyan
    Write-Host ""

    # 1. Khoi dong AI Python neu cong 8001 chua chay
    if (Test-AiHealth) {
        Write-Host "[OK] AI Python da chay san tai http://127.0.0.1:8001" -ForegroundColor Green
    } else {
        Write-Host "[1/2] Dang khoi dong AI Python (InsightFace + MiniFASNetV2)..." -ForegroundColor Yellow
        Remove-Item $AiOutLog, $AiErrLog -ErrorAction SilentlyContinue
        $aiProc = Start-Process -FilePath 'python' `
            -ArgumentList 'ai/service.py' `
            -WorkingDirectory $ServerDir `
            -NoNewWindow `
            -RedirectStandardOutput $AiOutLog `
            -RedirectStandardError $AiErrLog `
            -PassThru
        $startedAiHere = $true

        $aiReady = $false
        for ($i = 0; $i -lt 60; $i++) {
            if ($aiProc.HasExited) {
                Write-Host "[LOI] AI Python bi dung dot ngot. Xem log ben duoi:" -ForegroundColor Red
                if (Test-Path $AiErrLog) { Get-Content $AiErrLog -Tail 15 }
                if (Test-Path $AiOutLog) { Get-Content $AiOutLog -Tail 15 }
                exit 1
            }
            if (Test-AiHealth) {
                $aiReady = $true
                break
            }
            Start-Sleep -Milliseconds 1000
        }

        if (-not $aiReady) {
            Write-Host "[LOI] AI Python khoi dong qua lau (>60s). Kiem tra log tai: $LogDir" -ForegroundColor Red
            exit 1
        }
        Write-Host "[OK] AI Python da san sang!" -ForegroundColor Green
    }

    # 2. Khoi dong Cloudflare Tunnel (an log nhieu, chi lay link)
    Write-Host "[2/2] Dang mo Cloudflare Tunnel va lay link..." -ForegroundColor Yellow
    Remove-Item $CfOutLog, $CfErrLog -ErrorAction SilentlyContinue

    $cfProc = Start-Process -FilePath $CloudflaredExe `
        -ArgumentList '--no-autoupdate', 'tunnel', '--url', 'http://127.0.0.1:8001' `
        -WorkingDirectory $RepoDir `
        -NoNewWindow `
        -RedirectStandardOutput $CfOutLog `
        -RedirectStandardError $CfErrLog `
        -PassThru

    $tunnelUrl = $null
    $pattern = 'https://[a-z0-9-]+\.trycloudflare\.com'

    for ($i = 0; $i -lt 60; $i++) {
        if ($cfProc.HasExited) {
            Write-Host "[LOI] cloudflared bi thoat dot ngot. Chi tiet log:" -ForegroundColor Red
            if (Test-Path $CfErrLog) { Get-Content $CfErrLog -Tail 15 }
            exit 1
        }

        foreach ($file in @($CfErrLog, $CfOutLog)) {
            $content = Read-LogSafe $file
            if ($content -match $pattern) {
                $tunnelUrl = $Matches[0]
                break
            }
        }

        if ($tunnelUrl) { break }
        Start-Sleep -Milliseconds 500
    }

    if (-not $tunnelUrl) {
        Write-Host "[LOI] Khong lay duoc link trycloudflare.com sau 30 giay." -ForegroundColor Red
        if (Test-Path $CfErrLog) { Get-Content $CfErrLog -Tail 20 }
        exit 1
    }

    # Luu ra file va copy vao Clipboard
    Set-Content -Path $UrlFile -Value $tunnelUrl -Encoding UTF8
    $copied = $false
    try {
        Set-Clipboard -Value $tunnelUrl
        $copied = $true
    } catch {
        $copied = $false
    }

    # Tu dong dong bo link Tunnel len Render (khong can mo Render dan tay hay rebuild)
    $renderSynced = $false
    $renderSyncMsg = ''
    $renderBaseUrl = 'https://visionhr.onrender.com'
    $tunnelSecret = ''
    $envPath = Join-Path $ServerDir '.env'
    if (Test-Path $envPath) {
        foreach ($line in Get-Content $envPath) {
            if ($line -match '^\s*AI_TUNNEL_SECRET\s*=\s*(.+)$') {
                $tunnelSecret = $Matches[1].Trim().Trim('"').Trim("'")
            } elseif (-not $tunnelSecret -and $line -match '^\s*JWT_SECRET\s*=\s*(.+)$') {
                $tunnelSecret = $Matches[1].Trim().Trim('"').Trim("'")
            } elseif ($line -match '^\s*RENDER_API_URL\s*=\s*(.+)$') {
                $renderBaseUrl = $Matches[1].Trim().Trim('"').Trim("'").TrimEnd('/')
            }
        }
    }

    if ($tunnelSecret) {
        Write-Host "[3/3] Dang tu dong day link Tunnel len Render ($renderBaseUrl)..." -ForegroundColor Yellow
        try {
            $syncBody = @{ url = $tunnelUrl } | ConvertTo-Json -Compress
            $syncRes = Invoke-RestMethod -Method Post `
                -Uri "$renderBaseUrl/api/settings/ai-tunnel" `
                -Headers @{ 'x-tunnel-secret' = $tunnelSecret } `
                -ContentType 'application/json' `
                -Body $syncBody `
                -TimeoutSec 60
            if ($syncRes -and $syncRes.success) {
                $renderSynced = $true
            }
        } catch {
            $renderSyncMsg = $_.Exception.Message
        }
    }

    Clear-Host
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host "  VISIONHR - AI & TUNNEL DANG CHAY (SAN SANG DEMO)" -ForegroundColor Green
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "  Trang thai AI : SAN SANG (http://127.0.0.1:8001)" -ForegroundColor White
    Write-Host "  Link Tunnel   : $tunnelUrl" -ForegroundColor Yellow
    Write-Host ""
    if ($renderSynced) {
        Write-Host "  [DA TU DONG DONG BO LEN RENDER]" -ForegroundColor Cyan
        Write-Host "  -> Khong can vao Render dan link hay rebuild! Mo web la quet mat ngay." -ForegroundColor Gray
    } else {
        if ($renderSyncMsg) {
            Write-Host "  [CHUA DONG BO TU DONG DUOC]: $renderSyncMsg" -ForegroundColor Yellow
        }
        if ($copied) {
            Write-Host "  [DA TU DONG COPY] Link da nam san trong Clipboard!" -ForegroundColor Cyan
            Write-Host "  -> Vao Render -> Environment -> AI_SERVICE_URL -> bam Ctrl + V" -ForegroundColor Gray
        } else {
            Write-Host "  -> Copy link mau vang o tren dan vao AI_SERVICE_URL tren Render." -ForegroundColor Gray
        }
    }
    Write-Host ""
    Write-Host "  File luu link : $UrlFile" -ForegroundColor Gray
    Write-Host "  Thu muc log   : $LogDir" -ForegroundColor Gray
    Write-Host ""
    Write-Host "----------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host "  Giu cua so nay MO trong luc demo/bao ve." -ForegroundColor White
    Write-Host "  Nhan Ctrl + C hoac dong cua so nay de tat." -ForegroundColor White
    Write-Host "================================================================" -ForegroundColor Green

    while (-not $cfProc.HasExited) {
        Start-Sleep -Seconds 1
    }

    Write-Host ""
    Write-Host "[CANH BAO] Cloudflare Tunnel da dung lai." -ForegroundColor Yellow
} finally {
    if ($cfProc -and -not $cfProc.HasExited) {
        Stop-Process -Id $cfProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($startedAiHere -and $aiProc -and -not $aiProc.HasExited) {
        Stop-Process -Id $aiProc.Id -Force -ErrorAction SilentlyContinue
    }
}
