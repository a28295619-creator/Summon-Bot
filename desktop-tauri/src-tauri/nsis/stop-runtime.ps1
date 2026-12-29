param([Parameter(Mandatory = $true)][string]$RuntimeRoot)
$ErrorActionPreference = 'Stop'
$node = [IO.Path]::GetFullPath((Join-Path $RuntimeRoot 'runtime\node.exe'))

function Get-BundledNode {
    foreach ($process in [Diagnostics.Process]::GetProcessesByName('node')) {
        try {
            # Keep the same process handle for the path check and any later stop.
            $null = $process.Handle
            if ($process.MainModule.FileName -ieq $node) {
                $process
                continue
            }
        } catch {
            # Already exited or inaccessible. Never fall back to a name-only match.
        }
        $process.Dispose()
    }
}

function Test-RuntimeReleased {
    if (-not [IO.File]::Exists($node)) { return $true }
    try {
        # Open without truncating. A successful stop request alone is not enough.
        $stream = [IO.File]::Open($node, 'Open', 'Write', 'None')
        $stream.Dispose()
        return $true
    } catch [IO.IOException] {
        return $false
    } catch [UnauthorizedAccessException] {
        return $false
    }
}

if (Test-RuntimeReleased) { exit 0 }
$running = @(Get-BundledNode)
if ($running.Count) {
    foreach ($process in $running) { $process.Dispose() }
    # Ask the old deployment to stop its watchdog and drain its services first.
    try {
        $stop = Start-Process -FilePath $node -ArgumentList ('"' + $PSScriptRoot + '\stop-runtime.mjs"') -WindowStyle Hidden -PassThru
        if (-not $stop.WaitForExit(15000)) { $stop.Kill() }
        $stop.Dispose()
    } catch {
        # An interrupted install may no longer have a working shutdown helper.
    }
}

if (Test-RuntimeReleased) { exit 0 }
try {
    $task = Get-ScheduledTask -TaskName 'Summon Bot' -TaskPath '\' -ErrorAction Stop
    if ($task.State -eq 'Running' -and $task.Actions.Count -eq 1 -and
        [Environment]::ExpandEnvironmentVariables($task.Actions[0].Execute).Trim('"') -ieq $node) {
        Stop-ScheduledTask -InputObject $task
    }
} catch {
    # Desktop-only installs need no scheduled task.
}

# A detached worker can outlive the desktop or restart during shutdown.
$timer = [Diagnostics.Stopwatch]::StartNew()
do {
    foreach ($process in Get-BundledNode) {
        try {
            if (-not $process.HasExited) { $process.Kill() }
        } catch {
            # Wait for the file lock even if the process exited concurrently.
        } finally {
            $process.Dispose()
        }
    }
    if (Test-RuntimeReleased) { exit 0 }
    Start-Sleep -Milliseconds 200
} while ($timer.Elapsed.TotalSeconds -lt 10)

Write-Output 'Timed out waiting for exclusive write access to summon-runtime\runtime\node.exe.'
exit 1
