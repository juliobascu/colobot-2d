' Descarga convert.png de colobot-data (ref=dev) a _sample_convert.png
Dim http, stream, outPath
outPath = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName) & "\_sample_convert.png"
Set http = CreateObject("MSXML2.XMLHTTP")
http.Open "GET", "https://raw.githubusercontent.com/colobot/colobot-data/dev/icons/convert.png", False
http.Send
If http.Status <> 200 Then
  WScript.Echo "HTTP " & http.Status
  WScript.Quit 1
End If
Set stream = CreateObject("ADODB.Stream")
stream.Type = 1
stream.Open
stream.Write http.responseBody
stream.SaveToFile outPath, 2
stream.Close
WScript.Echo "OK " & outPath
