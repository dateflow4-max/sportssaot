param(
  [string]$Folder = "1",
  [string]$Title, [string]$Headline, [string]$Description, [string]$Metadata, [string]$IdempotencyKey
)
$env:PATH = "$HOME\.bun\bin;$HOME\.local\bin;$env:PATH"
$ids = Get-Content -LiteralPath "C:\Users\user\Documents\hhh sports\products\$Folder-file-ids.json" -Raw | ConvertFrom-Json
$gallery = (@($ids) | ForEach-Object { @{ id = $_ } }) | ConvertTo-Json -Compress
if ($gallery -notlike "[*") { $gallery = "[$gallery]" }
Write-Output "gallery images: $(@($ids).Count)"
$outFile = "C:\Users\user\Documents\hhh sports\products\$Folder-created.json"
$out = whop products create --account_id biz_jOMZezlkGHHFwv --title $Title --headline $Headline --description $Description --gallery_images $gallery --metadata $Metadata --collect_shipping_address --visibility visible --idempotency-key $IdempotencyKey --format json 2>&1 | Out-String
Write-Output $out
if ($LASTEXITCODE -ne 0) { Write-Output "PRODUCT_CREATE_FAILED exit=$LASTEXITCODE"; exit $LASTEXITCODE }
$out | Set-Content -LiteralPath $outFile -Encoding utf8
$obj = $out | ConvertFrom-Json
Write-Output "PRODUCT_ID=$($obj.id)"
