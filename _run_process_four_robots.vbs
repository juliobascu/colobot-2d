Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "F:\colobot new"
' Prefer python.exe so stdout goes to log via redirection in bat; use pythonw + script writes log
code = sh.Run("cmd.exe /c python ""F:\colobot new\_process_four_robots.py"" > ""F:\colobot new\_process_four_robots_out.txt"" 2>&1", 0, True)
WScript.Quit code
