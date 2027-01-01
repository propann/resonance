$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host 'Resonance Studio - demarrage...' -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js 22.22.2 ou plus recent est requis (https://nodejs.org).'
}
$nodeVersion = [version]((node --version).TrimStart('v'))
if ($nodeVersion -lt [version]'22.22.2') {
  throw "Node.js $nodeVersion est trop ancien : il faut 22.22.2 ou plus recent (https://nodejs.org)."
}

# Une commande ratee arrete tout : jamais d'ancienne version lancee en silence.
function Invoke-Npm {
  & npm @args
  if ($LASTEXITCODE -ne 0) { throw "Echec de : npm $args" }
}

if (-not (Test-Path 'node_modules')) {
  Write-Host 'Installation des dependances (premiere fois)...' -ForegroundColor Yellow
  Invoke-Npm ci
}

if (-not (Test-Path 'node_modules/electron/dist/electron.exe')) {
  Write-Host 'Preparation d''Electron...' -ForegroundColor Yellow
  Invoke-Npm exec install-electron
}

# Always rebuild so the launched app reflects the current code.
Write-Host 'Compilation de l''interface...' -ForegroundColor Yellow
Invoke-Npm run build

Write-Host 'Lancement de Resonance.' -ForegroundColor Green
Invoke-Npm run desktop:start
