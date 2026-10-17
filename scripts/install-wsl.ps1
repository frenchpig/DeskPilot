<#
.SYNOPSIS
  Crea el acceso directo de Windows que abre agent-team-claude (instalado dentro de WSL) como una app.
.DESCRIPTION
  Igual que el gestor: no instala ningún .exe (Smart App Control los bloquea). Crea un acceso directo
  en el menú Inicio que llama a wt.exe y wsl.exe, y registra un perfil propio de Windows Terminal
  (fragmento «AgentTeam»: paleta hacker, sin barra de desplazamiento ni márgenes) que se abre en modo
  enfoque (sin pestañas ni barra de título) y en su propia ventana, sin Zellij de por medio.
.PARAMETER Distro
  Nombre de la distro WSL donde está instalado el programa (por ejemplo, archlinux).
.PARAMETER Binary
  Ruta Linux del ejecutable dentro de la distro (por ejemplo, /home/ana/.local/bin/agent-claude).
.PARAMETER Icon
  Ruta de Windows del archivo .ico para el acceso directo.
.PARAMETER Desktop
  Crea además un acceso directo en el escritorio.
#>
param(
    [Parameter(Mandatory)][string]$Distro,
    [Parameter(Mandatory)][string]$Binary,
    [Parameter(Mandatory)][string]$Icon,
    [switch]$Desktop
)

$ErrorActionPreference = 'Stop'

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\agent-team-claude'
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
$iconPath = Join-Path $installDir 'agent-team.ico'
Copy-Item -LiteralPath $Icon -Destination $iconPath -Force

# Perfil propio de Windows Terminal: un fragmento no toca la configuración del usuario.
$fragmentDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows Terminal\Fragments\AgentTeam'
New-Item -ItemType Directory -Force -Path $fragmentDir | Out-Null
$fragment = [ordered]@{
    profiles = @([ordered]@{
        name                     = 'AgentTeam'
        guid                     = '{b3d1f0a2-7c44-4e15-8a2b-5d9e6c0f1a73}'
        commandline              = "wsl.exe -d $Distro --cd ~ -e `"$Binary`""
        icon                     = $iconPath
        colorScheme              = 'AgentTeam'
        font                     = [ordered]@{ face = 'Cascadia Mono'; size = 11 }
        padding                  = '0'
        scrollbarState           = 'hidden'
        closeOnExit              = 'always'
        suppressApplicationTitle = $true
        tabTitle                 = 'Agent Team'
    })
    schemes  = @([ordered]@{
        name = 'AgentTeam'
        background = '#0B1410'; foreground = '#CFEFE0'; cursorColor = '#00FF9C'; selectionBackground = '#16382B'
        black = '#0B1410'; red = '#FF3860'; green = '#00FF9C'; yellow = '#FFB000'; blue = '#5F9BFF'; purple = '#FF5FD7'; cyan = '#00D4FF'; white = '#CFEFE0'
        brightBlack = '#1F8F63'; brightRed = '#FF6B87'; brightGreen = '#5CFFC0'; brightYellow = '#FFCB4D'; brightBlue = '#8DB8FF'; brightPurple = '#FF8CE3'; brightCyan = '#6BE6FF'; brightWhite = '#F2FFF8'
    })
}
$fragment | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $fragmentDir 'agent-team.json') -Encoding UTF8

function New-AgentTeamShortcut([string]$Path) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($Path)
    $link.TargetPath = 'wt.exe'
    $link.Arguments = '-w new --focus --size 170,46 -p AgentTeam'
    $link.WorkingDirectory = $env:USERPROFILE
    $link.IconLocation = $iconPath
    $link.Description = 'Agent Team: Claude Code con pestañas, proyectos y panel de equipo (dentro de WSL)'
    $link.Save()
}

$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Agent Team.lnk'
New-AgentTeamShortcut $startMenu
Write-Output "Acceso directo: $startMenu"

if ($Desktop) {
    $desktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Agent Team.lnk'
    New-AgentTeamShortcut $desktopLink
    Write-Output "Acceso directo: $desktopLink"
}
