/**
 * The helper the teammate runs. No installer, no third-party app: a single PowerShell script
 * that grabs the screen and applies the owner's mouse/keyboard events, talking only to this
 * server. Generated per session so the token is baked in and nothing has to be typed by hand.
 */

type AgentScriptOptions = { server: string; token: string; owner: string };

const INPUT_TYPES = `
function Invoke-Event($e) {
  switch ($e.type) {
    'move'  { [void][ChittiInput]::SetCursorPos([int]$e.x, [int]$e.y) }
    'down'  { $f = if ($e.button -eq 'right') { 0x0008 } elseif ($e.button -eq 'middle') { 0x0020 } else { 0x0002 }; [ChittiInput]::mouse_event($f, 0, 0, 0, 0) }
    'up'    { $f = if ($e.button -eq 'right') { 0x0010 } elseif ($e.button -eq 'middle') { 0x0040 } else { 0x0004 }; [ChittiInput]::mouse_event($f, 0, 0, 0, 0) }
    'click' { [void][ChittiInput]::SetCursorPos([int]$e.x, [int]$e.y); [ChittiInput]::mouse_event(0x0002, 0, 0, 0, 0); [ChittiInput]::mouse_event(0x0004, 0, 0, 0, 0) }
    'wheel' { [ChittiInput]::mouse_event(0x0800, 0, 0, [uint32]([int]$e.delta), 0) }
    'key'   {
      $map = @{ 'Enter' = 0x0D; 'Tab' = 0x09; 'Escape' = 0x1B; 'Backspace' = 0x08; 'Delete' = 0x2E;
                'ArrowUp' = 0x26; 'ArrowDown' = 0x28; 'ArrowLeft' = 0x25; 'ArrowRight' = 0x27;
                'Home' = 0x24; 'End' = 0x23; 'PageUp' = 0x21; 'PageDown' = 0x22; ' ' = 0x20 }
      if ($map.ContainsKey($e.key)) {
        [ChittiInput]::keybd_event([byte]$map[$e.key], 0, 0, 0)
        [ChittiInput]::keybd_event([byte]$map[$e.key], 0, 2, 0)
      }
    }
    'text'  {
      # Type real keystrokes: works from a background job, unlike SendKeys.
      foreach ($ch in [string]$e.text) {
        $code = [int][ChittiInput]::VkKeyScan($ch)
        if ($code -eq -1) { continue }
        $vk = [byte]($code -band 0xFF)
        $shift = ($code -shr 8) -band 0x01
        if ($shift) { [ChittiInput]::keybd_event(0xA0, 0, 0, 0) }
        [ChittiInput]::keybd_event($vk, 0, 0, 0)
        [ChittiInput]::keybd_event($vk, 0, 2, 0)
        if ($shift) { [ChittiInput]::keybd_event(0xA0, 0, 2, 0) }
      }
    }
  }
}
`;

export function agentScript({ server, token, owner }: AgentScriptOptions): string {
  const base = server.replace(/\/+$/, "").replace(/"/g, "");
  const safeToken = token.replace(/[^A-Za-z0-9_-]/g, "");
  const title = owner.replace(/["`$]/g, "") || "your manager";

  return `<#
  Chitti remote support — ${title} asked to look at this computer.
  Run it, keep the window open, and close it (or press Ctrl+C) to stop sharing.
  It only talks to ${base} — nothing else is installed or sent anywhere else.
#>
param(
  [string]$Server = "${base}",
  [string]$Token  = "${safeToken}"
)

$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ChittiInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, int extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[void][ChittiInput]::SetProcessDPIAware()

$osName  = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
if (-not $osName) { $osName = "Windows" }
$hostName = $env:COMPUTERNAME

Write-Host ""
Write-Host "  Chitti remote support" -ForegroundColor Cyan
Write-Host "  ${title} can now see this screen while this window stays open." -ForegroundColor Gray
Write-Host "  Press Ctrl+C or close this window to stop." -ForegroundColor Gray
Write-Host ""

function Send-Json($path, $body) {
  $json = $body | ConvertTo-Json -Compress -Depth 6
  return Invoke-RestMethod -Uri "$Server$path" -Method Post -ContentType "application/json" -Body $json -TimeoutSec 25
}

# 1) Say hello so the dashboard knows which machine this is.
try {
  Send-Json "/api/remote/agent/hello" @{ token = $Token; os = $osName; host = $hostName } | Out-Null
} catch {
  Write-Host "Could not reach the Chitti server. Check the link, then run this again." -ForegroundColor Red
  exit 1
}

# 2) Apply input in the background so screen capture stays smooth.
$inputJob = Start-Job -ArgumentList $Server, $Token -ScriptBlock {
  param($Server, $Token)
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ChittiInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, int extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);
}
"@
${INPUT_TYPES}
  $since = 0
  $url = "$Server/api/remote/agent/input?token=" + [uri]::EscapeDataString($Token) + "&since="
  while ($true) {
    try {
      $r = Invoke-RestMethod -Uri ($url + $since + "&wait=15000") -TimeoutSec 30
    } catch {
      Start-Sleep -Milliseconds 900
      continue
    }
    if ($r.stop) { break }
    if ($r.events) {
      foreach ($e in $r.events) {
        try { Invoke-Event $e } catch { }
        $since = [int]$e.id
      }
    }
  }
}

# 3) Stream frames until the session ends, the server says stop, or the window is closed.
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$maxWidth = 1440
$quality = 60

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }

try {
  while ($true) {
    $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $bmp.Size)

    if ($bounds.Width -gt $maxWidth) {
      $sw = $maxWidth
      $sh = [int]($bounds.Height * ($maxWidth / $bounds.Width))
      $small = New-Object System.Drawing.Bitmap $sw, $sh
      $gs = [System.Drawing.Graphics]::FromImage($small)
      $gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $gs.DrawImage($bmp, 0, 0, $sw, $sh)
      $g.Dispose(); $gs.Dispose(); $bmp.Dispose()
      $bmp = $small
    }

    $ms = New-Object System.IO.MemoryStream
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters 1
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]$quality)
    $bmp.Save($ms, $jpegCodec, $encParams)
    $b64 = [Convert]::ToBase64String($ms.ToArray())
    $bmp.Dispose(); $ms.Dispose()

    $res = Send-Json "/api/remote/agent/frame" @{
      token = $Token
      jpeg  = $b64
      w     = $bounds.Width
      h     = $bounds.Height
      os    = $osName
      host  = $hostName
    }
    if ($res.stop) { break }
    Start-Sleep -Milliseconds 120
  }
} catch {
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 410) {
    Write-Host "Session ended by ${title}." -ForegroundColor Yellow
  } else {
    Write-Host ("Connection lost: " + $_.Exception.Message) -ForegroundColor Yellow
  }
} finally {
  Stop-Job $inputJob -ErrorAction SilentlyContinue
  Remove-Job $inputJob -Force -ErrorAction SilentlyContinue
  Write-Host "Screen sharing stopped." -ForegroundColor Gray
}
`;
}
