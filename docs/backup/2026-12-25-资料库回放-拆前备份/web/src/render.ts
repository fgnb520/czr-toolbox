// 经典脚本（非模块）：顶层声明与其它 assets/3d/*.js 共享全局词法作用域，禁止 bundle/IIFE。
"use strict";
const $ = (id: string): any => document.getElementById(id),
  T: any = window.THREE,
  colors = ["#ddd", "#59cedf", "#ffbd69", "#c999ff", "#75dea0"];
const clamp = (x: number, l: number, h: number): number => Math.max(l, Math.min(h, x));
const ctx: any = $("overlay").getContext("2d"),
  mapCtx: any = $("map").getContext("2d");
let w: number,
  h: number,
  dpr: number,
  gl: any,
  scene: any,
  cam: any,
  torch: any,
  root: any,
  ray: any,
  dirty: boolean = true,
  mapReady: boolean = false,
  worldReady: boolean = false;
let mode: string = "third",
  layer = -1,
  zoom = 1,
  panX = 0,
  panY = 0,
  yaw = 0,
  pitch = 0,
  boom = 2.84,
  labels = true;
let freePos: any = new T.Vector3(0, 12, 0),
  freeYaw = 0,
  freePitch = -0.15;
const freeKeys: Record<string, boolean> = {};
// 视角锁定（第一/第三人称）：锁死 = 严格跟随录像朝向；解锁 = 拖转镜头 / 缩放距离
let viewLock: boolean = true,
  vYaw = 0,
  vPitch = 0,
  vZoom = 1;
let active: any,
  game: any,
  time: number = 0,
  hold: boolean = false,
  tracks: any[] = [],
  actors: any[] = [],
  mapTargets: any[] = [],
  focusXY: any,
  warning: string = "";
const library: Record<string, any> = {},
  mats: Record<string, any> = {},
  tex: Record<string, any> = {},
  surface = new Image(),
  floorMap = new Image();
