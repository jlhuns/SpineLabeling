# SpineLabeling — environment setup
# Run from the project root: .\setup.ps1

Set-StrictMode -Off
$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=== SpineLabeling Setup ===" -ForegroundColor Cyan

# ── 1. Find Python 3.12 ──────────────────────────────────────────────────────
Write-Host ""
Write-Host "Checking for Python 3.12..." -ForegroundColor Yellow

$python = $null

# Try the Windows py launcher first (most reliable on Windows)
try {
    $ver = & py -3.12 --version 2>&1
    if ($ver -match "3\.12") {
        $python = "py -3.12"
        Write-Host "  Found via py launcher: $ver" -ForegroundColor Green
    }
} catch {}

# Fall back to python3.12 on PATH
if (-not $python) {
    try {
        $ver = & python3.12 --version 2>&1
        if ($ver -match "3\.12") {
            $python = "python3.12"
            Write-Host "  Found on PATH: $ver" -ForegroundColor Green
        }
    } catch {}
}

if (-not $python) {
    Write-Host ""
    Write-Host "  ERROR: Python 3.12 not found." -ForegroundColor Red
    Write-Host "  Download it from https://www.python.org/downloads/release/python-3128/" -ForegroundColor Red
    Write-Host "  Make sure to check 'Add to PATH' and install the py launcher." -ForegroundColor Red
    exit 1
}

# ── 2. Create virtual environments ───────────────────────────────────────────
Write-Host ""
Write-Host "Creating virtual environments..." -ForegroundColor Yellow

# Scripts venv
if (-not (Test-Path "scripts\.venv")) {
    Write-Host "  Creating scripts/.venv"
    Invoke-Expression "$python -m venv scripts\.venv"
} else {
    Write-Host "  scripts/.venv already exists, skipping"
}

# Reconstruction venv
if (-not (Test-Path "reconstruction\.venv")) {
    Write-Host "  Creating reconstruction/.venv"
    Invoke-Expression "$python -m venv reconstruction\.venv"
} else {
    Write-Host "  reconstruction/.venv already exists, skipping"
}

# ── 3. Install dependencies ───────────────────────────────────────────────────
Write-Host ""
Write-Host "Installing script dependencies..." -ForegroundColor Yellow
& "scripts\.venv\Scripts\pip.exe" install --only-binary :all: --upgrade pip | Out-Null
& "scripts\.venv\Scripts\pip.exe" install --only-binary :all: -r scripts\requirements.txt

Write-Host ""
Write-Host "Installing reconstruction dependencies..." -ForegroundColor Yellow
& "reconstruction\.venv\Scripts\pip.exe" install --only-binary :all: --upgrade pip | Out-Null
& "reconstruction\.venv\Scripts\pip.exe" install --only-binary :all: -r reconstruction\requirements.txt

# ── 4. Copy .env if missing ───────────────────────────────────────────────────
Write-Host ""
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host ".env created from .env.example" -ForegroundColor Green
    Write-Host "  >> Open .env and fill in your Supabase URL and keys before continuing." -ForegroundColor Yellow
} else {
    Write-Host ".env already exists" -ForegroundColor Green
}

# ── 5. Frontend deps ──────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Installing frontend npm dependencies..." -ForegroundColor Yellow
Push-Location frontend
    npm install | Out-Null
    Write-Host "  npm install done" -ForegroundColor Green
Pop-Location

# ── Done ──────────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "=== Setup complete ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor White
Write-Host "  1. Fill in .env with your Supabase credentials"
Write-Host "  2. Run schema in Supabase SQL editor:"
Write-Host "       supabase/migrations/001_initial_schema.sql"
Write-Host "       supabase/migrations/002_storage_buckets.sql"
Write-Host "  3. Import dataset:"
Write-Host "       scripts\.venv\Scripts\python.exe scripts\import_buulspine.py"
Write-Host "  4. Start frontend:"
Write-Host "       cd frontend && npm run dev"
Write-Host "  5. Start reconstruction service:"
Write-Host "       reconstruction\.venv\Scripts\uvicorn.exe main:app --reload --app-dir reconstruction"
Write-Host ""
exit(0)