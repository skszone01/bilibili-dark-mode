param(
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$storeDir = Join-Path $ProjectRoot 'store'
$iconPath = Join-Path $ProjectRoot 'icons\icon128.png'
New-Item -ItemType Directory -Force -Path $storeDir | Out-Null

function New-Color([int]$r, [int]$g, [int]$b, [int]$a = 255) {
    return [System.Drawing.Color]::FromArgb($a, $r, $g, $b)
}

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [Math]::Min($r * 2.0, [Math]::Min($w, $h))
    if ($d -le 0) {
        $path.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h)))
        return $path
    }
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Fill-RoundedRect($g, $brush, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-RoundedRectPath $x $y $w $h $r
    try { $g.FillPath($brush, $p) } finally { $p.Dispose() }
}

function Draw-RoundedRect($g, $pen, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-RoundedRectPath $x $y $w $h $r
    try { $g.DrawPath($pen, $p) } finally { $p.Dispose() }
}

function Draw-Pill($g, [string]$text, $font, [float]$x, [float]$y, [float]$padX, [float]$h, $bgColor, $borderColor, $textColor) {
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $size = $g.MeasureString($text, $font)
    $w = [Math]::Ceiling($size.Width) + ($padX * 2)
    $bgBrush = New-Object System.Drawing.SolidBrush($bgColor)
    $txtBrush = New-Object System.Drawing.SolidBrush($textColor)
    $pen = New-Object System.Drawing.Pen($borderColor, 1.5)
    try {
        Fill-RoundedRect $g $bgBrush $x $y $w $h ($h / 2.0)
        Draw-RoundedRect $g $pen $x $y $w $h ($h / 2.0)
        $rect = New-Object System.Drawing.RectangleF($x, $y, $w, $h)
        $g.DrawString($text, $font, $txtBrush, $rect, $sf)
    } finally {
        $sf.Dispose(); $bgBrush.Dispose(); $txtBrush.Dispose(); $pen.Dispose()
    }
    return $w
}

function Draw-AmbientGlow($g, [float]$cx, [float]$cy, [float]$radius, $centerColor) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse($cx - $radius, $cy - $radius, $radius * 2, $radius * 2)
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($path)
    $pgb.CenterColor = $centerColor
    $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, $centerColor.R, $centerColor.G, $centerColor.B))
    try {
        $g.FillPath($pgb, $path)
    } finally {
        $pgb.Dispose(); $path.Dispose()
    }
}

function New-Canvas([int]$w, [int]$h) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    return @{ Bitmap = $bmp; Graphics = $g }
}

function Save-Png24($canvas, [string]$outPath) {
    try {
        $canvas.Bitmap.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $canvas.Graphics.Dispose()
        $canvas.Bitmap.Dispose()
    }
}

$iconBmp = [System.Drawing.Image]::FromFile($iconPath)

