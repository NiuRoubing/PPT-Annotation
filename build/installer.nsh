; 安装向导支持多语言（见 package.json 的 installerLanguages）。
; 安装完成后记录所选语言，首次启动时软件读取并应用；之后以软件内“设置”为准。
!macro customInstall
  CreateDirectory "$APPDATA\ppt-annotation"
  FileOpen $0 "$APPDATA\ppt-annotation\language.txt" w
  ${If} $LANGUAGE == 2052
    FileWrite $0 "zh-CN"
  ${ElseIf} $LANGUAGE == 1028
    FileWrite $0 "zh-TW"
  ${ElseIf} $LANGUAGE == 1041
    FileWrite $0 "ja-JP"
  ${ElseIf} $LANGUAGE == 1042
    FileWrite $0 "ko-KR"
  ${ElseIf} $LANGUAGE == 1036
    FileWrite $0 "fr-FR"
  ${ElseIf} $LANGUAGE == 1031
    FileWrite $0 "de-DE"
  ${ElseIf} $LANGUAGE == 3082
    FileWrite $0 "es-ES"
  ${ElseIf} $LANGUAGE == 1034
    FileWrite $0 "es-ES"
  ${ElseIf} $LANGUAGE == 1049
    FileWrite $0 "ru-RU"
  ${Else}
    FileWrite $0 "en-US"
  ${EndIf}
  FileClose $0
!macroend
