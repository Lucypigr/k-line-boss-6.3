param([ValidateSet('install','start','stop')][string]$Action='start')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
function Invoke-Checked {
    param([string]$Tool, [string[]]$Arguments)
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool returned $LASTEXITCODE" }
}
$python = '.\.venv\Scripts\python.exe'
if ($Action -eq 'install') {
    Invoke-Checked py @('-3.12','-m','venv','.venv')
    Invoke-Checked $python @('-m','pip','install','-r','requirements.txt')
    Invoke-Checked npm.cmd @('ci')
    Invoke-Checked npm.cmd @('run','build')
} elseif ($Action -eq 'start') {
    Invoke-Checked $python @('station.py','start','--browser')
} else {
    Invoke-Checked $python @('station.py','stop')
}