surface.onload = floorMap.onload = () => (dirty = true);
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
function binary(str: string, type: any): any {
  const s = atob(str),
    a = new Uint8Array(s.length);
  for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
  return new type(a.buffer);
}
function texOf(id: string): any {
  if (!tex[id]) {
    const m = new T.TextureLoader().load(WORLD.textures[id], () => (dirty = true));
    m.wrapS = m.wrapT = T.RepeatWrapping;
    if (id !== "SPLAT" && !id.startsWith("N_")) m.colorSpace = T.SRGBColorSpace;
    m.anisotropy = 4;
    tex[id] = m;
  }
  return tex[id];
}
function matOf(id: string): any {
  return (mats[id] ??= sceneMaterial(id));
}
// Build a coarse local-space grid once per shared mesh. A camera ray only
// needs to test the triangle groups whose bounds it actually intersects.
function partition(g: any): void {
  const pos = g.attributes.position,
    index = g.index.array;
  if (index.length < 4100) return;
  const cell = index.length > 100000 ? 24 : 5;
  const groups = new Map<number, number[]>();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    const x = Math.floor((pos.getX(a) + pos.getX(b) + pos.getX(c)) / (cell * 3));
    const z = Math.floor((pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / (cell * 3));
    const key = x * 100000 + z;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(a, b, c);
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
function collisions(objects: any[]): any {
  const hits: any[] = [],
    localRay = new T.Ray(),
    inverse = new T.Matrix4(),
    p = new T.Vector3();
  for (const obj of objects) {
    const geo = obj.geometry,
      regions = geo.userData.regions;
    if (!regions) {
      obj.raycast(ray, hits);
      continue;
    }
    localRay.copy(ray.ray).applyMatrix4(inverse.copy(obj.matrixWorld).invert());
    try {
      for (const part of regions) {
        if (
          !part.box.containsPoint(localRay.origin) &&
          (!localRay.intersectBox(part.box, p) ||
            p.applyMatrix4(obj.matrixWorld).distanceTo(ray.ray.origin) > ray.far)
        )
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
function partsOf(id: any): any {
  if (library[id]) return library[id];
  const model = WORLD.models[id];
  const items: any[] = [];
  for (const [tid, vertices, index] of model.parts) {
    const packed = binary(vertices, Float32Array),
      v = new Float32Array((packed.length / 5) * 3),
      uv = new Float32Array((packed.length / 5) * 2);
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
  return (library[id] = items);
}
function initGL(): void {
  gl = new T.WebGLRenderer({
    canvas: $("scene"),
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  // 部分设备/软件 GL 的 getShaderInfoLog 会返回 null，Three.js 默认的检查会直接抛错
  if (gl.debug) gl.debug.checkShaderErrors = false;
  scene = new T.Scene();
  cam = new T.PerspectiveCamera(70, w / h, 0.055, 750);
  ray = new T.Raycaster();
  scene.background = new T.Color(0x98b4c3);
  scene.fog = new T.FogExp2(0x98b4c3, 0.006);
  const sun = new T.DirectionalLight(0xfff2dd, 2.25);
  sun.position.set(-70, 110, 25);
  const sky = new T.HemisphereLight(0xe1efff, 0xa8a096, 1.8);
  scene.add(sun, sky);
  torch = new T.PointLight(0xffecd7, 38, 22, 1.5);
  scene.add(torch);
  scene.userData = { sun, sky };
  installEnvironment(sun);
  resize();
}
function explorer(color: any): any {
  // 兜底模型：火柴人（细躯干 + 细四肢 + 圆头），比旧的圆头方块更耐看、也不容易穿模
  const body = new T.Group();
  const mat = (c: any) => new T.MeshLambertMaterial({ color: c });
  const teamM = mat(color),
    darkM = mat(0x2a343f),
    bootM = mat(0x171e23),
    faceM = mat(0x9ac7cf);
  const add = (geo: any, m: any, parent: any, x: number, y: number, z: number, sx: number, sy: number, sz: number): any => {
    const mesh = new T.Mesh(geo, m);
    mesh.position.set(x, y, z);
    if (sx != null) mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  };
  const ball = new T.SphereGeometry(0.5, 12, 10);
  const cyl = new T.CylinderGeometry(0.5, 0.5, 1, 8);
  const box = new T.BoxGeometry(1, 1, 1);
  // 头 + 面罩
  add(ball, teamM, body, 0, 1.72, 0, 0.24, 0.26, 0.24);
  add(box, faceM, body, 0, 1.73, -0.115, 0.13, 0.035, 0.03);
  // 颈 / 躯干 / 骨盆 / 腰带
  add(cyl, darkM, body, 0, 1.56, 0, 0.06, 0.1, 0.06);
  add(cyl, teamM, body, 0, 1.32, 0, 0.2, 0.46, 0.13);
  add(box, darkM, body, 0, 1.06, 0, 0.2, 0.09, 0.14);
  add(box, darkM, body, 0, 1.13, 0, 0.22, 0.05, 0.16);
  const limbs: any[] = [];
  for (const sign of [-1, 1]) {
    // 腿（髋关节为轴）
    const leg = new T.Group();
    leg.position.set(sign * 0.09, 1.04, 0);
    body.add(leg);
    add(cyl, darkM, leg, 0, -0.25, 0, 0.09, 0.5, 0.09);
    const boot = add(box, bootM, leg, 0, -0.52, -0.04, 0.11, 0.09, 0.19);
    // 手臂（肩关节为轴）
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
function buildWorld(): void {
  if (!window.WORLD || !T || game.mode !== 10006 || ![80006, 80007, 80008].includes(game.map))
    throw Error("当前地图没有匹配的三维资源");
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
    if (!WORLD.models[id]) continue;
    const obj = new T.Group();
    obj.position.set(x, y, -z);
    obj.rotation.copy(rot.set((-rx * Math.PI) / 180, (-ry * Math.PI) / 180, (rz * Math.PI) / 180, "YXZ"));
    obj.scale.set(sx, sy, sz);
    for (const part of partsOf(id)) obj.add(part.clone());
    const box = WORLD.models[id].box;
    const reach = Math.max(...box.flat().map(Math.abs)) * 1.42;
    root.add(obj);
    tracks.push({ obj, id, inside: y < -150, x, z, reach });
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
function resetCamera(): void {
  yaw = pitch = panX = panY = 0;
  zoom = 1;
  layer = -1;
  boom = 2.84;
  vYaw = 0;
  vPitch = 0;
  vZoom = 1;
  if (mode === "free" && active?.state) {
    const q = active.state;
    const cp = Math.cos(q.tilt);
    const dx = Math.sin(q.angle) * cp,
      dy = Math.sin(q.tilt),
      dz = Math.cos(q.angle) * cp;
    freePos.set(q.x - dx * 4.5, q.y + 1.62 - dy * 4.5, -q.z + dz * 4.5);
    freeYaw = q.angle;
    freePitch = q.tilt;
  }
  dirty = true;
}
function updateFreeCamera(dt: number): void {
  if (mode !== "free" || !game) return;
  const f = (freeKeys.forward ? 1 : 0) - (freeKeys.back ? 1 : 0);
  const r = (freeKeys.right ? 1 : 0) - (freeKeys.left ? 1 : 0);
  const u = (freeKeys.up ? 1 : 0) - (freeKeys.down ? 1 : 0);
  if (!f && !r && !u) return;
  const speed = (freeKeys.fast ? 24 : 9) * dt;
  const cp = Math.cos(freePitch);
  const fx = Math.sin(freeYaw) * cp,
    fy = Math.sin(freePitch),
    fz = -Math.cos(freeYaw) * cp;
  const rx = Math.cos(freeYaw),
    rz = Math.sin(freeYaw);
  freePos.x += (fx * f + rx * r) * speed;
  freePos.y += (fy * f + u) * speed;
  freePos.z += (fz * f + rz * r) * speed;
  freePos.y = clamp(freePos.y, -480, 420);
  dirty = true;
}
function currentPoint(list: any[], t: number): number {
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    let mid = (lo + hi) >>> 1;
    if (list[mid][0] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
function sample(p: any): void {
  const k = currentPoint(p.pos, time),
    i = currentPoint(p.look, time);
  if (k < 0) {
    p.state = null;
    return;
  }
  let a = p.pos[k],
    b = p.pos[k + 1],
    x = a[1] * 0.001,
    y = a[2] * 0.001,
    z = a[3] * 0.001,
    vel = 0,
    vx = 0,
    vy = 0,
    vz = 0;
  if (b && b[0] - a[0] <= 350 && Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) < 5500) {
    const f = (time - a[0]) / (b[0] - a[0]);
    vx = (b[1] - a[1]) / (b[0] - a[0]);
    vy = (b[2] - a[2]) / (b[0] - a[0]);
    vz = (b[3] - a[3]) / (b[0] - a[0]);
    vel = Math.hypot(vx, vz);
    x += (b[1] - a[1]) * f * 0.001;
    y += (b[2] - a[2]) * f * 0.001;
    z += (b[3] - a[3]) * f * 0.001;
  }
  let li = i;
  if (li < 0 && p.look && p.look.length) li = 0;
  let u = (p.look && p.look[li]) || [0, 0, 0, 1],
    v = li >= 0 ? p.look[li + 1] : null,
    dx = u[1],
    dy = u[2],
    dz = u[3];
  if (li >= 0 && v && v[0] - u[0] < 300) {
    const f = (time - u[0]) / (v[0] - u[0]);
    dx += (v[1] - dx) * f;
    dy += (v[2] - dy) * f;
    dz += (v[3] - dz) * f;
  }
  const hp = p.hp[currentPoint(p.hp, time)],
    energy = p.energy[currentPoint(p.energy, time)];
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
    ended: time > p.last + 2000,
  };
}
// 莉莉（角色 8）附身别人时，本体记录会和宿主几乎完全重叠（距离≈0）；
// 这种情况下隐藏莉莉自己的模型/名牌/地图标记，避免两个人物叠在一起。
function isPossessing(p: any): boolean {
  if (!p || p.role !== 8 || !p.state) return false;
  if (p._possT === time) return p._poss;
  const q = p.state;
  let res = false;
  if (!q.ended && q.h !== 0) {
    for (const o of game.players) {
      if (o === p) continue;
      const s = o.state;
      if (!s || s.ended || s.h === 0 || s.inside !== q.inside) continue;
      if (Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) < 0.25) { res = true; break; }
    }
  }
  p._possT = time;
  p._poss = res;
  return res;
}
window.isPossessing = isPossessing;
function draw3D(s: any): void {
  const { x, y, z, inside, angle, tilt } = s;
  // 非自由模式：视角严格等于录像里的朝向（1:1 跟随瞄准方向）
  const theta = mode === "free" ? freeYaw : angle + (viewLock ? 0 : vYaw),
    phi = mode === "free" ? freePitch : clamp(tilt + (viewLock ? 0 : vPitch), -1.55, 1.55);
  const dir = new T.Vector3(Math.sin(theta) * Math.cos(phi), Math.sin(phi), -Math.cos(theta) * Math.cos(phi));
  const here = new T.Vector3(x, y + 1.62, -z);
  const near: any[] = [];
  const viewLim = inside ? 37 : 230,
    nearLim = boom * (viewLock ? 1 : vZoom) + 3;
  const desiredFov = mode === "third" || mode === "free" ? 62 : 70;
  if (cam.fov !== desiredFov) {
    cam.fov = desiredFov;
    cam.updateProjectionMatrix();
  }
  for (const t of tracks) {
    // 用平方距离比较，避免每帧对 1500+ 个场景物体做 Math.hypot
    const dx = x - t.x,
      dz = z - t.z,
      d2 = dx * dx + dz * dz;
    const vis = t.inside === inside && d2 < (viewLim + t.reach) * (viewLim + t.reach);
    t.obj.visible = vis;
    if (vis && t.id !== 10170) {
      const nl = nearLim + t.reach;
      if (d2 < nl * nl)
        for (const child of t.obj.children)
          if (!/leaf|^WATER$/i.test(child.name)) near.push(child);
    }
  }
  let length = 0;
  const back = dir.clone().negate();
  let thirdOffset = false;
  if (mode === "third") {
    // 第三人称：相机略偏角色左侧取景（角色/枪在画面右侧，枪管不压屏幕中心），视线方向仍严格等于录像瞄准方向
    // 偏移按当前画面的水平半宽计算（约 5% 屏宽），横屏/竖屏观感一致
    const bd = boom * (viewLock ? 1 : vZoom);
    const rightV = new T.Vector3(Math.cos(theta), 0, Math.sin(theta));
    const halfW = bd * Math.tan((cam.fov * Math.PI) / 360) * (cam.aspect || 1);
    const lateral = -halfW * 0.1;
    back.multiplyScalar(bd).addScaledVector(rightV, lateral);
    length = back.length();
    back.normalize();
    ray.set(here, back);
    ray.near = 0.04;
    ray.far = length + 0.18;
    const hit = collisions(near);
    if (hit) length = Math.max(0, hit.distance - 0.18);
    thirdOffset = true;
  }
  if (mode === "free") {
    cam.position.copy(freePos);
    const cp = Math.cos(freePitch);
    const fdir = new T.Vector3(Math.sin(freeYaw) * cp, Math.sin(freePitch), -Math.cos(freeYaw) * cp);
    cam.lookAt(freePos.clone().addScaledVector(fdir, 10));
    updateLighting(s, freePos, fdir);
    length = Math.max(1, freePos.distanceTo(here));
  } else if (thirdOffset) {
    cam.position.copy(here).addScaledVector(back, length);
    cam.position.y += 0.15;
    // 看向相机正前方（瞄准方向），角色因此偏在画面左下方，与游戏第三人称一致
    cam.lookAt(cam.position.clone().addScaledVector(dir, 14));
    updateLighting(s, here, dir);
  } else {
    cam.position.copy(here);
    cam.lookAt(here.clone().addScaledVector(dir, 14));
    updateLighting(s, here, dir);
  }
  for (let i = 0; i < game.players.length; i++) {
    const p = game.players[i];
    const a = actors[i],
      q = p.state;
    a.visible =
      !!q &&
      q.inside === inside &&
      !isPossessing(p) &&
      (p === active
        ? length > 0.61
        : !q.ended &&
          q.h !== 0 &&
          q.age < 15000 &&
          Math.hypot(x - q.x, y - q.y, z - q.z) > 0.5 &&
          Math.hypot(cam.position.x - q.x, cam.position.y - q.y - 1.5, cam.position.z + q.z) > 0.55);
    if (!a.visible) continue;
    a.position.set(q.x, q.y, -q.z);
    a.rotation.y = -q.angle;
    moveBody(a, p, q);
    const cdx = q.x - x,
      cdz = q.z - z;
    updateContact(a, q, near, p === active || cdx * cdx + cdz * cdz < 25);
  }
  gl.render(scene, cam);
  firstItem(s);
  if (window.CZR_ANALYSIS) window.CZR_ANALYSIS.draw3D(s);
  // 观察（沉浸）模式下名字/血条照常显示，由「标识」开关（#names / 观察模式右上角 #labelBtn）控制
  if (labels) {
    const an = window.CZR_ANALYSIS && window.CZR_ANALYSIS.show;
    const showBars = !an || an.bars !== false;
    const showDist = !an || an.dist !== false;
    const occ: any[] = [];
    const pv = new T.Vector3();
    // 自由模式：距离按「自由摄像机 ↔ 人物」算（three 坐标 z 取反回游戏坐标）；跟随模式仍按当前视角人物算
    const distRef = mode === "free" ? { x: cam.position.x, y: cam.position.y, z: -cam.position.z } : s;
    for (const p of game.players) {
      if (isPossessing(p)) continue;
      const q = p.state;
      if (!q || q.age > 60000) continue;
      const sel = p === active;
      if (sel && !showBars) continue;
      const v = pv.set(q.x, q.y + 2.55, -q.z).project(cam);
      if (!(v.z > 0 && v.z < 1)) continue;
      if (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      const sx = ((1 + v.x) * w) / 2;
      let sy = ((1 - v.y) * h) / 2;
      if (!sel) {
        for (let i = 0; i < 5 && occ.some(([ox, oy]) => Math.abs(ox - sx) < 96 && Math.abs(oy - sy) < 30); i++)
          sy -= 30;
        occ.push([sx, sy]);
      }
      drawNameplate3D(sx, sy, p, q, sel, showBars, showDist, distRef);
    }
  }
  // 准星牵引：屏幕准星离谁最近 → 画一条线到该人中心 + 左侧信息卡（名字/血量/装备栏/手持）
  try {
    const stG = window.CZR_STYLE || {};
    if (stG.aimGuide !== false && mode !== "map" && s) {
      const cx0 = w / 2,
        cy0 = h / 2;
      let best: any = null,
        bd = 1e9;
      const pv2 = new T.Vector3();
      for (const p of game.players) {
        if (isPossessing(p)) continue;
        const q = p.state;
        if (!q || q.age > 60000 || q.ended) continue;
        if (q.inside !== s.inside) continue;
        const v = pv2.set(q.x, q.y + 1.05, -q.z).project(cam);
        if (!(v.z > 0 && v.z < 1)) continue;
        if (Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
        const px = ((1 + v.x) * w) / 2,
          py = ((1 - v.y) * h) / 2;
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
        // 牵引线（准星 → 人中心）
        g2.strokeStyle = hexA2(colG, 0.6);
        g2.lineWidth = 1.4;
        g2.setLineDash([5, 4]);
        g2.beginPath();
        g2.moveTo(cx0, cy0);
        g2.lineTo(best.x, best.y);
        g2.stroke();
        g2.setLineDash([]);
        // 准星小点 + 人中心圈
        g2.fillStyle = colG;
        g2.beginPath();
        g2.arc(cx0, cy0, 2.4, 0, Math.PI * 2);
        g2.fill();
        g2.strokeStyle = hexA2(colG, 0.9);
        g2.lineWidth = 1.5;
        g2.beginPath();
        g2.arc(best.x, best.y, 3.5, 0, Math.PI * 2);
        g2.stroke();
        // 左侧信息卡（显示项、颜色可配置）
        const showName = stG.aimGuideName !== false,
          showHp = stG.aimGuideHp !== false,
          showHeld = stG.aimGuideHeld !== false,
          showInv = stG.aimGuideInv !== false;
        if (showName || showHp || showHeld || showInv) {
          const bag0 = (() => { try { return bagNow(best.p); } catch (e) { return null; } })();
          const cardW2 = Math.min(238, Math.max(150, w * 0.44));
          const rows: Array<{ txt: string; font: string; color: string; h: number }> = [];
          if (showName)
            rows.push({ txt: best.p.name || "#" + best.p.e, font: 'bold 12px "Microsoft YaHei",sans-serif', color: "#f4f8fc", h: 16 });
          if (showHp) {
            const hpr = (best.q.h || 0) / (best.q.max || 100);
            rows.push({
              txt: "HP " + Math.round(best.q.h || 0) + " / " + (best.q.max || 100),
              font: 'bold 11px Consolas,monospace',
              color: hpr > 0.5 ? "#63ddbe" : hpr > 0.25 ? "#ffbd69" : "#ff806e",
              h: 14,
            });
          }
          if (showHeld)
            rows.push({ txt: "手持 " + (bag0 && bag0.held ? bag0.held.name : "空手"), font: '10px "Microsoft YaHei",sans-serif', color: "rgba(210,224,238,.95)", h: 13 });
          if (showInv) {
            const invParts = (bag0 ? bag0.items : []).map((o: any, i: number) => (o ? i + 1 + "." + o.name : "")).filter(Boolean);
            const invTxt = "装备栏 " + (invParts.length ? invParts.join(" ") : "—");
            const wrapW = cardW2 - 18;
            g2.font = '9.5px "Microsoft YaHei",sans-serif';
            let curLine = "";
            const invLines: string[] = [];
            for (const ch of invTxt) {
              if (g2.measureText(curLine + ch).width > wrapW && curLine) { invLines.push(curLine); curLine = ch; }
              else curLine += ch;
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
  } catch (e) {}
  drawSkillFx(s);
  // 3D 开枪角度检查：最近一枪 · 枪口实际朝向 ↔ 弹道 夹角
  if (window.CZR_ANALYSIS && window.CZR_ANALYSIS.data && active) {
    try {
      const A = window.CZR_ANALYSIS.data;
      const ai = game.players.indexOf(active);
      const actor = actors[ai];
      if (A.shots && A.shots.length) {
        let sh = null;
        for (const x of A.shots) if (!x.melee && x.shooter === active.e && x.t <= time && time - x.t <= 500) sh = x;
        if (sh && sh.bulletsInfo && sh.bulletsInfo[0] && sh.aimDir) {
          // 子弹方向按「开枪瞬间的视角中心（准星）」判定：弹道方向 vs 视角中心方向
          const b0 = sh.bulletsInfo[0].dir;
          const dot = b0[0] * sh.aimDir[0] + b0[1] * sh.aimDir[1] + b0[2] * sh.aimDir[2];
          const ang = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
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
    } catch (e) {}
  }
  if (mode === "free" || mode === "map") return; // 自由视角 / 地图没有准星
  drawCrosshair3D();
}
// 准星（第一/第三人称，屏幕中心 = 视角瞄准中心）：枪械 = 4 向虚线 + 圆形范围（猎枪大圈、左轮小圈）+ 中心点；其它道具 = 小圆点
function drawCrosshair3D(): void {
  let held: any = null;
  try { held = bagNow(active).held; } catch (e) {}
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
    g.moveTo(cx, cy - r - 5); g.lineTo(cx, cy - r - 24);
    g.moveTo(cx, cy + r + 5); g.lineTo(cx, cy + r + 24);
    g.moveTo(cx - r - 5, cy); g.lineTo(cx - r - 24, cy);
    g.moveTo(cx + r + 5, cy); g.lineTo(cx + r + 24, cy);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "rgba(255,255,255,.95)";
    g.beginPath(); g.arc(cx, cy, 1.8, 0, Math.PI * 2); g.fill();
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
const _roleImgs: Record<string, any> = {};
function roleAvatar(role: any): any {
  const k = String(role || "");
  if (!k || !window.ICONS || !window.ICONS[k]) return null;
  if (!_roleImgs[k]) {
    const im = new Image();
    im.src = window.ICONS[k];
    _roleImgs[k] = im;
  }
  const im = _roleImgs[k];
  return im.complete && im.naturalWidth ? im : null;
}
const _twCache: Record<string, number> = {};
function measureCached(g: any, font: string, txt: string): number {
  const k = font + "|" + txt;
  if (_twCache[k] != null) return _twCache[k];
  g.font = font;
  const v = g.measureText(txt).width;
  if (Object.keys(_twCache).length > 800) for (const q in _twCache) delete _twCache[q];
  _twCache[k] = v;
  return v;
}
function hexA2(hex: any, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return String(hex || "#ffe08a");
  const n = parseInt(m[1], 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
}
function rrPath(g: any, x: number, y: number, w: number, h: number, r: number): void {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function drawNameplate3D(
  sx: number,
  sy: number,
  p: any,
  q: any,
  sel: boolean,
  showBars: boolean,
  showDist: boolean,
  s: any,
): void {
  const g = ctx;
  const maxH = q.max || 100;
  const hp = Math.round(q.h || 0);
  const ratio = Math.max(0, Math.min(1, hp / maxH));
  const e = q.energy || [];
  const er = Math.max(0, Math.min(1, (e[1] || 0) / (e[2] || 100)));
  const team = colors[p.team] || "#fff";
  const st = window.CZR_STYLE || {};
  const hpCol = ratio > 0.5 ? st.hp || "#63ddbe" : ratio > 0.25 ? "#ffbd69" : "#ff806e";
  const staCol = st.stamina || "#f4c478";
  // 名字下方附加信息（设置/显示开关可选）：俯仰角 / 手持物品 / 物品栏
  const extraLines: string[] = [];
  if (st.namePitch) {
    const pd = (q.tilt * 180) / Math.PI;
    extraLines.push("俯仰 " + (pd >= 0 ? "+" : "") + pd.toFixed(0) + "°");
  }
  if (st.nameHeld || st.nameInv) {
    let b0: any = null;
    try { b0 = bagNow(p); } catch (e) {}
    if (st.nameHeld) extraLines.push("手持 " + (b0 && b0.held ? b0.held.name : "空手"));
    if (st.nameInv) {
      let t0 = "";
      try { t0 = (b0 ? b0.items : []).map((o: any, i: number) => (o ? i + 1 + "." + o.name : "")).filter(Boolean).join(" "); } catch (e) {}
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
    try { g.font = '9px "Microsoft YaHei",sans-serif'; for (const l of extraLines) selTw = Math.max(selTw, g.measureText(l).width); } catch (e) {}
    const bw = Math.max(64, Math.ceil(selTw)),
      x = sx - bw / 2,
      y = sy - 8;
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
    role = ((window.WARDROBE && WARDROBE.roles[p.role]) || [])[0] || "";
  } catch (e) {}
  const nm = p.name || "#" + p.e;
  const distTxt = showDist ? Math.max(0, Math.round(Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z))) + "m" : "";
  const nameW = measureCached(g, 'bold 11.5px "Microsoft YaHei",sans-serif', nm);
  const roleW = role ? measureCached(g, '9.5px "Microsoft YaHei",sans-serif', "· " + role) : 0;
  g.font = '9.5px "Microsoft YaHei",sans-serif';
  const distW = distTxt ? g.measureText(distTxt).width + 4 : 0;
  // 名字左侧的技能冷却小图标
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
      if (mw > maxW) exFs = Math.max(5.5, Math.round((9 * maxW / mw) * 10) / 10);
    } catch (e) {}
  }
  const exLineH = exFs + 2.4;
  const exBlockH = extraLines.length ? Math.ceil(exLineH * extraLines.length) + 4 : 0;
  const cardH = (showBars ? 40 : 22) + exBlockH;
  const bx = sx - cardW / 2,
    by = sy - (showBars ? 26 : 10);
  g.globalAlpha = q.ended ? 0.72 : 1;
  // 卡片底
  g.fillStyle = "rgba(8,13,20,.72)";
  rrPath(g, bx, by, cardW, cardH, 9);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,.16)";
  g.lineWidth = 1;
  rrPath(g, bx, by, cardW, cardH, 9);
  g.stroke();
  // 左侧队伍色条
  g.fillStyle = team;
  rrPath(g, bx, by, 3, cardH, 2);
  g.fill();
  // 头像
  const ax = bx + 9,
    ay = by + (showBars ? 6 : 4);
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
  // 名字 + 角色 + 距离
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
        g.font = 'bold 8px Consolas,monospace';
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
    const barX = tx,
      barY = by + 23,
      barW = Math.max(56, cardW - (tx - bx) - 56);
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
    g.font = 'bold 9.5px Consolas,monospace';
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
// 技能释放特效：按技能效果类型（CZR_SKILL_TAG）画不同的地面光环 + 技能名浮字
function drawSkillFx(s: any): void {
  if (!window.CZR_SKILL_CAST) return;
  const g = ctx, v = new T.Vector3(), v2 = new T.Vector3();
  for (const p of game.players) {
    const q = p.state;
    if (!q) continue;
    const c = window.CZR_SKILL_CAST(p, time);
    if (!c) continue;
    const f = Math.min(1, c.age / c.dur);
    const color = (c.tag && c.tag.color) || "#8bc8ff";
    const tag = c.tag ? c.tag.name : "技能";
    v.set(q.x, q.y + 0.05, -q.z).project(cam);
    if (!(v.z > 0 && v.z < 1)) continue;
    const sx = ((1 + v.x) * w) / 2, sy = ((1 - v.y) * h) / 2;
    if (sx < -160 || sx > w + 160 || sy < -160 || sy > h + 160) continue;
    v2.set(q.x + 1, q.y + 0.05, -q.z).project(cam);
    const ppm = Math.max(3, Math.abs(((1 + v2.x) * w) / 2 - sx));
    g.save();
    g.globalAlpha = Math.max(0, 1 - f) * 0.9;
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 12;
    g.lineWidth = 2;
    const rad = ppm * (0.55 + 1.7 * f);
    if (tag === "隐匿") g.setLineDash([Math.max(3, ppm * 0.16), Math.max(3, ppm * 0.14)]);
    g.beginPath();
    g.ellipse(sx, sy, rad, rad * 0.42, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    if (tag === "召唤" || tag === "探测") {
      g.beginPath();
      g.ellipse(sx, sy, rad * 0.62, rad * 0.26, 0, 0, Math.PI * 2);
      g.stroke();
    } else if (tag === "增伤") {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2;
        g.moveTo(sx + Math.cos(a0) * rad * 0.72, sy + Math.sin(a0) * rad * 0.3);
        g.lineTo(sx + Math.cos(a0) * rad, sy + Math.sin(a0) * rad * 0.42);
      }
      g.stroke();
    } else if (tag === "治疗") {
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
    } else if (tag === "位移") {
      g.lineWidth = 1.5;
      g.beginPath();
      for (let i = -1; i <= 1; i++) {
        g.moveTo(sx + i * rad * 0.35, sy);
        g.lineTo(sx + i * rad * 0.35, sy - ppm * (0.9 + f * 0.9));
      }
      g.stroke();
    } else if (tag === "防御") {
      g.beginPath();
      g.ellipse(sx, sy - ppm * 0.3, rad * 0.8, rad * 0.9, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // 技能名浮字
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
function tag(g: any, x: number, y: number, txt: string, color: string): void {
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
function drawMap(s: any, mini: boolean): void {
  const g = mini ? ctx : mapCtx,
    inside = mini || layer === -1 ? s.inside : !!layer;
  const size = Math.min(190, Math.floor(w * 0.195), Math.floor(h * 0.34)),
    left = mini ? w - size - 16 : 0,
    top = mini ? 16 : 0;
  const W = mini ? size : w,
    H = mini ? size : h;
  g.save();
  g.translate(left, top);
  g.beginPath();
  g.roundRect(0, 0, W, H, mini ? 10 : 0);
  g.clip();
  g.fillStyle = "#0e1822";
  g.fillRect(0, 0, W, H);
  const scale = mini
    ? size / (inside ? 76 : 146)
    : zoom * Math.min(w / (inside ? 520 : 660), (h - 68) / (inside ? 475 : 575));
  const centerX = mini ? s.x : inside ? 0 : 406,
    centerZ = mini ? s.z : inside ? 0 : 539;
  const X = (x: number): number => (x - centerX) * scale + W / 2 + (mini ? 0 : panX),
    Y = (z: number): number => (centerZ - z) * scale + H / 2 + (mini ? 0 : panY + 28);
  if (!mini) focusXY = { X, Y, scale };
  const img = inside ? floorMap : surface;
  if (img.naturalWidth) {
    const span = inside ? 600 : 1024;
    g.drawImage(img, X(inside ? -300 : 0), Y(inside ? 300 : 1024), span * scale, span * scale);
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
    const tx = X(x),
      ty = Y(z);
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
        ({ 10018: "入口", 10023: "载具点", 10100: "入口", 800004: "主室", 800036: "首领室" } as Record<
          number,
          string
        >)[id],
        tx,
        ty + 16,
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
    g.strokeStyle = colors[p.team];
    g.lineCap = "round";
    g.lineWidth = sel ? 2.8 : 1.4;
    g.globalAlpha = sel ? 0.93 : 0.46;
    g.beginPath();
    let last;
    for (let j = Math.max(0, currentPoint(p.pos, time - (sel ? 45000 : 10000))); j < p.pos.length; j++) {
      const pt = p.pos[j];
      if (pt[0] > time) break;
      if (pt[2] < -150000 !== inside) {
        last = null;
        continue;
      }
      let far = false;
      if (last) {
        const ax = pt[1] - last[1],
          az = pt[3] - last[3];
        far = ax * ax + az * az > 1e8; // 10m 断线（10000mm 的平方）
      }
      if (!last || pt[0] - last[0] > 1500 || far) g.moveTo(X(pt[1] / 1000), Y(pt[3] / 1000));
      else g.lineTo(X(pt[1] / 1000), Y(pt[3] / 1000));
      last = pt;
    }
    g.stroke();
    g.restore();
  }
  mapTargets = [];
  const used: any[] = [];
  for (const p of [...game.players].sort((a, b) => ((a === active) as any) - ((b === active) as any))) {
    const q = p.state,
      sel = p === active;
    if (!q || q.inside !== inside) continue;
    if (!mini && window.mapVisible && !window.mapVisible(p)) continue;
    let x = X(q.x),
      y = Y(q.z);
    if (x < 0 || y < 0 || x > W || y > H) continue;
    const r = mini ? 4.5 : sel ? 10 : 8,
      c = colors[p.team];
    if (!mini) mapTargets.push({ x, y, p });
    g.save();
    g.translate(x, y);
    g.rotate(q.angle);
    if (!sel && (q.ended || q.h === 0 || q.age > 15000)) g.globalAlpha = 0.4;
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
        role = ((window.WARDROBE && WARDROBE.roles[p.role]) || [])[0] || "";
      } catch (e) {}
      const an = window.CZR_ANALYSIS && window.CZR_ANALYSIS.show;
      const showBars = !an || an.bars !== false;
      const showDist = !an || an.dist !== false;
      const ast = active && active.state;
      let lab = p.name;
      if (role) lab += " · " + role;
      if (showBars) lab += " · " + Math.round(q.h || 0) + (q.max ? "/" + q.max : "");
      if (showDist && ast) lab += " · " + Math.round(Math.hypot(q.x - ast.x, q.z - ast.z)) + "m";
      lab += q.h === 0 ? " 阵亡" : q.age > 5000 ? " · 旧" : "";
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
    const length =
      (([1, 2, 5, 10, 20, 50, 100, 200, 500].filter((n) => n * scale <= 86) as any).at(-1) as number) || 1;
    g.fillRect(w - 115, 60, length * scale, 2);
    g.fillText(length + " m", w - 115, 52);
  }
  g.restore();
}
function frame(): void {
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
