<#
    deploy.ps1
    ------------------------------------------------------------------
    Publishes local edits: pulls any changes made in Pages CMS, test-
    builds the site, commits, pushes, and verifies the push landed.
    GitHub Actions then builds and deploys the site.

    USAGE (from the repo root):
        .\scripts\deploy.ps1 -Message "Updated the menu"

    You don't need this for changes made in Pages CMS - those deploy
    on their own.
    ------------------------------------------------------------------
#>

param(
    [string]$Message = "Site update"
)

$ErrorActionPreference = "Stop"

$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo

# --- 1. Pick up anything edited in the CMS ------------------------------
# The CMS commits straight to GitHub, so your copy may be behind.

Write-Host ""
Write-Host "Pulling latest from GitHub..." -ForegroundColor Cyan
git pull --rebase --autostash
if ($LASTEXITCODE -ne 0) { throw "git pull failed - sort that out before deploying." }

# --- 2. Test build -------------------------------------------------------
# Catches a gallery entry pointing at a missing file before it goes live.

Write-Host ""
Write-Host "Test build..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw "Build failed - nothing committed." }

# --- 3. Show what's about to be committed -------------------------------

Write-Host ""
Write-Host "Changes to be committed:" -ForegroundColor Cyan
git status --short

Write-Host ""
$ok = Read-Host "Push these? (y/n)"
if ($ok -ne "y") {
    Write-Host "Stopped. Nothing committed." -ForegroundColor Yellow
    exit
}

# --- 4. Commit and push -------------------------------------------------

git add .
git commit -m $Message
git push

# --- 5. Verify the push actually landed ---------------------------------

git fetch origin --quiet
$local  = git rev-parse HEAD
$remote = git rev-parse origin/main

Write-Host ""
if ($local -eq $remote) {
    Write-Host "PUSHED. GitHub has commit $($local.Substring(0,7))" -ForegroundColor Green
    Write-Host "Watch the deploy at: https://github.com/drslicer-cell/georeflectedsite/actions" -ForegroundColor DarkGray
} else {
    Write-Host "PUSH DID NOT LAND." -ForegroundColor Red
    Write-Host "  local:  $local"
    Write-Host "  remote: $remote"
    Write-Host "Run 'git push' again and watch for errors."
}

Write-Host ""
