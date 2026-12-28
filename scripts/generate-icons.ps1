# Generates simplified high-DPI PNG icons and multi-resolution Windows .ico for TimeboPrint
# matching timeboprint/public/favicon.svg (clean Swiss Bauhaus timebox mark).

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$publicDir = Join-Path $repoRoot 'timeboprint\public'
$icoDir = Join-Path $repoRoot 'desktop\windows\TimeboPrint.Desktop\Assets'
New-Item -ItemType Directory -Force -Path $publicDir | Out-Null
New-Item -ItemType Directory -Force -Path $icoDir | Out-Null

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [Math]::Min($r * 2, [Math]::Min($w, $h))
    if ($d -le 0.5) {
        $path.AddRectangle([System.Drawing.RectangleF]::new($x, $y, $w, $h))
        return $path
    }
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Render-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = $size / 512.0

    $bInk   = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#141311'))
    $bPaper = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#faf8f4'))
    $bCoral = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#e05a47'))
    $bOchre = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#e5a037'))
    $bTeal  = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#1e8485'))

    $outer = New-RoundedRectPath (20 * $s) (20 * $s) (472 * $s) (472 * $s) (112 * $s)
    $g.FillPath($bInk, $outer); $outer.Dispose()

    $inner = New-RoundedRectPath (46 * $s) (46 * $s) (420 * $s) (420 * $s) (86 * $s)
    $g.FillPath($bPaper, $inner); $inner.Dispose()

    $r1  = New-RoundedRectPath (92 * $s)  (100 * $s) (328 * $s) (86 * $s) (22 * $s); $g.FillPath($bCoral, $r1); $r1.Dispose()
    $r2a = New-RoundedRectPath (92 * $s)  (213 * $s) (176 * $s) (86 * $s) (22 * $s); $g.FillPath($bOchre, $r2a); $r2a.Dispose()
    $r2b = New-RoundedRectPath (292 * $s) (213 * $s) (128 * $s) (86 * $s) (22 * $s); $g.FillPath($bTeal, $r2b); $r2b.Dispose()
    $r3  = New-RoundedRectPath (92 * $s)  (326 * $s) (236 * $s) (86 * $s) (22 * $s); $g.FillPath($bInk, $r3); $r3.Dispose()

    $bInk.Dispose(); $bPaper.Dispose(); $bCoral.Dispose(); $bOchre.Dispose(); $bTeal.Dispose()
    $g.Dispose()
    return $bmp
}

function Write-MultiResIco([int[]]$sizes, [string]$outPath) {
    $pngBlobs = @()
    foreach ($sz in $sizes) {
        $bmp = Render-IconBitmap $sz
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBlobs += ,($sz, $ms.ToArray())
        $ms.Dispose()
        $bmp.Dispose()
    }

    $fs = [System.IO.File]::Create($outPath)
    $bw = New-Object System.IO.BinaryWriter($fs)
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]$pngBlobs.Count)

    $offset = 6 + (16 * $pngBlobs.Count)
    foreach ($entry in $pngBlobs) {
        $sz = [int]$entry[0]
        $bytes = [byte[]]$entry[1]
        $wByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
        $bw.Write($wByte)
        $bw.Write($wByte)
        $bw.Write([byte]0)
        $bw.Write([byte]0)
        $bw.Write([UInt16]1)
        $bw.Write([UInt16]32)
        $bw.Write([UInt32]$bytes.Length)
        $bw.Write([UInt32]$offset)
        $offset += $bytes.Length
    }
    foreach ($entry in $pngBlobs) {
        $bw.Write([byte[]]$entry[1])
    }
    $bw.Flush(); $bw.Close(); $fs.Close()
}

$bmp512 = Render-IconBitmap 512
$bmp512.Save((Join-Path $publicDir 'icon-512.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp512.Dispose()

$bmp192 = Render-IconBitmap 192
$bmp192.Save((Join-Path $publicDir 'icon-192.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp192.Dispose()

$bmp180 = Render-IconBitmap 180
$bmp180.Save((Join-Path $publicDir 'apple-touch-icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp180.Dispose()

Write-MultiResIco @(16, 24, 32, 48, 64, 128, 256) (Join-Path $icoDir 'timeboprint.ico')
Write-Output 'Simplified icons generated successfully.'
