param([switch]$Offline,[switch]$Repair,[switch]$Force,[ValidateSet('wto','portwatch','gpr','all')][string]$Source='all',[ValidateSet('manual','scheduled','repair')][string]$Trigger='manual',[string]$Through,[string]$ScheduleTask)
$ErrorActionPreference='Stop'
$imported=$false
try {
 if(!$Offline -and ($Source -eq 'all' -or $Source -eq 'wto') -and !$env:WTO_API_KEY){
   try {
     $credential=Import-Clixml (Join-Path $env:LOCALAPPDATA 'DADA-Project04\wto-key.xml')
     $env:WTO_API_KEY=[Net.NetworkCredential]::new('', $credential).Password.Trim()
     $imported=$true
   } catch {
     Write-Warning 'The local WTO credential could not be loaded. Recording a WTO failure and continuing other selected sources.'
   }
 }
 $options=@("--source=$Source","--trigger=$Trigger")
 if($ScheduleTask){$options+="--schedule-task=$ScheduleTask"}
 if($Offline){$options+='--offline'}else{$options+='--live'}
 if($Repair){$options+='--repair'}
 if($Force){$options+='--force'}
 if($Through){$options+="--through=$Through"}
 node (Join-Path $PSScriptRoot 'run.cjs') @options
 exit $LASTEXITCODE
}finally{if($imported){Remove-Item Env:WTO_API_KEY -ErrorAction SilentlyContinue}}
