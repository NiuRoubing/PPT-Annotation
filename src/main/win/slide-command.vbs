' VBScript command: ask PowerPoint / WPS to flip to next / previous slide.
' Usage: cscript //nologo //B slide-command.vbs next|prev|exit PP|WPS
Option Explicit

Dim action, source
action = ""
source = ""
If WScript.Arguments.Count > 0 Then action = LCase(WScript.Arguments(0))
If WScript.Arguments.Count > 1 Then source = UCase(WScript.Arguments(1))

Sub Drive(progId)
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

If source = "PP" Then Drive "PowerPoint.Application"
If source = "WPS" Then Drive "KWPP.Application"
