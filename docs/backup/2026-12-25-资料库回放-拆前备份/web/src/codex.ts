/* ============================================================================
 * 资料库页 codex.html（角色 3D 模型 / 皮肤 / 技能 / 衣柜试穿）—— TypeScript 源 → js/codex.js
 * 关键点：
 *   · roleSkins()（codex-data.ts）枚举原皮 + 同前缀套装；detailHtml() 生成详情 DOM
 *   · showModel() 加载 data/models/*.js 的骨骼网格；buildScene/initViewer/loop 负责 three 渲染与 orbit
 *   · 试穿参数：hash #role=..&wear=衣服id,..&item=道具id（酒馆衣柜传入）
 *   · embed=1（酒馆背景层）：隐藏所有 UI，只留透明底 3D 画布；buildRoom() 搭「梦居」小房间；tryIdle() 播 St_Idle_1 待机骨骼动画
 * ========================================================================== */
/* 浮光超自然工具箱 · 资料库页面（codex.html 用）
   角色列表 / 确认弹窗 / 3D 查看器 / 皮肤 chips / 技能卡 / hash 路由
   主题与工具函数来自页面已加载的全局 window.CZR_THEME / window.CZR_UTIL。 */
import {
  roleSkins,
  roleSkillIds,
  parseRoleHash,
  tabsHtml,
  roleListHtml,
  skillListHtml,
  detailHtml,
  type ClothesMap,
  type IconMap,
  type RoleEntry,
  type RoleMap,
  type RoleSkinsResult,
  type SkillsData,
  type TabKey,
} from "./codex-data";

// 酒馆聊天页内嵌：codex.html#role=..&wear=..&embed=1 → 透明背景只留 3D 小人
const EMBED = /[#&]embed=1/.test(location.hash || "");
if (EMBED) {
  document.documentElement.classList.add("embed");
  const est = document.createElement("style");
  est.textContent =
    "html.embed, html.embed body { background: transparent !important; }" +
    "html.embed body { overflow: hidden; }" +
    "html.embed header, html.embed .tabs, html.embed .sec, html.embed .chips, html.embed .skill-card, html.embed .hint, html.embed .dl-row, html.embed #toast, html.embed #cfWrap { display: none !important; }" +
    "html.embed main { padding: 0 !important; max-width: none !important; }" +
    "html.embed #app { display: block !important; padding: 0 !important; }" +
    "html.embed #viewerBox { position: fixed !important; left: 0; top: 0; width: 100vw !important; height: 100vh !important; border: 0 !important; border-radius: 0 !important; background: transparent !important; z-index: 1; }" +
    "html.embed #viewerHint, html.embed #viewerLoading { display: none !important; }" +
    "html.embed #viewerCanvas { width: 100% !important; height: 100% !important; }";
  document.head.appendChild(est);
}

import { BONE_REST, BONE_PARENT } from "./model-format";

const T: any = (window as any).THREE;
const $ = <E extends HTMLElement = HTMLElement>(id: string): E | null =>
  document.getElementById(id) as E | null;

const W = ((window as any).WARDROBE || {}) as { roles?: RoleMap; clothes?: ClothesMap };
const ROLES: RoleMap = W.roles || {};
const CLOTHES: ClothesMap = W.clothes || {};
const SK: SkillsData = ((window as any).CZR_SKILLS || { skills: {}, roles: {} }) as SkillsData;
const ICONS: IconMap = ((window as any).ICONS || {}) as IconMap;
const clamp: (v: number, a: number, b: number) => number = (window as any).CZR_UTIL.clamp;
const esc: (v: unknown) => string = (window as any).CZR_UTIL.escHtml;

// ---------------- 主题色 / 背景联动（共享 theme.js） ----------------
function applyTheme(): void {
  const t = (window as any).CZR_THEME.read();
  (window as any).CZR_THEME.applyAccent(t);
  (window as any).CZR_THEME.applyBgTo(t, document.body);
}
applyTheme();

let toastTimer = 0;
function toast(msg: string): void {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), 2000);
}

