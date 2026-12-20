# Read-only Windows media timeline. No media keys, title, lyrics or audio.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ManagerType=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$AsTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1
} | Select-Object -First 1
$task=$AsTask.MakeGenericMethod($ManagerType).Invoke($null,@($ManagerType::RequestAsync()))
if (!$task.Wait(3000)) { exit 1 }
$manager=$task.Result
while ([Console]::ReadLine() -eq 'sample') {
    try {
        $sessions=@($manager.GetSessions() | Where-Object {
            $_.SourceAppUserModelId -match '(?i)(^|[\\/.!_])QQMusic(\.exe|[!_].*)?$'
        })
        if ($sessions.Count -ne 1) {
            [Console]::WriteLine('{"state":"missing"}')
            continue
        }
        $session=$sessions[0]
        $info=$session.GetPlaybackInfo()
        $timeline=$session.GetTimelineProperties()
        $state=$info.PlaybackStatus.ToString().ToLowerInvariant()
        $rate=if ($null -eq $info.PlaybackRate) { 1 } else { [double]$info.PlaybackRate }
        $age=([DateTimeOffset]::UtcNow-$timeline.LastUpdatedTime).TotalMilliseconds
        $row=@{state=$state;rate=$rate;positionMs=[long]$timeline.Position.TotalMilliseconds;
            durationMs=[long]$timeline.EndTime.TotalMilliseconds;ageMs=[long][Math]::Max(0,$age)}
        [Console]::WriteLine(($row | ConvertTo-Json -Compress))
    } catch {
        [Console]::WriteLine('{"state":"unavailable"}')
    }
}
