param(
  [string]$VpsIp = "162.35.229.37",
  [string]$User = "root"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Archive = Join-Path $env:TEMP "hitrate-deploy.tar.gz"

Write-Host "==> Упаковываем db/, server/ (без node_modules) и deploy/setup_vps.sh..."
Push-Location $Root
try {
  if (Test-Path $Archive) { Remove-Item $Archive -Force }
  tar -czf $Archive --exclude="server/node_modules" --exclude="server/logs" --exclude="server/uploads" db server deploy/setup_vps.sh
} finally {
  Pop-Location
}

Write-Host "==> Копируем архив на ${User}@${VpsIp} (потребуется пароль root)..."
scp $Archive "${User}@${VpsIp}:/tmp/hitrate-deploy.tar.gz"

Write-Host "==> Запускаем установку и настройку на VPS..."
$RemoteCmd = "mkdir -p /opt/hitrate && tar -xzf /tmp/hitrate-deploy.tar.gz -C /opt/hitrate && rm -f /tmp/hitrate-deploy.tar.gz && sed -i 's/\r$//' /opt/hitrate/deploy/setup_vps.sh && bash /opt/hitrate/deploy/setup_vps.sh $VpsIp"
ssh "${User}@${VpsIp}" $RemoteCmd

Remove-Item $Archive -Force -ErrorAction SilentlyContinue
Write-Host "==> Деплой завершён! Проверь в браузере: http://${VpsIp}/api/health"
