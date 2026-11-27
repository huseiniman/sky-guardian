/* SKY GUARDIAN — hud.js
 * HUD HTML/CSS overlay: instrumen kiri atas, status hutan kanan atas,
 * gauge tangki, skor, pesan misi, peringatan terrain, minimap 2D,
 * strip dashboard mode kokpit, serta layar briefing / menang / kalah.
 * Mengekspos SG_HUD = { build(hooks), update(dt), flashMessage(text, secs),
 *   showBriefing(), showEnd(won, stats), hideOverlays() }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;

  function $(id) { return document.getElementById(id); }

  function build(hooks) {
    var els = {
      alt: $('alt'), speed: $('speed'), heading: $('heading'),
      compassNeedle: $('compass-needle'),
      firesLeft: $('fires-left'), forestBar: $('forest-bar'), forestPct: $('forest-pct'),
      tankFill: $('tank-fill'), tankPct: $('tank-pct'),
      score: $('score'), msg: $('mission-msg'),
      terrainWarn: $('terrain-warning'), wind: $('wind'),
      minimap: $('minimap'),
      briefing: $('briefing'), endScreen: $('end-screen'),
      endTitle: $('end-title'), endSubtitle: $('end-subtitle'),
      endStats: $('end-stats'),
      cockpitStrip: $('cockpit-strip'),
      cockpitAlt: $('cockpit-alt'), cockpitSpeed: $('cockpit-speed'),
      cockpitTank: $('cockpit-tank'), cockpitFires: $('cockpit-fires'),
      pauseMsg: $('pause-msg'),
      hud: $('hud'),
    };
    var mmCtx = els.minimap ? els.minimap.getContext('2d') : null;
    var updateAcc = 0;

    function flashMessage(text, secs) {
      G.message = text;
      G.messageUntil = G.elapsed + (secs || 2.5);
      if (els.msg) {
        els.msg.textContent = text;
        els.msg.classList.add('show');
      }
    }

    function showBriefing() {
      if (els.briefing) els.briefing.classList.remove('hidden');
      if (els.endScreen) els.endScreen.classList.add('hidden');
      if (els.hud) els.hud.classList.add('hidden');
    }
    function hideOverlays() {
      if (els.briefing) els.briefing.classList.add('hidden');
      if (els.endScreen) els.endScreen.classList.add('hidden');
      if (els.hud) els.hud.classList.remove('hidden');
    }
    function showEnd(won, stats) {
      if (els.endScreen) els.endScreen.classList.remove('hidden');
      if (els.endTitle) {
        els.endTitle.textContent = won ? 'MISSION COMPLETE' : 'FOREST LOST';
        els.endTitle.className = won ? 'end-title win' : 'end-title lose';
      }
      if (els.endSubtitle) {
        els.endSubtitle.textContent = won
          ? 'Semua api padam. Hutan selamat — terima kasih, Elang Api!'
          : 'Hutan habis terbakar. Coba lagi dengan strategi baru.';
      }
      if (els.endStats) {
        els.endStats.innerHTML =
          '<div><span>Skor akhir</span><b>' + stats.score + '</b></div>' +
          '<div><span>Api dipadamkan</span><b>' + stats.fires + '</b></div>' +
          '<div><span>Hutan terselamatkan</span><b>' + stats.forest + '%</b></div>' +
          '<div><span>Waktu misi</span><b>' + stats.time + '</b></div>';
      }
    }

    // ----- Minimap 2D -----
    function drawMinimap(planePos, heading, fires) {
      if (!mmCtx) return;
      var S = 160, scale = S / CFG.WORLD_SIZE;
      var toX = function (x) { return (x + CFG.WORLD_HALF) * scale; };
      var toY = function (z) { return (z + CFG.WORLD_HALF) * scale; };
      mmCtx.clearRect(0, 0, S, S);
      // Hutan hijau.
      mmCtx.fillStyle = '#3f7a34';
      mmCtx.fillRect(0, 0, S, S);
      // Danau biru.
      mmCtx.fillStyle = '#2e7fc2';
      mmCtx.beginPath();
      mmCtx.arc(toX(CFG.LAKE.x), toY(CFG.LAKE.z), CFG.LAKE.r * scale, 0, Math.PI * 2);
      mmCtx.fill();
      // Runway abu-abu.
      mmCtx.fillStyle = '#8a8a8e';
      mmCtx.fillRect(toX(CFG.RUNWAY.x - CFG.RUNWAY.len / 2), toY(CFG.RUNWAY.z - CFG.RUNWAY.width / 2),
        CFG.RUNWAY.len * scale, CFG.RUNWAY.width * scale);
      // Titik api oranye (berdenyut).
      var pulse = 3 + Math.sin(Date.now() / 180) * 1.2;
      mmCtx.fillStyle = '#ff6a00';
      for (var i = 0; i < fires.length; i++) {
        mmCtx.beginPath();
        mmCtx.arc(toX(fires[i].x), toY(fires[i].z), pulse, 0, Math.PI * 2);
        mmCtx.fill();
      }
      // Pesawat: segitiga putih searah heading.
      var px = toX(planePos.x), py = toY(planePos.z);
      var ang = Math.atan2(-Math.sin(heading), -Math.cos(heading));
      mmCtx.save();
      mmCtx.translate(px, py);
      mmCtx.rotate(ang + Math.PI / 2);
      mmCtx.fillStyle = '#ffffff';
      mmCtx.strokeStyle = '#222222';
      mmCtx.lineWidth = 1;
      mmCtx.beginPath();
      mmCtx.moveTo(0, -7);
      mmCtx.lineTo(5, 6);
      mmCtx.lineTo(-5, 6);
      mmCtx.closePath();
      mmCtx.fill();
      mmCtx.stroke();
      mmCtx.restore();
    }

    function fmtTime(sec) {
      var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
      return m + ':' + (s < 10 ? '0' : '') + s;
    }

    // ----- Update HUD (teks ~10 Hz, minimap ~5 Hz) -----
    // Dua laju berbeda: teks instrumen 10 Hz, minimap 5 Hz — hemat DOM.
    function update(dt, plane, fires) {
      updateAcc += dt;
      var fast = updateAcc > 0.1;
      if (fast) updateAcc = 0;
      if (!fast && !G._mmTick) return;
      // Minimap tiap ~0.2 detik.
      G._mmTick = (G._mmTick || 0) + dt;
      if (G._mmTick > 0.2) {
        G._mmTick = 0;
        drawMinimap(plane.position, plane.heading, fires);
      }
      if (!fast) return;

      if (els.alt) els.alt.textContent = Math.round(G.altitude) + ' m';
      if (els.speed) els.speed.textContent = Math.round(G.speed * 3.6) + ' km/h';
      if (els.heading) els.heading.textContent = Math.round(G.headingDeg) + '°';
      if (els.compassNeedle) {
        els.compassNeedle.style.transform = 'rotate(' + G.headingDeg + 'deg)';
      }
      if (els.firesLeft) els.firesLeft.textContent = fires.length;
      if (els.forestBar) {
        els.forestBar.style.width = G.forestHealth + '%';
        els.forestBar.className = 'bar-fill ' + (G.forestHealth < 30 ? 'danger' : G.forestHealth < 60 ? 'warn' : 'ok');
      }
      if (els.forestPct) els.forestPct.textContent = Math.round(G.forestHealth) + '%';
      if (els.tankFill) {
        els.tankFill.style.width = G.tank + '%';
        els.tankFill.className = 'bar-fill tank ' + (G.tank < CFG.DROP_COST ? 'danger' : 'ok');
      }
      if (els.tankPct) els.tankPct.textContent = Math.round(G.tank) + '%';
      if (els.score) els.score.textContent = G.score.toLocaleString('en-US');
      if (els.wind) els.wind.textContent = 'Angin ' + G.windLabel;
      if (els.terrainWarn) {
        els.terrainWarn.classList.toggle('show', !!plane.terrainWarning && G.mode === 'playing');
      }
      if (els.pauseMsg) {
        els.pauseMsg.classList.toggle('show', !!G.paused && G.mode === 'playing');
      }
      // Pesan misi kadaluarsa.
      if (els.msg && G.elapsed > G.messageUntil && G.message) {
        G.message = '';
        els.msg.classList.remove('show');
      }
      // Strip dashboard kokpit.
      var cockpit = G.cameraMode === 1 && G.mode === 'playing';
      if (els.cockpitStrip) els.cockpitStrip.classList.toggle('show', cockpit);
      if (cockpit) {
        if (els.cockpitAlt) els.cockpitAlt.textContent = Math.round(G.altitude) + ' m';
        if (els.cockpitSpeed) els.cockpitSpeed.textContent = Math.round(G.speed * 3.6);
        if (els.cockpitTank) els.cockpitTank.textContent = Math.round(G.tank) + '%';
        if (els.cockpitFires) els.cockpitFires.textContent = fires.length;
      }
    }

    // ----- Tombol -----
    var btnStart = $('btn-start');
    if (btnStart) btnStart.addEventListener('click', function () {
      if (hooks && hooks.onStart) hooks.onStart();
    });
    var btnRestart = $('btn-restart');
    if (btnRestart) btnRestart.addEventListener('click', function () {
      if (hooks && hooks.onRestart) hooks.onRestart();
    });
    var btnMute = $('btn-mute');
    if (btnMute) btnMute.addEventListener('click', function () {
      if (hooks && hooks.onMute) hooks.onMute();
      btnMute.textContent = G.muted ? '🔇 Suara: Mati' : '🔊 Suara: Hidup';
    });

    return {
      update: update,
      flashMessage: flashMessage,
      showBriefing: showBriefing,
      showEnd: showEnd,
      hideOverlays: hideOverlays,
      fmtTime: fmtTime,
    };
  }

  window.SG_HUD = { build: build };
})();
