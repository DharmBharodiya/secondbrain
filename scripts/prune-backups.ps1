# Lists backup folders older than 30 days. Deletes them only with -Confirm.
#   powershell -ExecutionPolicy Bypass -File scripts\prune-backups.ps1 [-Path C:\ADIT\backups] [-Confirm]
# A folder is as old as the newest file inside it, so moving or opening it does not change its age.
[CmdletBinding()]
param(
  [string]$Path = 'C:\ADIT\backups',
  # Here this means "yes, delete them". It does not prompt.
  [switch]$Confirm
)
$ErrorActionPreference = 'Stop'
$cutoff = (Get-Date).AddDays(-30)

if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
  Write-Output "Backup folder not found: $Path"
  exit 1
}
$root = Get-Item -LiteralPath $Path -Force
if ($null -eq $root.Parent) {
  Write-Output "Refusing to use a drive root: $Path"
  exit 1
}

# Links are skipped, because what they point to is not a backup in this folder.
$folders = @(Get-ChildItem -LiteralPath $root.FullName -Directory -Force | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) })
$old = @(foreach ($folder in $folders) {
  $newest = Get-ChildItem -LiteralPath $folder.FullName -File -Recurse -Force | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $date = if ($newest) { $newest.LastWriteTime } else { $folder.LastWriteTime }
  if ($date -lt $cutoff) { [pscustomobject]@{ FullName = $folder.FullName; Date = $date } }
})

Write-Output "$($old.Count) of $($folders.Count) backup folders in $($root.FullName) are older than 30 days."
$failed = 0
foreach ($item in $old | Sort-Object Date) {
  $label = "$($item.Date.ToString('yyyy-MM-dd'))  $($item.FullName)"
  if (-not $Confirm) { Write-Output "Old: $label"; continue }
  # Checked first, so that a folder is never left half deleted and nothing outside it is touched.
  if (Get-ChildItem -LiteralPath $item.FullName -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
    $failed++
    Write-Output "Skipped, contains a link: $label"
    continue
  }
  try {
    [IO.Directory]::Delete($item.FullName, $true)
    Write-Output "Deleted: $label"
  } catch {
    $failed++
    Write-Output "Could not delete: $label ($($_.Exception.Message))"
  }
}
$loose = @(Get-ChildItem -LiteralPath $root.FullName -File -Force | Where-Object { $_.LastWriteTime -lt $cutoff })
if ($loose.Count) { Write-Output "Also found $($loose.Count) old files that are not in a folder. This script never deletes those; check them by hand." }
if ($old.Count -and -not $Confirm) { Write-Output 'Nothing was deleted. Run again with -Confirm to delete the folders listed.' }
if ($failed) { exit 1 }
