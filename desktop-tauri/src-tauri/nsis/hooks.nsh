!define SUMMON_NSIS_DIR "${__FILEDIR__}"

; Tauri normally checks the desktop executable AFTER our pre-hook. Close it
; first so that it cannot relaunch the runtime while we are waiting for Node.
!macro SummonReleaseRuntime
  ${If} ${FileExists} "$INSTDIR\summon-runtime\runtime\node.exe"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

    InitPluginsDir
    File "/oname=$PLUGINSDIR\stop-runtime.ps1" "${SUMMON_NSIS_DIR}\stop-runtime.ps1"
    File "/oname=$PLUGINSDIR\stop-runtime.mjs" "${SUMMON_NSIS_DIR}\stop-runtime.mjs"

    ; The NSIS stub is 32-bit. Inspect the 64-bit Node processes from native PowerShell.
    StrCpy $0 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    ${Unless} ${FileExists} "$0"
      StrCpy $0 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
    ${EndUnless}
    summon_retry:
    nsExec::ExecToStack /TIMEOUT=45000 '"$0" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-runtime.ps1" -RuntimeRoot "$INSTDIR\summon-runtime"'
    Pop $1
    Pop $2
    ${If} $1 != 0
      DetailPrint "Summon Bot runtime ($1): $2"
      StrCpy $2 "Cannot replace the bundled node.exe. Quit Summon Bot from the system tray and retry."
      ${If} $LANGUAGE == ${LANG_SIMPCHINESE}
        StrCpy $2 "暂时无法写入内置的 node.exe。请从系统托盘退出 Summon Bot，稍后重试。"
      ${EndIf}
      IfSilent summon_cancel
      ${If} $PassiveMode != 1
        MessageBox MB_RETRYCANCEL|MB_ICONSTOP "$2" /SD IDCANCEL IDRETRY summon_retry
      ${EndIf}
      summon_cancel:
      SetErrorLevel 1
      Abort "$2"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro SummonReleaseRuntime
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro SummonReleaseRuntime
!macroend

!macro NSIS_HOOK_POSTINSTALL
  IfSilent 0 +2
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
!macroend
