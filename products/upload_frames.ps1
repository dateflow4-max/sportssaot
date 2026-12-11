param([string]$Folder = "1")
$env:PATH = "$HOME\.bun\bin;$HOME\.local\bin;$env:PATH"
$dir = "C:\Users\user\Documents\hhh sports\products\$Folder-processed"
$idsFile = "C:\Users\user\Documents\hhh sports\products\$Folder-file-ids.json"
$files = Get-ChildItem -LiteralPath $dir -Filter *.webp | Sort-Object Name
$ids = @()
if ($Folder -eq "1") { $ids += "file_mF4eorr6QZqMt" }
if (Test-Path -LiteralPath $idsFile) {
  $saved = Get-Content -LiteralPath $idsFile -Raw | ConvertFrom-Json
  if ($saved.Count -gt $ids.Count) { $ids = @($saved) }
}
Write-Output "folder $Folder files=$($files.Count) already=$($ids.Count)"
for ($i = $ids.Count; $i -lt $files.Count; $i++) {
  $f = $files[$i]
  $out = whop files create --filepath $f.FullName --visibility public --format json 2>$null | Out-String
  if ($LASTEXITCODE -ne 0) { Write-Output "FAIL $($f.Name) exit=$LASTEXITCODE"; Write-Output $out; break }
  $obj = $out | ConvertFrom-Json
  $ids += $obj.id
  $ids | ConvertTo-Json | Set-Content -LiteralPath $idsFile -Encoding utf8
  if (($i + 1) % 10 -eq 0 -or $i -eq $files.Count - 1) { Write-Output "uploaded $($i+1)/$($files.Count) $($f.Name) $($obj.id)" }
}
Write-Output "DONE ids=$($ids.Count) file=$idsFile"
