; Hooks del instalador NSIS de DeskPilot.
;
; El servicio (agent-team-claude.exe) sigue vivo tras cerrar la aplicación y mantiene abierto su
; ejecutable: hay que pararlo antes de instalar encima o desinstalar, o Windows bloquea el archivo.
; Primero se pide parada ordenada; si no responde se termina el proceso.

!macro DeskPilotStopService
  IfFileExists "$INSTDIR\agent-team-claude.exe" 0 +3
    nsExec::Exec '"$INSTDIR\agent-team-claude.exe" service stop'
    Pop $0
  ; Si la parada ordenada falló, se termina solo el servicio de este usuario (no otras instancias).
  StrCmp $0 "0" +3
    nsExec::Exec 'taskkill /F /T /FI "USERNAME eq $%USERNAME%" /IM agent-team-claude.exe'
    Pop $0
  Sleep 500
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro DeskPilotStopService
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro DeskPilotStopService
!macroend
