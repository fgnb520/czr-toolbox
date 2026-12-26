"use strict";
(() => {
  // web/src/codex-data.ts
  function roleIds(roles) {
    return Object.keys(roles || {}).filter((id) => Number(id) < 100);
  }
  function roleSkins(rid, roles, clothes) {
    const role = roles[rid];
    if (!role) return { skins: [] };
    const baseIds = (role[1] || []).filter((i) => clothes[i] && clothes[i][2]);
    const baseModels = baseIds.map((i) => clothes[i][2]);
    let baseHair = "";
    let baseHead = "";
    for (const i of baseIds) {
      const c = clothes[i];
      if (!c) continue;
      if (c[0] === 2 && !baseHair) baseHair = c[2];
      else if (c[0] === 3 && !baseHead) baseHead = c[2];
    }
    if (!baseHead) {
      for (const i of baseIds) {
        const c = clothes[i];
        if (c && c[0] === 4 && !baseHead) baseHead = c[2];
      }
    }
    let prefix = "";
    for (const m of baseModels) {
      const mm = /^(g_character_[a-z0-9]+)_/.exec(m);
      if (mm) {
        prefix = mm[1];
        break;
      }
    }
    const skins = [{ name: "原皮", models: baseModels, base: true }];
    const seen = /* @__PURE__ */ new Set();
    if (prefix) {
      const byName = {};
      for (const id in clothes) {
        const c = clothes[id];
        if (!c || !c[2] || !c[2].startsWith(prefix + "_")) continue;
        const t = c[0];
        const name = c[1];
        if (!name || /^@/.test(name)) continue;
        if (t === 7) (byName[name] = byName[name] || {}).suit = c[2];
        else if (t === 2) (byName[name] = byName[name] || {}).hair = c[2];
        else if (t === 3) (byName[name] = byName[name] || {}).head = c[2];
        else if (t === 4) (byName[name] = byName[name] || {}).headgear = c[2];
      }
      for (const nm in byName) {
        const g = byName[nm];
        if (!g.suit) continue;
        if (baseModels.includes(g.suit)) continue;
        const models = [g.suit, g.hair || baseHair, g.head || baseHead, g.headgear].filter(Boolean);
        const k = models.join(",");
        if (seen.has(k)) continue;
        seen.add(k);
        skins.push({ name: nm, models });
      }
    }
    return { skins };
  }
  function roleSkillIds(rid, data) {
    return data.roles && data.roles[String(rid)] || [];
  }
  function sortedSkillIds(data) {
    const skills = data.skills || {};
    return Object.keys(skills).sort((a, b) => (skills[a].n || "").localeCompare(skills[b].n || ""));
  }
  function cooldownText(cd) {
    const n = Number(cd) || 0;
    return n > 0 ? "冷却 " + n / 1e3 + "s" : "被动 / 无冷却";
  }
  function skillCards(ids, data, esc2, playable = true) {
    const skills = data.skills || {};
    return (ids || []).map((id) => {
      const sk = skills[String(id)];
      if (!sk) return "";
      const cdTxt = cooldownText(sk.cd);
      return '<div class="skill-card' + (playable ? " playable" : "") + '" data-skill="' + esc2(String(id)) + '"' + (playable ? ' title="点击播放动作"' : "") + ">" + (sk.i ? '<img src="' + sk.i + '" alt="" />' : "") + '<div class="s-body"><b>' + esc2(sk.n || "") + '</b><div class="s-meta">' + cdTxt + "</div><p>" + esc2(sk.d || "暂无描述") + "</p></div></div>";
    }).join("");
  }
  function parseRoleHash(hash, roles) {
    const m = /role=(\d+)/.exec(hash || "");
    return m && roles[m[1]] && Number(m[1]) < 100 ? m[1] : null;
  }
  function tabsHtml(tab2) {
    return '<div class="tabs"><button data-tab="roles" class="' + (tab2 === "roles" ? "on" : "") + '">角色</button><button data-tab="skills" class="' + (tab2 === "skills" ? "on" : "") + '">技能</button></div>';
  }
  function roleListHtml(roles, icons, esc2) {
    const ids = roleIds(roles);
    return '<div class="sec">选择角色（' + ids.length + '）</div><div class="role-grid">' + ids.map((rid) => {
      const r = roles[rid];
      return '<button class="role-btn" data-role="' + rid + '" type="button">' + (icons[rid] ? '<img src="' + icons[rid] + '" alt="" />' : "") + "<span>" + esc2(r[0]) + "</span></button>";
    }).join("") + '</div><div class="hint">点角色头像 → 确认查看 → 进入 3D 模型与技能介绍</div>';
  }
  function skillListHtml(data, esc2) {
    const ids = sortedSkillIds(data);
    return '<div class="sec">全部技能（' + ids.length + '）</div><div class="skill-list">' + skillCards(ids, data, esc2, false) + "</div>";
  }
  function detailHtml(role, selSkin2, skins, skillIds, data, esc2) {
    return '<div class="sec">' + esc2(role[0]) + ' · 皮肤 / 3D 模型</div><div class="chips">' + skins.map(
      (s, i) => '<button class="chip ' + (i === selSkin2 ? "on" : "") + '" data-skin="' + i + '" type="button">' + esc2(s.name) + "</button>"
    ).join("") + '</div><div id="viewerBox"><canvas id="viewerCanvas"></canvas><div id="viewerLoading">加载模型中…</div><div id="viewerHint">拖动 360° 环绕 · 双指缩放 · 双击全屏</div><button id="viewerExit" type="button">✕ 退出全屏</button></div><div class="dl-row"><button class="dl-btn" id="dlModel" type="button">⬇ 下载这个建模（.json）</button></div><div class="sec">技能背景介绍</div>' + (skillIds.length ? skillCards(skillIds, data, esc2, true) : '<div class="hint">该角色暂无技能数据</div>') + '<div class="hint">点击技能卡播放动作 · 模型为游戏内原始资源</div>';
  }

  // web/src/model-format.ts
  var BONE_REST = [
    [0, 1.19, -0.03],
    [0, 1.23, -0.04],
    [0, 1.48, -0.04],
    [0, 1.69, -0.04],
    [0, 1.91, 0],
    [0, 2.02, 0],
    // 左（sign = -1）
    [-0.12, 1.19, -0.03],
    [-0.12, 0.69, 0],
    [-0.12, 0.15, 0.05],
    [-0.04, 1.86, 0.01],
    [-0.17, 1.83, 0.01],
    [-0.47, 1.65, 0.01],
    [-0.75, 1.48, -0.02],
    // 右（sign = +1）
    [0.12, 1.19, -0.03],
    [0.12, 0.69, 0],
    [0.12, 0.15, 0.05],
    [0.04, 1.86, 0.01],
    [0.17, 1.83, 0.01],
    [0.47, 1.65, 0.01],
    [0.75, 1.48, -0.02]
  ];
  var BONE_PARENT = [
    -1,
    0,
    1,
    2,
    3,
    4,
    0,
    6,
    7,
    3,
    9,
    10,
    11,
    0,
    13,
    14,
    3,
    16,
    17,
    18
  ];
  function decodeFloats(b64) {
    const bin = atob(b64);
    const buf = new ArrayBuffer(bin.length);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Float32Array(buf);
  }
  function decodeIndices(b64) {
    const bin = atob(b64);
    const buf = new ArrayBuffer(bin.length);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Uint32Array(buf);
  }

  // web/src/codex-room.ts
  function buildRoom(T2, scene2, floorY2) {
    if (!T2 || !scene2) return null;
    const g = new T2.Group();
    const fy = floorY2;
    const mat = (c, e) => new T2.MeshLambertMaterial({ color: c, emissive: e || 0, emissiveIntensity: e ? 0.6 : 0 });
    const add = (geo, color, x, y, z, emissive) => {
      const m = new T2.Mesh(geo, mat(color, emissive));
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    const W2 = 4.2, D = 3.4, H = 2.7;
    add(new T2.BoxGeometry(W2, 0.08, D), 8084026, 0, fy - 0.04, -0.25);
    const rug = new T2.Mesh(new T2.CircleGeometry(0.92, 40), new T2.MeshLambertMaterial({ color: 12082268 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, fy + 5e-3, 0.35);
    g.add(rug);
    const rug2 = new T2.Mesh(new T2.CircleGeometry(0.62, 40), new T2.MeshLambertMaterial({ color: 14726252 }));
    rug2.rotation.x = -Math.PI / 2;
    rug2.position.set(0, fy + 8e-3, 0.35);
    g.add(rug2);
    add(new T2.BoxGeometry(W2, H, 0.1), 15260872, 0, fy + H / 2, -1.95);
    add(new T2.BoxGeometry(0.1, H, D), 14668476, -2.1, fy + H / 2, -0.25);
    add(new T2.BoxGeometry(W2, 0.55, 0.12), 11570531, 0, fy + 0.275, -1.94);
    add(new T2.BoxGeometry(0.12, 0.55, D), 11570531, -2.09, fy + 0.275, -0.25);
    add(new T2.BoxGeometry(1.2, 0.95, 0.06), 10146047, 0.5, fy + 1.6, -1.9, 7317724);
    add(new T2.BoxGeometry(1.32, 0.08, 0.1), 9071176, 0.5, fy + 2.1, -1.88);
    add(new T2.BoxGeometry(1.32, 0.08, 0.1), 9071176, 0.5, fy + 1.1, -1.88);
    add(new T2.BoxGeometry(0.08, 1, 0.1), 9071176, -0.1, fy + 1.6, -1.88);
    add(new T2.BoxGeometry(0.08, 1, 0.1), 9071176, 1.1, fy + 1.6, -1.88);
    add(new T2.BoxGeometry(0.05, 0.95, 0.09), 9071176, 0.5, fy + 1.6, -1.87);
    add(new T2.BoxGeometry(1.1, 0.28, 1.9), 9400143, -1.25, fy + 0.14, -0.55);
    add(new T2.BoxGeometry(1.02, 0.16, 1.8), 15985110, -1.25, fy + 0.36, -0.55);
    add(new T2.BoxGeometry(0.66, 0.14, 0.42), 16777215, -1.25, fy + 0.5, -1.25);
    add(new T2.BoxGeometry(1.02, 0.1, 1.1), 7311312, -1.25, fy + 0.5, -0.25);
    add(new T2.BoxGeometry(0.42, 0.45, 0.4), 10254932, -1.72, fy + 0.225, 0.6);
    add(new T2.CylinderGeometry(0.03, 0.03, 0.3, 8), 5592405, -1.72, fy + 0.6, 0.6);
    add(new T2.ConeGeometry(0.2, 0.26, 16), 16769696, -1.72, fy + 0.86, 0.6, 16763213);
    add(new T2.BoxGeometry(1.05, 0.07, 0.55), 11043162, 1.2, fy + 0.72, -1.5);
    add(new T2.BoxGeometry(0.07, 0.72, 0.5), 9728333, 0.72, fy + 0.36, -1.5);
    add(new T2.BoxGeometry(0.07, 0.72, 0.5), 9728333, 1.68, fy + 0.36, -1.5);
    add(new T2.BoxGeometry(0.32, 0.04, 0.24), 4160473, 1.2, fy + 0.78, -1.45);
    add(new T2.CylinderGeometry(0.09, 0.07, 0.16, 12), 11889483, 1.55, fy + 0.84, -1.55);
    add(new T2.ConeGeometry(0.17, 0.3, 10), 3050327, 1.55, fy + 1.06, -1.55);
    add(new T2.BoxGeometry(0.55, 0.4, 0.05), 14137738, -0.6, fy + 1.65, -1.88);
    add(new T2.BoxGeometry(0.44, 0.3, 0.06), 8369828, -0.6, fy + 1.65, -1.87);
    for (let i = 0; i < 11; i++) {
      const x = -1.9 + i * 0.38;
      const c = [16765527, 16739179, 8316807, 5809919][i % 4];
      add(new T2.SphereGeometry(0.05, 8, 8), c, x, fy + 2.25 - Math.abs(i - 5) * 0.045, -1.84, c);
    }
    add(new T2.CylinderGeometry(0.24, 0.2, 0.08, 16), 11570531, 0.1, fy + 0.42, 1.05);
    add(new T2.CylinderGeometry(0.05, 0.05, 0.4, 8), 9728333, 0.1, fy + 0.2, 1.05);
    const pl = new T2.PointLight(16767392, 0.9, 8);
    pl.position.set(0, fy + 2.1, 0.6);
    g.add(pl);
    scene2.add(g);
    return g;
  }

  // web/src/codex-anim.ts
  var ROLE_CAST_ANIM = {
    "2": "Alice_Skill_Healing_1",
    "3": "Scott_Skill_1",
    "5": "Xiaoyao_PerfectDodge_1",
    "10": "Scott_Skill_1",
    "11": "Lea_Skill_Smelting_1c",
    "12": "Cutie_Skill_Backtracking_1",
    "14": "Actor_Clone_end_1",
    "15": "MiYa_Invincible_1"
  };
  var SUIT_CAST_ANIM = {
    "11:14": "Lea_Suit14_Smelting_1c",
    "10:17": "Scott_Skill_1",
    "10:20": "Scott_Suit20_Skill_1",
    "10:21": "Scott_Suit21_Skill_1",
    "3:17": "Scott_Skill_1",
    "3:20": "Scott_Suit20_Skill_1",
    "3:21": "Scott_Suit21_Skill_1",
    "6:21": "Augur_Suit21_Attack_01",
    "5:12": "Xiaoyao_PerfectDodge_1"
  };
  var FALLBACK_CAST_ANIM = "Suit25_Scan_1";
  function suitNoFromModels(models) {
    for (const m of models || []) {
      const mm = /_suit_(\d+)/.exec(m);
      if (mm) return +mm[1];
    }
    return 0;
  }
  function pickCastClipName(roleId, suit, has) {
    const suitKey = SUIT_CAST_ANIM[roleId + ":" + suit];
    const roleKey = ROLE_CAST_ANIM[roleId];
    return (suitKey && has(suitKey) ? suitKey : "") || (roleKey && has(roleKey) ? roleKey : "") || FALLBACK_CAST_ANIM;
  }
  function pickCastClip(clips, roleId, suit) {
    const key = pickCastClipName(roleId, suit, (k) => !!clips[k]);
    return clips[key] || null;
  }

  // web/src/model-weights.ts
  var ARM_BONES = [11, 12, 18, 19];
  function fixWristAccessoryWeights(arr) {
    if (!arr || arr.length < 13 * 8) return;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let armWeight = 0, totalWeight = 0;
    for (let i = 0; i + 13 <= arr.length; i += 13) {
      const x = arr[i], y = arr[i + 1], z = arr[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
      for (let j = 0; j < 4; j++) {
        const w2 = arr[i + 9 + j];
        if (w2 > 0.05) {
          totalWeight += w2;
          const bi = Math.round(arr[i + 5 + j]);
          if (ARM_BONES.indexOf(bi) >= 0) armWeight += w2;
        }
      }
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const w = maxX - minX, h = maxY - minY, d = maxZ - minZ;
    const nearWrist = Math.abs(cx) > 0.55 && Math.abs(cx) < 1 && cy > 1.15 && cy < 1.75 && w < 0.45 && h < 0.45 && d < 0.4;
    if (!nearWrist || !totalWeight || armWeight > totalWeight * 0.25) return;
    const hand = cx >= 0 ? 19 : 12;
    for (let i = 0; i + 13 <= arr.length; i += 13) {
      arr[i + 5] = hand;
      arr[i + 6] = arr[i + 7] = arr[i + 8] = 0;
      arr[i + 9] = 1;
      arr[i + 10] = arr[i + 11] = arr[i + 12] = 0;
    }
  }

  // web/src/codex.ts
  var EMBED = /[#&]embed=1/.test(location.hash || "");
  if (EMBED) {
    document.documentElement.classList.add("embed");
    const est = document.createElement("style");
    est.textContent = "html.embed, html.embed body { background: transparent !important; }html.embed body { overflow: hidden; }html.embed header, html.embed .tabs, html.embed .sec, html.embed .chips, html.embed .skill-card, html.embed .hint, html.embed .dl-row, html.embed #toast, html.embed #cfWrap { display: none !important; }html.embed main { padding: 0 !important; max-width: none !important; }html.embed #app { display: block !important; padding: 0 !important; }html.embed #viewerBox { position: fixed !important; left: 0; top: 0; width: 100vw !important; height: 100vh !important; border: 0 !important; border-radius: 0 !important; background: transparent !important; z-index: 1; }html.embed #viewerHint, html.embed #viewerLoading { display: none !important; }html.embed #viewerCanvas { width: 100% !important; height: 100% !important; }";
    document.head.appendChild(est);
  }
  var T = window.THREE;
  var $ = (id) => document.getElementById(id);
  var W = window.WARDROBE || {};
  var ROLES = W.roles || {};
  var CLOTHES = W.clothes || {};
  var SK = window.CZR_SKILLS || { skills: {}, roles: {} };
  var ICONS = window.ICONS || {};
  var clamp = window.CZR_UTIL.clamp;
  var esc = window.CZR_UTIL.escHtml;
  function applyTheme() {
    const t = window.CZR_THEME.read();
    window.CZR_THEME.applyAccent(t);
    window.CZR_THEME.applyBgTo(t, document.body);
  }
  applyTheme();
  var toastTimer = 0;
  function toast(msg) {
    const t = $("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove("show"), 2e3);
  }
  (function injectPlayableStyle() {
    const st = document.createElement("style");
    st.textContent = ".skill-card.playable{cursor:pointer;transition:border-color .15s,background .15s}.skill-card.playable:active{transform:scale(.99);border-color:rgba(var(--gold-rgb),.5)}.skill-card.playable.playing{border-color:var(--gold);background:rgba(var(--gold-rgb),.1)}.dl-row{display:flex;margin:2px 0 4px}.dl-btn{width:100%;padding:10px 12px;border-radius:12px;border:1px solid rgba(var(--gold-rgb),.45);background:linear-gradient(135deg,var(--gold-soft),var(--gold) 55%,var(--gold-deep));color:#1a140a;font:inherit;font-size:13px;font-weight:700}.dl-btn:active{transform:scale(.98)}";
    document.head.appendChild(st);
  })();
  var rigRest = BONE_REST;
  var parents = BONE_PARENT;
  var CAST_FPS = 30;
  window.REPLAY_MODELS = window.REPLAY_MODELS || /* @__PURE__ */ Object.create(null);
  var loading = /* @__PURE__ */ Object.create(
    null
  );
  function loadModel(n) {
    if (!n) return Promise.resolve(null);
    const models = window.REPLAY_MODELS;
    if (models[n]) return Promise.resolve(models[n]);
    const pending = loading[n];
    if (pending) return pending;
    const p = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "data/models/" + n + ".js";
      s.onload = () => {
        s.remove();
        resolve(window.REPLAY_MODELS[n] || null);
      };
      s.onerror = () => {
        s.remove();
        delete loading[n];
        resolve(null);
      };
      document.body.appendChild(s);
    });
    loading[n] = p;
    return p;
  }
  var geoBank = /* @__PURE__ */ new Map();
  function shapeParts(n) {
    if (geoBank.has(n)) return geoBank.get(n);
    const data = window.REPLAY_MODELS[n];
    if (!data) return [];
    const materials = /* @__PURE__ */ new Map();
    const shapes = data.parts.map(([encoded, indices, groups]) => {
      const geo = new T.BufferGeometry();
      const arr = decodeFloats(encoded);
      const size = data.kind ? 13 : 5;
      if (data.kind) fixWristAccessoryWeights(arr);
      const buf = new T.InterleavedBuffer(arr, size);
      geo.setAttribute("position", new T.InterleavedBufferAttribute(buf, 3, 0));
      geo.setAttribute("uv", new T.InterleavedBufferAttribute(buf, 2, 3));
      if (data.kind) {
        geo.setAttribute("skinIndex", new T.InterleavedBufferAttribute(buf, 4, 5));
        geo.setAttribute("skinWeight", new T.InterleavedBufferAttribute(buf, 4, 9));
      }
      geo.setIndex(new T.BufferAttribute(decodeIndices(indices), 1));
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const mats = groups.map(([start, count, id], i) => {
        geo.addGroup(start, count, i);
        if (!materials.has(id)) {
          let map = null;
          let texId = id;
          if (!texId && data.images) {
            const ks = Object.keys(data.images);
            if (ks.length) texId = ks[0];
          }
          if (texId && data.images && data.images[texId]) map = new T.TextureLoader().load(data.images[texId]);
          if (map) map.colorSpace = T.SRGBColorSpace;
          materials.set(
            id,
            new T.MeshLambertMaterial({
              map,
              color: map ? 16777215 : 6972274,
              side: T.DoubleSide,
              emissive: map ? 4539717 : 1118481,
              emissiveMap: map
            })
          );
        }
        return materials.get(id);
      });
      return { geo, mats };
    });
    geoBank.set(n, shapes);
    return shapes;
  }
  var renderer = null;
  var scene = null;
  var cam = null;
  var pivot = null;
  var inner = null;
  var boundCanvas = null;
  var looping = false;
  var yaw = 0.5;
  var pitch = 0.08;
  var dist = 2.8;
  var floorY = -1;
  var roomBuilt = false;
  var idleFrames = null;
  var dragging = false;
  var loadToken = 0;
  var bones = null;
  var skeleton = null;
  var anim = null;
  var lastTick = 0;
  var curSuitNo = 0;
  var pendingSkill = null;
  var playingCard = null;
  var poseLoading = null;
  var qTmp = new Float32Array(4);
  function buildScene() {
    scene = new T.Scene();
    cam = new T.PerspectiveCamera(32, 1, 0.05, 30);
    scene.add(new T.HemisphereLight(16774888, 9082536, 2));
    const dl = new T.DirectionalLight(16774109, 1.7);
    dl.position.set(1.5, 3, 2.5);
    scene.add(dl);
    pivot = new T.Group();
    inner = new T.Group();
    pivot.add(inner);
    scene.add(pivot);
    bones = null;
    skeleton = null;
    anim = null;
    playingCard = null;
  }
  function setupRig() {
    if (!inner) return;
    const bs = rigRest.map(() => new T.Bone());
    bs.forEach((bone, i) => {
      const parent = parents[i];
      bone.position.fromArray(rigRest[i]);
      if (parent >= 0) {
        const p = rigRest[parent];
        bone.position.sub(new T.Vector3(p[0], p[1], p[2]));
        bs[parent].add(bone);
      } else inner.add(bone);
    });
    bones = bs;
    skeleton = new T.Skeleton(bs);
    skeleton.boneInverses = rigRest.map((p) => new T.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
  }
  var idleLoading = false;
  function tryIdle() {
    if (!EMBED || idleFrames || idleLoading) return;
    idleLoading = true;
    loadPoses().then((clips) => {
      if (clips && clips["St_Idle_1"]) idleFrames = clips["St_Idle_1"];
      idleLoading = false;
    });
  }
  function resetPose() {
    anim = null;
    if (playingCard) {
      playingCard.classList.remove("playing");
      playingCard = null;
    }
    if (!bones) return;
    for (const b of bones) b.quaternion.set(0, 0, 0, 1);
    bones[0].position.set(rigRest[0][0], rigRest[0][1], rigRest[0][2]);
  }
  function applyClip(frames, sec) {
    if (!bones || !frames || !frames.length) return;
    const n = frames.length - 1;
    if (n < 0) return;
    const pos = clamp(sec * CAST_FPS, 0, n);
    const i = Math.floor(pos);
    const j = Math.min(n, i + 1);
    const f = pos - i;
    const a = frames[i];
    const b = frames[j];
    if (!a || !b) return;
    bones[0].position.set(
      rigRest[0][0] + a[0] + (b[0] - a[0]) * f,
      rigRest[0][1] + a[1] + (b[1] - a[1]) * f,
      rigRest[0][2] + a[2] + (b[2] - a[2]) * f
    );
    for (let k = 0; k < bones.length; k++) {
      const off = 3 + 4 * k;
      T.Quaternion.slerpFlat(qTmp, 0, a, off, b, off, f);
      bones[k].quaternion.set(qTmp[0], qTmp[1], qTmp[2], qTmp[3]).normalize();
    }
  }
  function startAnim(frames) {
    if (!bones || !frames || frames.length < 2) return;
    anim = { clip: frames, t: 0, dur: (frames.length - 1) / CAST_FPS };
    lastTick = performance.now();
    applyClip(frames, 0);
  }
  function loop() {
    if (!renderer || !scene || !cam || !boundCanvas || !boundCanvas.isConnected) {
      looping = false;
      return;
    }
    requestAnimationFrame(loop);
    const now = performance.now();
    const dt = lastTick ? Math.min(0.1, Math.max(0, (now - lastTick) / 1e3)) : 0;
    lastTick = now;
    if (anim) {
      anim.t += dt;
      if (anim.t >= anim.dur) resetPose();
      else applyClip(anim.clip, anim.t);
    } else if (idleFrames && bones) {
      const dur = (idleFrames.length - 1) / CAST_FPS;
      if (dur > 0) applyClip(idleFrames, now / 1e3 % dur);
    }
    if (EMBED && !dragging) yaw += dt * 0.12;
    cam.position.set(
      dist * Math.sin(yaw) * Math.cos(pitch),
      dist * Math.sin(pitch),
      dist * Math.cos(yaw) * Math.cos(pitch)
    );
    cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
  }
  function initViewer() {
    const cv = $("viewerCanvas");
    if (!cv) return;
    if (boundCanvas === cv) {
      resizeViewer();
      return;
    }
    if (renderer) {
      try {
        renderer.dispose();
      } catch (e) {
      }
      renderer = null;
    }
    try {
      renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
    } catch (e) {
      return;
    }
    buildScene();
    boundCanvas = cv;
    resizeViewer();
    const pts = /* @__PURE__ */ new Map();
    let drag = null;
    let pinch = null;
    cv.addEventListener("pointerdown", (e) => {
      try {
        cv.setPointerCapture(e.pointerId);
      } catch (err) {
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      dragging = true;
      if (pts.size === 2) {
        const a = [...pts.values()];
        pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, dist };
        drag = null;
      } else drag = [e.clientX, e.clientY, yaw, pitch];
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) {
        const a = [...pts.values()];
        const f = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) / pinch.d;
        dist = clamp(pinch.dist / f, 1.2, 7);
        return;
      }
      if (!drag) return;
      yaw = drag[2] + (e.clientX - drag[0]) * 0.01;
      pitch = clamp(drag[3] + (e.clientY - drag[1]) * 8e-3, -1.45, 1.45);
    });
    const up = (e) => {
      dragging = false;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) drag = null;
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        dist = clamp(dist + e.deltaY * 2e-3, 1.2, 7);
      },
      { passive: false }
    );
    if (!looping) {
      looping = true;
      window.addEventListener("resize", resizeViewer);
      loop();
    }
  }
  function resizeViewer() {
    const cv = $("viewerCanvas");
    if (!cv || !renderer || !cam) return;
    const w = cv.clientWidth || 320;
    const h = cv.clientHeight || 260;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  function showModel(models) {
    const token = ++loadToken;
    curSuitNo = suitNoFromModels2(models);
    if (!inner) return;
    if (!models || !models.length) {
      const ld0 = $("viewerLoading");
      if (ld0) {
        ld0.style.display = "flex";
        ld0.textContent = "该角色暂无模型";
      }
      const dlb0 = document.getElementById("dlModel");
      if (dlb0) dlb0.style.display = "none";
      return;
    }
    const dlbOn = document.getElementById("dlModel");
    if (dlbOn) dlbOn.style.display = "";
    resetPose();
    if (skeleton) {
      try {
        skeleton.dispose();
      } catch (e) {
      }
    }
    inner.clear();
    inner.position.set(0, 0, 0);
    inner.scale.setScalar(0.759);
    setupRig();
    const ld = $("viewerLoading");
    if (ld) {
      ld.style.display = "flex";
      ld.textContent = "加载模型中…";
    }
    let got = 0;
    const refit = () => {
      inner.position.set(0, 0, 0);
      inner.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(inner);
      const c = box.getCenter(new T.Vector3());
      const sz = box.getSize(new T.Vector3());
      inner.position.set(-c.x, -c.y, -c.z);
      dist = clamp(Math.max(sz.x, sz.y, sz.z) * 1.9, 1.6, 6);
      floorY = box.min.y + inner.position.y;
      if (EMBED) {
        dist = clamp(Math.max(sz.x, sz.y, sz.z) * 2.3, 2.6, 5.4);
        if (!roomBuilt && scene) {
          roomBuilt = true;
          const g = buildRoom(T, scene, floorY);
        }
      }
    };
    models.forEach((m) => {
      loadModel(m).then((ok) => {
        if (token !== loadToken || !inner) return;
        if (!ok) {
          if (ld) ld.style.display = "none";
          return;
        }
        try {
          for (const { geo, mats } of shapeParts(m)) {
            if (geo.getAttribute("skinIndex") && skeleton) {
              const sm = new T.SkinnedMesh(geo, mats);
              sm.frustumCulled = false;
              sm.bind(skeleton, new T.Matrix4());
              if (geo.boundingBox) sm.boundingBox = new T.Box3().copy(geo.boundingBox);
              inner.add(sm);
            } else inner.add(new T.Mesh(geo, mats));
          }
        } catch (e) {
          if (ld) ld.style.display = "none";
          return;
        }
        if (got++ === 0) {
          yaw = 0.5;
          pitch = 0.08;
        }
        refit();
        if (ld) ld.style.display = "none";
      });
    });
  }
  function loadPoses() {
    const w = window;
    if (w.AVATAR_POSES && w.AVATAR_POSES.clips) return Promise.resolve(w.AVATAR_POSES.clips);
    if (poseLoading) return poseLoading;
    poseLoading = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "data/avatarPose.js";
      s.onload = () => {
        s.remove();
        const clips = w.AVATAR_POSES && w.AVATAR_POSES.clips;
        if (clips) resolve(clips);
        else {
          poseLoading = null;
          resolve(null);
        }
      };
      s.onerror = () => {
        s.remove();
        poseLoading = null;
        resolve(null);
      };
      document.body.appendChild(s);
    });
    return poseLoading;
  }
  var suitNoFromModels2 = suitNoFromModels;
  function pickCastClip2(clips, roleId, suit) {
    return pickCastClip(clips, roleId, suit);
  }
  function startSkill(skillId, card) {
    const clips = window.AVATAR_POSES && window.AVATAR_POSES.clips;
    if (!clips || !curRole || !bones) return;
    const frames = pickCastClip2(clips, curRole, curSuitNo);
    if (!frames || frames.length < 2) {
      toast("该角色暂无可用动作");
      return;
    }
    if (playingCard) playingCard.classList.remove("playing");
    playingCard = card;
    if (card) card.classList.add("playing");
    startAnim(frames);
    const def = SK.skills && SK.skills[String(skillId)];
    toast("播放动作" + (def && def.n ? "：" + def.n : ""));
  }
  function playSkill(card, skillId) {
    if (!curRole) return;
    const clips = window.AVATAR_POSES && window.AVATAR_POSES.clips;
    if (clips) {
      startSkill(skillId, card);
      return;
    }
    pendingSkill = { id: skillId, card };
    toast("动作数据加载中…");
    loadPoses().then((loaded) => {
      if (!loaded) {
        if (pendingSkill) {
          pendingSkill = null;
          toast("动作数据加载失败");
        }
        return;
      }
      const p = pendingSkill;
      pendingSkill = null;
      if (p && curRole && inner && bones) startSkill(p.id, p.card);
    });
  }
  var tab = "roles";
  var selSkin = 0;
  var curRole = null;
  function parseHash() {
    curRole = parseRoleHash(location.hash || "", ROLES);
  }
  var backBtn = $("back");
  if (backBtn)
    backBtn.onclick = () => {
      if (curRole) history.back();
      else if (history.length > 1) history.back();
      else location.href = "list.html#home";
    };
  window.addEventListener("hashchange", () => {
    render();
  });
  var cfRole = null;
  function openConfirm(rid) {
    const r = ROLES[rid];
    if (!r) return;
    cfRole = rid;
    const cfName = $("cfName");
    if (cfName) cfName.textContent = r[0];
    const cfIcon = $("cfIcon");
    if (cfIcon) cfIcon.src = ICONS[rid] || "";
    const cfWrap = $("cfWrap");
    if (cfWrap) cfWrap.hidden = false;
  }
  var cfCancelBtn = $("cfCancel");
  if (cfCancelBtn)
    cfCancelBtn.onclick = () => {
      const w = $("cfWrap");
      if (w) w.hidden = true;
      cfRole = null;
    };
  var cfWrapEl = $("cfWrap");
  if (cfWrapEl)
    cfWrapEl.onclick = (e) => {
      if (e.target === cfWrapEl) {
        cfWrapEl.hidden = true;
        cfRole = null;
      }
    };
  var cfOkBtn = $("cfOk");
  if (cfOkBtn)
    cfOkBtn.onclick = () => {
      const rid = cfRole;
      const w = $("cfWrap");
      if (w) w.hidden = true;
      cfRole = null;
      if (rid != null) {
        selSkin = 0;
        location.hash = "role=" + rid;
      }
    };
  function renderRoleList() {
    return roleListHtml(ROLES, ICONS, esc);
  }
  function renderSkillList() {
    return skillListHtml(SK, esc);
  }
  var viewerFull = false;
  function setViewerFull(on) {
    const box = document.getElementById("viewerBox");
    viewerFull = on;
    if (box) box.classList.toggle("full", on);
    try {
      const A = window.Android;
      if (A && A.setOrientation) A.setOrientation(on ? "sensor" : "portrait");
    } catch (e) {
    }
    setTimeout(() => {
      try {
        resizeViewer();
      } catch (e) {
      }
    }, 60);
    setTimeout(() => {
      try {
        resizeViewer();
      } catch (e) {
      }
    }, 320);
  }
  window.czrBack = function() {
    const cw = document.getElementById("cfWrap");
    if (cw && !cw.hidden) {
      cw.hidden = true;
      cfRole = null;
      return true;
    }
    if (viewerFull) {
      setViewerFull(false);
      return true;
    }
    if (curRole) {
      history.back();
      return true;
    }
    return false;
  };
  var lastDetailRid = "";
  function renderDetail(app, rid, r) {
    if (lastDetailRid !== rid) {
      lastDetailRid = rid;
      selSkin = 0;
    }
    const info = roleSkins(rid, ROLES, CLOTHES);
    const wm = /[#&]wear=([\d,]+)/.exec(location.hash || "");
    if (wm) {
      const ids = wm[1].split(",").map((x) => Number(x)).filter((n) => n && CLOTHES[n] && CLOTHES[n][2]);
      const models = ids.map((n) => CLOTHES[n][2]);
      const im = /[#&]item=(\d+)/.exec(location.hash || "");
      if (im) {
        const items = (window.WARDROBE || {}).items || {};
        const it = items[im[1]];
        if (it && it[1]) models.push(it[1]);
      }
      if (models.length) {
        info.skins.push({ name: "衣柜试穿", models });
        selSkin = info.skins.length - 1;
      }
    }
    if (selSkin >= info.skins.length) selSkin = 0;
    const skillIds = roleSkillIds(rid, SK);
    app.innerHTML = detailHtml(r, selSkin, info.skins, skillIds, SK, esc);
    app.querySelectorAll("[data-skin]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.skin);
        if (i === selSkin) return;
        selSkin = i;
        app.querySelectorAll("[data-skin]").forEach((x) => x.classList.toggle("on", Number(x.dataset.skin) === selSkin));
        showModel(info.skins[selSkin].models);
      };
    });
    app.querySelectorAll(".skill-card.playable[data-skill]").forEach((c) => {
      c.onclick = () => playSkill(c, c.dataset.skill || "");
    });
    pendingSkill = null;
    initViewer();
    showModel(info.skins[selSkin].models);
    tryIdle();
    const dlBtn = document.getElementById("dlModel");
    if (dlBtn) dlBtn.onclick = () => {
      void downloadCurrentModel();
    };
    const vbox = document.getElementById("viewerBox");
    if (vbox) {
      let lastTap = 0, lastX = 0, lastY = 0;
      const tap = (e) => {
        const t = e.changedTouches && e.changedTouches[0];
        const x = e.clientX != null ? e.clientX : t ? t.clientX : 0;
        const y = e.clientY != null ? e.clientY : t ? t.clientY : 0;
        const now = Date.now();
        if (now - lastTap < 340 && Math.abs(x - lastX) < 26 && Math.abs(y - lastY) < 26) {
          lastTap = 0;
          setViewerFull(!viewerFull);
        } else {
          lastTap = now;
          lastX = x;
          lastY = y;
        }
      };
      vbox.addEventListener("click", tap);
      vbox.addEventListener("pointermove", (e) => {
        if (e.buttons) lastTap = 0;
      });
    }
    const exitBtn = document.getElementById("viewerExit");
    if (exitBtn) exitBtn.onclick = (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      setViewerFull(false);
    };
  }
  function bytesToB64(bytes) {
    let bin = "";
    const chunk = 32768;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(bin);
  }
  var dlBusy = false;
  async function downloadCurrentModel() {
    if (dlBusy) return;
    if (!curRole) return;
    const rid = curRole;
    const info = roleSkins(rid, ROLES, CLOTHES);
    const sk = info.skins[selSkin] || info.skins[0];
    if (!sk || !sk.models.length) {
      toast("该皮肤暂无模型可下载");
      return;
    }
    const modelsSnap = sk.models.slice();
    const skinName = sk.name;
    const suitSnap = suitNoFromModels2(modelsSnap);
    dlBusy = true;
    toast("正在打包模型…");
    try {
      const loaded = await Promise.all(modelsSnap.map((n) => loadModel(n)));
      const models = {};
      modelsSnap.forEach((n, i) => {
        if (loaded[i] && window.REPLAY_MODELS[n]) models[n] = window.REPLAY_MODELS[n];
      });
      const r = ROLES[rid];
      const out = {
        format: "czr-model-v1",
        about: "浮光超自然工具箱 · 资料库导出的角色建模。models[模型名] = { parts:[[顶点Float32 base64, 索引Uint32 base64, [[起始,数量,材质ID]…]]…], images:{材质ID: 贴图dataURL}, kind: 2/3/5/7=带骨骼蒙皮(每顶点13浮点: pos3+uv2+骨索引4+权重4) }",
        role: { id: rid, name: r ? r[0] : rid },
        skin: skinName,
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        models
      };
      const clips = window.AVATAR_POSES && window.AVATAR_POSES.clips;
      if (clips) {
        const key = pickCastClipName(rid, suitSnap, (k) => !!clips[k]);
        if (key && clips[key]) out.clips = { [key]: clips[key], _note: "30fps，每帧 83 个浮点数：根位移 xyz + 20 根骨骼四元数" };
      }
      const json = JSON.stringify(out);
      const fname = "浮光模型-" + (r ? r[0] : rid) + "-" + skinName + ".json";
      if (typeof window.Android !== "undefined" && window.Android.saveModel) {
        window.Android.saveModel(fname, bytesToB64(new TextEncoder().encode(json)));
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = fname;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2e3);
        toast("已下载 " + fname);
      }
    } catch (e) {
      toast("打包失败：" + (e && e.message ? e.message : e));
    } finally {
      dlBusy = false;
    }
  }
  window.onModelSaved = (ok, msg) => {
    toast(msg || (ok ? "已保存" : "保存失败"));
  };
  function render() {
    parseHash();
    const app = $("app");
    const back = $("back");
    const h1 = $("h1");
    if (back) back.textContent = curRole ? "‹ 角色" : "‹ 工具箱";
    if (curRole) {
      const r = ROLES[curRole];
      if (h1) h1.textContent = r[0];
      if (app) renderDetail(app, curRole, r);
      return;
    }
    if (viewerFull) {
      viewerFull = false;
      try {
        const A = window.Android;
        if (A && A.setOrientation) A.setOrientation("portrait");
      } catch (e) {
      }
    }
    try {
      const m = window.REPLAY_MODELS;
      if (m) for (const k in m) delete m[k];
      geoBank.clear();
      for (const k in loading) delete loading[k];
    } catch (e) {
    }
    resetPose();
    pendingSkill = null;
    if (h1) h1.textContent = "资料库";
    if (app) {
      app.innerHTML = tabsHtml(tab) + (tab === "roles" ? renderRoleList() : renderSkillList());
      app.querySelectorAll("[data-tab]").forEach((b) => {
        b.onclick = () => {
          tab = b.dataset.tab;
          render();
        };
      });
      app.querySelectorAll("[data-role]").forEach((b) => {
        b.onclick = () => openConfirm(b.dataset.role || "");
      });
    }
  }
  render();
  window.CZR_AI = {
    version: 1,
    page: "codex",
    state: () => ({ page: "codex", role: curRole, fullscreen: viewerFull }),
    openRole: (id) => {
      const k = String(id);
      if (!ROLES[k]) return false;
      if (viewerFull) setViewerFull(false);
      selSkin = 0;
      location.hash = "#role=" + k;
      return true;
    },
    toList: () => {
      location.hash = "";
      return true;
    },
    exitFull: () => {
      setViewerFull(false);
      return true;
    }
  };
})();
