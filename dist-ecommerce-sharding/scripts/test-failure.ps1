$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")

Write-Host "=== [1] Baseline Health Check ==="
Invoke-RestMethod http://localhost:3000/health | ConvertTo-Json -Depth 4

Write-Host "`n=== [2] Uji Saga Normal (customer 7 -> shard-2, stock -> shard-1) ==="
$r1 = Invoke-RestMethod -Method Post -Uri http://localhost:3000/orders -ContentType "application/json" -Body '{"customerId":7,"productId":1,"quantity":1}'
Write-Host "Status: $($r1.saga.status) | CrossShard: $($r1.meta.crossShard)"

Write-Host "`n=== [3] Uji Saga forceFail=true (Kompensasi Stok) ==="
try {
    Invoke-RestMethod -Method Post -Uri http://localhost:3000/orders -ContentType "application/json" -Body '{"customerId":7,"productId":1,"quantity":2,"forceFail":true}'
} catch {
    $_.ErrorDetails.Message
}

Write-Host "`n=== [4] Mematikan shard-2 ==="
docker compose stop shard-2
Start-Sleep -Seconds 2

Write-Host "--- GET /customers/7 (harap 503 CP) ---"
try { (Invoke-WebRequest http://localhost:3000/customers/7 -UseBasicParsing).StatusCode } catch { Write-Host "HTTP $($_.Exception.Response.StatusCode.value__)" }

Write-Host "--- GET /customers/6 (harap 200) ---"
(Invoke-WebRequest http://localhost:3000/customers/6 -UseBasicParsing).StatusCode

Write-Host "--- GET /customers?mode=strict (harap 503 CP) ---"
try { (Invoke-WebRequest "http://localhost:3000/customers?mode=strict" -UseBasicParsing).StatusCode } catch { Write-Host "HTTP $($_.Exception.Response.StatusCode.value__)" }

Write-Host "--- GET /customers?mode=best-effort (harap 200 AP parsial) ---"
$part = Invoke-RestMethod "http://localhost:3000/customers?mode=best-effort"
Write-Host "Total: $($part.meta.totalCount) | Partial: $($part.meta.partial) | Failed: $(($part.meta.failedShards | ForEach-Object {$_.shard}) -join ',')"

Write-Host "--- GET /products (replicated failover -> harap 200 AP) ---"
$prod = Invoke-RestMethod "http://localhost:3000/products"
Write-Host "ServedBy: $($prod.meta.servedByShard) | FailoverFrom: $(($prod.meta.failedAttempts | ForEach-Object {$_.shard}) -join ',')"

Write-Host "--- POST /orders customer 7 saat shard-2 mati (harap COMPENSATED) ---"
try {
    Invoke-RestMethod -Method Post -Uri http://localhost:3000/orders -ContentType "application/json" -Body '{"customerId":7,"productId":1,"quantity":1}'
} catch {
    $_.ErrorDetails.Message
}

Write-Host "`n=== [5] Menyalakan kembali shard-2 & rekonsiliasi replika ==="
docker compose start shard-2
Start-Sleep -Seconds 5
Invoke-RestMethod -Method Post -Uri http://localhost:3000/admin/reconcile-products | ConvertTo-Json -Depth 4
Write-Host "=== Selesai! ==="
