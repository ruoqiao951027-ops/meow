# 舊版：現在的圖示是由 src/assets/main_icon.PNG 產生的貓咪月曆圖，執行這支會蓋回紅底肉球
# 產生 App 圖示 PNG（主畫面、iPhone 加入主畫面用）：紅色底＋白色肉球，和 public/favicon.svg 同一個圖案
# 用法：powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1
Add-Type -AssemblyName System.Drawing

function Ellipse($g, $brush, $cx, $cy, $rx, $ry, $deg, $s) {
  $state = $g.Save()
  $g.TranslateTransform([float]($cx * $s), [float]($cy * $s))
  $g.RotateTransform([float]$deg)
  $g.FillEllipse($brush, [float](-$rx * $s), [float](-$ry * $s), [float](2 * $rx * $s), [float](2 * $ry * $s))
  $g.Restore($state)
}

function MakeIcon($size, $path, $rounded, $padding) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#d03249'))
  if ($rounded) {
    $r = $size * 112 / 512 * 2
    $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
    $gp.AddArc(0, 0, $r, $r, 180, 90); $gp.AddArc($size - $r, 0, $r, $r, 270, 90)
    $gp.AddArc($size - $r, $size - $r, $r, $r, 0, 90); $gp.AddArc(0, $size - $r, $r, $r, 90, 90)
    $gp.CloseFigure(); $g.FillPath($bg, $gp)
  } else {
    $g.FillRectangle($bg, 0, 0, $size, $size) # 滿版：maskable 與 iPhone 會自己裁圓角
  }
  # padding：maskable 圖示四周留安全區，肉球縮小置中
  $s = $size / 512 * (1 - $padding)
  $g.TranslateTransform([float]($size * $padding / 2), [float]($size * $padding / 2))
  $w = [System.Drawing.Brushes]::White
  Ellipse $g $w 256 330 104 86 0 $s
  Ellipse $g $w 148 222 38 50 -18 $s
  Ellipse $g $w 214 158 38 52 -6 $s
  Ellipse $g $w 298 158 38 52 6 $s
  Ellipse $g $w 364 222 38 50 18 $s
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output "✔ $path"
}

$out = Join-Path $PSScriptRoot '..\public'
MakeIcon 192 (Join-Path $out 'icon-192.png') $true 0
MakeIcon 512 (Join-Path $out 'icon-512.png') $true 0
MakeIcon 512 (Join-Path $out 'icon-maskable-512.png') $false 0.2
MakeIcon 180 (Join-Path $out 'apple-touch-icon.png') $false 0.08
