/* audio.js — Web Audio 合成音效（无外部音频文件） */
window.PB_AUDIO = (function () {
  "use strict";
  let ctx = null, master = null, volume = 0.6;
  let radarOsc = null, radarGain = null;
  let alarms = true;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
      return true;
    } catch (e) { return false; }
  }

  function resume() { if (ctx && ctx.state === "suspended") ctx.resume(); }

  function setVolume(v) {
    volume = v / 100;
    if (master) master.gain.value = volume;
  }
  function setAlarms(on) { alarms = !!on; }
  function setHum(on) { if (on) api.radarOn(); else api.radarOff(); }

  // ---- 单音工具 ----
  function beep(freq, dur, type, vol, slide) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.linearRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, lowpass) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = src;
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = lowpass;
      src.connect(f); node = f;
    }
    node.connect(g); g.connect(master);
    src.start(t);
  }

  // ---- 具名音效 ----
  const api = {
    setVolume, resume, setAlarms, setHum,
    click()      { beep(1200, 0.04, "square", 0.06); },
    ui()         { beep(1500, 0.03, "square", 0.045); },
    trackNew()   { beep(880, 0.09, "square", 0.10); setTimeout(() => beep(880, 0.09, "square", 0.10), 140); },
    iffQuery()   { beep(1450, 0.07, "sine", 0.10); setTimeout(() => beep(1750, 0.07, "sine", 0.10), 110); },
    iffFriend()  { beep(700, 0.12, "sine", 0.12); setTimeout(() => beep(1050, 0.16, "sine", 0.12), 130); },
    iffNone()    { beep(500, 0.16, "sawtooth", 0.10); },
    radio()      { beep(620, 0.05, "sawtooth", 0.05); setTimeout(() => beep(920, 0.06, "sawtooth", 0.06), 70); },
    authOK()     { beep(900, 0.10, "square", 0.10); setTimeout(() => beep(1350, 0.14, "square", 0.10), 120); },
    deny()       { beep(300, 0.22, "sawtooth", 0.14); },
    launch()     { noise(1.4, 0.5, 900); beep(140, 0.8, "sawtooth", 0.16, 60); },
    intercept()  { noise(1.8, 0.65, 500); beep(90, 1.2, "sine", 0.22, 40); },
    missileGone(){ beep(200, 0.5, "sine", 0.1, 90); },
    alert()      { if (!alarms) return; beep(1050, 0.12, "square", 0.14); setTimeout(() => beep(1050, 0.12, "square", 0.14), 190); setTimeout(() => beep(1050, 0.12, "square", 0.14), 380); },
    tbmAlert()   { if (!alarms) return; beep(780, 0.16, "square", 0.16); setTimeout(() => beep(980, 0.16, "square", 0.16), 220); setTimeout(() => beep(780, 0.16, "square", 0.16), 440); setTimeout(() => beep(980, 0.16, "square", 0.16), 660); },
    baseHit()    { if (!alarms) return; noise(2.4, 0.8, 300); beep(60, 2.0, "sine", 0.3, 30); },
    complete()   { beep(700, 0.12, "square", 0.1); setTimeout(() => beep(880, 0.12, "square", 0.1), 140); setTimeout(() => beep(1180, 0.3, "square", 0.12), 280); },
    fail()       { if (!alarms) return; beep(400, 0.3, "sawtooth", 0.14, 180); setTimeout(() => beep(240, 0.6, "sawtooth", 0.16, 110), 320); },
    bitPass()    { beep(1000, 0.07, "sine", 0.09); setTimeout(() => beep(1500, 0.12, "sine", 0.09), 110); },

    // 雷达底噪（可开关）
    radarOn() {
      if (!ensure() || radarOsc) return;
      radarOsc = ctx.createOscillator();
      radarGain = ctx.createGain();
      radarOsc.type = "triangle";
      radarOsc.frequency.value = 52;
      radarGain.gain.value = 0.018;
      radarOsc.connect(radarGain); radarGain.connect(master);
      radarOsc.start();
    },
    radarOff() {
      if (radarOsc) { try { radarOsc.stop(); } catch (e) {} radarOsc = null; radarGain = null; }
    },
  };
  return api;
})();
