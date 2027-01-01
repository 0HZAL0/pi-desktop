!ifndef BUILD_UNINSTALLER
!ifdef APP_64
!include "getProcessInfo.nsh"
Var pid
!macro customCheckAppRunning
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING

      ReadRegStr $R8 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${If} $R8 == "2.1.0"
      ${OrIf} $R8 == "2.2.0"
      ${OrIf} $R8 == "2.2.1"
      ${OrIf} $R8 == "2.2.2"
      ${OrIf} $R8 == "2.3.0"
        ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
        StrCmp $R8 $INSTDIR +2
        Goto pi_guard_failed
        InitPluginsDir
        !searchreplace PI_RECOVERY_PATH "${APP_64}" "${APP_64_NAME}" "PiUpdateRecovery.exe"
        File /oname=$PLUGINSDIR\PiUpdateRecovery.exe "${PI_RECOVERY_PATH}"
        !undef PI_RECOVERY_PATH
        System::Call 'kernel32::GetCurrentProcessId() i .r9'
        ClearErrors
        Exec '"$PLUGINSDIR\PiUpdateRecovery.exe" $9 "$R8" "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" "${UNINSTALL_REGISTRY_KEY}" "${VERSION}"'
        IfErrors pi_guard_failed
        StrCpy $R9 600
        pi_guard_poll:
          IfFileExists "$PLUGINSDIR\armed" pi_guard_ready
          IfFileExists "$PLUGINSDIR\rejected" pi_guard_failed
          Sleep 100
          IntOp $R9 $R9 - 1
          IntCmp $R9 0 pi_guard_failed pi_guard_failed pi_guard_poll
        pi_guard_failed:
          MessageBox MB_OK|MB_ICONSTOP "Cannot protect the existing Pi Desktop installation. Check the installation directory and the installer cache for your current version." /SD IDOK
          SetErrorLevel 73
          Quit
        pi_guard_ready:
      ${EndIf}
!macroend
!endif
!endif

!macro customInstall
  !ifdef APP_64
    IfFileExists "$PLUGINSDIR\armed" 0 pi_guard_done
    FileOpen $R9 "$PLUGINSDIR\committed" w
    FileClose $R9
    Sleep 350
    pi_guard_done:
  !endif
!macroend
