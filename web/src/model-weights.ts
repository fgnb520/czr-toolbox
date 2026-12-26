/* ============================================================================
 * 3D 蒙皮权重修正（纯函数，从 codex.ts 的 fixWristAccessoryWeights 拆出）
 * 问题：手腕饰品（手环 / 袖饰）模型有些错绑到躯干骨骼 3，看起来会跟着身体飘
 * 方案：若整块网格位于「手腕附近」（|cx| 0.55~1.0、cy 1.15~1.75、尺寸 < 0.45）
 *       且手臂骨（11/12/18/19）权重 ≤ 25%，则把全部顶点改绑到对应手骨（左手 12 / 右手 19）
 * 顶点布局：13 float = pos3 + uv2 + 骨索引4 + 权重4（见 model-format.ts）
 * ========================================================================== */

/** 手臂相关骨骼索引（左前臂 11、左手 12、右前臂 18、右手 19） */
export const ARM_BONES = [11, 12, 18, 19];

/** 原地修正手腕饰品权重（非 Float32Array 数组也可以；不满足条件则不动） */
export function fixWristAccessoryWeights(arr: any): void {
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
      const w = arr[i + 9 + j];
      if (w > 0.05) {
        totalWeight += w;
        const bi = Math.round(arr[i + 5 + j]);
        if (ARM_BONES.indexOf(bi) >= 0) armWeight += w;
      }
    }
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const w = maxX - minX, h = maxY - minY, d = maxZ - minZ;
  const nearWrist = Math.abs(cx) > 0.55 && Math.abs(cx) < 1.0 && cy > 1.15 && cy < 1.75 && w < 0.45 && h < 0.45 && d < 0.4;
  if (!nearWrist || !totalWeight || armWeight > totalWeight * 0.25) return;
  const hand = cx >= 0 ? 19 : 12; // 右手 19 / 左手 12
  for (let i = 0; i + 13 <= arr.length; i += 13) {
    arr[i + 5] = hand;
    arr[i + 6] = arr[i + 7] = arr[i + 8] = 0;
    arr[i + 9] = 1;
    arr[i + 10] = arr[i + 11] = arr[i + 12] = 0;
  }
}