// 可点技能卡样式（codex.html 的 CSS 不在本次改动范围内）
(function injectPlayableStyle(): void {
  const st = document.createElement("style");
  st.textContent =
    ".skill-card.playable{cursor:pointer;transition:border-color .15s,background .15s}" +
    ".skill-card.playable:active{transform:scale(.99);border-color:rgba(var(--gold-rgb),.5)}" +
    ".skill-card.playable.playing{border-color:var(--gold);background:rgba(var(--gold-rgb),.1)}" +
    ".dl-row{display:flex;margin:2px 0 4px}" +
    ".dl-btn{width:100%;padding:10px 12px;border-radius:12px;border:1px solid rgba(var(--gold-rgb),.45);background:linear-gradient(135deg,var(--gold-soft),var(--gold) 55%,var(--gold-deep));color:#1a140a;font:inherit;font-size:13px;font-weight:700}" +
    ".dl-btn:active{transform:scale(.98)}";
  document.head.appendChild(st);
})();

// ---------------- 骨骼 / 动作数据（统一来自 model-format.ts，见其中骨骼表） ----------------
const rigRest: number[][] = BONE_REST;
const parents: number[] = BONE_PARENT;

// 技能施放动作（抄自 scene3d/skills.ts）：皮肤专属 → 角色专属 → 通用兜底
const ROLE_CAST_ANIM: Record<string, string> = {
  "2": "Alice_Skill_Healing_1",
  "3": "Scott_Skill_1",
  "5": "Xiaoyao_PerfectDodge_1",
  "10": "Scott_Skill_1",
  "11": "Lea_Skill_Smelting_1c",
  "12": "Cutie_Skill_Backtracking_1",
  "14": "Actor_Clone_end_1",
  "15": "MiYa_Invincible_1",
};
const SUIT_CAST_ANIM: Record<string, string> = {
  "11:14": "Lea_Suit14_Smelting_1c",
  "10:17": "Scott_Skill_1",
  "10:20": "Scott_Suit20_Skill_1",
  "10:21": "Scott_Suit21_Skill_1",
  "3:17": "Scott_Skill_1",
  "3:20": "Scott_Suit20_Skill_1",
  "3:21": "Scott_Suit21_Skill_1",
  "6:21": "Augur_Suit21_Attack_01",
  "5:12": "Xiaoyao_PerfectDodge_1",
};
const FALLBACK_CAST_ANIM = "Suit25_Scan_1";
const CAST_FPS = 30;

