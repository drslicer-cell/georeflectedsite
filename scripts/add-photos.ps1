<#
    add-photos.ps1
    ------------------------------------------------------------------
    Local alternative to uploading through Pages CMS.

    Converts a folder of JPGs to web-sized WebP, drops them into
    src/assets/img with tidy filenames, and adds them to
    src/content/gallery.json.

    USAGE (from the repo root):
        .\scripts\add-photos.ps1 -From "C:\path\to\new-photos"

    Then:  npm run serve   (check it)   ->   .\scripts\deploy.ps1
    ------------------------------------------------------------------
#>

param(
    [Parameter(Mandatory = $true)]
    [string]$From,

    [int]$Width   = 2000,
    [int]$Quality = 82
)

$ErrorActionPreference = "Stop"

$repo    = Split-Path $PSScriptRoot -Parent
$imgDir  = Join-Path $repo "src\assets\img"
$gallery = Join-Path $repo "src\content\gallery.json"

if (-not (Test-Path $imgDir))  { throw "Can't find $imgDir - run this from inside the repo." }
if (-not (Test-Path $gallery)) { throw "Can't find $gallery" }
if (-not (Test-Path $From))    { throw "Source folder not found: $From" }

if (-not (Get-Command magick -ErrorAction SilentlyContinue)) {
    throw "ImageMagick not found. Install with: winget install ImageMagick.ImageMagick"
}

$newJpgs = Get-ChildItem -Path (Join-Path $From "*") -Include *.jpg, *.jpeg -File
if ($newJpgs.Count -eq 0) { throw "No .jpg or .jpeg files found in $From" }

Write-Host ""
Write-Host "Found $($newJpgs.Count) new photo(s) in $From" -ForegroundColor Cyan

# "Burnin Up Soul - Klang - 7-2-26-61" -> "burnin-up-soul-klang-7-2-26-61"
function ConvertTo-Slug([string]$name) {
    $s = $name.ToLower() -replace '[^a-z0-9]+', '-'
    return $s.Trim('-')
}

# (Windows PowerShell hands back a JSON array as one object - foreach unpacks it)
$entries = New-Object System.Collections.ArrayList
foreach ($e in (Get-Content $gallery -Raw | ConvertFrom-Json)) { [void]$entries.Add($e) }
$added = 0

foreach ($jpg in $newJpgs) {
    $slug = ConvertTo-Slug $jpg.BaseName
    $name = "$slug.webp"
    $n = 2
    while (Test-Path (Join-Path $imgDir $name)) { $name = "$slug-$n.webp"; $n++ }

    # -resize "2000x>"  shrink only, never enlarge
    # -strip            remove EXIF, so GPS data doesn't get published
    magick $jpg.FullName -auto-orient -resize "${Width}x>" -quality $Quality -strip (Join-Path $imgDir $name)

    [void]$entries.Add([pscustomobject]@{ image = "/assets/img/$name"; alt = "" })
    Write-Host "  added $name" -ForegroundColor Green
    $added++
}

# Write without a BOM so the browser's JSON parser is happy
$json = ConvertTo-Json -InputObject $entries -Depth 5
[System.IO.File]::WriteAllText($gallery, $json + "`n", (New-Object System.Text.UTF8Encoding $false))

Write-Host ""
Write-Host "Added $added photo(s). Gallery now has $($entries.Count)." -ForegroundColor Green
Write-Host ""
Write-Host "Next:" -ForegroundColor Cyan
Write-Host "  1.  npm run serve          -- check it looks right"
Write-Host "  2.  .\scripts\deploy.ps1   -- publish it"
Write-Host ""
Write-Host "Your original JPGs are untouched in $From" -ForegroundColor DarkGray
Write-Host ""
