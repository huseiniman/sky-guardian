/* SKY GUARDIAN — water.js
 * Tangki air, scoop (isi ulang di atas danau), drop (burst air yang
 * memadamkan api), partikel air jatuh, semprotan scoop, dan uap/steam
 * saat api padam.
 * Mengekspos SG_Water = { build(scene, world, aircraft), update(dt),
 *   drop(), steamBurst(x, y, z), scoopActive, setScoopFx(b) }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;
  var UTIL = window.SG_UTIL;

  function makeDropSprite() {
    var c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(220,245,255,1)');
    grad.addColorStop(0.5, 'rgba(90,180,255,0.8)');
    grad.addColorStop(1, 'rgba(40,120,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }

  function build(scene, world, aircraft) {
    var group = new THREE.Group();
    group.name = 'water';
    scene.add(group);
    var tex = makeDropSprite();

    var scoopActive = false;
    var scoopFxOn = false; // dipaksa menyala oleh mode ?shot=scoop
    var rng = UTIL.mulberry32(31337);

    // ----- Burst air yang jatuh -----
    // Satu Points pool yang dipakai ulang untuk semua drop.
    var MAXP = CFG.WATER_PARTICLES_PER_DROP;
    var pos = new Float32Array(MAXP * 3);
    var vel = new Float32Array(MAXP * 3);
    var life = new Float32Array(MAXP); // 0 = tidak aktif
    for (var i = 0; i < MAXP; i++) { life[i] = 0; pos[i * 3 + 1] = -999; }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var mat = new THREE.PointsMaterial({
      size: 4.4, map: tex, transparent: true, opacity: 0.95,
      depthWrite: false, color: 0x7cc4ff, sizeAttenuation: true,
    });
    var drops = new THREE.Points(geo, mat);
    drops.frustumCulled = false;
    group.add(drops);

    // ----- Semprotan scoop (di belakang bawah pesawat) -----
    var NS = 90;
    var sPos = new Float32Array(NS * 3);
    var sLife = new Float32Array(NS);
    for (var j = 0; j < NS; j++) { sLife[j] = rng(); sPos[j * 3 + 1] = -999; }
    var sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    var sMat = new THREE.PointsMaterial({
      size: 3.1, map: tex, transparent: true, opacity: 0.85,
      depthWrite: false, color: 0xbfe6ff, sizeAttenuation: true,
    });
    var spray = new THREE.Points(sGeo, sMat);
    spray.frustumCulled = false;
    group.add(spray);

    // ----- Uap/steam putih saat api padam -----
    var NST = 60;
    var stPos = new Float32Array(NST * 3);
    var stLife = new Float32Array(NST);
    for (var k = 0; k < NST; k++) { stLife[k] = 0; stPos[k * 3 + 1] = -999; }
    var stGeo = new THREE.BufferGeometry();
    stGeo.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
    var stMat = new THREE.PointsMaterial({
      size: 7, map: tex, transparent: true, opacity: 0.5,
      depthWrite: false, color: 0xffffff, sizeAttenuation: true,
    });
    var steam = new THREE.Points(stGeo, stMat);
    steam.frustumCulled = false;
    group.add(steam);
    var steamOrigin = { x: 0, y: 0, z: 0 };
    var steamBursting = false;

    function drop() {
      if (G.mode !== 'playing' || G.paused) return;
      if (G.tank < CFG.DROP_COST) {
        if (window.SG_HUDApi) window.SG_HUDApi.flashMessage('Tangki kosong — isi di danau!', 2.2);
        return;
      }
      G.tank -= CFG.DROP_COST;
      var p = aircraft.position;
      // Air mewarisi kecepatan horizontal pesawat (momentum) — jatuh di depan
      // titik lepas, sesuai arah terbang. Pemain membidik sedikit sebelum api.
      var fx = -Math.sin(aircraft.heading), fz = -Math.cos(aircraft.heading);
      var fwd = aircraft.speed * 0.9;
      for (var i = 0; i < MAXP; i++) {
        life[i] = 0.001;
        pos[i * 3] = p.x + (rng() - 0.5) * 6;
        pos[i * 3 + 1] = p.y - 1.5;
        pos[i * 3 + 2] = p.z + (rng() - 0.5) * 6;
        vel[i * 3] = fx * fwd + (rng() - 0.5) * 4;
        vel[i * 3 + 1] = -CFG.DROP_FALL_SPEED * (0.75 + rng() * 0.5);
        vel[i * 3 + 2] = fz * fwd + (rng() - 0.5) * 4;
      }
      if (window.SG_Audio) window.SG_Audio.drop();
    }

    function steamBurst(x, y, z) {
      steamOrigin.x = x; steamOrigin.y = y; steamOrigin.z = z;
      steamBursting = true;
      for (var i = 0; i < NST; i++) {
        stLife[i] = rng() * 0.3;
        stPos[i * 3] = x + (rng() - 0.5) * 10;
        stPos[i * 3 + 1] = y + rng() * 4;
        stPos[i * 3 + 2] = z + (rng() - 0.5) * 10;
      }
    }

    function update(dt) {
      // ----- Drop jatuh & memadamkan saat menyentuh tanah -----
      var anyActive = false;
      var impactX = 0, impactZ = 0, impacted = false;
      for (var i = 0; i < MAXP; i++) {
        if (life[i] <= 0) continue;
        anyActive = true;
        life[i] += dt;
        vel[i * 3 + 1] -= 22 * dt; // gravitasi
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        var ground = world.terrainHeight(pos[i * 3], pos[i * 3 + 2]);
        if (pos[i * 3 + 1] <= ground + 0.5) {
          if (!impacted) { impactX = pos[i * 3]; impactZ = pos[i * 3 + 2]; impacted = true; }
          life[i] = 0;
          pos[i * 3 + 1] = -999;
        }
      }
      if (impacted && window.SG_FireApi) {
        var killed = window.SG_FireApi.extinguishAt(impactX, impactZ, CFG.FIRE_KILL_RADIUS);
        if (killed > 0 && window.SG_HUDApi) {
          window.SG_HUDApi.flashMessage('Api padam! +' + (killed * CFG.SCORE_PER_FIRE) + ' poin', 2.2);
        }
      }
      if (anyActive) geo.attributes.position.needsUpdate = true;

      // ----- Scoop: terbang rendah di atas danau -----
      var p = aircraft.position;
      var agl = p.y - world.terrainHeight(p.x, p.z);
      var overLake = world.isOverLake(p.x, p.z);
      scoopActive = (G.mode === 'playing' && !G.paused && overLake && agl < CFG.SCOOP_MAX_ALT);
      if (scoopActive && G.tank < CFG.TANK_CAPACITY) {
        var before = G.tank;
        G.tank = Math.min(CFG.TANK_CAPACITY, G.tank + CFG.SCOOP_RATE * dt);
        if (before < CFG.TANK_CAPACITY && G.tank >= CFG.TANK_CAPACITY && window.SG_HUDApi) {
          window.SG_HUDApi.flashMessage('Tangki penuh — cari api!', 2.2);
        }
        if (window.SG_Audio) window.SG_Audio.scoopTick();
      }
      var showSpray = scoopActive || scoopFxOn;
      if (showSpray) {
        for (var j = 0; j < NS; j++) {
          sLife[j] += dt * 1.6;
          if (sLife[j] > 1) sLife[j] = 0;
          var lj = sLife[j];
          sPos[j * 3] = p.x + (rng() - 0.5) * 5 - lj * 12;
          sPos[j * 3 + 1] = p.y - 1.5 - lj * 3 + Math.sin(j * 9.1) * 1.2;
          sPos[j * 3 + 2] = p.z + (rng() - 0.5) * 5;
        }
        sGeo.attributes.position.needsUpdate = true;
      } else {
        for (var j2 = 0; j2 < NS; j2++) sPos[j2 * 3 + 1] = -999;
        sGeo.attributes.position.needsUpdate = true;
      }

      // ----- Steam naik & menghilang -----
      if (steamBursting) {
        var done = true;
        for (var s = 0; s < NST; s++) {
          if (stLife[s] <= 0) continue;
          stLife[s] += dt * 0.5;
          if (stLife[s] > 1) { stLife[s] = 0; stPos[s * 3 + 1] = -999; continue; }
          done = false;
          var ls = stLife[s];
          stPos[s * 3] = steamOrigin.x + Math.sin(s * 4.7) * 3 * ls + CFG.WIND.x * ls * 6;
          stPos[s * 3 + 1] = steamOrigin.y + ls * 26;
          stPos[s * 3 + 2] = steamOrigin.z + Math.cos(s * 3.3) * 3 * ls;
        }
        stGeo.attributes.position.needsUpdate = true;
        if (done) steamBursting = false;
      }
    }

    return {
      group: group,
      update: update,
      drop: drop,
      steamBurst: steamBurst,
      get scoopActive() { return scoopActive; },
      setScoopFx: function (b) { scoopFxOn = b; },
    };
  }

  window.SG_Water = { build: build };
})();
