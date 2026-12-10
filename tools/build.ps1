# Builds RookguardHunts.html: index.html with style.css and every js/*.js inlined (single file you can share or host).
# Run from the repo root:  powershell -File tools/build.ps1
$root = Split-Path -Parent $PSScriptRoot
$html = [IO.File]::ReadAllText("$root\index.html"); $css = [IO.File]::ReadAllText("$root\style.css")
$html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>`n$css`n</style>")
foreach ($m in [regex]::Matches($html, '<script src="(js/[a-z]+\.js)"></script>')) { $js = [IO.File]::ReadAllText("$root\" + $m.Groups[1].Value); $html = $html.Replace($m.Value, "<script>`n$js`n</script>") }
[IO.File]::WriteAllText("$root\RookguardHunts.html", $html, (New-Object Text.UTF8Encoding $false))
Write-Output ("RookguardHunts.html: " + (Get-Item "$root\RookguardHunts.html").Length + " bytes")