try {
    # =========================================================================
    # 1. Small Promo Tile (440 x 280, 24-bit RGB PNG)
    # =========================================================================
    $c = New-Canvas 440 280
    $g = $c.Graphics

    $bgGrad = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(0, 0)),
        (New-Object System.Drawing.Point(440, 280)),
        (New-Color 14 17 24),
        (New-Color 19 25 38)
    )
    $g.FillRectangle($bgGrad, 0, 0, 440, 280)
    $bgGrad.Dispose()

    Draw-AmbientGlow $g 360 50 180 (New-Color 6 182 242 52)
    Draw-AmbientGlow $g 70 250 160 (New-Color 76 147 255 38)

    # Subtle outer frame
    $framePen = New-Object System.Drawing.Pen((New-Color 255 255 255 26), 1.5)
    Draw-RoundedRect $g $framePen 12 12 416 256 18
    $framePen.Dispose()

    # Icon
    $g.DrawImage($iconBmp, 34, 34, 68, 68)

    # Title & Tagline
    $fTitle = New-Object System.Drawing.Font('Segoe UI', 21, [System.Drawing.FontStyle]::Bold)
    $fSub = New-Object System.Drawing.Font('Segoe UI', 10.5, [System.Drawing.FontStyle]::Regular)
    $fBadge = New-Object System.Drawing.Font('Segoe UI', 8.5, [System.Drawing.FontStyle]::Bold)
    $bWhite = New-Object System.Drawing.SolidBrush((New-Color 238 242 248))
    $bMuted = New-Object System.Drawing.SolidBrush((New-Color 168 178 196))
    $bCyan = New-Object System.Drawing.SolidBrush((New-Color 6 182 242))

    $g.DrawString('BiliBili', $fTitle, $bCyan, 118, 34)
    $g.DrawString('Dark Mode', $fTitle, $bWhite, 214, 34)
    $g.DrawString('Clean dark theme for bilibili.tv', $fSub, $bMuted, 120, 74)

    # 3 Theme Mini-Cards
    $themes = @(
        @{ Name = 'Midnight'; Bg = (New-Color 18 20 24); Accent = (New-Color 6 182 242) },
        @{ Name = 'Soft Dim'; Bg = (New-Color 26 29 36); Accent = (New-Color 76 147 255) },
        @{ Name = 'OLED Black'; Bg = (New-Color 0 0 0); Accent = (New-Color 6 182 242) }
    )
    $cardX = 34
    foreach ($t in $themes) {
        $cb = New-Object System.Drawing.SolidBrush($t.Bg)
        $cp = New-Object System.Drawing.Pen((New-Color 255 255 255 40), 1.2)
        $ab = New-Object System.Drawing.SolidBrush($t.Accent)
        Fill-RoundedRect $g $cb $cardX 126 116 66 12
        Draw-RoundedRect $g $cp $cardX 126 116 66 12
        Fill-RoundedRect $g $ab ($cardX + 12) 140 24 8 4
        $g.DrawString($t.Name, $fBadge, $bWhite, ($cardX + 12), 160)
        $cb.Dispose(); $cp.Dispose(); $ab.Dispose()
        $cardX += 128
    }

    # Bottom Feature Pills
    $px = 34
    $w1 = Draw-Pill $g 'Zero Flicker' $fBadge $px 214 12 28 (New-Color 6 182 242 28) (New-Color 6 182 242 110) (New-Color 160 232 255)
    $px += $w1 + 10
    $w2 = Draw-Pill $g 'Untouched Video' $fBadge $px 214 12 28 (New-Color 255 255 255 16) (New-Color 255 255 255 45) (New-Color 225 232 242)
    $px += $w2 + 10
    [void](Draw-Pill $g 'EN / TH' $fBadge $px 214 12 28 (New-Color 76 147 255 28) (New-Color 76 147 255 110) (New-Color 184 212 255))

    $fTitle.Dispose(); $fSub.Dispose(); $fBadge.Dispose()
    $bWhite.Dispose(); $bMuted.Dispose(); $bCyan.Dispose()
    Save-Png24 $c (Join-Path $storeDir 'promo-small-440x280.png')

    # =========================================================================
    # 2. Marquee Promo Tile (1400 x 560, 24-bit RGB PNG)
    # =========================================================================
    $c = New-Canvas 1400 560
    $g = $c.Graphics

    $bgGrad = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(0, 0)),
        (New-Object System.Drawing.Point(1400, 560)),
        (New-Color 11 13 18),
        (New-Color 20 25 36)
    )
    $g.FillRectangle($bgGrad, 0, 0, 1400, 560)
    $bgGrad.Dispose()

    Draw-AmbientGlow $g 1120 120 380 (New-Color 6 182 242 52)
    Draw-AmbientGlow $g 260 500 320 (New-Color 76 147 255 34)

    # Left hero copy
    $g.DrawImage($iconBmp, 84, 78, 92, 92)

    $fHero = New-Object System.Drawing.Font('Segoe UI', 46, [System.Drawing.FontStyle]::Bold)
    $fLead = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Regular)
    $fChip = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
    $fCardTitle = New-Object System.Drawing.Font('Segoe UI', 15, [System.Drawing.FontStyle]::Bold)
    $fCardDesc = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Regular)
    $bWhite = New-Object System.Drawing.SolidBrush((New-Color 242 245 250))
    $bMuted = New-Object System.Drawing.SolidBrush((New-Color 168 178 196))
    $bCyan = New-Object System.Drawing.SolidBrush((New-Color 6 182 242))

    $g.DrawString('BiliBili Dark Mode', $fHero, $bWhite, 198, 86)
    $g.DrawString('Native-grade dark theme for BiliBili.tv', $fLead, $bCyan, 86, 196)
    $descRect = New-Object System.Drawing.RectangleF(86, 236, 750, 72)
    $g.DrawString('Three curated themes, zero white flash on load, and 100% untouched video colors.', $fLead, $bMuted, $descRect)

    # Feature pills
    $px = 86
    $w = Draw-Pill $g 'Zero-FOUC Load' $fChip $px 326 18 40 (New-Color 6 182 242 28) (New-Color 6 182 242 120) (New-Color 170 236 255)
    $px += $w + 14
    $w = Draw-Pill $g 'Untouched Video & Subtitles' $fChip $px 326 18 40 (New-Color 255 255 255 16) (New-Color 255 255 255 48) (New-Color 235 240 248)
    $px += $w + 14
    $w = Draw-Pill $g 'Alt+Shift+D Shortcut' $fChip $px 326 18 40 (New-Color 255 255 255 16) (New-Color 255 255 255 48) (New-Color 235 240 248)

    $px = 86
    $w = Draw-Pill $g 'Global English + Thai' $fChip $px 382 18 40 (New-Color 76 147 255 30) (New-Color 76 147 255 120) (New-Color 194 218 255)
    $px += $w + 14
    [void](Draw-Pill $g 'Privacy-First MV3 (Storage Only)' $fChip $px 382 18 40 (New-Color 16 185 129 26) (New-Color 16 185 129 110) (New-Color 167 243 208))

    # Right showcase: 3 stacked theme cards
    $cards = @(
        @{ Name = 'Midnight'; Desc = 'Deep charcoal slate with cyan highlights'; Bg = (New-Color 18 20 24); Surface = (New-Color 27 30 37); Accent = (New-Color 6 182 242); Y = 82 },
        @{ Name = 'Soft Dim'; Desc = 'Gentle slate contrast for long viewing'; Bg = (New-Color 26 29 36); Surface = (New-Color 36 41 52); Accent = (New-Color 76 147 255); Y = 222 },
        @{ Name = 'OLED Black'; Desc = 'True #000000 black for AMOLED screens'; Bg = (New-Color 0 0 0); Surface = (New-Color 13 15 19); Accent = (New-Color 6 182 242); Y = 362 }
    )
    foreach ($card in $cards) {
        $bgB = New-Object System.Drawing.SolidBrush($card.Bg)
        $surfB = New-Object System.Drawing.SolidBrush($card.Surface)
        $accB = New-Object System.Drawing.SolidBrush($card.Accent)
        $pen = New-Object System.Drawing.Pen((New-Color 255 255 255 42), 1.5)
        Fill-RoundedRect $g $bgB 888 $card.Y 430 116 18
        Draw-RoundedRect $g $pen 888 $card.Y 430 116 18
        Fill-RoundedRect $g $surfB 910 ($card.Y + 22) 84 72 12
        Fill-RoundedRect $g $accB 922 ($card.Y + 36) 60 12 6
        $barB = New-Object System.Drawing.SolidBrush((New-Color 255 255 255 32))
        Fill-RoundedRect $g $barB 922 ($card.Y + 58) 46 8 4
        Fill-RoundedRect $g $barB 922 ($card.Y + 74) 34 8 4
        $g.DrawString($card.Name, $fCardTitle, $bWhite, 1014, ($card.Y + 28))
        $g.DrawString($card.Desc, $fCardDesc, $bMuted, 1014, ($card.Y + 62))
        $bgB.Dispose(); $surfB.Dispose(); $accB.Dispose(); $pen.Dispose(); $barB.Dispose()
    }

    $fHero.Dispose(); $fLead.Dispose(); $fChip.Dispose(); $fCardTitle.Dispose(); $fCardDesc.Dispose()
    $bWhite.Dispose(); $bMuted.Dispose(); $bCyan.Dispose()
    Save-Png24 $c (Join-Path $storeDir 'promo-marquee-1400x560.png')

    # =========================================================================
    # 3. Chrome Web Store Screenshot (1280 x 800, 24-bit RGB PNG)
    # =========================================================================
    $c = New-Canvas 1280 800
    $g = $c.Graphics

    # Background canvas
    $bgGrad = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(0, 0)),
        (New-Object System.Drawing.Point(1280, 800)),
        (New-Color 12 14 19),
        (New-Color 18 22 30)
    )
    $g.FillRectangle($bgGrad, 0, 0, 1280, 800)
    $bgGrad.Dispose()
    Draw-AmbientGlow $g 1080 180 340 (New-Color 6 182 242 44)
    Draw-AmbientGlow $g 220 720 320 (New-Color 76 147 255 30)

    # Top headline bar
    $fH1 = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
    $fSub = New-Object System.Drawing.Font('Segoe UI', 12.5, [System.Drawing.FontStyle]::Regular)
    $fUiB = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
    $fUi = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Regular)
    $fSm = New-Object System.Drawing.Font('Segoe UI', 9, [System.Drawing.FontStyle]::Bold)
    $bWhite = New-Object System.Drawing.SolidBrush((New-Color 238 242 248))
    $bSec = New-Object System.Drawing.SolidBrush((New-Color 168 176 190))
    $bMuted = New-Object System.Drawing.SolidBrush((New-Color 146 155 172))
    $bCyan = New-Object System.Drawing.SolidBrush((New-Color 6 182 242))
    $bDarkTxt = New-Object System.Drawing.SolidBrush((New-Color 16 20 26))

    $g.DrawImage($iconBmp, 44, 24, 48, 48)
    $g.DrawString('BiliBili Dark Mode — Clean Dark UI for bilibili.tv', $fH1, $bWhite, 106, 26)
    $g.DrawString('Midnight · Soft Dim · OLED Black   |   Zero-FOUC Load   |   100% Untouched Video Player   |   English & Thai', $fSub, $bSec, 108, 66)

    # Browser window mockup (Left-Center: x=44, y=108, w=860, h=648)
    $winBg = New-Object System.Drawing.SolidBrush((New-Color 18 20 24))
    $winPen = New-Object System.Drawing.Pen((New-Color 255 255 255 38), 1.5)
    $surfB = New-Object System.Drawing.SolidBrush((New-Color 27 30 37))
    $elevB = New-Object System.Drawing.SolidBrush((New-Color 35 39 49))
    $inB = New-Object System.Drawing.SolidBrush((New-Color 34 38 48))
    $softCyan = New-Object System.Drawing.SolidBrush((New-Color 6 182 242 36))
    $pinkB = New-Object System.Drawing.SolidBrush((New-Color 255 59 107))
    $lightPill = New-Object System.Drawing.SolidBrush((New-Color 238 242 247))
    $blueBtn = New-Object System.Drawing.SolidBrush((New-Color 76 147 255))
    $linePen = New-Object System.Drawing.Pen((New-Color 255 255 255 24), 1)

    Fill-RoundedRect $g $winBg 44 108 860 648 16
    Draw-RoundedRect $g $winPen 44 108 860 648 16

    # Browser top chrome + BiliBili dark header
    Fill-RoundedRect $g $surfB 45 109 858 54 14
    $g.DrawLine($linePen, 45, 163, 903, 163)
    $g.DrawString('BiliBili', (New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)), $bCyan, 74, 122)
    Fill-RoundedRect $g $inB 210 120 330 32 16
    $g.DrawString('Search anime, videos, creators...', $fUi, $bMuted, 228, 127)
    # Header quick toggle circle with vector sun icon
    Fill-RoundedRect $g $softCyan 650 120 32 32 16
    $sunPen = New-Object System.Drawing.Pen((New-Color 6 182 242), 1.8)
    $g.DrawEllipse($sunPen, 661, 131, 10, 10)
    $g.DrawLine($sunPen, 666, 126, 666, 128)
    $g.DrawLine($sunPen, 666, 144, 666, 146)
    $g.DrawLine($sunPen, 656, 136, 658, 136)
    $g.DrawLine($sunPen, 674, 136, 676, 136)
    $sunPen.Dispose()
    # Premium pink & high-contrast Login pill
    Fill-RoundedRect $g $pinkB 694 121 86 30 15
    $g.DrawString('Premium', $fSm, $bWhite, 710, 128)
    Fill-RoundedRect $g $lightPill 792 121 86 30 15
    $g.DrawString('Log in', $fSm, $bDarkTxt, 816, 128)

    # Video Player (left column: x=68, y=184, w=534, h=300) — Vivid untouched player scene
    $vidGrad = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(68, 184)),
        (New-Object System.Drawing.Point(602, 484)),
        (New-Color 14 26 52),
        (New-Color 42 20 62)
    )
    Fill-RoundedRect $g $vidGrad 68 184 534 300 10
    $vidGrad.Dispose()
    Draw-AmbientGlow $g 335 315 150 (New-Color 6 182 242 95)
    # Play triangle & player bar
    $playCircle = New-Object System.Drawing.SolidBrush((New-Color 0 0 0 135))
    Fill-RoundedRect $g $playCircle 305 294 60 60 30
    $tri = @(
        (New-Object System.Drawing.PointF(328, 312)),
        (New-Object System.Drawing.PointF(328, 336)),
        (New-Object System.Drawing.PointF(350, 324))
    )
    $g.FillPolygon($bWhite, $tri)
    $playCircle.Dispose()
    $g.DrawString('Video Player & Subtitles — 100% Untouched Original Colors', $fSm, $bWhite, 166, 372)
    # Player progress bar
    $trackB = New-Object System.Drawing.SolidBrush((New-Color 255 255 255 60))
    Fill-RoundedRect $g $trackB 88 452 494 5 2.5
    Fill-RoundedRect $g $bCyan 88 452 276 5 2.5
    $trackB.Dispose()

    # Interactive & Danmaku Bar below player
    Fill-RoundedRect $g $surfB 68 492 534 46 8
    $g.DrawString('Like   Fav   Share', $fUi, $bSec, 84, 506)
    Fill-RoundedRect $g $inB 246 500 250 30 15
    $g.DrawString('Send a danmaku comment...', $fUi, $bMuted, 260, 507)
    Fill-RoundedRect $g $blueBtn 506 500 84 30 15
    $g.DrawString('Send', $fSm, $bWhite, 532, 507)

    # Video title, uploader & comments
    $g.DrawString('Featured Anime / UGC Video Title — Smooth Dark Mode Watch Page', $fUiB, $bWhite, 68, 554)
    $g.DrawString('124K views  ·  Original creator card & tags themed cleanly', $fUi, $bMuted, 68, 578)
    Fill-RoundedRect $g $surfB 68 606 534 56 10
    Fill-RoundedRect $g $softCyan 82 618 32 32 16
    $g.DrawString('Creator Channel', $fUiB, $bWhite, 126, 616)
    $g.DrawString('48.2K followers', $fSm, $bMuted, 126, 636)
    Fill-RoundedRect $g $blueBtn 508 619 80 30 15
    $g.DrawString('+ Follow', $fSm, $bWhite, 524, 626)

    # Comment composer
    $g.DrawString('Comments', $fUiB, $bWhite, 68, 676)
    Fill-RoundedRect $g $inB 68 702 534 38 8
    $g.DrawString('Write a comment...', $fUi, $bMuted, 84, 712)

    # Right column inside browser mockup: Playlist panel
    Fill-RoundedRect $g $surfB 622 184 260 556 10
    Draw-RoundedRect $g $linePen 622 184 260 556 10
    Fill-RoundedRect $g $elevB 623 185 258 46 8
    $g.DrawString('Playlist (1 / 12)', $fUiB, $bWhite, 640, 198)
    $items = @(
        @{ Num = '01'; Title = 'Now Playing Episode'; Active = $true },
        @{ Num = '02'; Title = 'Episode 02 — Next Up'; Active = $false },
        @{ Num = '03'; Title = 'Episode 03 — Highlights'; Active = $false },
        @{ Num = '04'; Title = 'Episode 04 — Finale'; Active = $false },
        @{ Num = '05'; Title = 'Recommended Video'; Active = $false }
    )
    $iy = 244
    foreach ($it in $items) {
        if ($it.Active) {
            Fill-RoundedRect $g $softCyan 632 $iy 240 62 8
        }
        Fill-RoundedRect $g $elevB 642 ($iy + 10) 72 42 6
        $numBrush = if ($it.Active) { $bCyan } else { $bMuted }
        $g.DrawString($it.Num, $fSm, $numBrush, 724, ($iy + 12))
        $g.DrawString($it.Title, $fSm, $bWhite, 724, ($iy + 30))
        $iy += 74
    }

    # Floating Extension Popup Showcase (Right side: x=934, y=108, w=302, h=648)
    $popBg = New-Object System.Drawing.SolidBrush((New-Color 18 20 24))
    $popPen = New-Object System.Drawing.Pen((New-Color 6 182 242 140), 2)
    Fill-RoundedRect $g $popBg 934 108 302 648 18
    Draw-RoundedRect $g $popPen 934 108 302 648 18

    # Popup header
    $g.DrawImage($iconBmp, 954, 128, 32, 32)
    $g.DrawString('BiliBili Dark Mode', $fUiB, $bWhite, 996, 134)
    [void](Draw-Pill $g 'Active' $fSm 1152 132 10 24 (New-Color 6 182 242 36) (New-Color 6 182 242 120) (New-Color 142 232 255))

    # Mode segmented control
    $g.DrawString('MODE', $fSm, $bMuted, 956, 184)
    Fill-RoundedRect $g $surfB 954 206 262 38 10
    Fill-RoundedRect $g $bCyan 958 210 86 30 8
    $g.DrawString('Always On', $fSm, $bDarkTxt, 970, 217)
    $g.DrawString('System', $fSm, $bSec, 1068, 217)
    $g.DrawString('Off', $fSm, $bSec, 1166, 217)

    # Theme Style cards
    $g.DrawString('DARK THEME STYLE', $fSm, $bMuted, 956, 266)
    $pThemes = @(
        @{ Name = 'Midnight'; Desc = 'Deep charcoal slate'; Bg = (New-Color 18 20 24); Acc = (New-Color 6 182 242); Selected = $true; Y = 288 },
        @{ Name = 'Soft Dim'; Desc = 'Gentle eye-comfort contrast'; Bg = (New-Color 26 29 36); Acc = (New-Color 76 147 255); Selected = $false; Y = 352 },
        @{ Name = 'OLED Black'; Desc = 'Pure #000000 for OLED'; Bg = (New-Color 0 0 0); Acc = (New-Color 6 182 242); Selected = $false; Y = 416 }
    )
    foreach ($pt in $pThemes) {
        $bgC = if ($pt.Selected) { (New-Color 6 182 242 26) } else { (New-Color 27 30 37) }
        $bdC = if ($pt.Selected) { (New-Color 6 182 242 190) } else { (New-Color 255 255 255 30) }
        $b1 = New-Object System.Drawing.SolidBrush($bgC)
        $p1 = New-Object System.Drawing.Pen($bdC, 1.5)
        $sw = New-Object System.Drawing.SolidBrush($pt.Bg)
        $ac = New-Object System.Drawing.SolidBrush($pt.Acc)
        Fill-RoundedRect $g $b1 954 $pt.Y 262 54 12
        Draw-RoundedRect $g $p1 954 $pt.Y 262 54 12
        Fill-RoundedRect $g $sw 966 ($pt.Y + 12) 30 30 8
        Fill-RoundedRect $g $ac 984 ($pt.Y + 26) 10 10 5
        $g.DrawString($pt.Name, $fUiB, $bWhite, 1008, ($pt.Y + 10))
        $g.DrawString($pt.Desc, $fSm, $bMuted, 1008, ($pt.Y + 30))
        $b1.Dispose(); $p1.Dispose(); $sw.Dispose(); $ac.Dispose()
    }

    # Comfort toggles
    $g.DrawString('COMFORT OPTIONS', $fSm, $bMuted, 956, 492)
    Fill-RoundedRect $g $surfB 954 514 262 44 10
    $g.DrawString('Dim thumbnail covers', $fSm, $bWhite, 968, 528)
    Fill-RoundedRect $g $elevB 1166 525 38 22 11
    Fill-RoundedRect $g $bSec 1170 529 14 14 7

    Fill-RoundedRect $g $surfB 954 566 262 44 10
    $g.DrawString('Header quick toggle', $fSm, $bWhite, 968, 580)
    Fill-RoundedRect $g $bCyan 1166 577 38 22 11
    Fill-RoundedRect $g $bWhite 1186 581 14 14 7

    # Language selector
    $g.DrawString('LANGUAGE', $fSm, $bMuted, 956, 628)
    Fill-RoundedRect $g $surfB 954 648 262 34 10
    Fill-RoundedRect $g $bCyan 958 652 84 26 7
    $g.DrawString('Auto', $fSm, $bDarkTxt, 984, 658)
    $g.DrawString('EN', $fSm, $bSec, 1076, 658)
    $g.DrawString('TH', $fSm, $bSec, 1160, 658)

    # Shortcut footer
    $g.DrawString('Page shortcut: Alt + Shift + D', $fSm, $bMuted, 956, 704)
    $g.DrawString('Zero tracking · Storage only', $fSm, $bCyan, 956, 726)

    $winBg.Dispose(); $winPen.Dispose(); $surfB.Dispose(); $elevB.Dispose(); $inB.Dispose()
    $softCyan.Dispose(); $pinkB.Dispose(); $lightPill.Dispose(); $blueBtn.Dispose(); $linePen.Dispose()
    $popBg.Dispose(); $popPen.Dispose()
    $fH1.Dispose(); $fSub.Dispose(); $fUiB.Dispose(); $fUi.Dispose(); $fSm.Dispose()
    $bWhite.Dispose(); $bSec.Dispose(); $bMuted.Dispose(); $bCyan.Dispose(); $bDarkTxt.Dispose()

    Save-Png24 $c (Join-Path $storeDir 'screenshot-1280x800.png')
} finally {
    $iconBmp.Dispose()
}

Write-Host 'STORE_ASSETS_GENERATED_OK'
