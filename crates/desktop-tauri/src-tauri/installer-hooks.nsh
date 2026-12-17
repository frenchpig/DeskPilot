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

; Modo de ejecución: solo se pregunta en la primera instalación interactiva. Si ya existe desktop.json (actualización,
; incluida la automática en modo pasivo) o el instalador es silencioso, se conserva lo que haya. «Sí» = Windows nativo
; (por defecto, no escribe nada); «No» = WSL (desktop.json con `wsl_mode`, el resto de campos toma sus valores por defecto).
!macro DeskPilotChooseMode
  StrCpy $R8 "$APPDATA\me.wiwo.agent-team-desktop"
  IfFileExists "$R8\desktop.json" +6 0
    MessageBox MB_YESNO|MB_ICONQUESTION "¿Cómo quieres ejecutar DeskPilot?$\r$\n$\r$\nSí: Windows nativo (recomendado).$\r$\nNo: WSL (usa el servicio dentro de tu distro de Linux; permite Cursor)." /SD IDYES IDYES +5
    CreateDirectory "$R8"
    FileOpen $R9 "$R8\desktop.json" w
    FileWrite $R9 '{"wsl_mode":true}'
    FileClose $R9
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro DeskPilotStopService
  !insertmacro DeskPilotChooseMode
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro DeskPilotStopService
!macroend