// 手腕饰品（手环/袖饰）有些模型错绑到躯干骨骼 3，按外形改绑到对应手骨（19 右 / 12 左）
function fixWristAccessoryWeights(arr: any): void {
  if (!arr || arr.length < 13 * 8) return;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  let armWeight = 0,
    totalWeight = 0;
  for (let i = 0; i + 13 <= arr.length; i += 13) {
    const x = arr[i],
      y = arr[i + 1],
      z = arr[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
    for (let j = 0; j < 4; j++) {
      const w = arr[i + 9 + j];
      if (w > 0.05) {
        totalWeight += w;
        const bi = Math.round(arr[i + 5 + j]);
        if (bi === 11 || bi === 12 || bi === 18 || bi === 19) armWeight += w;
      }
    }
  }
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const w = maxX - minX,
    h = maxY - minY,
    d = maxZ - minZ;
  const nearWrist =
    Math.abs(cx) > 0.55 && Math.abs(cx) < 1.0 && cy > 1.15 && cy < 1.75 && w < 0.45 && h < 0.45 && d < 0.4;
  if (!nearWrist || !totalWeight || armWeight > totalWeight * 0.25) return;
  const hand = cx >= 0 ? 19 : 12;
  for (let i = 0; i + 13 <= arr.length; i += 13) {
    arr[i + 5] = hand;
    arr[i + 6] = arr[i + 7] = arr[i + 8] = 0;
    arr[i + 9] = 1;
    arr[i + 10] = arr[i + 11] = arr[i + 12] = 0;
  }
}

// ---------------- 模型加载 / 几何构建（同 character.js shapeParts） ----------------
type ModelGroup = [start: number, count: number, id: string | number];
type ModelPart = [encoded: string, indices: string, groups: ModelGroup[]];
interface ModelData {
  kind?: unknown;
  parts: ModelPart[];
  images?: Record<string, string>;
}
interface ShapePart {
  geo: any;
  mats: any[];
}

(window as any).REPLAY_MODELS = (window as any).REPLAY_MODELS || Object.create(null);
const loading: Record<string, Promise<ModelData | null> | undefined> = Object.create(
  null
) as Record<string, Promise<ModelData | null> | undefined>;
function loadModel(n: string): Promise<ModelData | null> {
  if (!n) return Promise.resolve(null);
  const models: Record<string, ModelData | undefined> = (window as any).REPLAY_MODELS;
  if (models[n]) return Promise.resolve(models[n]);
  const pending = loading[n];
  if (pending) return pending;
  const p = new Promise<ModelData | null>((resolve) => {
    const s = document.createElement("script");
    s.src = "data/models/" + n + ".js";
    s.onload = () => {
      s.remove();
      resolve((window as any).REPLAY_MODELS[n] || null);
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

function binary<T extends Float32Array | Uint32Array>(
  str: string,
  type: { new (buffer: ArrayBuffer): T }
): T {
  const s = atob(str);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
  return new type(a.buffer);
}

const geoBank = new Map<string, ShapePart[]>();
function shapeParts(n: string): ShapePart[] {
  if (geoBank.has(n)) return geoBank.get(n)!;
  const data: ModelData | undefined = (window as any).REPLAY_MODELS[n];
  if (!data) return [];
  const materials = new Map<string | number, any>();
  const shapes: ShapePart[] = data.parts.map(([encoded, indices, groups]) => {
    const geo = new T.BufferGeometry();
    const arr = binary(encoded, Float32Array);
    const size = data.kind ? 13 : 5;
    if (data.kind) fixWristAccessoryWeights(arr);
    const buf = new T.InterleavedBuffer(arr, size);
    geo.setAttribute("position", new T.InterleavedBufferAttribute(buf, 3, 0));
    geo.setAttribute("uv", new T.InterleavedBufferAttribute(buf, 2, 3));
    if (data.kind) {
      geo.setAttribute("skinIndex", new T.InterleavedBufferAttribute(buf, 4, 5));
      geo.setAttribute("skinWeight", new T.InterleavedBufferAttribute(buf, 4, 9));
    }
    geo.setIndex(new T.BufferAttribute(binary(indices, Uint32Array), 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mats = groups.map(([start, count, id], i) => {
      geo.addGroup(start, count, i);
      if (!materials.has(id)) {
        let map: any = null;
        let texId: any = id;
        if (!texId && data.images) {
          const ks = Object.keys(data.images);
          if (ks.length) texId = ks[0]; // 空材质 id 的部件回退到该模型贴图（原来会变灰）
        }
        if (texId && data.images && data.images[texId]) map = new T.TextureLoader().load(data.images[texId]);
        if (map) map.colorSpace = T.SRGBColorSpace;
        materials.set(
          id,
          new T.MeshLambertMaterial({
            map,
            color: map ? 0xffffff : 0x6a6372,
            side: T.DoubleSide,
            emissive: map ? 0x454545 : 0x111111,
            emissiveMap: map,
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

// ---------------- 3D 查看器 ----------------
let renderer: any = null;
let scene: any = null;
let cam: any = null;
let pivot: any = null;
let inner: any = null;
let boundCanvas: HTMLCanvasElement | null = null;
let looping = false;
let yaw = 0.5;
let pitch = 0.08;
let dist = 2.8;
let floorY = -1;
let roomBuilt = false;
let idleFrames: number[][] | null = null;
let dragging = false;
let loadToken = 0;
let bones: any[] | null = null;
let skeleton: any = null;
let anim: { clip: number[][]; t: number; dur: number } | null = null;
let lastTick = 0;
let curSuitNo = 0;
let pendingSkill: { id: string; card: HTMLElement | null } | null = null;
let playingCard: HTMLElement | null = null;
let poseLoading: Promise<Record<string, number[][]> | null> | null = null;
const qTmp = new Float32Array(4);

function buildScene(): void {
  scene = new T.Scene();
  cam = new T.PerspectiveCamera(32, 1, 0.05, 30);
  scene.add(new T.HemisphereLight(0xfff6e8, 0x8a96a8, 2.0));
  const dl = new T.DirectionalLight(0xfff3dd, 1.7);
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

// 建 20 根骨骼骨架（与 character.ts buildRigBody 一致），根骨挂到 inner（缩放 0.759 的 rig 容器）
function setupRig(): void {
  if (!inner) return;
  const bs: any[] = rigRest.map(() => new T.Bone());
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

// 酒馆内嵌「梦居」小房间（还原超自然梦居氛围：暖色木地板 / 床 / 窗 / 灯串 / 书桌）
function buildRoom(): void {
  if (roomBuilt || !scene) return;
  roomBuilt = true;
  const g: any = new T.Group();
  const fy = floorY;
  const mat = (c: number, e?: number) => new T.MeshLambertMaterial({ color: c, emissive: e || 0, emissiveIntensity: e ? 0.6 : 0 });
  const add = (geo: any, color: number, x: number, y: number, z: number, emissive?: number): any => {
    const m: any = new T.Mesh(geo, mat(color, emissive));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const W = 4.2, D = 3.4, H = 2.7;
  // 地板 + 地毯
  add(new T.BoxGeometry(W, 0.08, D), 0x7b5a3a, 0, fy - 0.04, -0.25);
  const rug: any = new T.Mesh(new T.CircleGeometry(0.92, 40), new T.MeshLambertMaterial({ color: 0xb85c5c }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0, fy + 0.005, 0.35); g.add(rug);
  const rug2: any = new T.Mesh(new T.CircleGeometry(0.62, 40), new T.MeshLambertMaterial({ color: 0xe0b46c }));
  rug2.rotation.x = -Math.PI / 2; rug2.position.set(0, fy + 0.008, 0.35); g.add(rug2);
  // 墙（后墙 + 左墙）
  add(new T.BoxGeometry(W, H, 0.1), 0xe8dcc8, 0, fy + H / 2, -1.95);
  add(new T.BoxGeometry(0.1, H, D), 0xdfd2bc, -2.1, fy + H / 2, -0.25);
  // 墙裙
  add(new T.BoxGeometry(W, 0.55, 0.12), 0xb08d63, 0, fy + 0.275, -1.94);
  add(new T.BoxGeometry(0.12, 0.55, D), 0xb08d63, -2.09, fy + 0.275, -0.25);
  // 窗户（后墙）
  add(new T.BoxGeometry(1.2, 0.95, 0.06), 0x9ad0ff, 0.5, fy + 1.6, -1.9, 0x6fa8dc);
  add(new T.BoxGeometry(1.32, 0.08, 0.1), 0x8a6a48, 0.5, fy + 2.1, -1.88);
  add(new T.BoxGeometry(1.32, 0.08, 0.1), 0x8a6a48, 0.5, fy + 1.1, -1.88);
  add(new T.BoxGeometry(0.08, 1.0, 0.1), 0x8a6a48, -0.1, fy + 1.6, -1.88);
  add(new T.BoxGeometry(0.08, 1.0, 0.1), 0x8a6a48, 1.1, fy + 1.6, -1.88);
  add(new T.BoxGeometry(0.05, 0.95, 0.09), 0x8a6a48, 0.5, fy + 1.6, -1.87);
  // 床（左侧）
  add(new T.BoxGeometry(1.1, 0.28, 1.9), 0x8f6f4f, -1.25, fy + 0.14, -0.55);
  add(new T.BoxGeometry(1.02, 0.16, 1.8), 0xf3e9d6, -1.25, fy + 0.36, -0.55);
  add(new T.BoxGeometry(0.66, 0.14, 0.42), 0xffffff, -1.25, fy + 0.5, -1.25);
  add(new T.BoxGeometry(1.02, 0.1, 1.1), 0x6f8fd0, -1.25, fy + 0.5, -0.25);
  // 床头柜 + 台灯
  add(new T.BoxGeometry(0.42, 0.45, 0.4), 0x9c7a54, -1.72, fy + 0.225, 0.6);
  add(new T.CylinderGeometry(0.03, 0.03, 0.3, 8), 0x555555, -1.72, fy + 0.6, 0.6);
  add(new T.ConeGeometry(0.2, 0.26, 16), 0xffe2a0, -1.72, fy + 0.86, 0.6, 0xffc94d);
  // 书桌（右后）
  add(new T.BoxGeometry(1.05, 0.07, 0.55), 0xa8815a, 1.2, fy + 0.72, -1.5);
  add(new T.BoxGeometry(0.07, 0.72, 0.5), 0x94714d, 0.72, fy + 0.36, -1.5);
  add(new T.BoxGeometry(0.07, 0.72, 0.5), 0x94714d, 1.68, fy + 0.36, -1.5);
  add(new T.BoxGeometry(0.32, 0.04, 0.24), 0x3f7bd9, 1.2, fy + 0.78, -1.45);
  add(new T.CylinderGeometry(0.09, 0.07, 0.16, 12), 0xb56b4b, 1.55, fy + 0.84, -1.55);
  add(new T.ConeGeometry(0.17, 0.3, 10), 0x2e8b57, 1.55, fy + 1.06, -1.55);
  // 挂画
  add(new T.BoxGeometry(0.55, 0.4, 0.05), 0xd7b98a, -0.6, fy + 1.65, -1.88);
  add(new T.BoxGeometry(0.44, 0.3, 0.06), 0x7fb6a4, -0.6, fy + 1.65, -1.87);
  // 灯串
  for (let i = 0; i < 11; i++) {
    const x = -1.9 + i * 0.38;
    const c = [0xffd257, 0xff6b6b, 0x7ee787, 0x58a6ff][i % 4];
    add(new T.SphereGeometry(0.05, 8, 8), c, x, fy + 2.25 - Math.abs(i - 5) * 0.045, -1.84, c);
  }
  // 小圆凳
  add(new T.CylinderGeometry(0.24, 0.2, 0.08, 16), 0xb08d63, 0.1, fy + 0.42, 1.05);
  add(new T.CylinderGeometry(0.05, 0.05, 0.4, 8), 0x94714d, 0.1, fy + 0.2, 1.05);
  // 暖光
  const pl: any = new T.PointLight(0xffd9a0, 0.9, 8);
  pl.position.set(0, fy + 2.1, 0.6);
  g.add(pl);
  scene.add(g);
}

let idleLoading = false;
function tryIdle(): void {
  if (!EMBED || idleFrames || idleLoading) return;
  idleLoading = true;
  loadPoses().then((clips) => {
    if (clips && clips["St_Idle_1"]) idleFrames = clips["St_Idle_1"];
    idleLoading = false;
  });
}

// 恢复站姿：四元数归单位，根骨回到 rigRest[0]
function resetPose(): void {
  anim = null;
  if (playingCard) {
    playingCard.classList.remove("playing");
    playingCard = null;
  }
  if (!bones) return;
  for (const b of bones) b.quaternion.set(0, 0, 0, 1);
  bones[0].position.set(rigRest[0][0], rigRest[0][1], rigRest[0][2]);
}

// 按时间采样：相邻两帧位置线性插值，四元数 slerp
function applyClip(frames: number[][], sec: number): void {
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

function startAnim(frames: number[][]): void {
  if (!bones || !frames || frames.length < 2) return;
  anim = { clip: frames, t: 0, dur: (frames.length - 1) / CAST_FPS };
  lastTick = performance.now();
  applyClip(frames, 0);
}

function loop(): void {
  if (!renderer || !scene || !cam || !boundCanvas || !boundCanvas.isConnected) { looping = false; return; }
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = lastTick ? Math.min(0.1, Math.max(0, (now - lastTick) / 1000)) : 0;
  lastTick = now;
  if (anim) {
    anim.t += dt;
    if (anim.t >= anim.dur) resetPose();
    else applyClip(anim.clip, anim.t);
  } else if (idleFrames && bones) {
    const dur = (idleFrames.length - 1) / CAST_FPS;
    if (dur > 0) applyClip(idleFrames, (now / 1000) % dur);
  }
  if (EMBED && !dragging) yaw += dt * 0.12;
  // 相机环绕（orbit）：模型保持直立，yaw 无限水平 360°，pitch 可看顶/底
  cam.position.set(
    dist * Math.sin(yaw) * Math.cos(pitch),
    dist * Math.sin(pitch),
    dist * Math.cos(yaw) * Math.cos(pitch)
  );
  cam.lookAt(0, 0, 0);
  renderer.render(scene, cam);
}

function initViewer(): void {
  const cv = $<HTMLCanvasElement>("viewerCanvas");
  if (!cv) return;
  if (boundCanvas === cv) {
    resizeViewer();
    return;
  } // 同一张 canvas：复用现有 renderer
  // 页面重绘后 canvas 是新的（切皮肤 / 进详情页）→ 旧 renderer 作废，重建并绑到新 canvas
  if (renderer) {
    try {
      renderer.dispose();
    } catch (e) {}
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
  const pts = new Map<number, [number, number]>();
  let drag: [number, number, number, number] | null = null;
  let pinch: { d: number; dist: number } | null = null;
  cv.addEventListener("pointerdown", (e) => {
    try {
      cv.setPointerCapture(e.pointerId);
    } catch (err) {}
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
    pitch = clamp(drag[3] + (e.clientY - drag[1]) * 0.008, -1.45, 1.45);
  });
  const up = (e: PointerEvent) => {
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
      dist = clamp(dist + e.deltaY * 0.002, 1.2, 7);
    },
    { passive: false }
  );
  if (!looping) {
    looping = true;
    window.addEventListener("resize", resizeViewer);
    loop();
  }
}

function resizeViewer(): void {
  const cv = $<HTMLCanvasElement>("viewerCanvas");
  if (!cv || !renderer || !cam) return;
  const w = cv.clientWidth || 320;
  const h = cv.clientHeight || 260;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}

// 分块加载：先到先显示（套装先加载，头发/头随后补上），不再整组等待
function showModel(models: string[]): void {
  const token = ++loadToken;
  curSuitNo = suitNoFromModels(models);
  if (!inner) return;
  if (!models || !models.length) {
    const ld0 = $("viewerLoading");
    if (ld0) { ld0.style.display = "flex"; ld0.textContent = "该角色暂无模型"; }
    const dlb0 = document.getElementById("dlModel") as any;
    if (dlb0) dlb0.style.display = "none";
    return;
  }
  const dlbOn = document.getElementById("dlModel") as any;
  if (dlbOn) dlbOn.style.display = "";
  resetPose();
  if (skeleton) {
    try {
      skeleton.dispose();
    } catch (e) {}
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
      buildRoom();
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
            // 站姿包围盒直接复用几何体原始包围盒，避免 SkinnedMesh 逐顶点蒙皮计算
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

// ---------------- 技能动作播放 ----------------
function loadPoses(): Promise<Record<string, number[][]> | null> {
  const w = window as any;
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

// 从当前皮肤 models 里取套装号（g_character_xxx_suit_14 / _suit_14_low → 14）
function suitNoFromModels(models: string[]): number {
  for (const m of models || []) {
    const mm = /_suit_(\d+)/.exec(m);
    if (mm) return +mm[1];
  }
  return 0;
}

function pickCastClip(clips: Record<string, number[][]>, roleId: string, suit: number): number[][] | null {
  const suitKey = SUIT_CAST_ANIM[roleId + ":" + suit];
  const roleKey = ROLE_CAST_ANIM[roleId];
  const key =
    (suitKey && clips[suitKey] ? suitKey : "") ||
    (roleKey && clips[roleKey] ? roleKey : "") ||
    FALLBACK_CAST_ANIM;
  return clips[key] || null;
}

function startSkill(skillId: string, card: HTMLElement | null): void {
  const clips: Record<string, number[][]> | undefined =
    (window as any).AVATAR_POSES && (window as any).AVATAR_POSES.clips;
  if (!clips || !curRole || !bones) return;
  const frames = pickCastClip(clips, curRole, curSuitNo);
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

function playSkill(card: HTMLElement, skillId: string): void {
  if (!curRole) return;
  const clips: Record<string, number[][]> | undefined =
    (window as any).AVATAR_POSES && (window as any).AVATAR_POSES.clips;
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

// ---------------- 页面状态 / 路由 ----------------
let tab: TabKey = "roles";
let selSkin = 0;
let curRole: string | null = null;

function parseHash(): void {
  curRole = parseRoleHash(location.hash || "", ROLES);
}

const backBtn = $("back");
if (backBtn)
  backBtn.onclick = () => {
    if (curRole) history.back();
    else if (history.length > 1) history.back();
    else location.href = "list.html#home";
  };
window.addEventListener("hashchange", () => {
  render();
});

// 确认查看弹窗
let cfRole: string | null = null;
function openConfirm(rid: string): void {
  const r: RoleEntry | undefined = ROLES[rid];
  if (!r) return;
  cfRole = rid;
  const cfName = $("cfName");
  if (cfName) cfName.textContent = r[0];
  const cfIcon = $<HTMLImageElement>("cfIcon");
  if (cfIcon) cfIcon.src = ICONS[rid] || "";
  const cfWrap = $("cfWrap");
  if (cfWrap) cfWrap.hidden = false;
}
const cfCancelBtn = $("cfCancel");
if (cfCancelBtn)
  cfCancelBtn.onclick = () => {
    const w = $("cfWrap");
    if (w) w.hidden = true;
    cfRole = null;
  };
const cfWrapEl = $("cfWrap");
if (cfWrapEl)
  cfWrapEl.onclick = (e) => {
    if (e.target === cfWrapEl) {
      cfWrapEl.hidden = true;
      cfRole = null;
    }
  };
const cfOkBtn = $("cfOk");
if (cfOkBtn)
  cfOkBtn.onclick = () => {
    const rid = cfRole;
    const w = $("cfWrap");
    if (w) w.hidden = true;
    cfRole = null;
    if (rid != null) {
      selSkin = 0;
      location.hash = "role=" + rid; // 触发 hashchange → 渲染详情页
    }
  };

function renderRoleList(): string {
  return roleListHtml(ROLES, ICONS, esc);
}
function renderSkillList(): string {
  return skillListHtml(SK, esc);
}

let viewerFull = false;
function setViewerFull(on: boolean): void {
  const box = document.getElementById("viewerBox");
  viewerFull = on;
  if (box) box.classList.toggle("full", on);
  try {
    const A = (window as any).Android;
    // 全屏：跟随重力感应（横竖屏都自适应）；退出：恢复竖屏
    if (A && A.setOrientation) A.setOrientation(on ? "sensor" : "portrait");
  } catch (e) {}
  setTimeout(() => { try { resizeViewer(); } catch (e) {} }, 60);
  setTimeout(() => { try { resizeViewer(); } catch (e) {} }, 320);
}
// 系统返回键：全屏时先退出全屏；角色详情 → 返回列表；其余交回页面
(window as any).czrBack = function (): boolean {
  const cw = document.getElementById("cfWrap") as any;
  if (cw && !cw.hidden) { cw.hidden = true; cfRole = null; return true; }
  if (viewerFull) { setViewerFull(false); return true; }
  if (curRole) { history.back(); return true; }
  return false;
};

let lastDetailRid = "";
function renderDetail(app: HTMLElement, rid: string, r: RoleEntry): void {
  if (lastDetailRid !== rid) { lastDetailRid = rid; selSkin = 0; }
  const info: RoleSkinsResult = roleSkins(rid, ROLES, CLOTHES);
  // 酒馆衣柜试穿：#role=4&wear=200004,200015,...&item=10214
  const wm = /[#&]wear=([\d,]+)/.exec(location.hash || "");
  if (wm) {
    const ids = wm[1].split(",").map((x) => Number(x)).filter((n) => n && CLOTHES[n] && CLOTHES[n][2]);
    const models = ids.map((n) => CLOTHES[n][2]);
    const im = /[#&]item=(\d+)/.exec(location.hash || "");
    if (im) {
      const items = ((window as any).WARDROBE || {}).items || {};
      const it = items[im[1]];
      if (it && it[1]) models.push(it[1]);
    }
    if (models.length) {
      info.skins.push({ name: "衣柜试穿", models: models });
      selSkin = info.skins.length - 1;
    }
  }
  if (selSkin >= info.skins.length) selSkin = 0;
  const skillIds = roleSkillIds(rid, SK);
  app.innerHTML = detailHtml(r, selSkin, info.skins, skillIds, SK, esc);
  app.querySelectorAll<HTMLElement>("[data-skin]").forEach((b) => {
    b.onclick = () => {
      const i = Number(b.dataset.skin);
      if (i === selSkin) return;
      selSkin = i;
      // 不整页重绘（否则 canvas 会被换掉），只切 chip 状态 + 换模型
      app
        .querySelectorAll<HTMLElement>("[data-skin]")
        .forEach((x) => x.classList.toggle("on", Number(x.dataset.skin) === selSkin));
      showModel(info.skins[selSkin].models);
    };
  });
  app.querySelectorAll<HTMLElement>(".skill-card.playable[data-skill]").forEach((c) => {
    c.onclick = () => playSkill(c, c.dataset.skill || "");
  });
  pendingSkill = null;
  initViewer();
  showModel(info.skins[selSkin].models);
  tryIdle();
  const dlBtn = document.getElementById("dlModel");
  if (dlBtn) dlBtn.onclick = () => { void downloadCurrentModel(); };
  const vbox = document.getElementById("viewerBox");
  if (vbox) {
    let lastTap = 0, lastX = 0, lastY = 0;
    const tap = (e: any) => {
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
    vbox.addEventListener("pointermove", (e: any) => { if (e.buttons) lastTap = 0; }); // 拖动不算点击
  }
  const exitBtn = document.getElementById("viewerExit");
  if (exitBtn) exitBtn.onclick = (e: any) => { if (e && e.stopPropagation) e.stopPropagation(); setViewerFull(false); };
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any);
  }
  return btoa(bin);
}

// 把当前皮肤的所有模型打包成 json 下载（别人可拿去玩/研究）
let dlBusy = false;
async function downloadCurrentModel(): Promise<void> {
  if (dlBusy) return;
  if (!curRole) return;
  const rid = curRole;
  const info = roleSkins(rid, ROLES, CLOTHES);
  const sk = info.skins[selSkin] || info.skins[0];
  if (!sk || !sk.models.length) { toast("该皮肤暂无模型可下载"); return; }
  const modelsSnap = sk.models.slice();
  const skinName = sk.name;
  const suitSnap = suitNoFromModels(modelsSnap);
  dlBusy = true;
  toast("正在打包模型…");
  try {
    const loaded = await Promise.all(modelsSnap.map((n) => loadModel(n)));
    const models: Record<string, any> = {};
    modelsSnap.forEach((n, i) => {
      if (loaded[i] && (window as any).REPLAY_MODELS[n]) models[n] = (window as any).REPLAY_MODELS[n];
    });
    const r = ROLES[rid];
    const out: any = {
      format: "czr-model-v1",
      about:
        "浮光超自然工具箱 · 资料库导出的角色建模。models[模型名] = { parts:[[顶点Float32 base64, 索引Uint32 base64, [[起始,数量,材质ID]…]]…], images:{材质ID: 贴图dataURL}, kind: 2/3/5/7=带骨骼蒙皮(每顶点13浮点: pos3+uv2+骨索引4+权重4) }",
      role: { id: rid, name: r ? r[0] : rid },
      skin: skinName,
      exportedAt: new Date().toISOString(),
      models,
    };
    const clips = (window as any).AVATAR_POSES && (window as any).AVATAR_POSES.clips;
    if (clips) {
      const suitKey = SUIT_CAST_ANIM[rid + ":" + suitSnap];
      const roleKey = ROLE_CAST_ANIM[rid];
      const key = (suitKey && clips[suitKey] ? suitKey : "") || (roleKey && clips[roleKey] ? roleKey : "") || FALLBACK_CAST_ANIM;
      if (key && clips[key]) out.clips = { [key]: clips[key], _note: "30fps，每帧 83 个浮点数：根位移 xyz + 20 根骨骼四元数" };
    }
    const json = JSON.stringify(out);
    const fname = "浮光模型-" + (r ? r[0] : rid) + "-" + skinName + ".json";
    if (typeof (window as any).Android !== "undefined" && (window as any).Android.saveModel) {
      (window as any).Android.saveModel(fname, bytesToB64(new TextEncoder().encode(json)));
    } else {
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast("已下载 " + fname);
    }
  } catch (e: any) {
    toast("打包失败：" + (e && e.message ? e.message : e));
  } finally {
    dlBusy = false;
  }
}
(window as any).onModelSaved = (ok: boolean, msg: string) => {
  toast(msg || (ok ? "已保存" : "保存失败"));
};

function render(): void {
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
    try { const A = (window as any).Android; if (A && A.setOrientation) A.setOrientation("portrait"); } catch (e) {}
  }
  // 回到列表：释放已加载的模型原始数据与几何缓存（避免连续看图鉴内存一直涨）
  try {
    const m = (window as any).REPLAY_MODELS;
    if (m) for (const k in m) delete m[k];
    geoBank.clear();
    for (const k in loading) delete loading[k];
  } catch (e) {}
  resetPose();
  pendingSkill = null;
  if (h1) h1.textContent = "资料库";
  if (app) {
    app.innerHTML =
      tabsHtml(tab) + (tab === "roles" ? renderRoleList() : renderSkillList());
    app.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.tab as TabKey;
        render();
      };
    });
    app.querySelectorAll<HTMLElement>("[data-role]").forEach((b) => {
      b.onclick = () => openConfirm(b.dataset.role || "");
    });
  }
}
render();

// ---- AI 操控接口（window.CZR_AI）----
(window as any).CZR_AI = {
  version: 1,
  page: "codex",
  state: () => ({ page: "codex", role: curRole, fullscreen: viewerFull }),
  openRole: (id: any) => {
    const k = String(id);
    if (!ROLES[k]) return false;
    if (viewerFull) setViewerFull(false);
    selSkin = 0;
    location.hash = "#role=" + k;
    return true;
  },
  toList: () => { location.hash = ""; return true; },
  exitFull: () => { setViewerFull(false); return true; },
};
