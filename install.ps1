# Builds the lights, starts their server now and at every sign-in, and gives Spotify
# its extension. Run it again after changing anything in lights/, server/ or spicetify/.
#
#   pwsh install.ps1
#
# Needs Rust with the Visual Studio C++ tools, and Node.js. ffmpeg for the short films
# of Spotify, Spicetify for Spotify at all. The keyboard needs firmware/, the strip
# strip/ and the stage light dmx/ on their boards, once; any of them will do.
$ErrorActionPreference = "Stop"
$server = Join-Path $PSScriptRoot "server"

cargo build --release --manifest-path (Join-Path $PSScriptRoot "lights\Cargo.toml")
if ($LASTEXITCODE) { throw "The build failed" }

$data = Join-Path $env:LOCALAPPDATA "desk-lights"
New-Item -ItemType Directory -Force $data | Out-Null
$vbs = Join-Path $data "server.vbs"

# First what would start it again. lights.exe puts the lights back once the server is
# gone, and leaves.
$exe = Join-Path $server "lights.exe"
Get-CimInstance Win32_Process -Filter "Name='wscript.exe'" | Where-Object { $_.CommandLine -like "*$vbs*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$server*server.js*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
for ($i = 0; $i -lt 40 -and (Get-Process lights -ErrorAction Ignore | Where-Object Path -eq $exe); $i++) { Start-Sleep -Milliseconds 250 }
Copy-Item (Join-Path $PSScriptRoot "lights\target\release\lights.exe") $exe -Force

# Through wscript, which leaves no console window, and starts it again if it falls over.
$node = (Get-Command node.exe).Source
Set-Content $vbs -Encoding unicode @"
code = ""
Do
  code = CreateObject("WScript.Shell").Run("""$node"" --report-on-fatalerror ""--report-directory=$data"" ""$server\server.js"" " & code, 0, True)
  If code = 0 Then Exit Do
  WScript.Sleep 3000
Loop
"@
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath("Startup")) "desk-lights.lnk"))
$link.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$link.Arguments = "//B //Nologo ""$vbs"""
$link.Save()
Start-Process $link.TargetPath $link.Arguments

if (Get-Command spicetify -ErrorAction Ignore) {
    $to = Join-Path (Split-Path (spicetify -c)) "Extensions\lights.js"
    Copy-Item (Join-Path $PSScriptRoot "spicetify\lights.js") $to -Force
    if ((spicetify config extensions) -notcontains "lights.js") { spicetify config extensions lights.js | Out-Null }
    "Now run: spicetify apply"
}
