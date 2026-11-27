/* SKY GUARDIAN — config.js
 * Semua konstanta permainan dalam satu tempat.
 * Tidak ada dependensi; file ini dimuat pertama.
 */
(function () {
  'use strict';

  var CFG = {
    // ---- Dunia ----
    WORLD_SIZE: 2000,          // lebar/panjang terrain (meter)
    WORLD_HALF: 1000,
    TERRAIN_SEGMENTS: 128,     // resolusi grid terrain
    TERRAIN_MAX_HEIGHT: 26,    // amplitudo bukit
    SEA_LEVEL: 1.2,            // tinggi permukaan danau
    FOG_NEAR: 350,
    FOG_FAR: 1500,

    // ---- Hutan ----
    TREE_COUNT: 1200,
    FOREST_RADIUS: 620,        // radius sebaran pohon dari pusat

    // ---- Danau & runway ----
    LAKE: { x: -640, z: 280, r: 230 },
    RUNWAY: { x: 420, z: 380, len: 280, width: 34, heading: 0 },

    // ---- Api ----
    FIRE_INITIAL: 6,
    FIRE_MAX: 14,
    FIRE_SPREAD_INTERVAL: 20,  // detik antar percobaan penyebaran
    FIRE_SPREAD_RADIUS: 70,    // jarak api baru dari induknya
    FIRE_DRAIN_RATE: 0.075,    // % kesehatan hutan per detik per intensitas
    FIRE_KILL_RADIUS: 26,      // radius padam satu burst air

    // ---- Pesawat ----
    PLANE_MIN_SPEED: 16,       // m/s saat throttle 0
    PLANE_MAX_SPEED: 62,       // m/s saat throttle penuh
    PLANE_MAX_ALT: 260,
    PLANE_TURN_RATE: 0.55,     // rad/s pada bank penuh
    PLANE_PITCH_RATE: 0.45,
    PLANE_BANK_MAX: 0.9,       // rad
    PLANE_CLIMB_RATE: 14,      // m/s pada pitch penuh
    TERRAIN_CLEARANCE: 2.0,    // jarak minimum dari terrain

    // ---- Air ----
    TANK_CAPACITY: 100,
    DROP_COST: 30,             // tangki per burst
    SCOOP_RATE: 55,            // tangki per detik saat scoop
    SCOOP_MAX_ALT: 15,         // meter di atas danau
    DROP_FALL_SPEED: 55,

    // ---- Skor ----
    SCORE_PER_FIRE: 1000,
    SCORE_PER_FOREST_PCT: 10,
    SCORE_TIME_BONUS_PER_SEC: 5,
    SCORE_TIME_BONUS_WINDOW: 300, // detik

    // ---- Angin (tetap, dari barat -> timur) ----
    // Angin memengaruhi drift asap dan sedikit dorongan pesawat.
    WIND: { x: 1, z: 0.25, speed: 6, label: 'Barat → Timur' },

    // ---- Performa ----
    PIXEL_RATIO_MAX: 1.5,
    FLAME_PARTICLES_PER_FIRE: 26,
    SMOKE_PARTICLES_PER_FIRE: 18,
    WATER_PARTICLES_PER_DROP: 220,
  };

  // ---- State permainan yang dipakai bersama semua modul ----
  // (Bukan konstanta; satu objek mutable agar semua modul melihat nilai terbaru.)
  var G = {
    mode: 'briefing',          // briefing | playing | won | lost
    elapsed: 0,                // detik sejak misi dimulai
    score: 0,
    firesExtinguished: 0,
    forestHealth: 100,
    tank: 100,
    throttle: 0.55,
    speed: 0,                  // m/s (diisi fisika pesawat)
    altitude: 0,               // m di atas permukaan laut
    headingDeg: 0,
    windLabel: CFG.WIND.label,
    muted: false,
    paused: false,
    cameraMode: 0,             // 0 chase, 1 kokpit, 2 sinematik
    message: '',
    messageUntil: 0,
    shotMode: null,            // null | takeoff | scoop | drop | victory
    shotTime: 0,
  };

  // ---- Util kecil (dipakai semua modul) ----
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // RNG deterministik (mulberry32) agar scene ?shot= stabil.
  function mulberry32(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  window.SG_CONFIG = CFG;
  window.SG_G = G;
  window.SG_UTIL = { clamp: clamp, lerp: lerp, mulberry32: mulberry32 };
})();
