/* SKY GUARDIAN — shots.js
 * Mode screenshot deterministik via query URL ?shot=takeoff|scoop|drop|victory.
 * Melewati briefing, menata scene, dan (untuk drop) mengulang burst air
 * agar momennya selalu tertangkap kamera QA.
 * Mengekspos SG_Shots = { parse(), apply(shot, ctx), tick(dt) }.
 * ctx = { plane, fire, water, world, hud, game }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;

  var activeShot = null;
  var ctxRef = null;
  var dropTimer = 0;
  var dropTarget = null; // {x, z} api sasaran mode drop
  var dropDone = false;

  function parse() {
    try {
      var q = new URLSearchParams(window.location.search);
      var s = q.get('shot');
      if (s === 'takeoff' || s === 'scoop' || s === 'drop' || s === 'victory') return s;
    } catch (e) { /* abaikan */ }
    return null;
  }

  function placePlane(plane, world, x, z, heading, altAGL) {
    var alt = world.terrainHeight(x, z) + altAGL;
    plane.reset(x, z, heading, alt);
    plane.position.y = alt;
  }

  function apply(shot, ctx) {
    activeShot = shot;
    ctxRef = ctx;
    G.shotMode = shot;
    var plane = ctx.plane, world = ctx.world, fire = ctx.fire, water = ctx.water;

    // Semua mode shot: langsung bermain, tanpa overlay briefing.
    G.mode = 'playing';
    G.paused = false;
    ctx.hud.hideOverlays();
    G.cameraMode = 0; // chase

    if (shot === 'takeoff') {
      // Ujung barat runway, menghadap timur sepanjang runway, throttle naik.
      // Ketinggian 10 m agar peringatan TERRAIN! tidak menyala saat lepas landas.
      var rw = CFG.RUNWAY;
      placePlane(plane, world, rw.x - rw.len / 2 + 25, rw.z, -Math.PI / 2, 10);
      plane.group.rotation.y = -Math.PI / 2;
      plane.setThrottle(0.9);
      G.message = 'Elang Api lepas landas — hutan berasap di depan!';
      G.messageUntil = 99999;
      ctx.hud.flashMessage(G.message, 99999);
    } else if (shot === 'scoop') {
      // Rendah di atas danau, tangki sedang terisi, semprotan aktif.
      // 12 m di atas terrain danau (masih < 15 m batas scoop).
      var lake = CFG.LAKE;
      placePlane(plane, world, lake.x - 40, lake.z, -Math.PI / 2, 12);
      plane.setThrottle(0.6);
      G.tank = 45;
      water.setScoopFx(true);
      ctx.hud.flashMessage('Mengisi tangki di danau…', 99999);
    } else if (shot === 'drop') {
      // Di atas kobaran api terbesar, burst air sedang jatuh ke api.
      // Pilih api di terrain TERTINGGI agar kobaran tidak tenggelam di
      // lembah (api pertama ada di cekungan -8,6 m dan tak terlihat dari
      // kamera chase). Pesawat start 60 m di selatan api dan terbang
      // mendekatinya; drop dilepas otomatis saat 45 m dari api (lihat
      // tick) — air mewarisi momentum pesawat dan mendarat ~17 m dari
      // api, masih dalam radius padam 26 m. Api tetap ~25 m di depan
      // pesawat saat difoto, jadi masuk frame bersama kolom air.
      var best = null, bestH = -Infinity;
      for (var fi = 0; fi < fire.fires.length; fi++) {
        var fh = world.terrainHeight(fire.fires[fi].x, fire.fires[fi].z);
        if (fh > bestH) { bestH = fh; best = fire.fires[fi]; }
      }
      var f = best || { x: -80, z: 240 };
      dropTarget = { x: f.x, z: f.z };
      dropDone = false;
      placePlane(plane, world, f.x + 12, f.z + 60, 0, 35);
      plane.setThrottle(0.6);
      G.tank = 100;
      // Kamera chase dimiringkan sedikit ke bawah agar api di tanah masuk frame.
      if (plane.setChasePitch) plane.setChasePitch(0.2);
      ctx.hud.flashMessage('Mendekati kobaran api — siap jatuhkan air!', 99999);
    } else if (shot === 'victory') {
      // Semua api padam, banner MISSION COMPLETE, hutan hijau.
      fire.clearAll();
      fire.setSpreadEnabled(false);
      G.forestHealth = 87;
      G.firesExtinguished = 6;
      G.score = 6 * CFG.SCORE_PER_FIRE + 87 * CFG.SCORE_PER_FOREST_PCT + 450;
      G.elapsed = 165;
      placePlane(plane, world, 0, 0, Math.PI * 0.25, 80);
      plane.setThrottle(0.6);
      G.mode = 'won';
      ctx.hud.showEnd(true, {
        score: G.score,
        fires: G.firesExtinguished,
        forest: Math.round(G.forestHealth),
        time: ctx.hud.fmtTime(G.elapsed),
      });
      if (window.SG_Audio) window.SG_Audio.win();
    }
  }

  // Dipanggil tiap frame dari loop utama (hanya aktif di mode shot).
  function tick(dt) {
    if (!activeShot || !ctxRef) return;
    if (activeShot === 'drop') {
      // Lepas satu burst saat pesawat 30 m dari api sasaran (sekali saja);
      // air mendarat ~17 m dari api (dalam radius padam 26 m).
      if (!dropDone && dropTarget) {
        var pp = ctxRef.plane.position;
        var dd = Math.hypot(dropTarget.x - pp.x, dropTarget.z - pp.z);
        if (dd < 30) {
          dropDone = true;
          dropTimer = 0;
          ctxRef.water.drop();
        }
      } else if (dropDone) {
        dropTimer += dt;
        if (dropTimer > 2) {
          dropTimer = 0;
          G.tank = 100;
          ctxRef.water.drop();
        }
      }
    }
    if (activeShot === 'scoop') {
      // Jaga tangki tetap di tengah agar efek pengisian terus terlihat.
      if (G.tank > 90) G.tank = 45;
    }
  }

  window.SG_Shots = { parse: parse, apply: apply, tick: tick };
})();
