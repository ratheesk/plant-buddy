// HTML for the Wi-Fi setup portal (served by the ESP32 on its own hotspot).
// Placeholders like %ID% are filled in by plant_buddy_wifi.ino.
#pragma once
#include <pgmspace.h>

const char PAGE_HEAD[] PROGMEM = R"HTML(<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Plant Buddy setup</title>
<style>
 body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f3f7f1;color:#1d2b1f;margin:0;padding:18px}
 .card{background:#fff;border-radius:16px;padding:18px;max-width:420px;margin:0 auto 14px;box-shadow:0 2px 10px #0001}
 h1{font-size:22px;margin:0 0 4px}
 h2{font-size:16px;margin:0 0 10px}
 p{margin:6px 0;line-height:1.4}
 label{display:block;font-weight:600;margin:12px 0 4px}
 input,select{width:100%;box-sizing:border-box;font-size:16px;padding:11px;border:1px solid #c9d6c6;border-radius:10px;background:#fff}
 button,.btn{display:block;width:100%;box-sizing:border-box;margin-top:16px;padding:13px;font-size:17px;font-weight:600;border:0;border-radius:12px;background:#2f8f46;color:#fff;text-align:center;text-decoration:none}
 .ghost{background:#e7efe5;color:#1d2b1f}
 .mono{font-family:ui-monospace,Consolas,monospace;font-size:18px;letter-spacing:1px}
 .muted{color:#5f6f60;font-size:14px}
 .row{display:flex;gap:8px;align-items:center}
 .row input{flex:1}
 .dot{width:14px;height:14px;border-radius:50%;display:inline-block;vertical-align:middle;margin-right:6px}
 .ok{color:#2f8f46}.bad{color:#c0392b}
</style></head><body>
)HTML";

const char PAGE_FOOT[] PROGMEM = R"HTML(</body></html>)HTML";

// Main form. %OPTIONS% = <option> list, %NAME% = plant name.
const char PAGE_FORM[] PROGMEM = R"HTML(
<div class="card">
 <h1>🌱 Plant Buddy</h1>
 <p class="muted">Connect your plant to home Wi-Fi so the app can see its light.</p>
</div>

<div class="card">
 <h2>Your plant's ID</h2>
 <p>Device ID: <span class="mono">%ID%</span></p>
 <p>Pairing key: <span class="mono">%KEY%</span></p>
 <p class="muted">Take a screenshot. You need both to add this plant in the app.</p>
</div>

<form class="card" method="POST" action="/save">
 <h2>Wi-Fi network</h2>
 <label for="net">Network (2.4 GHz only)</label>
 <select id="net" name="ssid" onchange="other.style.display=this.value=='__other__'?'block':'none'">
  %OPTIONS%
  <option value="__other__">Other (hidden network)…</option>
 </select>
 <div id="other" style="display:none">
  <label for="ssid2">Network name</label>
  <input id="ssid2" name="ssid2" autocapitalize="none" autocorrect="off">
 </div>
 <label for="pw">Password</label>
 <div class="row">
  <input id="pw" name="pass" type="password" autocapitalize="none" autocorrect="off">
  <button type="button" class="ghost" style="width:auto;margin:0;padding:11px 14px"
   onclick="pw.type=pw.type=='password'?'text':'password'">👁</button>
 </div>
 <label for="name">Plant name</label>
 <input id="name" name="name" maxlength="32" value="%NAME%" placeholder="Kitchen basil">
 <button type="submit">Save &amp; connect</button>
 <a class="btn ghost" href="/?scan=1">Scan again</a>
</form>
<p class="muted" style="text-align:center">Setup closes by itself after 5 minutes.</p>
)HTML";

// Shown after "Save & connect". Polls /status.
const char PAGE_CONNECTING[] PROGMEM = R"HTML(
<div class="card">
 <h1>Connecting…</h1>
 <p id="msg"><span class="dot" style="background:#2f6fdb"></span>Trying <b>%SSID%</b>. This takes up to 20 seconds.</p>
 <p class="muted">Watch the light too: <b class="ok">green flashes</b> = connected,
  <b class="bad">red flashes</b> = it didn't work.
  If this page stops updating, your phone may have briefly left the plant's hotspot. The light still tells you the result.</p>
 <div id="done" style="display:none">
  <p>Device ID: <span class="mono">%ID%</span><br>Pairing key: <span class="mono">%KEY%</span></p>
  <a class="btn" href="%LINK%">Open in the Plant Buddy app</a>
  <p class="muted">The link works once your phone is back on your normal Wi-Fi or mobile data.</p>
 </div>
 <a id="back" class="btn ghost" href="/" style="display:none">Try again</a>
</div>
<script>
function poll(){
 fetch('/status').then(r=>r.json()).then(s=>{
  const m=document.getElementById('msg');
  if(s.state=='ok'){
   m.innerHTML='<span class="dot" style="background:#2f8f46"></span><b class="ok">Connected!</b> Your plant is on Wi-Fi. The hotspot closes in a few seconds.';
   document.getElementById('done').style.display='block';
   return;
  }
  if(s.state=='fail'){
   m.innerHTML='<span class="dot" style="background:#c0392b"></span><b class="bad">Could not connect.</b> '+s.reason;
   document.getElementById('back').style.display='block';
   return;
  }
  setTimeout(poll,1000);
 }).catch(()=>setTimeout(poll,1500));
}
poll();
</script>
)HTML";
