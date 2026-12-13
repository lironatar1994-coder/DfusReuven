# ==============================================================================
# Dfus Reuven store (www.dfusreuven.co.il): commit, push, test, pack and release
# The server side is deploy/release.sh: it checks the manifest, runs the tests, tries the release on a spare port,
# swaps it in for dfus-reuven-live, checks the public site, and rolls back by itself if any step fails.
# ==============================================================================

param (
    [string]$CommitMessage = "",
    [switch]$SkipTests
)

# every native step is checked by its exit code: in Windows PowerShell 5.1, "Stop" turns git's ordinary progress
# messages on stderr into a failure when the output is captured
$ErrorActionPreference = "Continue"
$SSH_HOST = "root@vee-app.co.il"
$PUBLIC = "https://www.dfusreuven.co.il"
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $PSScriptRoot

Write-Host "--- Dfus Reuven store release ---" -ForegroundColor Cyan

# ------------------------------------------------------------------ git: commit and push what is pending
if (git -C $repo status --porcelain) {
    if (-not $CommitMessage) { Write-Host "Error: changes are pending. Pass -CommitMessage." -ForegroundColor Red; exit 1 }
    git -C $repo add -A
    git -C $repo commit -m $CommitMessage
    if ($LASTEXITCODE -ne 0) { Write-Host "Error: commit failed." -ForegroundColor Red; exit $LASTEXITCODE }
}
git -C $repo push origin HEAD:main
if ($LASTEXITCODE -ne 0) { Write-Host "Error: git push failed." -ForegroundColor Red; exit $LASTEXITCODE }
$commit = (git -C $repo rev-parse --short HEAD).Trim()

# ------------------------------------------------------------------ tests here first (the server runs them again)
if (-not $SkipTests) {
    npm test
    if ($LASTEXITCODE -ne 0) { Write-Host "Error: tests failed. Nothing was sent." -ForegroundColor Red; exit $LASTEXITCODE }
}

# ------------------------------------------------------------------ pack and send
$release = Get-Date -Format "yyyyMMdd-HHmmss"
$archive = (node scripts/package.mjs $release | Select-Object -Last 1).Trim()
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $archive)) { Write-Host "Error: packing failed." -ForegroundColor Red; exit 1 }

Write-Host "Uploading release $release (commit $commit)..." -ForegroundColor Gray
scp $archive "${SSH_HOST}:/tmp/dfus-store-$release.tar.gz"
if ($LASTEXITCODE -ne 0) { Write-Host "Error: upload failed." -ForegroundColor Red; exit $LASTEXITCODE }

$remote = "set -e; stage=/root/DfusReuven-store.stage-$release; rm -rf -- `"`$stage`"; mkdir -p `"`$stage`"; tar -xzf /tmp/dfus-store-$release.tar.gz -C `"`$stage`"; printf '%s\n' '$commit' > `"`$stage/COMMIT`"; bash `"`$stage/deploy/release.sh`" $release"
ssh $SSH_HOST $remote
if ($LASTEXITCODE -ne 0) {
    Write-Host "`n[!] RELEASE FAILED (exit $LASTEXITCODE). release.sh restores the previous version when the swap had started." -ForegroundColor Red
    exit $LASTEXITCODE
}

# ------------------------------------------------------------------ the public site answers with this release
try { $health = Invoke-RestMethod "$PUBLIC/api/health?release=$release" -TimeoutSec 20 } catch { Write-Host "Error: the public health check failed: $_" -ForegroundColor Red; exit 1 }
if ($health.release -ne $release) { Write-Host "Error: the public site reports release '$($health.release)', not $release." -ForegroundColor Red; exit 1 }
Remove-Item -Recurse -Force (Join-Path $PSScriptRoot ".deployment\$release") -ErrorAction SilentlyContinue

Write-Host "`nReleased $release (commit $commit) to $PUBLIC" -ForegroundColor Green
Write-Host "Rollback: ssh $SSH_HOST bash /root/DfusReuven-live/deploy/rollback.sh $release" -ForegroundColor Cyan
