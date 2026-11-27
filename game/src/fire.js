/* SKY GUARDIAN — fire.js
 * Sistem kebakaran: spawn api, animasi nyala + asap, penyebaran dinamis,
 * pemadaman oleh air, dan tanah hangus. Kesehatan hutan berkurang
 * sebanding total intensitas api yang masih menyala.
 * Mengekspos SG_Fire = { build(scene), update(dt, t), firesLeft(),
 *   totalIntensity(), extinguishAt(x, z, radius), clearAll(),
 *   spawnFire(x, z, intensity), setSpreadEnabled(b) }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var G = window.SG_G;
  var UTIL = window.SG_UTIL;

  var MAX_LIGHTS = 4; // batasi PointLight aktif demi performa

  function makeSprite(inner, outer) {
    var c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, inner);
    grad.addColorStop(0.55, outer);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    var tex = new THREE.CanvasTexture(c);
    return tex;
  }

  function build(scene) {
    var group = new THREE.Group();
    group.name = 'fires';
    scene.add(group);

    var flameTex = makeSprite('rgba(255,240,160,1)', 'rgba(255,110,20,0.85)');
    var smokeTex = makeSprite('rgba(120,120,120,0.7)', 'rgba(70,70,70,0.45)');

    var fires = [];
    var spreadTimer = 0;
    var spreadEnabled = true;
    var rng = UTIL.mulberry32(987654);
    var world = window.SG_World;

    function spawnFire(x, z, intensity) {
      if (fires.length >= CFG.FIRE_MAX) return null;
      if (world && world.isOverLake && world.isOverLake(x, z)) return null;
      var y = world ? world.terrainHeight(x, z) : 0;
      var f = {
        x: x, z: z, y: y,
        intensity: intensity,
        phase: rng() * Math.PI * 2,
        baseScale: 0.7 + intensity * 0.9,
      };

      // Kerucut api emissive.
      var coneMat = new THREE.MeshBasicMaterial({ color: 0xff6a00 });
      var cone = new THREE.Mesh(new THREE.ConeGeometry(4.2, 11, 8), coneMat);
      cone.position.set(x, y + 5, z);
      cone.scale.setScalar(f.baseScale);
      group.add(cone);
      f.cone = cone;
      // Inti api kuning terang.
      var core = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 7, 8),
        new THREE.MeshBasicMaterial({ color: 0xffd94a })
      );
      core.position.set(x, y + 3.2, z);
      core.scale.setScalar(f.baseScale);
      group.add(core);
      f.core = core;

      // Partikel nyala (Points, sprite canvas).
      var nf = CFG.FLAME_PARTICLES_PER_FIRE;
      var fPos = new Float32Array(nf * 3);
      var fLife = new Float32Array(nf);
      for (var i = 0; i < nf; i++) { fLife[i] = rng(); }
      var fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
      var fMat = new THREE.PointsMaterial({
        size: 5, map: flameTex, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, sizeAttenuation: true,
      });
      var flames = new THREE.Points(fGeo, fMat);
      flames.frustumCulled = false;
      group.add(flames);
      f.flames = flames; f.flamePos = fPos; f.flameLife = fLife;

      // Kolom asap abu-abu.
      var ns = CFG.SMOKE_PARTICLES_PER_FIRE;
      var sPos = new Float32Array(ns * 3);
      var sLife = new Float32Array(ns);
      for (var j = 0; j < ns; j++) { sLife[j] = rng(); }
      var sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
      var sMat = new THREE.PointsMaterial({
        size: 13, map: smokeTex, transparent: true, opacity: 0.42,
        depthWrite: false, sizeAttenuation: true,
      });
      var smoke = new THREE.Points(sGeo, sMat);
      smoke.frustumCulled = false;
      group.add(smoke);
      f.smoke = smoke; f.smokePos = sPos; f.smokeLife = sLife;

      // Tanah hangus menghitam.
      var scorch = new THREE.Mesh(
        new THREE.CircleGeometry(9 + intensity * 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x1a1210, transparent: true, opacity: 0.6 })
      );
      scorch.rotation.x = -Math.PI / 2;
      scorch.position.set(x, y + 0.3, z);
      group.add(scorch);
      f.scorch = scorch;

      // Cahaya oranye (jumlah aktif dibatasi di update — hanya 4 teratas).
      var light = new THREE.PointLight(0xff7a1a, 1.6, 90, 1.6);
      light.position.set(x, y + 8, z);
      group.add(light);
      f.light = light;

      // Glow oranye di tanah sekitar api (additive, berdenyut) — membuat
      // kobaran terbaca dari jauh dan memberi kesan panas ke sekitarnya.
      var glowMat = new THREE.MeshBasicMaterial({
        map: flameTex, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      var glow = new THREE.Mesh(new THREE.CircleGeometry(13, 24), glowMat);
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(x, y + 0.55, z);
      group.add(glow);
      f.glow = glow; f.glowMat = glowMat;

      fires.push(f);
      return f;
    }

    function removeFire(f) {
      group.remove(f.cone); group.remove(f.core);
      group.remove(f.flames); group.remove(f.smoke);
      group.remove(f.scorch); group.remove(f.light); group.remove(f.glow);
      if (f.glowMat) f.glowMat.dispose();
      f.flames.geometry.dispose(); f.smoke.geometry.dispose();
      var idx = fires.indexOf(f);
      if (idx >= 0) fires.splice(idx, 1);
    }

    function spawnInitial() {
      // 6 titik awal tersebar di hutan, jauh dari danau & runway.
      var spots = [
        [-260, -180], [120, -320], [330, 60], [-80, 240],
        [520, -140], [60, 480],
      ];
      for (var i = 0; i < spots.length; i++) {
        spawnFire(spots[i][0], spots[i][1], 1.0);
      }
    }

    function extinguishAt(x, z, radius) {
      var killed = 0;
      // Salin array karena removeFire mengubahnya.
      var copy = fires.slice();
      for (var i = 0; i < copy.length; i++) {
        var f = copy[i];
        var d = Math.hypot(f.x - x, f.z - z);
        if (d <= radius) {
          f.intensity -= 1.25; // satu burst penuh memadamkan api normal
          if (f.intensity <= 0) {
            if (window.SG_WaterApi) window.SG_WaterApi.steamBurst(f.x, f.y, f.z);
            removeFire(f);
            killed++;
            G.firesExtinguished++;
            G.score += CFG.SCORE_PER_FIRE;
            if (window.SG_Audio) window.SG_Audio.ding();
          }
        }
      }
      return killed;
    }

    function totalIntensity() {
      var t = 0;
      for (var i = 0; i < fires.length; i++) t += fires[i].intensity;
      return t;
    }

    function update(dt, t) {
      // Animasi tiap api.
      for (var i = 0; i < fires.length; i++) {
        var f = fires[i];
        var flick = 1 + Math.sin(t * 9 + f.phase) * 0.14 + Math.sin(t * 23 + f.phase * 2) * 0.07;
        f.cone.scale.set(f.baseScale * flick, f.baseScale * (1 + Math.sin(t * 7 + f.phase) * 0.16), f.baseScale * flick);
        f.core.scale.setScalar(f.baseScale * (2 - flick) * 0.9 + 0.2);
        f.light.intensity = 1.3 + Math.sin(t * 11 + f.phase) * 0.45;
        // Hanya 4 api pertama (terbesar) yang lampunya menyala.
        f.light.visible = i < MAX_LIGHTS;
        // Glow tanah berdenyut mengikuti nyala api.
        var glowPulse = 1 + Math.sin(t * 7 + f.phase) * 0.12;
        f.glow.scale.setScalar(f.baseScale * glowPulse);
        f.glowMat.opacity = 0.38 + Math.sin(t * 9 + f.phase) * 0.14;

        // Partikel nyala naik & berkedip.
        for (var p = 0; p < f.flameLife.length; p++) {
          f.flameLife[p] += dt * (0.9 + f.intensity * 0.5);
          if (f.flameLife[p] > 1) f.flameLife[p] = 0;
          var lf = f.flameLife[p];
          var spread = (1 - lf) * 3.2;
          f.flamePos[p * 3] = f.x + Math.sin(p * 12.9898 + t * 6) * spread;
          f.flamePos[p * 3 + 1] = f.y + lf * 11 * f.baseScale;
          f.flamePos[p * 3 + 2] = f.z + Math.cos(p * 7.233 + t * 5) * spread;
        }
        f.flames.geometry.attributes.position.needsUpdate = true;

        // Asap naik, membesar, hanyut mengikuti angin.
        for (var s = 0; s < f.smokeLife.length; s++) {
          f.smokeLife[s] += dt * 0.22;
          if (f.smokeLife[s] > 1) f.smokeLife[s] = 0;
          var ls = f.smokeLife[s];
          f.smokePos[s * 3] = f.x + Math.sin(s * 5.3) * 3 + CFG.WIND.x * CFG.WIND.speed * ls * 3.2 + ls * ls * 8;
          f.smokePos[s * 3 + 1] = f.y + 8 + ls * 42;
          f.smokePos[s * 3 + 2] = f.z + Math.cos(s * 3.7) * 3 + CFG.WIND.z * CFG.WIND.speed * ls * 3.2;
        }
        f.smoke.geometry.attributes.position.needsUpdate = true;
      }

      // Kesehatan hutan turun sebanding total intensitas.
      if (G.mode === 'playing' && fires.length > 0) {
        G.forestHealth = Math.max(0, G.forestHealth - totalIntensity() * CFG.FIRE_DRAIN_RATE * dt);
      }

      // Penyebaran: tiap interval, tiap api berkesempatan memercik api baru.
      if (spreadEnabled && G.mode === 'playing') {
        spreadTimer += dt;
        if (spreadTimer >= CFG.FIRE_SPREAD_INTERVAL) {
          spreadTimer = 0;
          var copy = fires.slice();
          for (var k = 0; k < copy.length; k++) {
            if (fires.length >= CFG.FIRE_MAX) break;
            if (rng() < 0.4) {
              var a = rng() * Math.PI * 2;
              var d = 30 + rng() * CFG.FIRE_SPREAD_RADIUS;
              var nx = copy[k].x + Math.cos(a) * d;
              var nz = copy[k].z + Math.sin(a) * d;
              if (Math.abs(nx) > CFG.WORLD_HALF - 80 || Math.abs(nz) > CFG.WORLD_HALF - 80) continue;
              if (world && (world.isOverLake(nx, nz) || world.isOnRunway(nx, nz))) continue;
              spawnFire(nx, nz, 0.6);
            }
          }
        }
      }
    }

    function clearAll() {
      var copy = fires.slice();
      for (var i = 0; i < copy.length; i++) removeFire(copy[i]);
    }

    spawnInitial();

    return {
      group: group,
      fires: fires,
      update: update,
      spawnFire: spawnFire,
      extinguishAt: extinguishAt,
      totalIntensity: totalIntensity,
      clearAll: clearAll,
      // Reset untuk restart misi: hapus semua api, spawn 6 titik awal lagi.
      reset: function () { clearAll(); spawnInitial(); },
      firesLeft: function () { return fires.length; },
      setSpreadEnabled: function (b) { spreadEnabled = b; },
    };
  }

  window.SG_Fire = { build: build };
})();
