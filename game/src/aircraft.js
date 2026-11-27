/* SKY GUARDIAN — aircraft.js
 * Model pesawat water bomber "Elang Api" (primitif three.js), fisika
 * terbang sederhana, kontrol keyboard + mouse, dan tiga mode kamera.
 * Mengekspos SG_Aircraft = { build(scene, world), update(dt),
 *   reset(x, z, heading, alt), position, heading, speed, keys }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;
  var UTIL = window.SG_UTIL;

  function build(scene, world) {
    var group = new THREE.Group();
    group.name = 'aircraft';
    group.rotation.order = 'YXZ';

    // ----- Badan pesawat oranye/merah -----
    var paint = new THREE.MeshPhongMaterial({ color: 0xe8541d, shininess: 60 });
    var paintDark = new THREE.MeshPhongMaterial({ color: 0xb03a12, shininess: 60 });
    var white = new THREE.MeshPhongMaterial({ color: 0xf2ede2, shininess: 40 });
    var glass = new THREE.MeshPhongMaterial({ color: 0x1c3a55, shininess: 140, specular: 0xaaccff });
    var metal = new THREE.MeshPhongMaterial({ color: 0x8a8f94, shininess: 90 });

    // Fuselage: silinder sepanjang sumbu Z (hidung ke -Z).
    var fus = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.1, 9, 12), paint);
    fus.rotation.x = Math.PI / 2;
    group.add(fus);
    // Hidung membulat.
    var nose = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), paint);
    nose.position.set(0, 0, -4.5);
    nose.scale.set(1, 1, 1.2);
    group.add(nose);
    // Kanopi kokpit.
    var canopy = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 8), glass);
    canopy.position.set(0, 1.15, -2.2);
    canopy.scale.set(1, 0.75, 1.7);
    group.add(canopy);
    // Ekor meruncing.
    var tail = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.4, 10), paintDark);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0, 0.25, 6);
    group.add(tail);

    // Sayap utama (sayap tinggi, khas water bomber).
    var wing = new THREE.Mesh(new THREE.BoxGeometry(17, 0.35, 2.6), white);
    wing.position.set(0, 1.05, -0.6);
    group.add(wing);
    var wingTipL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 2.6), paint);
    wingTipL.position.set(-8.5, 1.05, -0.6);
    group.add(wingTipL);
    var wingTipR = wingTipL.clone();
    wingTipR.position.x = 8.5;
    group.add(wingTipR);

    // Stabilizer horizontal + fin vertikal.
    var stab = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.28, 1.6), white);
    stab.position.set(0, 0.7, 6.4);
    group.add(stab);
    var fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 2.4), paint);
    fin.position.set(0, 1.9, 6.2);
    group.add(fin);

    // Tangki air terlihat di bawah badan (belly tank).
    var tank = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 4.6, 10), metal);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, -1.25, 0.4);
    group.add(tank);
    var tankStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.87, 0.87, 0.5, 10),
      new THREE.MeshPhongMaterial({ color: 0x2e7fc2, shininess: 80 }));
    tankStripe.rotation.x = Math.PI / 2;
    tankStripe.position.set(0, -1.25, 0.4);
    group.add(tankStripe);

    // Propeller di hidung: hub + 3 bilah.
    var prop = new THREE.Group();
    prop.position.set(0, 0, -5.6);
    var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.7, 8), metal);
    hub.rotation.x = Math.PI / 2;
    prop.add(hub);
    var bladeMat = new THREE.MeshPhongMaterial({ color: 0x222222, shininess: 30 });
    for (var b = 0; b < 3; b++) {
      var blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.6, 0.12), bladeMat);
      var holder = new THREE.Group();
      holder.rotation.z = (b / 3) * Math.PI * 2;
      blade.position.y = 1.9;
      holder.add(blade);
      prop.add(holder);
    }
    group.add(prop);

    // Lampu navigasi: merah kiri, hijau kanan.
    var navL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xff2222 }));
    navL.position.set(-8.6, 1.05, -0.6);
    group.add(navL);
    var navR = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0x22ff66 }));
    navR.position.set(8.6, 1.05, -0.6);
    group.add(navR);

    scene.add(group);
    // Semua bagian pesawat melempar bayangan ke terrain.
    group.traverse(function (o) { if (o.isMesh) o.castShadow = true; });

    // ----- State terbang -----
    var P = {
      group: group,
      prop: prop,
      position: group.position,
      heading: 0,          // rad; 0 = ke utara (-Z)
      pitch: 0,            // rad; positif = menanjak
      bank: 0,             // rad; positif = miring kiri
      throttle: 0.55,
      speed: 0,
      terrainWarning: false,
      chaseYaw: 0,         // offset drag mouse (kamera chase)
      chasePitch: 0,
      keys: {},
    };

    function reset(x, z, heading, alt, throttle) {
      group.position.set(x, alt, z);
      P.heading = heading;
      P.pitch = 0;
      P.bank = 0;
      P.throttle = (throttle === undefined) ? 0.55 : throttle;
      P.chaseYaw = 0;
      P.chasePitch = 0;
      G.throttle = P.throttle;
    }

    // Setter throttle untuk mode screenshot (?shot=).
    function setThrottle(v) {
      P.throttle = UTIL.clamp(v, 0, 1);
      G.throttle = P.throttle;
    }

    // ----- Input keyboard -----
    var keyHandler = function (e) {
      if (e.repeat && (e.code === 'Space' || e.code === 'KeyC')) return;
      P.keys[e.code] = true;
      if (e.code === 'Space') {
        e.preventDefault();
        if (G.mode === 'playing' && window.SG_WaterApi) window.SG_WaterApi.drop();
      }
      if (e.code === 'KeyC' && G.mode === 'playing') {
        G.cameraMode = (G.cameraMode + 1) % 3;
      }
      if (e.code === 'KeyM') {
        G.muted = !G.muted;
        if (window.SG_Audio) window.SG_Audio.setMuted(G.muted);
      }
      if (e.code === 'KeyR' && window.SG_Game) window.SG_Game.restart();
      if (e.code === 'KeyP' && G.mode === 'playing') {
        G.paused = !G.paused;
      }
      if (e.code === 'Enter' && G.mode === 'briefing' && window.SG_Game) {
        window.SG_Game.startMission();
      }
      if (e.code === 'Enter' && (G.mode === 'won' || G.mode === 'lost') && window.SG_Game) {
        window.SG_Game.restart();
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) {
        e.preventDefault();
      }
    };
    var keyUpHandler = function (e) { P.keys[e.code] = false; };
    window.addEventListener('keydown', keyHandler);
    window.addEventListener('keyup', keyUpHandler);

    // ----- Mouse drag: geser sudut kamera chase -----
    // Drag horizontal menggeser yaw, drag vertikal menggeser ketinggian kamera.
    var dragging = false, lastX = 0, lastY = 0;
    var canvas = null;
    function bindCanvas(c) {
      canvas = c;
      c.addEventListener('mousedown', function (e) { dragging = true; lastX = e.clientX; lastY = e.clientY; });
      window.addEventListener('mouseup', function () { dragging = false; });
      window.addEventListener('mousemove', function (e) {
        if (!dragging) return;
        P.chaseYaw = UTIL.clamp(P.chaseYaw - (e.clientX - lastX) * 0.005, -1.2, 1.2);
        P.chasePitch = UTIL.clamp(P.chasePitch + (e.clientY - lastY) * 0.004, -0.25, 0.45);
        lastX = e.clientX; lastY = e.clientY;
      });
    }

    // ----- Update fisika per frame -----
    // Berjalan saat bermain; di mode menang pesawat tetap terbang (flyover).
    function update(dt) {
      if ((G.mode !== 'playing' && G.mode !== 'won') || G.paused) return;

      // Throttle: W / Shift naik, S / Ctrl turun.
      if (P.keys['KeyW'] || P.keys['ShiftLeft'] || P.keys['ShiftRight']) {
        P.throttle = UTIL.clamp(P.throttle + dt * 0.45, 0, 1);
      }
      if (P.keys['KeyS'] || P.keys['ControlLeft'] || P.keys['ControlRight']) {
        P.throttle = UTIL.clamp(P.throttle - dt * 0.45, 0, 1);
      }
      G.throttle = P.throttle;

      // Pitch & bank target dari tombol panah (kembali netral saat dilepas).
      var pitchTarget = 0, bankTarget = 0;
      if (P.keys['ArrowUp']) pitchTarget = 0.42;
      if (P.keys['ArrowDown']) pitchTarget = -0.38;
      if (P.keys['ArrowLeft']) bankTarget = CFG.PLANE_BANK_MAX;
      if (P.keys['ArrowRight']) bankTarget = -CFG.PLANE_BANK_MAX;
      P.pitch = UTIL.lerp(P.pitch, pitchTarget, Math.min(1, dt * 3.2));
      P.bank = UTIL.lerp(P.bank, bankTarget, Math.min(1, dt * 3.2));

      // Kecepatan dari throttle; belok mengikuti bank.
      var targetSpeed = UTIL.lerp(CFG.PLANE_MIN_SPEED, CFG.PLANE_MAX_SPEED, P.throttle);
      P.speed = UTIL.lerp(P.speed, targetSpeed, Math.min(1, dt * 1.2));
      P.heading += P.bank * CFG.PLANE_TURN_RATE * dt * (0.5 + P.speed / CFG.PLANE_MAX_SPEED);
      G.speed = P.speed;

      // Maju + dorongan angin kecil + naik/turun dari pitch.
      var fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
      group.position.x += (fx * P.speed + CFG.WIND.x * CFG.WIND.speed * 0.12) * dt;
      group.position.z += (fz * P.speed + CFG.WIND.z * CFG.WIND.speed * 0.12) * dt;
      group.position.y += Math.sin(P.pitch) * CFG.PLANE_CLIMB_RATE * 2.2 * dt * (0.4 + P.throttle);

      // Batas dunia: pantulkan halus di tepi (tidak ada jalan buntu).
      var lim = CFG.WORLD_HALF - 60;
      if (group.position.x > lim || group.position.x < -lim ||
          group.position.z > lim || group.position.z < -lim) {
        P.heading += Math.PI * dt * 0.9; // belok balik perlahan
        group.position.x = UTIL.clamp(group.position.x, -lim, lim);
        group.position.z = UTIL.clamp(group.position.z, -lim, lim);
      }
      group.position.y = UTIL.clamp(group.position.y, 4, CFG.PLANE_MAX_ALT);

      // Clamp terrain: tidak bisa menabrak tanah sampai mati.
      var ground = world.terrainHeight(group.position.x, group.position.z);
      var minY = ground + CFG.TERRAIN_CLEARANCE;
      if (group.position.y < minY + 6) {
        P.terrainWarning = group.position.y < minY + 2.5;
      } else {
        P.terrainWarning = false;
      }
      if (group.position.y < minY) {
        group.position.y = minY;
        if (P.pitch < 0) P.pitch = 0;
      }

      // Terapkan orientasi.
      group.rotation.y = P.heading;
      group.rotation.x = P.pitch;
      group.rotation.z = P.bank;

      // Propeller berputar sebanding throttle.
      prop.rotation.z += dt * (6 + P.throttle * 55);

      // Nilai turunan untuk HUD.
      G.altitude = group.position.y;
      var hd = (-P.heading * 180 / Math.PI) % 360;
      G.headingDeg = (hd + 360) % 360;
    }

    // ----- Kamera -----
    var camPos = new THREE.Vector3();
    var camLook = new THREE.Vector3();
    function updateCamera(camera, dt, t) {
      var pos = group.position;
      var fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
      if (G.cameraMode === 1) {
        // Kokpit: di hidung, melihat ke depan.
        camPos.set(pos.x + fx * 3.2, pos.y + 1.35, pos.z + fz * 3.2);
        camLook.set(pos.x + fx * 60, pos.y + Math.sin(P.pitch) * 30, pos.z + fz * 60);
        camera.position.lerp(camPos, Math.min(1, dt * 14));
        camera.lookAt(camLook);
      } else if (G.cameraMode === 2) {
        // Sinematik: orbit pelan mengelilingi pesawat.
        var a = t * 0.12;
        camPos.set(pos.x + Math.cos(a) * 42, pos.y + 14 + Math.sin(t * 0.3) * 3, pos.z + Math.sin(a) * 42);
        camera.position.lerp(camPos, Math.min(1, dt * 2.2));
        camera.lookAt(pos.x, pos.y + 1, pos.z);
      } else {
        // Chase: di belakang + sedikit di atas, bisa digeser dengan drag.
        // Jarak lebih jauh (30 m) agar pesawat tidak memenuhi frame saat belok.
        var yaw = P.heading + P.chaseYaw;
        var bx = Math.sin(yaw), bz = Math.cos(yaw);
        var dist = 30, height = 8 + P.chasePitch * 22;
        camPos.set(pos.x + bx * dist, pos.y + height, pos.z + bz * dist);
        camera.position.lerp(camPos, Math.min(1, dt * 5));
        camLook.set(pos.x + fx * 24, pos.y + 1, pos.z + fz * 24);
        camera.lookAt(camLook);
      }
    }

    return {
      group: group, position: group.position, prop: prop,
      update: update, reset: reset, setThrottle: setThrottle, updateCamera: updateCamera,
      bindCanvas: bindCanvas, keys: P.keys,
      // Untuk mode screenshot: miringkan kamera chase (naik = melihat lebih ke bawah).
      setChasePitch: function (v) { P.chasePitch = UTIL.clamp(v, -0.25, 0.45); },
      get heading() { return P.heading; },
      get speed() { return P.speed; },
      get throttle() { return P.throttle; },
      get terrainWarning() { return P.terrainWarning; },
    };
  }

  window.SG_Aircraft = { build: build };
})();
