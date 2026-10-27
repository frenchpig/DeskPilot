<#
.SYNOPSIS
  Mide la memoria privada (Working Set - Private) de agent-team-desktop.exe y de su árbol de msedgewebview2.

.DESCRIPTION
  Cada IntervalSec segundos suma el Working Set privado (clase CIM Win32_PerfFormattedData_PerfProc_Process) del proceso de la aplicación y de todos
  sus descendientes (WebView2 incluido), durante DurationSec segundos. Al final imprime p50, p95
  y máximo en MiB y guarda las muestras en CSV. Presupuesto del plan: 150 MiB p95 (TUI 120,
  CRT 130, Glass 140, Aero 145).

.PARAMETER ProcessName
  Nombre del proceso sin extensión. Por defecto agent-team-desktop.
.PARAMETER DurationSec
  Duración total. Por defecto 600 (10 min).
.PARAMETER IntervalSec
  Intervalo entre muestras. Por defecto 5.
.PARAMETER Out
  CSV de salida. Por defecto rss-<hora>.csv en la carpeta actual.
.PARAMETER Skin
  Etiqueta de la piel medida, solo para el informe.
#>
param(
  [string]$ProcessName = 'agent-team-desktop',
  [int]$DurationSec = 600,
  [int]$IntervalSec = 5,
  [string]$Out = ("rss-{0:yyyyMMdd-HHmmss}.csv" -f (Get-Date)),
  [string]$Skin = ''
)

$ErrorActionPreference = 'Stop'

function Get-Descendants([int[]]$RootIds) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
  $found = [System.Collections.Generic.HashSet[int]]::new()
  $queue = [System.Collections.Generic.Queue[int]]::new()
  foreach ($id in $RootIds) { [void]$found.Add($id); $queue.Enqueue($id) }
  while ($queue.Count -gt 0) {
    $parent = $queue.Dequeue()
    foreach ($child in ($all | Where-Object { $_.ParentProcessId -eq $parent })) {
      if ($found.Add([int]$child.ProcessId)) { $queue.Enqueue([int]$child.ProcessId) }
    }
  }
  return $found
}

function Get-PrivateMiB([System.Collections.Generic.HashSet[int]]$Ids) {
  # La clase CIM no depende del idioma de Windows (los contadores de Get-Counter sí están localizados).
  $own = 0.0; $web = 0.0
  foreach ($s in (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process)) {
    if (-not $Ids.Contains([int]$s.IDProcess)) { continue }
    if ($s.Name -like 'msedgewebview2*') { $web += [double]$s.WorkingSetPrivate } else { $own += [double]$s.WorkingSetPrivate }
  }
  return [pscustomobject]@{ Own = $own / 1MB; WebView = $web / 1MB }
}

function Get-Percentile([double[]]$Sorted, [double]$P) {
  if ($Sorted.Count -eq 0) { return 0 }
  $rank = [math]::Max(1, [math]::Ceiling($P / 100 * $Sorted.Count))
  return $Sorted[[int]$rank - 1]
}

$roots = @(Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
if ($roots.Count -eq 0) { throw "No hay ningún proceso $ProcessName en ejecución." }

$rows = New-Object System.Collections.Generic.List[object]
$deadline = (Get-Date).AddSeconds($DurationSec)
while ((Get-Date) -lt $deadline) {
  $ids = Get-Descendants $roots
  $m = Get-PrivateMiB $ids
  $rows.Add([pscustomobject]@{
    Time = (Get-Date).ToString('o'); OwnMiB = [math]::Round($m.Own, 1); WebViewMiB = [math]::Round($m.WebView, 1)
    TotalMiB = [math]::Round($m.Own + $m.WebView, 1); Processes = $ids.Count
  })
  Start-Sleep -Seconds $IntervalSec
}

$rows | Export-Csv -NoTypeInformation -Path $Out
$total = [double[]]($rows | ForEach-Object { $_.TotalMiB } | Sort-Object)
$summary = [pscustomobject]@{
  Skin = $Skin; Samples = $rows.Count
  P50MiB = Get-Percentile $total 50; P95MiB = Get-Percentile $total 95; MaxMiB = if ($total.Count) { $total[-1] } else { 0 }
  Csv = (Resolve-Path $Out).Path
}
$summary | Format-List
$summary | ConvertTo-Json -Compress
