/* SKY GUARDIAN — world.js
 * Membangun dunia: terrain berbukit, hutan (InstancedMesh), pegunungan,
 * danau, runway, langit, awan, dan pencahayaan.
 * Mengekspos SG_World = { group, terrainHeight(x, z), isOverLake(x, z),
 *   isOnRunway(x, z), lakeCenter, update(dt, t) }.
 */
(function () {
  'use strict';

  var CFG = window.SG_CONFIG;
  var UTIL = window.SG_UTIL;

  // ---------- Tekstur noise halus (canvas) untuk permukaan terrain & danau ----------
  // Bercak-bercak lembut yang diulang — memecah warna datar low-poly.
  function makeNoiseTexture() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    var rngN = UTIL.mulberry32(555);
    for (var i = 0; i < 900; i++) {
      var x = rngN() * 256, y = rngN() * 256, r = 2 + rngN() * 9;
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      var dark = rngN() < 0.5;
      g.addColorStop(0, dark ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }
  var noiseTex = makeNoiseTexture();

  // ---------- Noise nilai 2D deterministik ----------
  function hash2(ix, iz) {
    var h = (ix * 374761393 + iz * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function valueNoise(x, z) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    var a = hash2(ix, iz), b = hash2(ix + 1, iz);
    var c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    var ux = smooth(fx), uz = smooth(fz);
    return UTIL.lerp(UTIL.lerp(a, b, ux), UTIL.lerp(c, d, ux), uz);
  }
  // Tinggi terrain mentah (bukit berlapis), sebelum perataan danau/runway.
  function rawHeight(x, z) {
    var h = valueNoise(x * 0.004, z * 0.004) * 14
          + valueNoise(x * 0.012 + 40, z * 0.012 + 40) * 7
          + valueNoise(x * 0.03 + 90, z * 0.03 + 90) * 3;
    return h;
  }
  function falloff(x, z, cx, cz, r0, r1) {
    // 0 di dalam r0, 1 di luar r1, halus di antaranya.
    var d = Math.hypot(x - cx, z - cz);
    if (d <= r0) return 0;
    if (d >= r1) return 1;
    return smooth((d - r0) / (r1 - r0));
  }
  function terrainHeight(x, z) {
    var h = rawHeight(x, z);
    // Ratakan di sekitar danau (cekungan) dan runway.
    var lakeF = falloff(x, z, CFG.LAKE.x, CFG.LAKE.z, CFG.LAKE.r * 0.7, CFG.LAKE.r * 1.15);
    h = UTIL.lerp(-2.5, h, lakeF);
    var rw = CFG.RUNWAY;
    var dx = Math.abs(x - rw.x), dz = Math.abs(z - rw.z);
    var runwayF = (dx < rw.len / 2 + 60 && dz < rw.width / 2 + 60) ? 0 : 1;
    h = UTIL.lerp(1.5, h, runwayF);
    return h;
  }
  function isOverLake(x, z) {
    return Math.hypot(x - CFG.LAKE.x, z - CFG.LAKE.z) < CFG.LAKE.r * 0.92;
  }
  function isOnRunway(x, z) {
    var rw = CFG.RUNWAY;
    return Math.abs(x - rw.x) < rw.len / 2 && Math.abs(z - rw.z) < rw.width / 2;
  }

  // ---------- Bangun dunia ----------
  function build(scene) {
    var group = new THREE.Group();
    group.name = 'world';
    var clouds = [];

    // ----- Langit: bola besar dengan gradasi vertex color -----
    var skyGeo = new THREE.SphereGeometry(2400, 24, 16);
    var skyColors = [];
    var posA = skyGeo.attributes.position;
    var top = new THREE.Color(0x2a68b4), mid = new THREE.Color(0x8ec3ea),
        low = new THREE.Color(0xf7c184);
    for (var i = 0; i < posA.count; i++) {
      var y = posA.getY(i) / 2400; // -1..1
      var c = y > 0.25 ? top.clone().lerp(mid, 1 - (y - 0.25) / 0.75)
                       : mid.clone().lerp(low, 1 - (y + 0.2) / 0.45);
      skyColors.push(c.r, c.g, c.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    var sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false,
    }));
    group.add(sky);

    // ----- Matahari: cakram + halo -----
    var sun = new THREE.Mesh(
      new THREE.CircleGeometry(60, 32),
      new THREE.MeshBasicMaterial({ color: 0xffdf8a, fog: false })
    );
    sun.position.set(-900, 420, -1500);
    sun.lookAt(0, 0, 0);
    group.add(sun);
    var halo = new THREE.Mesh(
      new THREE.CircleGeometry(150, 32),
      new THREE.MeshBasicMaterial({ color: 0xffc95e, transparent: true, opacity: 0.42, fog: false })
    );
    halo.position.copy(sun.position).multiplyScalar(1.001);
    halo.lookAt(0, 0, 0);
    group.add(halo);

    // ----- Terrain: PlaneGeometry + displacement + vertex color -----
    var seg = CFG.TERRAIN_SEGMENTS;
    var size = CFG.WORLD_SIZE;
    var terrGeo = new THREE.PlaneGeometry(size, size, seg, seg);
    terrGeo.rotateX(-Math.PI / 2);
    var tp = terrGeo.attributes.position;
    var tColors = [];
    var cGrassA = new THREE.Color(0x4d8a3f), cGrassB = new THREE.Color(0x6fae4e),
        cDry = new THREE.Color(0x8a9a4a), cRock = new THREE.Color(0x7d7468);
    for (var v = 0; v < tp.count; v++) {
      var tx = tp.getX(v), tz = tp.getZ(v);
      var h = terrainHeight(tx, tz);
      tp.setY(v, h);
      var n = (rawHeight(tx, tz) / CFG.TERRAIN_MAX_HEIGHT + 1) / 2; // 0..1
      var col = cGrassA.clone().lerp(cGrassB, n);
      if (n > 0.72) col.lerp(cRock, (n - 0.72) / 0.28 * 0.7);       // puncak berbatu
      if (n < 0.28) col.lerp(cDry, (0.28 - n) / 0.28 * 0.45);       // lembah kering
      if (h < 0.5) col.lerp(new THREE.Color(0x9a8a5a), 0.35);       // tepi danau berpasir
      tColors.push(col.r, col.g, col.b);
    }
    terrGeo.setAttribute('color', new THREE.Float32BufferAttribute(tColors, 3));
    terrGeo.computeVertexNormals();
    var terrainTex = noiseTex.clone();
    terrainTex.needsUpdate = true;
    terrainTex.repeat.set(28, 28);
    var terrain = new THREE.Mesh(terrGeo, new THREE.MeshLambertMaterial({ vertexColors: true, map: terrainTex }));
    terrain.name = 'terrain';
    terrain.receiveShadow = true;
    group.add(terrain);

    // ----- Danau: cakram biru berkilau (tekstur noise halus) -----
    var lakeTex = noiseTex.clone();
    lakeTex.needsUpdate = true;
    lakeTex.repeat.set(6, 6);
    var lake = new THREE.Mesh(
      new THREE.CircleGeometry(CFG.LAKE.r, 48),
      new THREE.MeshPhongMaterial({ color: 0x2e7fc2, shininess: 120, specular: 0x99ccff, map: lakeTex })
    );
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(CFG.LAKE.x, CFG.SEA_LEVEL, CFG.LAKE.z);
    lake.name = 'lake';
    group.add(lake);

    // ----- Runway: strip abu-abu + marka putih -----
    var rw = CFG.RUNWAY;
    var rwY = terrainHeight(rw.x, rw.z) + 0.4;
    var strip = new THREE.Mesh(
      new THREE.PlaneGeometry(rw.len, rw.width),
      new THREE.MeshLambertMaterial({ color: 0x5a5a5e })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(rw.x, rwY, rw.z);
    strip.receiveShadow = true;
    group.add(strip);
    // Garis tengah putus-putus.
    var dashGeo = new THREE.PlaneGeometry(14, 2.2);
    var dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (var d = -5; d <= 5; d++) {
      var dash = new THREE.Mesh(dashGeo, dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(rw.x + d * 24, rwY + 0.05, rw.z);
      group.add(dash);
    }
    // Menara kecil di ujung runway (base camp).
    var tower = new THREE.Mesh(
      new THREE.BoxGeometry(10, 14, 10),
      new THREE.MeshLambertMaterial({ color: 0xd8d3c8 })
    );
    tower.position.set(rw.x + rw.len / 2 + 24, rwY + 7, rw.z + 26);
    group.add(tower);
    var towerTop = new THREE.Mesh(
      new THREE.BoxGeometry(13, 4, 13),
      new THREE.MeshLambertMaterial({ color: 0xc25a3a })
    );
    towerTop.position.set(tower.position.x, rwY + 16, tower.position.z);
    group.add(towerTop);

    // ----- Pegunungan di kejauhan (variasi warna tiap gunung) -----
    var mtnSnow = new THREE.MeshLambertMaterial({ color: 0xe8eef2 });
    var rngM = UTIL.mulberry32(777);
    for (var m = 0; m < 14; m++) {
      var ang = (m / 14) * Math.PI * 2 + rngM() * 0.3;
      var dist = 1250 + rngM() * 350;
      var mx = Math.cos(ang) * dist, mz = Math.sin(ang) * dist;
      var mh = 180 + rngM() * 220, mr = 160 + rngM() * 140;
      var mtnCol = new THREE.Color(0x6b7f8f);
      mtnCol.offsetHSL((rngM() - 0.5) * 0.03, (rngM() - 0.5) * 0.08, (rngM() - 0.5) * 0.14);
      var cone = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 7),
        new THREE.MeshLambertMaterial({ color: mtnCol }));
      cone.position.set(mx, mh / 2 - 10, mz);
      group.add(cone);
      var cap = new THREE.Mesh(new THREE.ConeGeometry(mr * 0.34, mh * 0.3, 7), mtnSnow);
      cap.position.set(mx, mh - 10 - mh * 0.15, mz);
      group.add(cap);
    }

    // ----- Hutan: 1200 pohon via dua InstancedMesh -----
    // Batang dan tajuk dipisah agar variasi warna hanya menyentuh tajuk.
    var rng = UTIL.mulberry32(20261126);
    var trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 5, 5);
    var trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });
    var canopyGeo = new THREE.ConeGeometry(3.2, 11, 6);
    var canopyMat = new THREE.MeshLambertMaterial({ color: 0xffffff }); // warna via instanceColor
    var trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, CFG.TREE_COUNT);
    var canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, CFG.TREE_COUNT);
    var dummy = new THREE.Object3D();
    var treeColor = new THREE.Color();
    var placed = 0, guard = 0;
    while (placed < CFG.TREE_COUNT && guard++ < CFG.TREE_COUNT * 40) {
      var a = rng() * Math.PI * 2;
      var r = Math.sqrt(rng()) * CFG.FOREST_RADIUS;
      var px = Math.cos(a) * r, pz = Math.sin(a) * r;
      if (isOverLake(px, pz) || isOnRunway(px, pz)) continue;
      var py = terrainHeight(px, pz);
      if (py < 0.8) continue; // jangan tumbuh di air
      var s = 0.75 + rng() * 0.8;
      dummy.position.set(px, py + 2.2 * s, pz);
      dummy.scale.setScalar(s);
      dummy.rotation.y = rng() * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      dummy.position.y = py + (2.2 + 5.5) * s;
      dummy.updateMatrix();
      canopies.setMatrixAt(placed, dummy.matrix);
      var g = 0.32 + rng() * 0.28;
      treeColor.setRGB(0.16 + rng() * 0.1, g, 0.12 + rng() * 0.08);
      canopies.setColorAt(placed, treeColor);
      placed++;
    }
    trunks.count = placed;
    canopies.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.castShadow = true;
    canopies.castShadow = true;
    group.add(trunks);
    group.add(canopies);

    // ----- Awan: ellipsoid putih terang (unlit agar tidak kehijauan), melayang pelan -----
    var cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.88, fog: false,
    });
    var rngC = UTIL.mulberry32(4242);
    for (var c = 0; c < 16; c++) {
      var cloud = new THREE.Group();
      var puffs = 3 + Math.floor(rngC() * 3);
      for (var p = 0; p < puffs; p++) {
        var puff = new THREE.Mesh(new THREE.SphereGeometry(14 + rngC() * 16, 10, 8), cloudMat);
        puff.position.set((rngC() - 0.5) * 55, (rngC() - 0.5) * 8, (rngC() - 0.5) * 22);
        puff.scale.y = 0.45;
        cloud.add(puff);
      }
      cloud.position.set((rngC() - 0.5) * 1800, 150 + rngC() * 90, (rngC() - 0.5) * 1800);
      cloud.userData.drift = 1.5 + rngC() * 2;
      clouds.push(cloud);
      group.add(cloud);
    }

    // ----- Pencahayaan sinematik + bayangan -----
    var sunLight = new THREE.DirectionalLight(0xffd9a0, 1.15);
    sunLight.position.set(-600, 500, -800);
    // Bayangan mengikuti pesawat (diatur tiap frame dari game.js): kamera
    // ortho ±140 m, cukup tajam untuk pohon & pesawat di sekitar pemain.
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -140;
    sunLight.shadow.camera.right = 140;
    sunLight.shadow.camera.top = 140;
    sunLight.shadow.camera.bottom = -140;
    sunLight.shadow.camera.near = 50;
    sunLight.shadow.camera.far = 1400;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 2.0;
    group.add(sunLight);
    group.add(sunLight.target);
    group.add(new THREE.HemisphereLight(0xbfd9ff, 0x4a6b35, 0.75));

    scene.add(group);
    scene.fog = new THREE.Fog(0xcfe0ea, CFG.FOG_NEAR, CFG.FOG_FAR);

    // Arah cahaya tetap (matahari dari barat-daya atas) — dipakai game.js
    // untuk menempatkan lampu bayangan relatif terhadap pesawat.
    var SHADOW_OFFSET = { x: -260, y: 420, z: -330 };

    return {
      group: group,
      sunLight: sunLight,
      shadowOffset: SHADOW_OFFSET,
      terrainHeight: terrainHeight,
      isOverLake: isOverLake,
      isOnRunway: isOnRunway,
      lakeCenter: { x: CFG.LAKE.x, z: CFG.LAKE.z, r: CFG.LAKE.r },
      update: function (dt) {
        // Awan melayang mengikuti arah angin, melingkar di batas dunia.
        for (var i = 0; i < clouds.length; i++) {
          var cl = clouds[i];
          cl.position.x += cl.userData.drift * dt * CFG.WIND.x;
          cl.position.z += cl.userData.drift * dt * CFG.WIND.z * 0.4;
          if (cl.position.x > 1100) cl.position.x = -1100;
          if (cl.position.z > 1100) cl.position.z = -1100;
        }
      },
    };
  }

  window.SG_World = { build: build, terrainHeight: terrainHeight, isOverLake: isOverLake, isOnRunway: isOnRunway };
})();
