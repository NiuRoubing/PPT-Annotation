' VBScript 轮询：把当前 PowerPoint / WPS 放映页码写进状态文件。
' 与 Node 之间只用相对文件名通信，避免中文路径经参数传递时被转码；
' 文件名带本次会话编号（环境变量 PPT_ANNO_SESSION），旧进程残留的文件互不干扰。
' 状态格式：POS <页码> <总页数> <PP|WPS|->，页码 0 表示当前没有放映。
' 出错时写 ERR <错误号> <说明>，不写 POS，避免把页码误报成 0。
' 心跳文件超过 5 秒未更新说明主程序已退出，脚本自动结束，避免留下孤儿进程。
Option Explicit

Dim fso, shell, SESSION, STATUS_FILE, COMMAND_FILE, HEARTBEAT_FILE, parentAlive
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
SESSION = shell.Environment("PROCESS")("PPT_ANNO_SESSION")
If SESSION = "" Then SESSION = "default"
STATUS_FILE = "ppt-anno-status-" & SESSION & ".txt"
COMMAND_FILE = "ppt-anno-command-" & SESSION & ".txt"
HEARTBEAT_FILE = "ppt-anno-heartbeat-" & SESSION & ".txt"

Function ReadPosition(progId, foundProgId, totalCount)
  Dim app, wins, page
  page = 0
  totalCount = 0
  On Error Resume Next
  Set app = GetObject(, progId)
  If Err.Number <> 0 Then
    Err.Clear
    Set app = Nothing
  End If
  If Not app Is Nothing Then
    Set wins = app.SlideShowWindows
    If Err.Number <> 0 Then
      Err.Clear
      Set wins = Nothing
    End If
    If Not wins Is Nothing Then
      If wins.Count > 0 Then
        page = wins(1).View.CurrentShowPosition
        If Err.Number <> 0 Then
          page = 0
          Err.Clear
        End If
        If page > 0 Then
          totalCount = wins(1).Presentation.Slides.Count
          If Err.Number <> 0 Then
            totalCount = 0
            Err.Clear
          End If
        End If
      End If
    End If
  End If
  If page > 0 Then foundProgId = progId
  On Error GoTo 0
  Set app = Nothing
  Set wins = Nothing
  ReadPosition = page
End Function

Sub Drive(progId, action)
  Dim app, wins
  On Error Resume Next
  Set app = GetObject(, progId)
  If Err.Number <> 0 Then
    Err.Clear
    Exit Sub
  End If
  Set wins = app.SlideShowWindows
  If Err.Number <> 0 Then
    Err.Clear
    Exit Sub
  End If
  If wins.Count > 0 Then
    If action = "next" Then
      wins(1).View.Next
    ElseIf action = "prev" Then
      wins(1).View.Previous
    ElseIf action = "exit" Then
      wins(1).View.Exit
    End If
  End If
  On Error GoTo 0
End Sub

' Node 只写一个极小的命令文件，本进程直接调用 COM 执行，避免反复启动 cscript。
Sub HandleCommand()
  Dim stream, line, parts, action, commandSource
  On Error Resume Next
  If Not fso.FileExists(COMMAND_FILE) Then Exit Sub
  Set stream = fso.OpenTextFile(COMMAND_FILE, 1)
  If Err.Number <> 0 Then
    Err.Clear
    Exit Sub
  End If
  line = stream.ReadLine
  stream.Close
  fso.DeleteFile COMMAND_FILE, True
  If Err.Number <> 0 Then
    Err.Clear
    Exit Sub
  End If
  parts = Split(Trim(line), " ")
  If UBound(parts) < 2 Then Exit Sub
  action = LCase(parts(1))
  commandSource = UCase(parts(2))
  If action <> "next" And action <> "prev" And action <> "exit" Then Exit Sub
  If commandSource = "PP" Or commandSource = "ALL" Then Drive "PowerPoint.Application", action
  If commandSource = "WPS" Or commandSource = "ALL" Then Drive "KWPP.Application", action
  On Error GoTo 0
End Sub

Sub WriteStatus(text)
  Dim stream
  On Error Resume Next
  Set stream = fso.OpenTextFile(STATUS_FILE, 2, True)
  stream.WriteLine text
  stream.Close
  On Error GoTo 0
End Sub

Function HeartbeatStale()
  Dim hb, age
  HeartbeatStale = False
  On Error Resume Next
  Set hb = fso.GetFile(HEARTBEAT_FILE)
  age = DateDiff("s", hb.DateLastModified, Now)
  If Err.Number = 0 And age > 5 Then HeartbeatStale = True
  Err.Clear
  On Error GoTo 0
End Function

Dim pos, found, source, total, ticks
ticks = 0
parentAlive = True
Do
  pos = 0
  total = 0
  found = ""
  source = "-"

  On Error Resume Next
  HandleCommand
  pos = ReadPosition("PowerPoint.Application", found, total)
  If pos = 0 Then pos = ReadPosition("KWPP.Application", found, total)
  If Err.Number <> 0 Then
    WriteStatus "ERR " & Err.Number & " " & Err.Description
    Err.Clear
    pos = 0
    found = ""
    source = "ERR"
  End If
  On Error GoTo 0

  If source <> "ERR" Then
    If pos > 0 Then
      If found = "PowerPoint.Application" Then
        source = "PP"
      ElseIf found = "KWPP.Application" Then
        source = "WPS"
      End If
    End If
    WriteStatus "POS " & pos & " " & total & " " & source
  End If

  ticks = ticks + 1
  If ticks >= 7 Then
    ticks = 0
    parentAlive = Not HeartbeatStale()
  End If
  If Not parentAlive Then WScript.Quit

  WScript.Sleep 150
Loop
