; The Windows installer, per user: no administrator is asked, so a silent install never waits on
; a prompt. The app goes to %LOCALAPPDATA%\Programs\@NAME@; the uninstaller removes only that folder,
; its shortcut and its registry keys. Saved data lives elsewhere and stays.
; Fill the marks with `xplat-package fill packaging/windows/installer.nsi --env <env> --version <x.y.z>`,
; then build with absolute paths (NSIS reads a relative File path from the script's folder):
;   makensis -DSRC=C:\abs\layout -DOUTFILE=C:\abs\out\@FILE@-@VERSION@-setup.exe installer.nsi
; SRC holds the app folder's files, the executable named @FILE@.exe.

Unicode true
; zlib keeps the shipped stub under zlib's licence alone; NSIS's LZMA module carries another.
SetCompressor /SOLID zlib
!include "MUI2.nsh"

!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\@ID@"

Name "@NAME@"
OutFile "${OUTFILE}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\@NAME@"

!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; A webview shell needs the Evergreen WebView2 runtime; uncomment when the app uses one.
; !include "LogicLib.nsh"
; Function .onInit
;   ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
;   ReadRegStr $1 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
;   ${If} $0 == ""
;   ${AndIf} $1 == ""
;     MessageBox MB_OK "@NAME@ needs Microsoft Edge WebView2. Install it, then run this installer again."
;     ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/"
;     Abort
;   ${EndIf}
; FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\@NAME@.lnk" "$INSTDIR\@FILE@.exe"
  ; The sign-in link scheme, for this account only.
  WriteRegStr HKCU "Software\Classes\@SCHEME@" "" "URL:@NAME@"
  WriteRegStr HKCU "Software\Classes\@SCHEME@" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\@SCHEME@\shell\open\command" "" '"$INSTDIR\@FILE@.exe" "%1"'
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "@NAME@"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "@VERSION@"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\@NAME@.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Classes\@SCHEME@"
  DeleteRegKey HKCU "${UNINST_KEY}"
SectionEnd
