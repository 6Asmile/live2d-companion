# The only input is raw 16 kHz mono PCM on stdin. Never open the default mic.
param([switch]$Probe)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
    Where-Object { $_.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
if (-not $recognizer) { exit 2 }
if ($Probe) { exit 0 }
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($recognizer)
$pcm = [System.IO.MemoryStream]::new()
try {
    [Console]::OpenStandardInput().CopyTo($pcm)
    $pcm.Position = 0
    $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,
        [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
        [System.Speech.AudioFormat.AudioChannel]::Mono)
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.SetInputToAudioStream($pcm, $format)
    $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(5)
    $hadResult = $false
    while ($true) {
        try {
            $speech = $engine.Recognize()
        } catch [System.InvalidOperationException] {
            # SAPI may disconnect the stream immediately after its last phrase.
            if ($hadResult -and $pcm.Position -eq $pcm.Length) { break }
            throw
        }
        if ($null -eq $speech) { break }
        $hadResult = $true
        [Console]::Write($speech.Text)
    }
} finally {
    $engine.Dispose()
    $pcm.Dispose()
}
