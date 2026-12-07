!macro NSIS_HOOK_POSTINSTALL
  ; Clean stale flat ExplorerCommandHandler / legacy verbs so SubCommands submenu renders reliably
  DeleteRegValue HKCU "Software\Classes\Directory\shell\ArcPress" "ExplorerCommandHandler"
  DeleteRegValue HKCU "Software\Classes\*\shell\ArcPress" "ExplorerCommandHandler"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ArcPress\shell\02Hash"
  DeleteRegKey HKCU "Software\Classes\*\shell\ArcPress\shell\05Hash"

  ; Register ArcPress Explorer context menu (HKCU, no UAC elevation needed)
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress" "MUIVerb" "ArcPress"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress" "SubCommands" ""
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress" "MultiSelectModel" "Player"

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\01Compress" "" "Add to archive..."
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\01Compress" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\01Compress" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\01Compress\command" "" '"$INSTDIR\arcpress.exe" --create "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\02CompressZip" "" "Compress to .zip"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\02CompressZip" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\02CompressZip" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\02CompressZip\command" "" '"$INSTDIR\arcpress.exe" --compress-zip "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\03Compress7z" "" "Compress to .7z"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\03Compress7z" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\03Compress7z" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\03Compress7z\command" "" '"$INSTDIR\arcpress.exe" --compress-7z "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\04CompressRar" "" "Compress to .rar"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\04CompressRar" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\04CompressRar" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\04CompressRar\command" "" '"$INSTDIR\arcpress.exe" --compress-rar "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\05CompressTarZst" "" "Compress to .tar.zst"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\05CompressTarZst" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\05CompressTarZst" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\05CompressTarZst\command" "" '"$INSTDIR\arcpress.exe" --compress-tar-zst "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\06Hash" "" "CRC SHA / Hash folder"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\06Hash" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\06Hash" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArcPress\shell\06Hash\command" "" '"$INSTDIR\arcpress.exe" --hash "%1"'

  ; Register File context menu
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress" "MUIVerb" "ArcPress"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress" "SubCommands" ""
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress" "MultiSelectModel" "Player"

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\01Open" "" "Open archive"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\01Open" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\01Open\command" "" '"$INSTDIR\arcpress.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractHere" "" "Extract Here"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractHere" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractHere" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractHere\command" "" '"$INSTDIR\arcpress.exe" --extract-here "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractSmart" "" "Extract Here (Smart / Separate)"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractSmart" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractSmart" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\02ExtractSmart\command" "" '"$INSTDIR\arcpress.exe" --extract-smart "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\03ExtractTo" "" "Extract files..."
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\03ExtractTo" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\03ExtractTo" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\03ExtractTo\command" "" '"$INSTDIR\arcpress.exe" --extract "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\04Compress" "" "Add to archive..."
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\04Compress" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\04Compress" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\04Compress\command" "" '"$INSTDIR\arcpress.exe" --create "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\05CompressZip" "" "Compress to .zip"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\05CompressZip" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\05CompressZip" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\05CompressZip\command" "" '"$INSTDIR\arcpress.exe" --compress-zip "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\06Compress7z" "" "Compress to .7z"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\06Compress7z" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\06Compress7z" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\06Compress7z\command" "" '"$INSTDIR\arcpress.exe" --compress-7z "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\07CompressRar" "" "Compress to .rar"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\07CompressRar" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\07CompressRar" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\07CompressRar\command" "" '"$INSTDIR\arcpress.exe" --compress-rar "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\08CompressTarZst" "" "Compress to .tar.zst"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\08CompressTarZst" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\08CompressTarZst" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\08CompressTarZst\command" "" '"$INSTDIR\arcpress.exe" --compress-tar-zst "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\09Hash" "" "CRC SHA / Hash"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\09Hash" "Icon" '"$INSTDIR\arcpress.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\09Hash" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArcPress\shell\09Hash\command" "" '"$INSTDIR\arcpress.exe" --hash "%1"'

  ; Register COM CLSID for IExplorerCommand
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}" "" "ArcPress Shell Command"
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}\InprocServer32" "" "$INSTDIR\arcpress_shell.dll"
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}\InprocServer32" "ThreadingModel" "Apartment"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ArcPress"
  DeleteRegKey HKCU "Software\Classes\*\shell\ArcPress"
  DeleteRegKey HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}"
!macroend
