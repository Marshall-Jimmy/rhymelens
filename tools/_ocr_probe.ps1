[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
    foreach ($l in $langs) { Write-Output ("LANG " + $l.LanguageTag) }
    Write-Output ("MAX " + [Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
}
catch {
    Write-Output ("ERR " + $_.Exception.Message)
}
