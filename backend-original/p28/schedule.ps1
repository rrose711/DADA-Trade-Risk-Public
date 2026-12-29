param([ValidateSet('Info','TestOnce','TestRecovery','InstallDaily','RepairDaily')][string]$Mode='Info')
$ErrorActionPreference='Stop'
$daily='DADA-P28-Daily'
$test='DADA-P28-Scheduled-Validation'
$recoveryTest='DADA-P28-Recovery-Validation'
function New-DadaTaskAction([string]$Name){
 $entry=Join-Path $PSScriptRoot 'run.ps1'
 New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$entry+'" -Trigger scheduled -ScheduleTask '+$Name) -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
}
if($Mode -eq 'Info'){
 Get-ScheduledTask -TaskName $daily,$test,$recoveryTest -ErrorAction SilentlyContinue | ForEach-Object {
  $info=Get-ScheduledTaskInfo -TaskName $_.TaskName
  [pscustomobject]@{Name=$_.TaskName;State=$_.State;LastRun=$info.LastRunTime;LastResult=$info.LastTaskResult;NextRun=$info.NextRunTime}
 }
 return
}
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -StartWhenAvailable -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 15)
if($Mode -eq 'RepairDaily'){
 $existing=Get-ScheduledTask -TaskName $daily -TaskPath '\'
 $entry=Join-Path $PSScriptRoot 'run.ps1'
 if($existing.State -eq 'Running' -or $existing.Actions.Count -ne 1 -or $existing.Actions[0].Arguments.IndexOf(' -File "'+$entry+'" -Trigger scheduled',[StringComparison]::OrdinalIgnoreCase) -lt 0){
  throw 'The registered daily task is running or does not match this P2.8 project.'
 }
 Set-ScheduledTask -TaskName $daily -TaskPath '\' -Settings $settings -Action (New-DadaTaskAction $daily) | Out-Null
 Get-ScheduledTaskInfo -TaskName $daily | Select-Object TaskName,NextRunTime,LastTaskResult
 return
}
$name=switch($Mode){'TestOnce'{$test}; 'TestRecovery'{$recoveryTest}; default{$daily}}
if(Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'A task with this P28 name already exists. Review it before making changes.'}
$action=New-DadaTaskAction $name
$trigger=if($Mode -in 'TestOnce','TestRecovery'){
 $start=(Get-Date).AddSeconds(65)
 $once=New-ScheduledTaskTrigger -Once -At $start
 $once.EndBoundary=$start.AddHours(1).ToString("yyyy-MM-dd'T'HH:mm:ss")
 $once
}else{
 New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours(11).AddMinutes(30))
}
$identity=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'DADA P2.8 isolated data update' | Out-Null
Get-ScheduledTaskInfo -TaskName $name | Select-Object TaskName,NextRunTime,LastTaskResult
