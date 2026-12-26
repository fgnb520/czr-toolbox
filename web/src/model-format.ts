/* ============================================================================
 * 3D 模型数据格式（window.REPLAY_MODELS）—— 统一 schema / 骨骼表 / 解码工具
 * ----------------------------------------------------------------------------
 * 每个模型文件（assets/3d/data/models/*.js）形如：
 *   REPLAY_MODELS["模型名"] = {
 *     kind: number,                 // 2/3/5/7 = 带骨骼蒙皮；其余 = 静态网格
 *     parts: [[顶点Float32-b64, 索引Uint32-b64, [[起始索引, 数量, 材质ID], ...]], ...],
 *     images: { [材质ID]: "data:image/png;base64,..." },   // 贴图
 *   };
 * 顶点布局：
 *   · kind != 0（带骨骼蒙皮）→ 13 个 float：位置3 + UV2 + 骨骼索引4 + 权重4
 *   · kind == 0（静态网格）  → 5 个 float：位置3 + UV2（法线运行时 computeVertexNormals）
 * ----------------------------------------------------------------------------
 * 骨骼：共 20 根（索引 = 顶点骨索引里的值），rest 为模型空间坐标（单位：米）
 *   0 骨盆   1 腰     2 胸     3 颈     4 头     5 头顶
 *   6 左髋   7 左膝   8 左脚   9 左锁骨 10 左上臂 11 左前臂 12 左手
 *   13 右髋  14 右膝  15 右脚  16 右锁骨 17 右上臂 18 右前臂 19 右手
 * 动作片段（window.AVATAR_POSES.clips[名称]）：
 *   frames[i] = [根骨位移 x,y,z, 骨0 四元数 xyzw, 骨1 四元数 xyzw, ...]（30fps）
 * ========================================================================== */

export const BONE_NAMES: string[] = [
  "骨盆", "腰", "胸", "颈", "头", "头顶",
  "左髋", "左膝", "左脚", "左锁骨", "左上臂", "左前臂", "左手",
  "右髋", "右膝", "右脚", "右锁骨", "右上臂", "右前臂", "右手",
];
export const BONE_IDS: string[] = [
  "pelvis", "spine", "chest", "neck", "head", "crown",
  "hip_L", "knee_L", "foot_L", "clavicle_L", "upperarm_L", "forearm_L", "hand_L",
  "hip_R", "knee_R", "foot_R", "clavicle_R", "upperarm_R", "forearm_R", "hand_R",
];
export const BONE_COUNT = 20;
export const BONE_REST: number[][] = [
  [0, 1.19, -0.03], [0, 1.23, -0.04], [0, 1.48, -0.04], [0, 1.69, -0.04], [0, 1.91, 0], [0, 2.02, 0],
  // 左（sign = -1）
  [-0.12, 1.19, -0.03], [-0.12, 0.69, 0], [-0.12, 0.15, 0.05],
  [-0.04, 1.86, 0.01], [-0.17, 1.83, 0.01], [-0.47, 1.65, 0.01], [-0.75, 1.48, -0.02],
  // 右（sign = +1）
  [0.12, 1.19, -0.03], [0.12, 0.69, 0], [0.12, 0.15, 0.05],
  [0.04, 1.86, 0.01], [0.17, 1.83, 0.01], [0.47, 1.65, 0.01], [0.75, 1.48, -0.02],
];
export const BONE_PARENT: number[] = [
  -1, 0, 1, 2, 3, 4,
  0, 6, 7, 3, 9, 10, 11,
  0, 13, 14, 3, 16, 17, 18,
];

export interface ModelPartRaw { 0: string; 1: string; 2: number[][] }
export interface ModelDataRaw { kind?: number; parts: any[]; images?: Record<string, string> }

/** 是否带骨骼蒙皮：kind 非 0 都是蒙皮模型（顶点 13 float）；kind 0 = 静态网格（5 float） */
export const isSkinnedKind = (kind: number): boolean => !!kind;
/** 每个顶点占用的 float 数（蒙皮 13 / 静态 5） */
export const vertexFloats = (kind: number): number => (kind ? 13 : 5);

/** base64 → Float32Array（顶点） */
export function decodeFloats(b64: string): Float32Array {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Float32Array(buf);
}

/** base64 → Uint32Array（索引） */
export function decodeIndices(b64: string): Uint32Array {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Uint32Array(buf);
}

/** 统计一个模型的规模（供 manifest / 调试用） */
export function modelStats(name: string, m: ModelDataRaw): {
  name: string; kind: number; skinned: boolean; parts: number; verts: number; tris: number; images: number; groups: number;
} {
  let verts = 0, tris = 0, groups = 0;
  for (const p of m.parts || []) {
    const v = decodeFloats(String(p[0] || "")).length;
    const vl = vertexFloats(Number(m.kind) || 0);
    verts += Math.floor(v / vl);
    tris += Math.floor(decodeIndices(String(p[1] || "")).length / 3);
    groups += Array.isArray(p[2]) ? p[2].length : 0;
  }
  return { name, kind: Number(m.kind) || 0, skinned: isSkinnedKind(Number(m.kind) || 0), parts: (m.parts || []).length, verts, tris, images: Object.keys(m.images || {}).length, groups };
}
