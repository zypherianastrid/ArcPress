!macro NSIS_HOOK_POSTINSTALL
  ; Clean stale flat ExplorerCommandHandler / legacy verbs so SubCommands submenu renders reliably
  DeleteRegValue HKCU "Software\Classes\Directory\shell\ArchivePeak" "ExplorerCommandHandler"
  DeleteRegValue HKCU "Software\Classes\*\shell\ArchivePeak" "ExplorerCommandHandler"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\02Hash"
  DeleteRegKey HKCU "Software\Classes\*\shell\ArchivePeak\shell\05Hash"

  ; Register ArchivePeak Explorer context menu (HKCU, no UAC elevation needed)
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak" "MUIVerb" "ArchivePeak"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak" "SubCommands" ""
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak" "MultiSelectModel" "Player"

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\01Compress" "" "Add to archive..."
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\01Compress" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\01Compress" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\01Compress\command" "" '"$INSTDIR\archivepeak.exe" --create "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\02CompressZip" "" "Compress to .zip"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\02CompressZip" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\02CompressZip" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\02CompressZip\command" "" '"$INSTDIR\archivepeak.exe" --compress-zip "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\03Compress7z" "" "Compress to .7z"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\03Compress7z" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\03Compress7z" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\03Compress7z\command" "" '"$INSTDIR\archivepeak.exe" --compress-7z "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\04CompressRar" "" "Compress to .rar"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\04CompressRar" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\04CompressRar" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\04CompressRar\command" "" '"$INSTDIR\archivepeak.exe" --compress-rar "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\05CompressTarZst" "" "Compress to .tar.zst"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\05CompressTarZst" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\05CompressTarZst" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\05CompressTarZst\command" "" '"$INSTDIR\archivepeak.exe" --compress-tar-zst "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\06Hash" "" "CRC SHA / Hash folder"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\06Hash" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\06Hash" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ArchivePeak\shell\06Hash\command" "" '"$INSTDIR\archivepeak.exe" --hash "%1"'

  ; Register File context menu
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak" "MUIVerb" "ArchivePeak"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak" "SubCommands" ""
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak" "MultiSelectModel" "Player"

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\01Open" "" "Open archive"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\01Open" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\01Open\command" "" '"$INSTDIR\archivepeak.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractHere" "" "Extract Here"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractHere" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractHere" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractHere\command" "" '"$INSTDIR\archivepeak.exe" --extract-here "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractSmart" "" "Extract Here (Smart / Separate)"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractSmart" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractSmart" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\02ExtractSmart\command" "" '"$INSTDIR\archivepeak.exe" --extract-smart "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\03ExtractTo" "" "Extract files..."
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\03ExtractTo" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\03ExtractTo" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\03ExtractTo\command" "" '"$INSTDIR\archivepeak.exe" --extract "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\04Compress" "" "Add to archive..."
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\04Compress" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\04Compress" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\04Compress\command" "" '"$INSTDIR\archivepeak.exe" --create "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\05CompressZip" "" "Compress to .zip"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\05CompressZip" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\05CompressZip" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\05CompressZip\command" "" '"$INSTDIR\archivepeak.exe" --compress-zip "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\06Compress7z" "" "Compress to .7z"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\06Compress7z" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\06Compress7z" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\06Compress7z\command" "" '"$INSTDIR\archivepeak.exe" --compress-7z "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\07CompressRar" "" "Compress to .rar"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\07CompressRar" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\07CompressRar" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\07CompressRar\command" "" '"$INSTDIR\archivepeak.exe" --compress-rar "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\08CompressTarZst" "" "Compress to .tar.zst"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\08CompressTarZst" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\08CompressTarZst" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\08CompressTarZst\command" "" '"$INSTDIR\archivepeak.exe" --compress-tar-zst "%1"'

  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\09Hash" "" "CRC SHA / Hash"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\09Hash" "Icon" '"$INSTDIR\archivepeak.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\09Hash" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\ArchivePeak\shell\09Hash\command" "" '"$INSTDIR\archivepeak.exe" --hash "%1"'

  ; Register COM CLSID for IExplorerCommand
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}" "" "ArchivePeak Shell Command"
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}\InprocServer32" "" "$INSTDIR\archivepeak_shell.dll"
  WriteRegStr HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}\InprocServer32" "ThreadingModel" "Apartment"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ArchivePeak"
  DeleteRegKey HKCU "Software\Classes\*\shell\ArchivePeak"
  DeleteRegKey HKCU "Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}"
!macroend
