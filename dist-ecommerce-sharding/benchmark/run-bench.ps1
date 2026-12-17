$ErrorActionPreference = "Stop"

Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force -Path "benchmark/results" | Out-Null

function Set-EnvValue([string]$Key, [string]$Value) {
    $lines = Get-Content ".env"
    $found = $false
    $updated = foreach ($line in $lines) {
        if ($line -match "^$Key=") {
            $found = $true
            "$Key=$Value"
        } else {
            $line
        }
    }
    if (-not $found) { $updated += "$Key=$Value" }
    [System.IO.File]::WriteAllLines((Resolve-Path ".env"), $updated, [System.Text.UTF8Encoding]::new($false))
}

function Wait-Healthy {
    Write-Host "Menunggu backend siap di http://localhost:3000/health ..."
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $resp = Invoke-WebRequest -Uri "http://localhost:3000/health" -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) { return }
        } catch {}
        Start-Sleep -Seconds 1
    }
    throw "Backend tidak merespons tepat waktu."
}

$envText = Get-Content ".env"
$origActive = (($envText | Where-Object { $_ -match "^ACTIVE_SHARDS=" }) -replace "^ACTIVE_SHARDS=", "")
if ($origActive -is [array]) { $origActive = $origActive[0] }
if (-not $origActive) { $origActive = "3" }
$origLog = (($envText | Where-Object { $_ -match "^ENABLE_REQUEST_LOG=" }) -replace "^ENABLE_REQUEST_LOG=", "")
if ($origLog -is [array]) { $origLog = $origLog[0] }
if (-not $origLog) { $origLog = "false" }

Set-EnvValue "ENABLE_REQUEST_LOG" "false"

foreach ($n in 1, 2, 3) {
    Write-Host "`n=========================================="
    Write-Host " BENCHMARK KONFIGURASI: $n SHARD"
    Write-Host "=========================================="
    Set-EnvValue "ACTIVE_SHARDS" "$n"
    docker compose up -d --no-deps backend | Out-Null
    Wait-Healthy

    Write-Host "Reseed dataset identik untuk $n shard..."
    Invoke-RestMethod -Method Post -Uri "http://localhost:3000/admin/reseed" -ContentType "application/json" -Body "{}" | Out-Null

    Write-Host "Warm-up singkat..."
    cmd /c "npx --yes autocannon -c 5 -d 3 http://localhost:3000/customers/7 >nul 2>&1"

    Write-Host "[$n shard] Running: GET /customers/7"
    $out1 = cmd /c "npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/customers/7"
    [System.IO.File]::WriteAllText((Join-Path (Get-Location) "benchmark/results/s${n}_customers_7.json"), ($out1 -join "`n"), [System.Text.UTF8Encoding]::new($false))

    Write-Host "[$n shard] Running: GET /customers"
    $out2 = cmd /c "npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/customers"
    [System.IO.File]::WriteAllText((Join-Path (Get-Location) "benchmark/results/s${n}_customers.json"), ($out2 -join "`n"), [System.Text.UTF8Encoding]::new($false))

    Write-Host "[$n shard] Running: GET /products"
    $out3 = cmd /c "npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/products"
    [System.IO.File]::WriteAllText((Join-Path (Get-Location) "benchmark/results/s${n}_products.json"), ($out3 -join "`n"), [System.Text.UTF8Encoding]::new($false))
}

Write-Host "`nMerangkum hasil benchmark..."
node benchmark/summarize.js

Set-EnvValue "ACTIVE_SHARDS" $origActive
Set-EnvValue "ENABLE_REQUEST_LOG" $origLog
docker compose up -d --no-deps backend | Out-Null
Wait-Healthy
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/admin/reseed" -ContentType "application/json" -Body "{}" | Out-Null
Write-Host "Selesai! Cluster dikembalikan ke ACTIVE_SHARDS=$origActive."
