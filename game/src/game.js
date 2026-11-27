/* SKY GUARDIAN — game.js
 * Loop utama & state machine: briefing -> playing -> won / lost.
 * Merangkai world, fire, aircraft, water, hud, audio, dan shots.
 * Mengekspos SG_Game = { startMission(), restart() } dan
 * window.__skyguardian untuk otomasi QA.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;
  var UTIL = window.SG_UTIL;

  var renderer, scene, camera;
  var world, fire, plane, water, hud;
  var clock = { last: 0 };
  var msgTimer = 0;
  var briefingAngle = 0;

  function init() {
    var canvas = document.getElementById('game-canvas');

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CFG.PIXEL_RATIO_MAX));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9eccec);
    camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 5000);
    camera.position.set(0, 60, 120);

    world = window.SG_World.build(scene);
    fire = window.SG_Fire.build(scene);
    plane = window.SG_Aircraft.build(scene, world);
    water = window.SG_Water.build(scene, world, plane);
    hud = window.SG_HUD.build({
      onStart: function () { startMission(); },
      onRestart: function () { restart(); },
      onMute: function () {
        G.muted = !G.muted;
        if (window.SG_Audio) window.SG_Audio.setMuted(G.muted);
      },
    });
    plane.bindCanvas(canvas);

    // Expose instance hidup untuk komunikasi antar-modul (factory SG_* hanya build).
    window.SG_FireApi = fire;
    window.SG_WaterApi = water;
    window.SG_HUDApi = hud;

    // Audio hanya dibuat saat gestur pertama (klik / tombol).
    var gesture = function () {
      if (window.SG_Audio) {
        window.SG_Audio.init();
        window.SG_Audio.resumeIfNeeded();
      }
    };
    window.addEventListener('pointerdown', gesture, { once: true });
    window.addEventListener('keydown', gesture, { once: true });

    // Pesawat parkir di ujung runway saat briefing.
    var rw = CFG.RUNWAY;
    plane.reset(rw.x - rw.len / 2 + 25, rw.z, -Math.PI / 2, world.terrainHeight(rw.x, rw.z) + 4);

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Mode screenshot ?shot= — langsung ke scene, tanpa briefing.
    var shot = window.SG_Shots.parse();
    if (shot) {
      window.SG_Shots.apply(shot, { plane: plane, fire: fire, water: water, world: world, hud: hud, game: api });
    } else {
      hud.showBriefing();
    }

    // Hook QA: nilai live via getter, bukan salinan sekali baca.
    window.__skyguardian = {
      get state() { return G.mode; },
      get firesLeft() { return fire.firesLeft(); },
      get tank() { return Math.round(G.tank); },
      get forestHealth() { return Math.round(G.forestHealth); },
      get score() { return G.score; },
      get altitude() { return Math.round(G.altitude); },
      get speedKmh() { return Math.round(G.speed * 3.6); },
      // QA/debug: posisi & heading mentah untuk playtest otomatis.
      get x() { return Math.round(plane.position.x); },
      get z() { return Math.round(plane.position.z); },
      get y() { return Math.round(plane.position.y); },
      get headingRad() { return plane.heading; },
    };

    requestAnimationFrame(loop);
  }

  function startMission() {
    if (window.SG_Audio) {
      window.SG_Audio.init();
      window.SG_Audio.resumeIfNeeded();
    }
    resetState();
    G.mode = 'playing';
    hud.hideOverlays();
    hud.flashMessage('Misi dimulai — isi tangki di danau, padamkan semua api!', 4);
  }

  function resetState() {
    G.score = 0;
    G.firesExtinguished = 0;
    G.forestHealth = 100;
    G.tank = 100;
    G.elapsed = 0;
    G.paused = false;
    G.message = '';
    G.messageUntil = 0;
    fire.reset();
    fire.setSpreadEnabled(true);
    var rw = CFG.RUNWAY;
    plane.reset(rw.x - rw.len / 2 + 25, rw.z, -Math.PI / 2, world.terrainHeight(rw.x, rw.z) + 4);
  }

  function restart() {
    if (G.shotMode) {
      window.SG_Shots.apply(G.shotMode, { plane: plane, fire: fire, water: water, world: world, hud: hud, game: api });
      return;
    }
    resetState();
    G.mode = 'playing';
    hud.hideOverlays();
    hud.flashMessage('Misi dimulai lagi — selamatkan hutan!', 3);
  }

  function finishMission(won) {
    G.mode = won ? 'won' : 'lost';
    if (won) {
      var timeBonus = Math.max(0, CFG.SCORE_TIME_BONUS_WINDOW - Math.floor(G.elapsed)) * CFG.SCORE_TIME_BONUS_PER_SEC;
      G.score += Math.round(G.forestHealth) * CFG.SCORE_PER_FOREST_PCT + timeBonus;
      if (window.SG_Audio) window.SG_Audio.win();
    } else {
      if (window.SG_Audio) window.SG_Audio.lose();
    }
    hud.showEnd(won, {
      score: G.score,
      fires: G.firesExtinguished,
      forest: Math.round(G.forestHealth),
      time: hud.fmtTime(G.elapsed),
    });
  }

  // Pesan misi kontekstual, diperbarui tiap 1 detik.
  function updateMissionMessage(dt) {
    msgTimer += dt;
    if (msgTimer < 1) return;
    msgTimer = 0;
    if (G.mode !== 'playing' || G.elapsed < G.messageUntil) return;
    var fires = fire.fires;
    if (fires.length === 0) return;
    // Api terdekat dari pesawat.
    var nearest = null, nd = Infinity;
    for (var i = 0; i < fires.length; i++) {
      var d = Math.hypot(fires[i].x - plane.position.x, fires[i].z - plane.position.z);
      if (d < nd) { nd = d; nearest = fires[i]; }
    }
    if (water.scoopActive) {
      hud.flashMessage('Mengisi tangki… terbang rendah di atas danau!', 1.2);
    } else if (G.tank < CFG.DROP_COST) {
      hud.flashMessage('Tangki hampir kosong — terbang ke danau biru di barat!', 1.2);
    } else if (nearest && nd < 220) {
      hud.flashMessage('Api di depan — jatuhkan air dengan Spasi!', 1.2);
    } else if (G.tank >= CFG.DROP_COST) {
      hud.flashMessage('Tangki siap — cari asap oranye di hutan!', 1.2);
    }
  }

  function loop(ts) {
    requestAnimationFrame(loop);
    var dt = clock.last ? Math.min(0.05, (ts - clock.last) / 1000) : 0.016;
    clock.last = ts;
    var t = ts / 1000;

    if (G.mode === 'playing' && !G.paused) {
      G.elapsed += dt;
    }

    world.update(dt);
    fire.update(dt, t);
    plane.update(dt);
    water.update(dt);
    // Bayangan mengikuti pesawat agar tetap tajam di sekitar pemain.
    if (world.sunLight) {
      var pp = plane.position;
      var so = world.shadowOffset;
      world.sunLight.position.set(pp.x + so.x, pp.y + so.y, pp.z + so.z);
      world.sunLight.target.position.set(pp.x, pp.y, pp.z);
      world.sunLight.target.updateMatrixWorld();
    }
    hud.update(dt, plane, fire.fires);
    updateMissionMessage(dt);
    if (window.SG_Shots) window.SG_Shots.tick(dt);

    // Suara mesin mengikuti throttle & kecepatan.
    if (window.SG_Audio && G.mode === 'playing' && !G.paused) {
      window.SG_Audio.setEngine(G.throttle, UTIL.clamp(G.speed / CFG.PLANE_MAX_SPEED, 0, 1));
    }

    // Kamera.
    if (G.mode === 'briefing') {
      // Orbit pelan mengelilingi pesawat di runway saat briefing.
      briefingAngle += dt * 0.12;
      var p = plane.position;
      camera.position.set(
        p.x + Math.cos(briefingAngle) * 34,
        p.y + 12 + Math.sin(briefingAngle * 0.7) * 3,
        p.z + Math.sin(briefingAngle) * 34
      );
      camera.lookAt(p.x, p.y + 1, p.z);
    } else {
      plane.updateCamera(camera, dt, t);
    }

    // Menang / kalah.
    if (G.mode === 'playing') {
      if (fire.firesLeft() === 0) {
        finishMission(true);
      } else if (G.forestHealth <= 0) {
        finishMission(false);
      }
    }

    renderer.render(scene, camera);
  }

  var api = { startMission: startMission, restart: restart };
  window.SG_Game = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
