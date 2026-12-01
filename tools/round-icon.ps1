param(
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$Destination,
  [ValidateRange(0.01,0.49)][double]$RadiusRatio = 0.20
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$inputPath = (Resolve-Path -LiteralPath $Source).Path
$outputPath = [System.IO.Path]::GetFullPath($Destination)
if ($inputPath -eq $outputPath) { throw 'Source and destination must differ.' }
$image = [System.Drawing.Bitmap]::new($inputPath)
$result = [System.Drawing.Bitmap]::new($image.Width,$image.Height,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($result)
$shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
$brush = [System.Drawing.TextureBrush]::new($image)
try {
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  [single]$diameter = [Math]::Min($image.Width,$image.Height)*$RadiusRatio*2
  [single]$right = $image.Width-$diameter
  [single]$bottom = $image.Height-$diameter
  $shape.AddArc(0,0,$diameter,$diameter,180,90)
  $shape.AddArc($right,0,$diameter,$diameter,270,90)
  $shape.AddArc($right,$bottom,$diameter,$diameter,0,90)
  $shape.AddArc(0,$bottom,$diameter,$diameter,90,90)
  $shape.CloseFigure()
  $graphics.FillPath($brush,$shape)
  $result.Save($outputPath,[System.Drawing.Imaging.ImageFormat]::Png)
} finally {
  $brush.Dispose(); $shape.Dispose(); $graphics.Dispose(); $result.Dispose(); $image.Dispose()
}
