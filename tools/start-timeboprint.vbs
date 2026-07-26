' Launches start-timeboprint.ps1 with no visible window.
' Run by the "TimeboPrintServer" scheduled task at logon.
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""C:\Users\filip\Desktop\Repositories\TimeboPrint\tools\start-timeboprint.ps1""", 0, False
