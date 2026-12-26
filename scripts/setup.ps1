# Quiker ERP — Safe Local Setup Script (Windows PowerShell)
# Does NOT overwrite existing .env files, push to GitHub, deploy, or run production SQL.

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "=== Quiker ERP Safe Local Setup ===" -ForegroundColor Green

if (-not (Test-Path "$Root\.env")) {
    if (Test-Path "$Root\.env.example") {
        Copy-Item "$Root\.env.example" "$Root\.env"
        Write-Host "[Created] .env from .env.example — fill in your Supabase dev credentials." -ForegroundColor Yellow
    }
} else {
    Write-Host "[Kept] Existing .env untouched." -ForegroundColor Cyan
}

if (-not (Test-Path "$Root\server\.env")) {
    if (Test-Path "$Root\server\.env.example") {
        Copy-Item "$Root\server\.env.example" "$Root\server\.env"
        Write-Host "[Created] server/.env from server/.env.example — fill in server credentials." -ForegroundColor Yellow
    }
} else {
    Write-Host "[Kept] Existing server/.env untouched." -ForegroundColor Cyan
}

Write-Host "Installing frontend dependencies..." -ForegroundColor Green
npm --prefix "$Root" ci

Write-Host "Installing backend dependencies..." -ForegroundColor Green
npm --prefix "$Root\server" ci

Write-Host "Running typecheck & tests..." -ForegroundColor Green
npm --prefix "$Root" run typecheck
npm --prefix "$Root" run server:test

Write-Host "`nSetup complete! Start dev servers with:" -ForegroundColor Green
Write-Host "  Frontend: npm run dev"
Write-Host "  Backend:  npm run server:dev"
