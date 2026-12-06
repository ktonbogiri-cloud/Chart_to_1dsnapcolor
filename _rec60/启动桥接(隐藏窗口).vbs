Option Explicit
' Start rec60 bridge-server.mjs with no console window.
Dim fso, sh, base, nodeExe, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = base
nodeExe = "node"
If fso.FileExists("C:\Program Files\nodejs\node.exe") Then nodeExe = "C:\Program Files\nodejs\node.exe"
cmd = """" & nodeExe & """ """ & base & "\bridge-server.mjs"""
sh.Run cmd, 0, False