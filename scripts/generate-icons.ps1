# Generates high-DPI PNG icons and multi-resolution Windows .ico for TimeboPrint
# matching timeboprint/public/favicon.svg (Swiss Editorial Timebox Grid).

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

    $ink = [System.Drawing.ColorTranslator]::FromHtml('#18181b')
    $white = [System.Drawing.Color]::White
    $gutter = [System.Drawing.ColorTranslator]::FromHtml('#f4f4f5')
    $rule = [System.Drawing.ColorTranslator]::FromHtml('#d4d4d8')
    $tick = [System.Drawing.ColorTranslator]::FromHtml('#71717a')
    $coral = [System.Drawing.ColorTranslator]::FromHtml('#dc584c')
    $ochre = [System.Drawing.ColorTranslator]::FromHtml('#e49b3b')
    $teal = [System.Drawing.ColorTranslator]::FromHtml('#1f8a8c')
    $cobalt = [System.Drawing.ColorTranslator]::FromHtml('#2e6fd4')
    $rose = [System.Drawing.ColorTranslator]::FromHtml('#e11d48')

    $bInk = New-Object System.Drawing.SolidBrush($ink)
    $bWhite = New-Object System.Drawing.SolidBrush($white)
    $bGutter = New-Object System.Drawing.SolidBrush($gutter)
    $bTick = New-Object System.Drawing.SolidBrush($tick)
    $bCoral = New-Object System.Drawing.SolidBrush($coral)
    $bOchre = New-Object System.Drawing.SolidBrush($ochre)
    $bTeal = New-Object System.Drawing.SolidBrush($teal)
    $bCobalt = New-Object System.Drawing.SolidBrush($cobalt)
    $bRose = New-Object System.Drawing.SolidBrush($rose)

    # Outer ink rounded square
    $outerPath = New-RoundedRectPath (16 * $s) (16 * $s) (480 * $s) (480 * $s) (104 * $s)
    $g.FillPath($bInk, $outerPath)
    $outerPath.Dispose()

    # Clip to inner paper card
    $clipPath = New-RoundedRectPath (36 * $s) (36 * $s) (440 * $s) (440 * $s) (88 * $s)
    $state = $g.Save()
    $g.SetClip($clipPath)

    $g.FillRectangle($bWhite, 36 * $s, 36 * $s, 440 * $s, 440 * $s)
    $g.FillRectangle($bGutter, 36 * $s, 116 * $s, 92 * $s, 360 * $s)

    # Masthead bar + mini barcode ticks
    $p = New-RoundedRectPath (64 * $s) (64 * $s) (144 * $s) (24 * $s) (5 * $s); $g.FillPath($bInk, $p); $p.Dispose()
    $g.FillRectangle($bInk, 356 * $s, 64 * $s, 16 * $s, 24 * $s)
    $g.FillRectangle($bInk, 380 * $s, 64 * $s, 8 * $s, 24 * $s)
    $g.FillRectangle($bInk, 396 * $s, 64 * $s, 22 * $s, 24 * $s)
    $g.FillRectangle($bInk, 426 * $s, 64 * $s, 10 * $s, 24 * $s)

    # Grid lines
    $penInkH = New-Object System.Drawing.Pen($ink, [Math]::Max(1.0, 10 * $s))
    $penInkV = New-Object System.Drawing.Pen($ink, [Math]::Max(1.0, 8 * $s))
    $penRule = New-Object System.Drawing.Pen($rule, [Math]::Max(1.0, 6 * $s))
    $g.DrawLine($penInkH, 36 * $s, 116 * $s, 476 * $s, 116 * $s)
    $g.DrawLine($penInkV, 128 * $s, 116 * $s, 128 * $s, 476 * $s)
    $g.DrawLine($penRule, 36 * $s, 224 * $s, 476 * $s, 224 * $s)
    $g.DrawLine($penRule, 36 * $s, 332 * $s, 476 * $s, 332 * $s)
    $g.DrawLine($penRule, 36 * $s, 436 * $s, 476 * $s, 436 * $s)

    # Hour gutter ticks (skip at tiny <= 20px sizes for crispness)
    if ($size -ge 24) {
        foreach ($ty in @(158, 266, 374)) {
            $tp = New-RoundedRectPath (60 * $s) ($ty * $s) (44 * $s) (14 * $s) (4 * $s)
            $g.FillPath($bTick, $tp); $tp.Dispose()
        }
    }

    # Timeboxes
    $r1 = New-RoundedRectPath (148 * $s) (134 * $s) (308 * $s) (72 * $s) (14 * $s); $g.FillPath($bCoral, $r1); $r1.Dispose()
    $r2a = New-RoundedRectPath (148 * $s) (242 * $s) (152 * $s) (72 * $s) (14 * $s); $g.FillPath($bOchre, $r2a); $r2a.Dispose()
    $r2b = New-RoundedRectPath (316 * $s) (242 * $s) (140 * $s) (72 * $s) (14 * $s); $g.FillPath($bTeal, $r2b); $r2b.Dispose()
    $r3 = New-RoundedRectPath (148 * $s) (350 * $s) (236 * $s) (72 * $s) (14 * $s); $g.FillPath($bCobalt, $r3); $r3.Dispose()

    # Now indicator
    if ($size -ge 32) {
        $penRose = New-Object System.Drawing.Pen($rose, [Math]::Max(1.5, 8 * $s))
        $penRose.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $penRose.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $g.DrawLine($penRose, 308 * $s, 232 * $s, 308 * $s, 432 * $s)
        $penRose.Dispose()

        $dotR = 14 * $s
        $g.FillEllipse($bRose, 308 * $s - $dotR, 232 * $s - $dotR, $dotR * 2, $dotR * 2)
        $penDotW = New-Object System.Drawing.Pen($white, [Math]::Max(1.0, 5 * $s))
        $g.DrawEllipse($penDotW, 308 * $s - $dotR, 232 * $s - $dotR, $dotR * 2, $dotR * 2)
        $penDotW.Dispose()
    }

    $g.Restore($state)
    $clipPath.Dispose()

    $penInkH.Dispose(); $penInkV.Dispose(); $penRule.Dispose()
    $bInk.Dispose(); $bWhite.Dispose(); $bGutter.Dispose(); $bTick.Dispose()
    $bCoral.Dispose(); $bOchre.Dispose(); $bTeal.Dispose(); $bCobalt.Dispose(); $bRose.Dispose()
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
    # ICONDIR header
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
Write-Output 'Icons generated successfully.'
