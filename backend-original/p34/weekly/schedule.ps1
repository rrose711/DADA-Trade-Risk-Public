param([ValidateSet('Install','Check','Disable','Enable','Run','Preview','TaskRun')][string]$Mode='Check')
$ErrorActionPreference='Stop'
$name='DADA-P341-Weekly'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
# Preserve the legacy manual entry and the existing scheduler's identity/triggers.
# Routing is explicit, with no silent fallback to a different release channel.
$weekly35=Join-Path $root 'p351-contract/after.cjs'
$route=Join-Path $root 'p35/weekly/private/weekly.enabled'
if($Mode -eq 'TaskRun' -and (Test-Path -LiteralPath $route -PathType Leaf)){
 if((Get-Content -LiteralPath $route -Raw).Trim() -ne 'P351'){throw 'Unexpected weekly route'}
 $exe=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
 & $exe $weekly35 --scheduled
 if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
 # Independent downstream build. Never republish or roll back P351 on UI failure.
 & $exe (Join-Path $root 'p40/release.cjs')
 exit $LASTEXITCODE
}
$entry=Join-Path $PSScriptRoot 'weekly.cjs'
$node=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$registered=Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
if($Mode -in 'Run','Preview','TaskRun'){
 $flags=switch($Mode){'Preview'{'--preview'} 'TaskRun'{'--scheduled'} default{$null}}
 if($flags){& $node $entry $flags}else{& $node $entry}
 exit $LASTEXITCODE
}
if($Mode -eq 'Install'){
 if($registered){throw 'Task name in use. Verify the existing registration with Check first.'}
 if((Get-TimeZone).Id -ne 'China Standard Time'){throw 'Register on the Beijing-time Windows workstation.'}
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $action=New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$PSCommandPath+'" -Mode TaskRun') -WorkingDirectory $root
 $time=New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours(13).AddMinutes(15))
 $login=New-ScheduledTaskTrigger -AtLogOn -User $user
 $login.Delay='PT3M'
 $settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 40) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 30)
 $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 Register-ScheduledTask -TaskName $name -Action $action -Trigger @($time,$login) -Settings $settings -Principal $principal -Description 'DADA P3.4.1 local weekly export from verified P2.8. No remote deployment.' | Out-Null
 $registered=Get-ScheduledTask -TaskName $name -TaskPath '\'
}
if($registered){
 if($registered.Actions.Count -ne 1 -or !$registered.Actions[0].Arguments.EndsWith(' -File "'+$PSCommandPath+'" -Mode TaskRun',[StringComparison]::OrdinalIgnoreCase)){throw 'Task belongs to a different checkout.'}
 if($Mode -eq 'Disable'){Disable-ScheduledTask -InputObject $registered | Out-Null}
 if($Mode -eq 'Enable'){Enable-ScheduledTask -InputObject $registered | Out-Null}
 $job=Get-ScheduledTask -TaskName $name -TaskPath '\'
 $info=Get-ScheduledTaskInfo -TaskName $name -TaskPath '\'
 [pscustomobject]@{Name=$name;State=$job.State;LastRun=$info.LastRunTime;LastResult=$info.LastTaskResult;NextRun=$info.NextRunTime;CatchUp=$job.Settings.StartWhenAvailable;Triggers=$job.Triggers.Count}
}else{
 if($Mode -ne 'Check'){throw 'Weekly task is not installed.'}
 Write-Output 'Weekly task is not installed.'
}
if($Mode -eq 'Check'){
 & $node $entry --check
 exit $LASTEXITCODE
}
