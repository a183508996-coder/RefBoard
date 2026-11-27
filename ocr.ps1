param([string]$ImagePath)

# Windows.Media.Ocr bridge for RefBoard.
# Prints one line:  REFBOARD_OCR:{json}
# Keep this file ASCII-only: Windows PowerShell 5.1 reads .ps1 as ANSI when
# there is no BOM, so non-ASCII literals would be mangled.

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Fail($msg) {
  $o = @{ ok = $false; error = [string]$msg }
  Write-Output ('REFBOARD_OCR:' + ($o | ConvertTo-Json -Compress))
  exit 0
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
} catch {
  Fail ('winrt:' + $_.Exception.Message)
}

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

if (-not $asTask) { Fail 'no-asTask' }

function Await($op, $type) {
  $m = $asTask.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}

$engine = $null
try { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() } catch {}
if (-not $engine) { Fail 'no-ocr-engine' }

try {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
} catch {
  Fail ('ocr:' + $_.Exception.Message)
}

$lines = @()
foreach ($line in $result.Lines) {
  $x1 = [double]::MaxValue
  $y1 = [double]::MaxValue
  $x2 = [double]::MinValue
  $y2 = [double]::MinValue
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    if ($r.X -lt $x1) { $x1 = $r.X }
    if ($r.Y -lt $y1) { $y1 = $r.Y }
    if (($r.X + $r.Width) -gt $x2) { $x2 = $r.X + $r.Width }
    if (($r.Y + $r.Height) -gt $y2) { $y2 = $r.Y + $r.Height }
  }
  if ($x1 -eq [double]::MaxValue) { continue }
  $lines += @{
    t = $line.Text
    x = [int][math]::Round($x1)
    y = [int][math]::Round($y1)
    w = [int][math]::Round($x2 - $x1)
    h = [int][math]::Round($y2 - $y1)
  }
}

# OcrResult.Text does not reliably keep line breaks, so rebuild it from lines
$joined = (@($lines | ForEach-Object { $_.t }) -join "`n")

$out = @{
  ok = $true
  lang = $engine.RecognizerLanguage.LanguageTag
  width = $bitmap.PixelWidth
  height = $bitmap.PixelHeight
  text = $joined
  lines = $lines
}

Write-Output ('REFBOARD_OCR:' + ($out | ConvertTo-Json -Depth 6 -Compress))
