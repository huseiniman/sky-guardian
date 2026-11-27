/* SKY GUARDIAN — audio.js
 * Semua suara disintesis dengan WebAudio — tanpa file audio.
 * AudioContext HANYA dibuat saat gestur user pertama (klik/tombol),
 * dan semua fungsi aman dipanggil saat audio tidak tersedia
 * (mis. headless Chrome): gagal diam-diam, tidak pernah crash.
 * Mengekspos SG_Audio = { init(), setMuted(b), setEngine(throttle, speed),
 *   scoopTick(), drop(), ding(), win(), lose(), resumeIfNeeded() }.
 */
(function () {
  'use strict';

  var ctx = null;
  var master = null;
  var engineOsc = null, engineOsc2 = null, engineFilter = null, engineGain = null;
  var windSrc = null, windGain = null, windFilter = null;
  var muted = false;
  var scoopLast = 0;

  function safe(fn) {
    try { fn(); } catch (e) { /* audio opsional: abaikan */ }
  }

  function makeNoiseBuffer(seconds) {
    var len = Math.floor(ctx.sampleRate * seconds);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function init() {
    if (ctx) return;
    safe(function () {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);

      // --- Mesin: dua sawtooth detune + lowpass ---
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 70;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sawtooth';
      engineOsc2.frequency.value = 71.5;
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();

      // --- Angin: noise loop terfilter ---
      windSrc = ctx.createBufferSource();
      windSrc.buffer = makeNoiseBuffer(2);
      windSrc.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
    });
  }

  function resumeIfNeeded() {
    safe(function () {
      if (ctx && ctx.state === 'suspended') ctx.resume();
    });
  }

  function setMuted(b) {
    muted = b;
    safe(function () {
      if (master) master.gain.value = muted ? 0 : 0.5;
    });
  }

  // Dipanggil tiap frame saat bermain: pitch mesin ikut throttle.
  function setEngine(throttle, speedNorm) {
    if (!ctx || muted) return;
    safe(function () {
      var t = ctx.currentTime;
      var freq = 55 + throttle * 75 + speedNorm * 20;
      engineOsc.frequency.setTargetAtTime(freq, t, 0.1);
      engineOsc2.frequency.setTargetAtTime(freq * 1.008, t, 0.1);
      engineFilter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.15);
      engineGain.gain.setTargetAtTime(0.045 + throttle * 0.075, t, 0.15);
      windGain.gain.setTargetAtTime(0.015 + speedNorm * 0.05, t, 0.2);
      windFilter.frequency.setTargetAtTime(380 + speedNorm * 700, t, 0.2);
    });
  }

  function blip(freq, dur, type, vol, when) {
    if (!ctx) return;
    safe(function () {
      var t = ctx.currentTime + (when || 0);
      var o = ctx.createOscillator();
      o.type = type || 'sine';
      o.frequency.value = freq;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol || 0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + dur + 0.05);
    });
  }

  function noiseBurst(dur, filterFreq, vol, type) {
    if (!ctx) return;
    safe(function () {
      var t = ctx.currentTime;
      var src = ctx.createBufferSource();
      src.buffer = makeNoiseBuffer(dur + 0.1);
      var f = ctx.createBiquadFilter();
      f.type = type || 'lowpass';
      f.frequency.value = filterFreq;
      var g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + dur + 0.05);
    });
  }

  // Suara scoop: dibatasi frekuensinya (450 ms) agar tidak berisik tiap frame.
  function scoopTick() {
    if (!ctx) return;
    var now = Date.now();
    if (now - scoopLast < 450) return;
    scoopLast = now;
    noiseBurst(0.4, 900, 0.12, 'bandpass');
  }

  function drop() {
    noiseBurst(0.7, 700, 0.3, 'lowpass');
    blip(180, 0.25, 'sine', 0.12);
  }

  // Denting dua nada saat satu api padam.
  function ding() {
    blip(880, 0.35, 'sine', 0.18);
    blip(1318, 0.45, 'sine', 0.15, 0.09);
  }

  function win() {
    var notes = [523, 659, 784, 1047];
    for (var i = 0; i < notes.length; i++) blip(notes[i], 0.5, 'triangle', 0.2, i * 0.14);
    blip(1319, 0.9, 'triangle', 0.2, 0.6);
  }

  function lose() {
    var notes = [392, 330, 262, 196];
    for (var i = 0; i < notes.length; i++) blip(notes[i], 0.55, 'sine', 0.18, i * 0.2);
  }

  window.SG_Audio = {
    init: init,
    resumeIfNeeded: resumeIfNeeded,
    setMuted: setMuted,
    setEngine: setEngine,
    scoopTick: scoopTick,
    drop: drop,
    ding: ding,
    win: win,
    lose: lose,
  };
})();
