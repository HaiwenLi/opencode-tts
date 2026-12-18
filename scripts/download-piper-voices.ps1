# Download Chinese Piper voice models into one directory.
# Usage: ./download-piper-voices.ps1 [-Voices huayan,chaowen] [-Dest d:\models\piper-voices]
param(
  [string[]]$Voices = @("huayan"),
  [string]$Dest = "d:\models\piper-voices",
  [string]$Mirror = "https://hf-mirror.com",
  [string]$Quality = "medium"
)

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
$repo = "$Mirror/rhasspy/piper-voices/resolve/main"

foreach ($voice in $Voices) {
  $base = "$repo/zh/zh_CN/$voice/$Quality"
  $name = "zh_CN-$voice-$Quality"
  foreach ($ext in @(".onnx", ".onnx.json")) {
    $out = Join-Path $Dest "$name$ext"
    if (Test-Path $out) { "skip $name$ext"; continue }
    "download $name$ext"
    curl.exe -L --fail --retry 3 --connect-timeout 20 -o $out "$base/$name$ext"
    if ($LASTEXITCODE -ne 0) { "failed: $name$ext"; break }
  }
}
