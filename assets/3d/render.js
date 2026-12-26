"use strict";
const $ = (id) => document.getElementById(id), T = window.THREE, colors = ["#ddd", "#59cedf", "#ffbd69", "#c999ff", "#75dea0"];
const MAP_NAMES = { 80006: "古蜀遗迹", 80007: "秦陵龙宫", 80008: "云南虫谷" };
const SCENE_MAPS = [80006, 80007, 80008];
const MAP_MODULES = {
  80007: {
    global: "CZR_MAP_QINLING",
    file: "data/maps/map_qinling.js",
    label: "秦陵龙宫",
    thumb: "data/maps/map_qinling.png",
    rooms: { global: "CZR_MAP_QINLING_ROOMS", file: "data/maps/map_qinling_rooms.js" }
  },
  80008: {
    global: "CZR_MAP_YUNNAN",
    file: "data/maps/map_yunnan.js",
    label: "云南虫谷",
    thumb: "data/maps/map_yunnan.png",
    rooms: { global: "CZR_MAP_YUNNAN_ROOMS", file: "data/maps/map_yunnan_rooms.js" }
  }
};
const MAP_PRIMARY_PREFAB = { 80007: "pvp_qingshihuang_md", 80008: "yunnan_pvp" };
const mergedWorlds = {};
let baseWorld = window.WORLD;
const mapLoads = {};
function mapName(id) {
  const n = Number(id) | 0;
  return MAP_NAMES[n] || "地图 " + n;
}
function teamLabel(t) {
  const n = Number(t) | 0;
  return n >= 1 && n <= 4 ? "第 " + n + " 队" : "无队伍";
}
function teamColor(t) {
  const n = Number(t) | 0;
  return colors[n >= 0 && n < colors.length ? n : 0] || colors[0];
}
function isMapWorld(world) {
  if (!world) return false;
  if (world === window.CZR_MAP_QINLING || world === window.CZR_MAP_YUNNAN) return true;
  for (const k in mergedWorlds) if (mergedWorlds[k].world === world) return true;
  return false;
}
function mergeWorld(n, main, rooms) {
  if (!rooms || !rooms.models) return main;
  const hit = mergedWorlds[n];
  if (hit && hit.main === main && hit.rooms === rooms) return hit.world;
  const models = { ...rooms.models || {}, ...main.models || {} };
  const world = {
    ...main,
    models,
    textures: { ...rooms.textures || {}, ...main.textures || {} },
    normals: { ...rooms.normals || {}, ...main.normals || {} },
    terrainUV: main.terrainUV && main.terrainUV.length ? main.terrainUV : rooms.terrainUV || [],
    sky: { ...rooms.sky || {}, ...main.sky || {} },
    water: { ...rooms.water || {}, ...main.water || {} },
    ids: { ...rooms.ids || {}, ...main.ids || {} },
    prefabs: rooms.prefabs || main.prefabs
  };
  const preferred = MAP_PRIMARY_PREFAB[n];
  if (preferred && models[preferred]) world.prefab = preferred;
  else if (main.prefab && models[main.prefab]) world.prefab = main.prefab;
  mergedWorlds[n] = { main, rooms, world };
  return world;
}
function worldDataFor(id) {
  const n = Number(id) | 0;
  const mod = MAP_MODULES[n];
  if (mod) {
    const main = window[mod.global];
    if (!main) return null;
    return mergeWorld(n, main, mod.rooms ? window[mod.rooms.global] : null);
  }
  if (n !== 80006) return null;
  if (!baseWorld && window.WORLD && !isMapWorld(window.WORLD)) baseWorld = window.WORLD;
  return baseWorld || null;
}
function primaryModelKey(world) {
  const models = world && world.models;
  if (!models) return null;
  if (world.prefab && models[world.prefab]) return String(world.prefab);
  const keys = Object.keys(models);
  return keys.length === 1 ? keys[0] : null;
}
function clearWorldCaches() {
  for (const k in library) {
    for (const mesh of library[k] || []) {
      try {
        mesh.geometry?.dispose?.();
      } catch (e) {
      }
    }
    delete library[k];
  }
  for (const k in mats) {
    try {
      mats[k]?.dispose?.();
    } catch (e) {
    }
    delete mats[k];
  }
  for (const k in tex) {
    try {
      tex[k]?.dispose?.();
    } catch (e) {
    }
    delete tex[k];
  }
  if (typeof atmosphere !== "undefined" && atmosphere?.dome?.material?.uniforms?.star && WORLD?.textures) {
    const starKey = WORLD.textures.PVP_SkyStar01_D ? "PVP_SkyStar01_D" : WORLD.textures.land0 ? "land0" : "";
    if (starKey) atmosphere.dome.material.uniforms.star.value = texOf(starKey);
  }
}
function selectWorld(id) {
  const world = worldDataFor(id);
  if (!world || !world.models) return null;
  if (window.WORLD !== world) {
    window.WORLD = world;
    clearWorldCaches();
  }
  return world;
}
function loadMapScript(file, globalName, fail) {
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = file;
    sc.async = true;
    sc.onload = () => {
      sc.remove();
      if (window[globalName]) resolve();
      else reject(Error(fail + "（" + file + " 未提供 " + globalName + "）"));
    };
    sc.onerror = () => {
      sc.remove();
      reject(Error(fail + "（" + file + " 加载失败）"));
    };
    (document.head || document.body || document.documentElement).append(sc);
  });
}
function loadMapWorld(id) {
  const n = Number(id) | 0;
  const mod = MAP_MODULES[n];
  if (!mod) return Promise.resolve();
  const rooms = mod.rooms;
  if (window[mod.global] && (!rooms || window[rooms.global])) return Promise.resolve();
  if (!mapLoads[n]) {
    mapLoads[n] = (async () => {
      if (!window[mod.global]) {
        try {
          await loadMapScript(mod.file, mod.global, "暂缺 " + mod.label + " 场景模型");
        } catch (err) {
          delete mapLoads[n];
          throw err;
        }
      }
      if (rooms && !window[rooms.global]) {
        try {
          await loadMapScript(rooms.file, rooms.global, "暂缺 " + mod.label + " 子图模型");
        } catch (err) {
          console.warn(err);
        }
      }
    })();
  }
  return mapLoads[n];
}
function setFloorMap(id) {
  const n = Number(id) | 0;
  const mod = MAP_MODULES[n];
  const fallback = mod ? mod.thumb : "";
  try {
    delete floorMap.dataset.fallback;
  } catch (e) {
  }
  floorMap.onerror = () => {
    if (fallback && !floorMap.dataset.fallback) {
      floorMap.dataset.fallback = "1";
      floorMap.src = fallback;
    } else {
      floorMap.onerror = null;
    }
  };
  floorMap.src = "data/floor" + n + ".png";
}
window.CZR_SQUAD = {
  maps: MAP_NAMES,
  sceneMaps: SCENE_MAPS.slice(),
  mapModules: MAP_MODULES,
  mapName,
  teamLabel,
  teamColor,
  worldFor: worldDataFor,
  selectWorld,
  loadMapWorld,
  setFloorMap
};
const clamp = (x, l, h2) => Math.max(l, Math.min(h2, x));
const ctx = $("overlay").getContext("2d"), mapCtx = $("map").getContext("2d");
let w, h, dpr, gl, scene, cam, torch, root, ray, dirty = true, mapReady = false, worldReady = false;
let mode = "third", layer = -1, zoom = 1, panX = 0, panY = 0, yaw = 0, pitch = 0, boom = 2.6, labels = true;
let freePos = new T.Vector3(0, 12, 0), freeYaw = 0, freePitch = -0.15;
const freeKeys = {};
let viewLock = true, vYaw = 0, vPitch = 0, vZoom = 1;
let active, game, time = 0, hold = false, tracks = [], actors = [], mapTargets = [], focusXY, warning = "";
const library = {}, mats = {}, tex = {}, surface = new Image(), floorMap = new Image();
surface.onload = floorMap.onload = () => dirty = true;
surface.src = "data/surface.jpg";
function resize() {
  w = $("view").clientWidth;
  h = $("view").clientHeight;
  dpr = Math.min(1.75, window.devicePixelRatio || 1);
  for (const g of [ctx, mapCtx]) {
    g.canvas.width = Math.floor(w * dpr);
    g.canvas.height = Math.floor(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (gl) {
    gl.setPixelRatio(Math.min(dpr, 1.35));
    gl.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  dirty = true;
}
function binary(str, type) {
  const s = atob(str), a = new Uint8Array(s.length);
  for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
  return new type(a.buffer);
}
function texOf(id) {
  if (!tex[id]) {
    const uri = WORLD && WORLD.textures ? WORLD.textures[id] : null;
    const m = uri ? new T.TextureLoader().load(uri, () => dirty = true) : new T.Texture();
    m.wrapS = m.wrapT = T.RepeatWrapping;
    if (id !== "SPLAT" && !id.startsWith("N_")) m.colorSpace = T.SRGBColorSpace;
    m.anisotropy = 4;
    tex[id] = m;
  }
  return tex[id];
}
function matOf(id) {
  return mats[id] ?? (mats[id] = sceneMaterial(id));
}
function partition(g) {
  const pos = g.attributes.position, index = g.index.array;
  if (index.length < 4100) return;
  const cell = index.length > 1e5 ? 24 : 5;
  const groups = /* @__PURE__ */ new Map();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const x = Math.floor((pos.getX(a) + pos.getX(b) + pos.getX(c)) / (cell * 3));
    const z = Math.floor((pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / (cell * 3));
    const key = x * 1e5 + z;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a, b, c);
  }
  const vertex = new T.Vector3();
  let start = 0;
  g.userData.regions = [];
  for (const group of groups.values()) {
    const box = new T.Box3();
    for (const i of group) box.expandByPoint(vertex.fromBufferAttribute(pos, i));
    index.set(group, start);
    g.userData.regions.push({ box, start, count: group.length });
    start += group.length;
  }
}
function collisions(objects) {
  const hits = [], localRay = new T.Ray(), inverse = new T.Matrix4(), p = new T.Vector3();
  for (const obj of objects) {
    const geo = obj.geometry, regions = geo.userData.regions;
    if (!regions) {
      obj.raycast(ray, hits);
      continue;
    }
    localRay.copy(ray.ray).applyMatrix4(inverse.copy(obj.matrixWorld).invert());
    try {
      for (const part of regions) {
        if (!part.box.containsPoint(localRay.origin) && (!localRay.intersectBox(part.box, p) || p.applyMatrix4(obj.matrixWorld).distanceTo(ray.ray.origin) > ray.far))
          continue;
        geo.setDrawRange(part.start, part.count);
        obj.raycast(ray, hits);
      }
    } finally {
      geo.setDrawRange(0, Infinity);
    }
  }
  return hits.sort((a, b) => a.distance - b.distance)[0];
}
function partsOf(id) {
  if (library[id]) return library[id];
  const model = WORLD.models[id];
  const items = [];
  for (const [tid, vertices, index] of model.parts) {
    const packed = binary(vertices, Float32Array), v = new Float32Array(packed.length / 5 * 3), uv = new Float32Array(packed.length / 5 * 2);
    for (let i = 0, j = 0, k = 0; i < packed.length; i += 5) {
      v[j++] = packed[i];
      v[j++] = packed[i + 1];
      v[j++] = -packed[i + 2];
      uv[k++] = packed[i + 3];
      uv[k++] = packed[i + 4];
    }
    const g = new T.BufferGeometry();
    g.setIndex(new T.BufferAttribute(binary(index, Uint32Array), 1));
    g.setAttribute("position", new T.BufferAttribute(v, 3));
    g.setAttribute("uv", new T.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    partition(g);
    const mesh = new T.Mesh(g, matOf(tid));
    mesh.name = tid;
    mesh.castShadow = tid !== "WATER";
    mesh.receiveShadow = tid !== "WATER";
    items.push(mesh);
  }
  return library[id] = items;
}
function initGL() {
  gl = new T.WebGLRenderer({
    canvas: $("scene"),
    antialias: true,
    alpha: false,
    powerPreference: "high-performance"
  });
  if (gl.debug) gl.debug.checkShaderErrors = false;
  scene = new T.Scene();
  cam = new T.PerspectiveCamera(70, w / h, 0.055, 750);
  ray = new T.Raycaster();
  scene.background = new T.Color(10007747);
  scene.fog = new T.FogExp2(10007747, 6e-3);
  const sun = new T.DirectionalLight(16773853, 2.25);
  sun.position.set(-70, 110, 25);
  const sky = new T.HemisphereLight(14807039, 11051158, 1.8);
  scene.add(sun, sky);
  torch = new T.PointLight(16772311, 38, 22, 1.5);
  scene.add(torch);
  scene.userData = { sun, sky };
  installEnvironment(sun);
  resize();
}
function explorer(color) {
  const body = new T.Group();
  const mat = (c) => new T.MeshLambertMaterial({ color: c });
  const teamM = mat(color), darkM = mat(2765887), bootM = mat(1515043), faceM = mat(10143695);
  const add = (geo, m, parent, x, y, z, sx, sy, sz) => {
    const mesh = new T.Mesh(geo, m);
    mesh.position.set(x, y, z);
    if (sx != null) mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  };
  const ball = new T.SphereGeometry(0.5, 12, 10);
  const cyl = new T.CylinderGeometry(0.5, 0.5, 1, 8);
  const box = new T.BoxGeometry(1, 1, 1);
  add(ball, teamM, body, 0, 1.72, 0, 0.24, 0.26, 0.24);
  add(box, faceM, body, 0, 1.73, -0.115, 0.13, 0.035, 0.03);
  add(cyl, darkM, body, 0, 1.56, 0, 0.06, 0.1, 0.06);
  add(cyl, teamM, body, 0, 1.32, 0, 0.2, 0.46, 0.13);
  add(box, darkM, body, 0, 1.06, 0, 0.2, 0.09, 0.14);
  add(box, darkM, body, 0, 1.13, 0, 0.22, 0.05, 0.16);
  const limbs = [];
  for (const sign of [-1, 1]) {
    const leg = new T.Group();
    leg.position.set(sign * 0.09, 1.04, 0);
    body.add(leg);
    add(cyl, darkM, leg, 0, -0.25, 0, 0.09, 0.5, 0.09);
    const boot = add(box, bootM, leg, 0, -0.52, -0.04, 0.11, 0.09, 0.19);
    const arm = new T.Group();
    arm.position.set(sign * 0.2, 1.49, 0);
    body.add(arm);
    add(cyl, teamM, arm, 0, -0.2, 0, 0.075, 0.42, 0.075);
    add(ball, darkM, arm, 0, -0.43, 0, 0.09, 0.09, 0.09);
    limbs.push({ sign, leg, arm, boot });
  }
  body.userData = { limbs };
  return body;
}
function buildWorld() {
  if (!T || !game) throw Error("三维场景不可用");
  const mid = Number(game.map) | 0;
  const mname = mapName(mid);
  if (game.mode !== 10006) throw Error("当前玩法（模式 " + game.mode + "）暂缺三维场景模型，仅支持四队对抗（10006）");
  if (![80006, 80007, 80008].includes(mid))
    throw Error(mname + "（" + mid + "）不是四队对抗地图，仅支持 古蜀遗迹 80006 / 秦陵龙宫 80007 / 云南虫谷 80008");
  if (SCENE_MAPS.indexOf(mid) < 0) throw Error("暂缺 " + mname + " 四队场景模型");
  const world = selectWorld(mid);
  if (!world || !world.models)
    throw Error("暂缺 " + mname + " 场景模型数据（" + (MAP_MODULES[mid]?.file || "data/world.js") + " 未加载），三维场景不可用");
  let layoutModels = 0, matchedModels = 0;
  for (const row of game.layout || []) {
    if (!row || !row[0]) continue;
    layoutModels++;
    if (world.models[row[0]]) matchedModels++;
  }
  const fallbackKey = primaryModelKey(world);
  if (layoutModels && !matchedModels && !fallbackKey)
    throw Error("暂缺 " + mname + " 三维场景模型（录像 layout 与场景模型不匹配）");
  if (!gl) initGL();
  if (root) {
    scene.remove(root);
    for (const a of actors) releaseBody(a);
  }
  root = new T.Group();
  scene.add(root);
  tracks = [];
  actors = [];
  const rot = new T.Euler();
  for (const [id, x, y, z, rx, ry, rz, sx, sy, sz] of [[0, 0, 0, 0, 0, 0, 0, 1, 1, 1], ...game.layout]) {
    if (!world.models[id]) continue;
    const obj = new T.Group();
    obj.position.set(x, y, -z);
    obj.rotation.copy(rot.set(-rx * Math.PI / 180, -ry * Math.PI / 180, rz * Math.PI / 180, "YXZ"));
    obj.scale.set(sx, sy, sz);
    for (const part of partsOf(id)) obj.add(part.clone());
    const box = world.models[id].box;
    const reach = Math.max(...box.flat().map(Math.abs)) * 1.42;
    root.add(obj);
    tracks.push({ obj, id, inside: y < -150, x, z, reach });
  }
  if (!matchedModels && fallbackKey) {
    const model = world.models[fallbackKey];
    const obj = new T.Group();
    for (const part of partsOf(fallbackKey)) obj.add(part.clone());
    const box = model.box;
    const reach = box ? Math.max(...box.flat().map(Math.abs)) * 1.42 : 40;
    root.add(obj);
    tracks.push({ obj, id: fallbackKey, inside: false, x: 0, z: 0, reach });
  }
  for (const p of game.players) {
    const obj = buildBody(p);
    root.add(obj);
    actors.push(obj);
  }
  root.updateMatrixWorld(true);
  prepareLighting();
  worldReady = true;
}
function resetCamera() {
  yaw = pitch = panX = panY = 0;
  zoom = 1;
  layer = -1;
  boom = CAM_TP_DIST;
  vYaw = 0;
  vPitch = 0;
  vZoom = 1;
  if (mode === "free" && active?.state) {
    const q = active.state;
    const cp = Math.cos(q.tilt);
    const dx = Math.sin(q.angle) * cp, dy = Math.sin(q.tilt), dz = Math.cos(q.angle) * cp;
    freePos.set(q.x - dx * 4.5, q.y + 1.62 - dy * 4.5, -q.z + dz * 4.5);
    freeYaw = q.angle;
    freePitch = q.tilt;
  }
  dirty = true;
}
function updateFreeCamera(dt) {
  if (mode !== "free" || !game) return;
  const f = (freeKeys.forward ? 1 : 0) - (freeKeys.back ? 1 : 0);
  const r = (freeKeys.right ? 1 : 0) - (freeKeys.left ? 1 : 0);
  const u = (freeKeys.up ? 1 : 0) - (freeKeys.down ? 1 : 0);
  if (!f && !r && !u) return;
  const speed = (freeKeys.fast ? 24 : 9) * dt;
  const cp = Math.cos(freePitch);
  const fx = Math.sin(freeYaw) * cp, fy = Math.sin(freePitch), fz = -Math.cos(freeYaw) * cp;
  const rx = Math.cos(freeYaw), rz = Math.sin(freeYaw);
  freePos.x += (fx * f + rx * r) * speed;
  freePos.y += (fy * f + u) * speed;
  freePos.z += (fz * f + rz * r) * speed;
  freePos.y = clamp(freePos.y, -480, 420);
  dirty = true;
}
function currentPoint(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    let mid = lo + hi >>> 1;
    if (list[mid][0] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
function sample(p) {
  const k = currentPoint(p.pos, time), i = currentPoint(p.look, time);
  if (k < 0) {
    p.state = null;
    return;
  }
  let a = p.pos[k], b = p.pos[k + 1], x = a[1] * 1e-3, y = a[2] * 1e-3, z = a[3] * 1e-3, vel = 0, vx = 0, vy = 0, vz = 0;
  if (b && b[0] - a[0] <= 350 && Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) < 5500) {
    const f = (time - a[0]) / (b[0] - a[0]);
    vx = (b[1] - a[1]) / (b[0] - a[0]);
    vy = (b[2] - a[2]) / (b[0] - a[0]);
    vz = (b[3] - a[3]) / (b[0] - a[0]);
    vel = Math.hypot(vx, vz);
    x += (b[1] - a[1]) * f * 1e-3;
    y += (b[2] - a[2]) * f * 1e-3;
    z += (b[3] - a[3]) * f * 1e-3;
  }
  let li = i;
  if (li < 0 && p.look && p.look.length) li = 0;
  let u = p.look && p.look[li] || [0, 0, 0, 1], v = li >= 0 ? p.look[li + 1] : null, dx = u[1], dy = u[2], dz = u[3];
  if (li >= 0 && v && v[0] - u[0] < 300) {
    const f = (time - u[0]) / (v[0] - u[0]);
    dx += (v[1] - dx) * f;
    dy += (v[2] - dy) * f;
    dz += (v[3] - dz) * f;
  }
  const hp = p.hp[currentPoint(p.hp, time)], energy = p.energy[currentPoint(p.energy, time)];
  p.state = {
    x,
    y,
    z,
    angle: Math.atan2(dx, dz),
    tilt: Math.max(-1.55, Math.min(1.55, Math.atan2(dy, Math.hypot(dx, dz)))),
    vel,
    vx,
    vy,
    vz,
    age: time - a[0],
    inside: y < -150,
    hp,
    h: hp?.[1],
    max: hp?.[5] || 100,
    energy,
    aimAge: time - u[0],
    ended: time > p.last + 2e3
  };
}
function isPossessing(p) {
  if (!p || p.role !== 8 || !p.state) return false;
  if (p._possT === time) return p._poss;
  const q = p.state;
  let res = false;
  if (!q.ended && q.h !== 0) {
    for (const o of game.players) {
      if (o === p) continue;
      const s = o.state;
      if (!s || s.ended || s.h === 0 || s.inside !== q.inside) continue;
      if (Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) < 0.25) {
        res = true;
        break;
      }
    }
  }
  p._possT = time;
  p._poss = res;
  return res;
}
window.isPossessing = isPossessing;
const CAM_TP_DIST = 2.6, CAM_TP_HEIGHT = 1.55, CAM_TP_SHOULDER = 0.35, CAM_FP_FOV = 70, CAM_TP_FOV = 62, CAM_BLEND_MS = 250;
let camBlend = 1, camBlendFrom = 1, camBlendTo = 1, camBlendStart = 0, camLastTick = 0;
function cameraBlendAt(now) {
  if (!camBlendStart) return camBlendTo;
  const t = clamp((now - camBlendStart) / CAM_BLEND_MS, 0, 1);
  return camBlendFrom + (camBlendTo - camBlendFrom) * t;
}
function cameraModeChanged(toTp) {
  const now = performance.now();
  camBlendFrom = cameraBlendAt(now);
  camBlendTo = toTp ? 1 : 0;
  camBlendStart = now;
  camLastTick = 0;
  dirty = true;
}
function sceneTick(now) {
  if (!game || mode === "map" || mode === "free") return false;
  if (camBlendStart) {
    camBlend = cameraBlendAt(now);
    if (now - camBlendStart >= CAM_BLEND_MS) {
      camBlend = camBlendFrom = camBlendTo;
      camBlendStart = 0;
    }
    return true;
  }
  const fpBreath = mode === "first";
  const override = typeof animOverrideActive === "function" && animOverrideActive();
  if ((fpBreath || override) && now - camLastTick > 33) {
    camLastTick = now;
    return true;
  }
  return false;
}
function draw3D(s) {
  const { x, y, z, inside, angle, tilt } = s;
  const theta = mode === "free" ? freeYaw : angle + (viewLock ? 0 : vYaw), phi = mode === "free" ? freePitch : clamp(tilt + (viewLock ? 0 : vPitch), -1.55, 1.55);
  const dir = new T.Vector3(Math.sin(theta) * Math.cos(phi), Math.sin(phi), -Math.cos(theta) * Math.cos(phi));
  const here = new T.Vector3(x, y + 1.62, -z);
  const near = [];
  const viewLim = inside ? 37 : 230, nearLim = boom * (viewLock ? 1 : vZoom) + 3;
  const nowMs = performance.now();
  camBlend = clamp(cameraBlendAt(nowMs), 0, 1);
  const blend = mode === "free" ? 1 : camBlend;
  const desiredFov = mode === "free" ? CAM_TP_FOV : CAM_FP_FOV + (CAM_TP_FOV - CAM_FP_FOV) * blend;
  if (Math.abs(cam.fov - desiredFov) > 0.01) {
    cam.fov = desiredFov;
    cam.updateProjectionMatrix();
  }
  for (const t of tracks) {
    const dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz;
    const vis = t.inside === inside && d2 < (viewLim + t.reach) * (viewLim + t.reach);
    t.obj.visible = vis;
    if (vis && t.id !== 10170) {
      const nl = nearLim + t.reach;
      if (d2 < nl * nl) {
        for (const child of t.obj.children)
          if (!/leaf|^WATER$/i.test(child.name)) near.push(child);
      }
    }
  }
  const rightV = new T.Vector3(Math.cos(theta), 0, Math.sin(theta));
  const back = dir.clone().negate();
  const fpPos = new T.Vector3(x, y + CAM_TP_HEIGHT, -z);
  const actIdx = game.players.indexOf(active);
  const actBody = actIdx >= 0 ? actors[actIdx] : null;
  if ((mode === "first" || blend < 0.999) && actBody && actBody.userData.bones) {
    actBody.position.set(x, y, -z);
    actBody.rotation.y = -angle;
    moveBody(actBody, active, s);
    actBody.updateWorldMatrix(true, true);
    actBody.userData.bones[4].getWorldPosition(fpPos);
    fpPos.y += 0.08;
  }
  const bt = nowMs * 1e-3;
  fpPos.addScaledVector(rightV, Math.sin(bt * 0.86 + 0.6) * 6e-3);
  fpPos.addScaledVector(dir, Math.sin(bt * 1.55 + 0.4) * 6e-3);
  fpPos.y += Math.sin(bt * 1.55) * 0.012 + Math.sin(bt * 0.72) * 4e-3;
  const pivot = new T.Vector3(x, y + CAM_TP_HEIGHT, -z);
  let tpLen = 0;
  const tpPos = new T.Vector3();
  if (mode !== "free") {
    const bd = (boom || CAM_TP_DIST) * (viewLock ? 1 : vZoom);
    ray.set(pivot, back);
    ray.near = 0.04;
    ray.far = bd + 0.18;
    tpLen = bd;
    const hit = collisions(near);
    if (hit) tpLen = Math.max(0.3, hit.distance - 0.18);
    tpPos.copy(pivot).addScaledVector(back, tpLen).addScaledVector(rightV, CAM_TP_SHOULDER);
  }
  let length = 0;
  if (mode === "free") {
    cam.position.copy(freePos);
    const cp = Math.cos(freePitch);
    const fdir = new T.Vector3(Math.sin(freeYaw) * cp, Math.sin(freePitch), -Math.cos(freeYaw) * cp);
    cam.lookAt(freePos.clone().addScaledVector(fdir, 10));
    updateLighting(s, freePos, fdir);
    length = Math.max(1, freePos.distanceTo(here));
  } else {
    const pos = fpPos.clone().lerp(tpPos, blend);
    cam.position.copy(pos);
    cam.lookAt(pos.x + dir.x * 14, pos.y + dir.y * 14, pos.z + dir.z * 14);
    updateLighting(s, here, dir);
    length = tpLen * blend;
  }
  for (let i = 0; i < game.players.length; i++) {
    const p = game.players[i];
    const a = actors[i], q = p.state;
    a.visible = !!q && q.inside === inside && !isPossessing(p) && (p === active ? length > 0.61 : !q.ended && q.h !== 0 && q.age < 15e3 && Math.hypot(x - q.x, y - q.y, z - q.z) > 0.5 && Math.hypot(cam.position.x - q.x, cam.position.y - q.y - 1.5, cam.position.z + q.z) > 0.55);
    if (!a.visible) continue;
    a.position.set(q.x, q.y, -q.z);
    a.rotation.y = -q.angle;
    moveBody(a, p, q);
    const cdx = q.x - x, cdz = q.z - z;
    updateContact(a, q, near, p === active || cdx * cdx + cdz * cdz < 25);
  }
  gl.render(scene, cam);
  firstItem(s);
  if (window.CZR_ANALYSIS) window.CZR_ANALYSIS.draw3D(s);
  if (labels) {
    const an = window.CZR_ANALYSIS && window.CZR_ANALYSIS.show;
    const showBars = !an || an.bars !== false;
    const showDist = !an || an.dist !== false;
    const occ = [];
    const pv = new T.Vector3();
    const distRef = mode === "free" ? { x: cam.position.x, y: cam.position.y, z: -cam.position.z } : s;
    for (const p of game.players) {
      if (isPossessing(p)) continue;
      const q = p.state;
      if (!q || q.age > 6e4) continue;
      const sel = p === active;
      if (sel && !showBars) continue;
      const v = pv.set(q.x, q.y + 2.55, -q.z).project(cam);
      if (!(v.z > 0 && v.z < 1)) continue;
      if (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      const sx = (1 + v.x) * w / 2;
      let sy = (1 - v.y) * h / 2;
      if (!sel) {
        for (let i = 0; i < 5 && occ.some(([ox, oy]) => Math.abs(ox - sx) < 96 && Math.abs(oy - sy) < 30); i++)
          sy -= 30;
        occ.push([sx, sy]);
      }
      drawNameplate3D(sx, sy, p, q, sel, showBars, showDist, distRef);
    }
  }
  try {
    const stG = window.CZR_STYLE || {};
    if (stG.aimGuide !== false && mode !== "map" && s) {
      const cx0 = w / 2, cy0 = h / 2;
      let best = null, bd = 1e9;
      const pv2 = new T.Vector3();
      for (const p of game.players) {
        if (!active || p === active || p.e === active.e || p.uid === game.own || p.team === active.team) continue;
        if (isPossessing(p)) continue;
        const q = p.state;
        if (!q || q.age > 6e4 || q.ended) continue;
        if (q.inside !== s.inside) continue;
        const v = pv2.set(q.x, q.y + 1.05, -q.z).project(cam);
        if (!(v.z > 0 && v.z < 1)) continue;
        if (Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
        const px = (1 + v.x) * w / 2, py = (1 - v.y) * h / 2;
        const d = Math.hypot(px - cx0, py - cy0);
        if (d < bd) {
          bd = d;
          best = { p, q, x: px, y: py };
        }
      }
      if (best && bd < Math.min(w, h) * 0.45) {
        const g2 = ctx;
        const colG = stG.aimGuideColor || "#ffe08a";
        g2.save();
        g2.strokeStyle = hexA2(colG, 0.6);
        g2.lineWidth = 1.4;
        g2.setLineDash([5, 4]);
        g2.beginPath();
        g2.moveTo(cx0, cy0);
        g2.lineTo(best.x, best.y);
        g2.stroke();
        g2.setLineDash([]);
        g2.fillStyle = colG;
        g2.beginPath();
        g2.arc(cx0, cy0, 2.4, 0, Math.PI * 2);
        g2.fill();
        g2.strokeStyle = hexA2(colG, 0.9);
        g2.lineWidth = 1.5;
        g2.beginPath();
        g2.arc(best.x, best.y, 3.5, 0, Math.PI * 2);
        g2.stroke();
        const showName = stG.aimGuideName !== false, showHp = stG.aimGuideHp !== false, showHeld = stG.aimGuideHeld !== false, showInv = stG.aimGuideInv !== false;
        if (showName || showHp || showHeld || showInv) {
          const bag0 = (() => {
            try {
              return bagNow(best.p);
            } catch (e) {
              return null;
            }
          })();
          const cardW2 = Math.min(238, Math.max(150, w * 0.44));
          const rows = [];
          if (showName)
            rows.push({ txt: best.p.name || "#" + best.p.e, font: 'bold 12px "Microsoft YaHei",sans-serif', color: "#f4f8fc", h: 16 });
          if (showHp) {
            const hpr = (best.q.h || 0) / (best.q.max || 100);
            rows.push({
              txt: "HP " + Math.round(best.q.h || 0) + " / " + (best.q.max || 100),
              font: "bold 11px Consolas,monospace",
              color: hpr > 0.5 ? "#63ddbe" : hpr > 0.25 ? "#ffbd69" : "#ff806e",
              h: 14
            });
          }
          if (showHeld)
            rows.push({ txt: "手持 " + (bag0 && bag0.held ? bag0.held.name : "空手"), font: '10px "Microsoft YaHei",sans-serif', color: "rgba(210,224,238,.95)", h: 13 });
          if (showInv) {
            const invParts = (bag0 ? bag0.items : []).map((o, i) => o ? i + 1 + "." + o.name : "").filter(Boolean);
            const invTxt = "装备栏 " + (invParts.length ? invParts.join(" ") : "—");
            const wrapW = cardW2 - 18;
            g2.font = '9.5px "Microsoft YaHei",sans-serif';
            let curLine = "";
            const invLines = [];
            for (const ch of invTxt) {
              if (g2.measureText(curLine + ch).width > wrapW && curLine) {
                invLines.push(curLine);
                curLine = ch;
              } else curLine += ch;
            }
            if (curLine) invLines.push(curLine);
            for (const ln of invLines) rows.push({ txt: ln, font: '9.5px "Microsoft YaHei",sans-serif', color: "rgba(190,205,222,.92)", h: 12 });
          }
          let cardH2 = 8;
          for (const r0 of rows) cardH2 += r0.h;
          const cardX = 10;
          const cardY = Math.max(46, Math.min(h - cardH2 - 10, h / 2 - cardH2 / 2));
          g2.fillStyle = "rgba(8,13,20,.74)";
          rrPath(g2, cardX, cardY, cardW2, cardH2, 9);
          g2.fill();
          g2.strokeStyle = hexA2(colG, 0.45);
          g2.lineWidth = 1;
          rrPath(g2, cardX, cardY, cardW2, cardH2, 9);
          g2.stroke();
          g2.textAlign = "left";
          g2.textBaseline = "middle";
          let ty2 = cardY + 8;
          for (const r0 of rows) {
            g2.font = r0.font;
            g2.fillStyle = r0.color;
            g2.fillText(r0.txt, cardX + 9, ty2 + r0.h / 2);
            ty2 += r0.h;
          }
        }
        g2.restore();
      }
    }
  } catch (e) {
  }
  drawSkillFx(s);
  if (window.CZR_ANALYSIS && window.CZR_ANALYSIS.data && active) {
    try {
      const A = window.CZR_ANALYSIS.data;
      const ai = game.players.indexOf(active);
      const actor = actors[ai];
      if (A.shots && A.shots.length) {
        let sh = null;
        for (const x2 of A.shots) if (!x2.melee && x2.shooter === active.e && x2.t <= time && time - x2.t <= 500) sh = x2;
        if (sh && sh.bulletsInfo && sh.bulletsInfo[0] && sh.aimDir) {
          const b0 = sh.bulletsInfo[0].dir;
          const dot = b0[0] * sh.aimDir[0] + b0[1] * sh.aimDir[1] + b0[2] * sh.aimDir[2];
          const ang = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
          ctx.save();
          ctx.font = "bold 12px system-ui,sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#ffe08a";
          ctx.shadowColor = "#000";
          ctx.shadowBlur = 4;
          ctx.fillText("弹道 ↔ 视角中心 " + ang.toFixed(1) + "°", w / 2, 36);
          ctx.restore();
        }
      }
    } catch (e) {
    }
  }
  if (mode === "free" || mode === "map") return;
  drawCrosshair3D();
}
function drawCrosshair3D() {
  let held = null;
  try {
    held = bagNow(active).held;
  } catch (e) {
  }
  const id = held ? held.id : 0;
  const cx = w * 0.5, cy = h * 0.5, g = ctx;
  const isGun = id === 400005 || id === 10205 || !!(held && held.ammo && held.ammo[2] > 1);
  g.save();
  if (isGun) {
    const r = id === 400005 ? Math.max(16, Math.min(52, h * 0.06)) : Math.max(9, Math.min(26, h * 0.03));
    g.lineWidth = 1.6;
    g.strokeStyle = "rgba(255,255,255,.9)";
    g.setLineDash([5, 4]);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(cx, cy - r - 5);
    g.lineTo(cx, cy - r - 24);
    g.moveTo(cx, cy + r + 5);
    g.lineTo(cx, cy + r + 24);
    g.moveTo(cx - r - 5, cy);
    g.lineTo(cx - r - 24, cy);
    g.moveTo(cx + r + 5, cy);
    g.lineTo(cx + r + 24, cy);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "rgba(255,255,255,.95)";
    g.beginPath();
    g.arc(cx, cy, 1.8, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = "#fff";
    g.strokeStyle = "#0009";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, 2.15, 0, 7);
    g.stroke();
    g.fill();
  }
  g.restore();
}
const _roleImgs = {};
function roleAvatar(role) {
  const k = String(role || "");
  if (!k || !window.ICONS || !window.ICONS[k]) return null;
  if (!_roleImgs[k]) {
    const im2 = new Image();
    im2.src = window.ICONS[k];
    _roleImgs[k] = im2;
  }
  const im = _roleImgs[k];
  return im.complete && im.naturalWidth ? im : null;
}
const _twCache = {};
function measureCached(g, font, txt) {
  const k = font + "|" + txt;
  if (_twCache[k] != null) return _twCache[k];
  g.font = font;
  const v = g.measureText(txt).width;
  if (Object.keys(_twCache).length > 800) for (const q in _twCache) delete _twCache[q];
  _twCache[k] = v;
  return v;
}
function hexA2(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return String(hex || "#ffe08a");
  const n = parseInt(m[1], 16);
  return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
}
function rrPath(g, x, y, w2, h2, r) {
  r = Math.min(r, w2 / 2, h2 / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w2 - r, y);
  g.quadraticCurveTo(x + w2, y, x + w2, y + r);
  g.lineTo(x + w2, y + h2 - r);
  g.quadraticCurveTo(x + w2, y + h2, x + w2 - r, y + h2);
  g.lineTo(x + r, y + h2);
  g.quadraticCurveTo(x, y + h2, x, y + h2 - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function drawNameplate3D(sx, sy, p, q, sel, showBars, showDist, s) {
  const g = ctx;
  const maxH = q.max || 100;
  const hp = Math.round(q.h || 0);
  const ratio = Math.max(0, Math.min(1, hp / maxH));
  const e = q.energy || [];
  const er = Math.max(0, Math.min(1, (e[1] || 0) / (e[2] || 100)));
  const team = teamColor(p.team);
  const st = window.CZR_STYLE || {};
  const hpCol = ratio > 0.5 ? st.hp || "#63ddbe" : ratio > 0.25 ? "#ffbd69" : "#ff806e";
  const staCol = st.stamina || "#f4c478";
  const extraLines = [];
  if (st.namePitch) {
    const pd = q.tilt * 180 / Math.PI;
    extraLines.push("俯仰 " + (pd >= 0 ? "+" : "") + pd.toFixed(0) + "°");
  }
  if (st.nameHeld || st.nameInv) {
    let b0 = null;
    try {
      b0 = bagNow(p);
    } catch (e2) {
    }
    if (st.nameHeld) extraLines.push("手持 " + (b0 && b0.held ? b0.held.name : "空手"));
    if (st.nameInv) {
      let t0 = "";
      try {
        t0 = (b0 ? b0.items : []).map((o, i) => o ? i + 1 + "." + o.name : "").filter(Boolean).join(" ");
      } catch (e2) {
      }
      extraLines.push("物品 " + (t0 || "—"));
    }
  }
  const extraH = extraLines.length ? extraLines.length * 11 + 3 : 0;
  g.save();
  if (sel) {
    if (!showBars) {
      g.restore();
      return;
    }
    let selTw = 0;
    try {
      g.font = '9px "Microsoft YaHei",sans-serif';
      for (const l of extraLines) selTw = Math.max(selTw, g.measureText(l).width);
    } catch (e2) {
    }
    const bw = Math.max(64, Math.ceil(selTw)), x = sx - bw / 2, y = sy - 8;
    g.fillStyle = "rgba(8,13,20,.78)";
    rrPath(g, x - 8, y - 16, bw + 16, 30 + extraH, 7);
    g.fill();
    g.strokeStyle = team;
    g.lineWidth = 1;
    rrPath(g, x - 8, y - 16, bw + 16, 30 + extraH, 7);
    g.stroke();
    g.font = 'bold 10.5px "Microsoft YaHei",sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#f2f8ff";
    g.fillText("HP " + hp + " / " + maxH, sx, y - 7);
    g.fillStyle = "rgba(255,255,255,.14)";
    rrPath(g, x, y, bw, 6, 3);
    g.fill();
    g.fillStyle = hpCol;
    rrPath(g, x, y, Math.max(3, bw * ratio), 6, 3);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.12)";
    rrPath(g, x, y + 9, bw, 3, 1.5);
    g.fill();
    g.fillStyle = staCol;
    rrPath(g, x, y + 9, Math.max(1, bw * er), 3, 1.5);
    g.fill();
    if (extraLines.length) {
      g.textAlign = "center";
      g.font = '9px "Microsoft YaHei",sans-serif';
      g.fillStyle = "rgba(200,214,230,.95)";
      for (let i = 0; i < extraLines.length; i++) g.fillText(extraLines[i], sx, y + 24 + i * 11);
    }
    g.restore();
    return;
  }
  let role = "";
  try {
    role = (window.WARDROBE && WARDROBE.roles[p.role] || [])[0] || "";
  } catch (e2) {
  }
  const nm = p.name || "#" + p.e;
  const distTxt = showDist ? Math.max(0, Math.round(Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z))) + "m" : "";
  const nameW = measureCached(g, 'bold 11.5px "Microsoft YaHei",sans-serif', nm);
  const roleW = role ? measureCached(g, '9.5px "Microsoft YaHei",sans-serif', "· " + role) : 0;
  g.font = '9.5px "Microsoft YaHei",sans-serif';
  const distW = distTxt ? g.measureText(distTxt).width + 4 : 0;
  const skl = window.CZR_SKILL_STATES ? window.CZR_SKILL_STATES(p, time) : [];
  const skSz = 14, skStep = skSz + 2;
  const skillW = skl.length ? skl.length * skStep + 2 : 0;
  const ar = 9;
  const cardW = Math.max(136, ar * 2 + 8 + skillW + nameW + roleW + distW + 18);
  let exFs = 9;
  if (extraLines.length) {
    try {
      g.font = '9px "Microsoft YaHei",sans-serif';
      let mw = 0;
      for (const l of extraLines) mw = Math.max(mw, g.measureText(l).width);
      const maxW = Math.max(80, cardW - 16);
      if (mw > maxW) exFs = Math.max(5.5, Math.round(9 * maxW / mw * 10) / 10);
    } catch (e2) {
    }
  }
  const exLineH = exFs + 2.4;
  const exBlockH = extraLines.length ? Math.ceil(exLineH * extraLines.length) + 4 : 0;
  const cardH = (showBars ? 40 : 22) + exBlockH;
  const bx = sx - cardW / 2, by = sy - (showBars ? 26 : 10);
  g.globalAlpha = q.ended ? 0.72 : 1;
  g.fillStyle = "rgba(8,13,20,.72)";
  rrPath(g, bx, by, cardW, cardH, 9);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,.16)";
  g.lineWidth = 1;
  rrPath(g, bx, by, cardW, cardH, 9);
  g.stroke();
  g.fillStyle = team;
  rrPath(g, bx, by, 3, cardH, 2);
  g.fill();
  const ax = bx + 9, ay = by + (showBars ? 6 : 4);
  const im = roleAvatar(p.role);
  if (im) {
    g.save();
    g.beginPath();
    g.arc(ax + ar, ay + ar, ar, 0, Math.PI * 2);
    g.clip();
    g.drawImage(im, ax, ay, ar * 2, ar * 2);
    g.restore();
  } else if (window.WARDROBE && WARDROBE.roles && WARDROBE.roles[String(p.role)]) {
    g.fillStyle = "rgba(255,255,255,.12)";
    g.beginPath();
    g.arc(ax + ar, ay + ar, ar, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = team;
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(ax + ar, ay + ar, ar, 0, Math.PI * 2);
  g.stroke();
  if (skl.length) {
    const iy = by + (showBars ? 13 : 11);
    let ix = ax + ar * 2 + 4;
    for (const sk of skl) {
      const x = ix + skSz / 2, y = iy;
      g.fillStyle = "rgba(6,10,16,.72)";
      g.beginPath();
      g.arc(x, y, skSz / 2, 0, Math.PI * 2);
      g.fill();
      if (sk.img) {
        g.save();
        g.beginPath();
        g.arc(x, y, skSz / 2 - 1, 0, Math.PI * 2);
        g.clip();
        g.drawImage(sk.img, x - skSz / 2, y - skSz / 2, skSz, skSz);
        g.restore();
      }
      if (sk.frac > 0.01) {
        g.fillStyle = "rgba(4,8,13,.68)";
        g.beginPath();
        g.moveTo(x, y);
        g.arc(x, y, skSz / 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sk.frac);
        g.closePath();
        g.fill();
        g.fillStyle = "#fff";
        g.font = "bold 8px Consolas,monospace";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(Math.ceil(sk.sec)), x, y + 0.5);
      }
      g.strokeStyle = sk.cast ? sk.tag.color : sk.available === false ? "rgba(255,255,255,.28)" : sk.tag.color;
      g.lineWidth = sk.cast ? 2 : 1;
      g.beginPath();
      g.arc(x, y, skSz / 2, 0, Math.PI * 2);
      g.stroke();
      ix += skStep;
    }
    g.textAlign = "left";
    g.textBaseline = "middle";
  }
  const tx = ax + ar * 2 + 6 + skillW;
  const cy = by + (showBars ? 13 : 11);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.font = 'bold 11.5px "Microsoft YaHei",sans-serif';
  g.fillStyle = "#f4f8fc";
  g.fillText(nm, tx, cy);
  let cx = tx + nameW + 2;
  if (role) {
    g.font = '9.5px "Microsoft YaHei",sans-serif';
    g.fillStyle = team;
    g.fillText("· " + role, cx, cy + 0.5);
    cx += roleW + 2;
  }
  if (distTxt) {
    g.font = '9.5px "Microsoft YaHei",sans-serif';
    g.fillStyle = "rgba(190,205,222,.9)";
    g.fillText(distTxt, cx, cy + 0.5);
  }
  if (showBars) {
    const barX = tx, barY = by + 23, barW = Math.max(56, cardW - (tx - bx) - 56);
    g.fillStyle = "rgba(255,255,255,.14)";
    rrPath(g, barX, barY, barW, 6, 3);
    g.fill();
    g.fillStyle = hpCol;
    rrPath(g, barX, barY, Math.max(3, barW * ratio), 6, 3);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.12)";
    rrPath(g, barX, barY + 8, barW, 2.6, 1.3);
    g.fill();
    g.fillStyle = staCol;
    rrPath(g, barX, barY + 8, Math.max(1, barW * er), 2.6, 1.3);
    g.fill();
    g.font = "bold 9.5px Consolas,monospace";
    g.textAlign = "right";
    g.fillStyle = "#f2f8ff";
    g.fillText(hp + "/" + maxH, bx + cardW - 8, barY + 3);
  }
  if (extraLines.length) {
    g.textAlign = "left";
    g.font = exFs + 'px "Microsoft YaHei",sans-serif';
    g.fillStyle = "rgba(200,214,230,.95)";
    let ey = by + (showBars ? 40 : 22) + exLineH * 0.75 + 1;
    for (const line of extraLines) {
      g.fillText(line, bx + 8, ey);
      ey += exLineH;
    }
  }
  g.globalAlpha = 1;
  g.restore();
}
function drawSkillFx(s) {
  if (!window.CZR_SKILL_CAST) return;
  const g = ctx, v = new T.Vector3(), v2 = new T.Vector3();
  for (const p of game.players) {
    const q = p.state;
    if (!q) continue;
    const c = window.CZR_SKILL_CAST(p, time);
    if (!c) continue;
    const f = Math.min(1, c.age / c.dur);
    const color = c.tag && c.tag.color || "#8bc8ff";
    const tag2 = c.tag ? c.tag.name : "技能";
    v.set(q.x, q.y + 0.05, -q.z).project(cam);
    if (!(v.z > 0 && v.z < 1)) continue;
    const sx = (1 + v.x) * w / 2, sy = (1 - v.y) * h / 2;
    if (sx < -160 || sx > w + 160 || sy < -160 || sy > h + 160) continue;
    v2.set(q.x + 1, q.y + 0.05, -q.z).project(cam);
    const ppm = Math.max(3, Math.abs((1 + v2.x) * w / 2 - sx));
    g.save();
    g.globalAlpha = Math.max(0, 1 - f) * 0.9;
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 12;
    g.lineWidth = 2;
    const rad = ppm * (0.55 + 1.7 * f);
    if (tag2 === "隐匿") g.setLineDash([Math.max(3, ppm * 0.16), Math.max(3, ppm * 0.14)]);
    g.beginPath();
    g.ellipse(sx, sy, rad, rad * 0.42, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    if (tag2 === "召唤" || tag2 === "探测") {
      g.beginPath();
      g.ellipse(sx, sy, rad * 0.62, rad * 0.26, 0, 0, Math.PI * 2);
      g.stroke();
    } else if (tag2 === "增伤") {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a0 = i / 8 * Math.PI * 2;
        g.moveTo(sx + Math.cos(a0) * rad * 0.72, sy + Math.sin(a0) * rad * 0.3);
        g.lineTo(sx + Math.cos(a0) * rad, sy + Math.sin(a0) * rad * 0.42);
      }
      g.stroke();
    } else if (tag2 === "治疗") {
      g.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + f * 2.2;
        const x = sx + Math.cos(a) * rad * 0.7, y = sy + Math.sin(a) * rad * 0.3 - f * 14;
        g.beginPath();
        g.moveTo(x - 4, y);
        g.lineTo(x + 4, y);
        g.moveTo(x, y - 4);
        g.lineTo(x, y + 4);
        g.stroke();
      }
    } else if (tag2 === "位移") {
      g.lineWidth = 1.5;
      g.beginPath();
      for (let i = -1; i <= 1; i++) {
        g.moveTo(sx + i * rad * 0.35, sy);
        g.lineTo(sx + i * rad * 0.35, sy - ppm * (0.9 + f * 0.9));
      }
      g.stroke();
    } else if (tag2 === "防御") {
      g.beginPath();
      g.ellipse(sx, sy - ppm * 0.3, rad * 0.8, rad * 0.9, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.shadowBlur = 6;
    g.font = 'bold 12px "Microsoft YaHei",sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.globalAlpha = Math.max(0, 1 - f) * 0.95;
    g.fillText(c.name + (c.tag ? " · " + c.tag.name : ""), sx, sy - 46 - f * 22);
    g.restore();
  }
}
function tag(g, x, y, txt, color) {
  g.save();
  g.font = 'bold 12px "Microsoft YaHei",sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  const bw = g.measureText(txt).width + 14;
  x = clamp(x, bw / 2 + 4, w - bw / 2 - 4);
  g.fillStyle = "#08111adb";
  g.beginPath();
  if (g.roundRect) g.roundRect(x - bw / 2, y - 10, bw, 20, 4);
  else g.rect(x - bw / 2, y - 10, bw, 20);
  g.fill();
  g.fillStyle = color;
  g.fillText(txt, x, y);
  g.restore();
}
function drawMap(s, mini) {
  const mid = Number(game.map) | 0, mname = mapName(mid);
  const g = mini ? ctx : mapCtx, inside = mini || layer === -1 ? s.inside : !!layer;
  const size = Math.min(190, Math.floor(w * 0.195), Math.floor(h * 0.34)), left = mini ? w - size - 16 : 0, top = mini ? 16 : 0;
  const W = mini ? size : w, H = mini ? size : h;
  g.save();
  g.translate(left, top);
  g.beginPath();
  g.roundRect(0, 0, W, H, mini ? 10 : 0);
  g.clip();
  g.fillStyle = "#0e1822";
  g.fillRect(0, 0, W, H);
  const scale = mini ? size / (inside ? 76 : 146) : zoom * Math.min(w / (inside ? 520 : 660), (h - 68) / (inside ? 475 : 575));
  const centerX = mini ? s.x : inside ? 0 : 406, centerZ = mini ? s.z : inside ? 0 : 539;
  const X = (x) => (x - centerX) * scale + W / 2 + (mini ? 0 : panX), Y = (z) => (centerZ - z) * scale + H / 2 + (mini ? 0 : panY + 28);
  if (!mini) focusXY = { X, Y, scale };
  const img = inside ? floorMap : surface;
  const hasBase = inside ? floorMap.naturalWidth > 0 : mid === 80006 && surface.naturalWidth > 0;
  if (hasBase && img.naturalWidth) {
    const span = inside ? 600 : 1024;
    g.drawImage(img, X(inside ? -300 : 0), Y(inside ? 300 : 1024), span * scale, span * scale);
  }
  if (!mini && !hasBase) {
    g.save();
    g.font = "bold 14px Microsoft YaHei";
    g.textAlign = "center";
    g.fillStyle = "#ffcf9b";
    g.fillText(
      "暂缺 " + mname + (inside && mid === 80006 ? " 遗迹" : "") + (inside ? " 底图" : " 地表图") + " · 仅显示轨迹与坐标",
      W / 2,
      26
    );
    g.restore();
  }
  const grid = inside ? 50 : 100;
  g.lineWidth = 1;
  g.strokeStyle = "#a1bfde16";
  g.beginPath();
  for (let i = -600; i <= 1400; i += grid) {
    g.moveTo(0, Y(i));
    g.lineTo(W, Y(i));
    g.moveTo(X(i), 0);
    g.lineTo(X(i), H);
  }
  g.stroke();
  for (const [id, x, y, z] of game.layout) {
    if (y < -150 !== inside || ![10018, 10023, 10100, 800004, 800036].includes(id)) continue;
    const tx = X(x), ty = Y(z);
    if (tx < 0 || ty < 0 || tx > W || ty > H) continue;
    g.fillStyle = id === 10023 ? "#b6cde5" : "#eeba71";
    g.save();
    g.translate(tx, ty);
    g.rotate(0.785);
    g.fillRect(-3, -3, 6, 6);
    g.restore();
    if (!mini) {
      g.font = "11px Microsoft YaHei";
      g.textAlign = "center";
      g.fillText(
        { 10018: "入口", 10023: "载具点", 10100: "入口", 800004: "主室", 800036: "首领室" }[id],
        tx,
        ty + 16
      );
    }
  }
  for (const p of game.players) {
    const q = p.state;
    if (!q || q.inside !== inside) continue;
    if (isPossessing(p)) continue;
    if (!mini && window.mapVisible && !window.mapVisible(p)) continue;
    if (p !== active && q.ended) continue;
    const sel = p === active;
    g.save();
    g.strokeStyle = teamColor(p.team);
    g.lineCap = "round";
    g.lineWidth = sel ? 2.8 : 1.4;
    g.globalAlpha = sel ? 0.93 : 0.46;
    g.beginPath();
    let last;
    for (let j = Math.max(0, currentPoint(p.pos, time - (sel ? 45e3 : 1e4))); j < p.pos.length; j++) {
      const pt = p.pos[j];
      if (pt[0] > time) break;
      if (pt[2] < -15e4 !== inside) {
        last = null;
        continue;
      }
      let far = false;
      if (last) {
        const ax = pt[1] - last[1], az = pt[3] - last[3];
        far = ax * ax + az * az > 1e8;
      }
      if (!last || pt[0] - last[0] > 1500 || far) g.moveTo(X(pt[1] / 1e3), Y(pt[3] / 1e3));
      else g.lineTo(X(pt[1] / 1e3), Y(pt[3] / 1e3));
      last = pt;
    }
    g.stroke();
    g.restore();
  }
  mapTargets = [];
  const used = [];
  for (const p of [...game.players].sort((a, b) => (a === active) - (b === active))) {
    const q = p.state, sel = p === active;
    if (!q || q.inside !== inside) continue;
    if (!mini && window.mapVisible && !window.mapVisible(p)) continue;
    let x = X(q.x), y = Y(q.z);
    if (x < 0 || y < 0 || x > W || y > H) continue;
    const r = mini ? 4.5 : sel ? 10 : 8, c = teamColor(p.team);
    if (!mini) mapTargets.push({ x, y, p });
    g.save();
    g.translate(x, y);
    g.rotate(q.angle);
    if (!sel && (q.ended || q.h === 0 || q.age > 15e3)) g.globalAlpha = 0.4;
    if (sel) {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r * 6, -2.18, -0.96);
      g.fillStyle = c + "3d";
      g.fill();
      g.beginPath();
      g.arc(0, 0, r + 3, 0, 7);
      g.strokeStyle = "white";
      g.lineWidth = 1.6;
      g.stroke();
    }
    g.fillStyle = c;
    g.strokeStyle = "#091621";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -r * 1.65);
    g.lineTo(-r, r);
    g.lineTo(0, 0.6 * r);
    g.lineTo(r, r);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    if (!mini && labels) {
      let yy = y - 24;
      for (let i = 0; i < 5 && used.some(([xx, v]) => Math.abs(xx - x) < 82 && Math.abs(yy - v) < 21); i++)
        yy -= 22;
      if (yy < 10) yy = y + 25;
      if (yy < y - 25) {
        g.strokeStyle = c + "99";
        g.beginPath();
        g.moveTo(x, y - 10);
        g.lineTo(x, yy + 8);
        g.stroke();
      }
      let role = "";
      try {
        role = (window.WARDROBE && WARDROBE.roles[p.role] || [])[0] || "";
      } catch (e) {
      }
      const an = window.CZR_ANALYSIS && window.CZR_ANALYSIS.show;
      const showBars = !an || an.bars !== false;
      const showDist = !an || an.dist !== false;
      const ast = active && active.state;
      let lab = p.name;
      if (role) lab += " · " + role;
      if (showBars) lab += " · " + Math.round(q.h || 0) + (q.max ? "/" + q.max : "");
      if (showDist && ast) lab += " · " + Math.round(Math.hypot(q.x - ast.x, q.z - ast.z)) + "m";
      lab += q.h === 0 ? " 阵亡" : q.age > 5e3 ? " · 旧" : "";
      tag(g, x, yy, lab, c);
      used.push([x, yy]);
    }
  }
  if (window.CZR_ANALYSIS) window.CZR_ANALYSIS.drawMap(g, X, Y, scale, inside, mini);
  if (mini) {
    g.strokeStyle = "#fff5";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(0, 0, W, H, 10);
    g.stroke();
  } else {
    g.fillStyle = "#c4d3e5";
    g.font = "12px Consolas";
    g.fillText("N ↑", w - 64, 34);
    const length = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter((n) => n * scale <= 86).at(-1) || 1;
    g.fillRect(w - 115, 60, length * scale, 2);
    g.fillText(length + " m", w - 115, 52);
  }
  g.restore();
}
function frame() {
  for (const p of game.players) sample(p);
  const s = active.state;
  ctx.clearRect(0, 0, w, h);
  $("scene").style.display = mode === "map" ? "none" : "block";
  $("map").style.display = mode === "map" ? "block" : "none";
  if (s) {
    if (mode === "map") drawMap(s, false);
    else {
      draw3D(s);
      if (!immersive) drawMap(s, true);
    }
    $("notice").textContent = window.CZR_CHAR_PENDING ? "正在加载角色模型…" : "";
  } else {
    $("notice").textContent = "等待 " + active.name + " 的首条位置记录";
    if (mode === "map") drawMap({ inside: false }, false);
  }
  syncHUD(s);
}
