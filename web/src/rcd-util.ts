/* rcd-util.ts — .rcd 解析器的纯字节/容器工具（从 rcd.ts 拆出，行为保持不变）
 *
 * 数据格式：.rcd 为 protobuf 风格二进制流（wire 类型 0=varint、1=fixed64、2=length-delimited、5=fixed32），
 * 顶层用 key 1 存逐帧事件、key 2 存场景；这里只负责与 DOM/业务无关的底层解码：
 *   - varint / varintBig：uint64 变长整数（≤2^49 用 Number 快路径，64 位大数回退 BigInt 并转有符号）
 *   - readAll：把整段字节读成 [字段号, 值] 列表（值可能是 number 或 Uint8Array 子视图）
 *   - fields：把一段消息读成 {字段号: 值} 对象（同号字段后者覆盖前者）
 *   - vals：按字段号取出所有重复值（顺序保留）
 *   - packed：解 packed repeated varint 为 number[]
 *   - vector：解极坐标/朝向用 zigzag 小数向量（值 / 2 / 100，取前 3 个分量，缺省补 0）
 *   - layout：从场景消息 key 15 提取带坐标的物件布局行
 *   - sameRowValues / append：时间序列行去重与同时间戳覆盖（避免重复采样）
 *   - startsWith / containsSeq：字节模式匹配（用于识别实体属性块）
 * 全部函数不依赖 DOM，可直接在 Node 中单测（tools/test_rcd_util.js）。
 */

declare const BigInt: (value: number | string) => any;

export const P2: number[] = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768,
  65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216, 33554432,
  67108864, 134217728, 268435456, 536870912, 1073741824, 2147483648, 4294967296,
  8589934592, 17179869184, 34359738368, 68719476736, 137438953472, 274877906944,
  549755813888, 1099511627776, 2199023255552, 4398046511104, 8796093022208,
  17592186044416, 35184372088832, 70368744177664, 140737488355328, 281474976710656];

/** 读取一个 varint，返回 [值, 新下标]；超出 49 位自动走 varintBig */
export function varint(buf: Uint8Array, i: number): [number, number] {
  const i0 = i;
  let b: number = buf[i++];
  if (b < 128) return [b, i];
  let v = b & 127, s = 7;
  for (;;) {
    b = buf[i++];
    if (s >= 49) return varintBig(buf, i0);
    v += (b & 127) * P2[s];
    if (b < 128) return [v, i];
    s += 7;
  }
}

/** 64 位 varint：用 BigInt 累加，超出 2^63 按有符号 64 位转负数 */
export function varintBig(buf: Uint8Array, i: number): [number, number] {
  let big: any = BigInt(0), s: any = BigInt(0), b: number;
  do { b = buf[i++]; big |= BigInt(b & 127) << s; s += BigInt(7); } while (b >= 128);
  return [Number(big >= (BigInt(1) << BigInt(63)) ? big - (BigInt(1) << BigInt(64)) : big), i];
}

/** 把整段消息读成 [字段号, 值] 列表（纯字节解码，不解嵌套消息） */
export function readAll(buf: Uint8Array): [number, any][] {
  const out: [number, any][] = [];
  let i = 0;
  while (i < buf.length) {
    let t: number;
    [t, i] = varint(buf, i);
    const w = t & 7;
    let v: any;
    if (w === 0) { [v, i] = varint(buf, i); }
    else if (w === 2) { let n: number; [n, i] = varint(buf, i); v = buf.subarray(i, i + n); i += n; }
    else if (w === 1) { v = buf.subarray(i, i + 8); i += 8; }
    else if (w === 5) { v = buf.subarray(i, i + 4); i += 4; }
    else throw new Error("wire " + w);
    out.push([t >> 3, v]);
  }
  return out;
}

/** 把一段消息读成 {字段号: 值}；空输入返回空对象，同号字段后者覆盖前者 */
export function fields(b: any): Record<number, any> {
  const o: Record<number, any> = {};
  if (!b) return o;
  let i = 0;
  while (i < b.length) {
    let t: number; [t, i] = varint(b, i);
    const w = t & 7, f = t >> 3;
    let v: any;
    if (w === 0) { [v, i] = varint(b, i); }
    else if (w === 2) { let n: number; [n, i] = varint(b, i); v = b.subarray(i, i + n); i += n; }
    else if (w === 1) { v = b.subarray(i, i + 8); i += 8; }
    else if (w === 5) { v = b.subarray(i, i + 4); i += 4; }
    else throw new Error("wire " + w);
    o[f] = v;
  }
  return o;
}

/** 取出消息中指定字段号的全部值（保留出现顺序） */
export function vals(a: any, key: number): any[] {
  if (!a) return [];
  const out: any[] = [];
  let i = 0;
  while (i < a.length) {
    let t: number; [t, i] = varint(a, i);
    const w = t & 7;
    let v: any;
    if (w === 0) { [v, i] = varint(a, i); }
    else if (w === 2) { let n: number; [n, i] = varint(a, i); v = a.subarray(i, i + n); i += n; }
    else if (w === 1) { v = a.subarray(i, i + 8); i += 8; }
    else if (w === 5) { v = a.subarray(i, i + 4); i += 4; }
    else throw new Error("wire " + w);
    if ((t >> 3) === key) out.push(v);
  }
  return out;
}

/** 解 packed repeated varint（空输入返回空数组） */
export function packed(x: any): number[] {
  if (!x) return [];
  const out: number[] = [];
  let i = 0;
  while (i < x.length) { let v: number; [v, i] = varint(x, i); out.push(v); }
  return out;
}

/** 解 3 分量 zigzag 缩放向量：值 / 2 / 100，缺省分量补 0 */
export function vector(a: Uint8Array): number[] {
  const out = [0, 0, 0];
  let i = 0;
  while (i < a.length) {
    const tag = a[i] >> 3; i++;
    let v: number; [v, i] = varint(a, i);
    if (tag >= 1 && tag <= 3) {
      const zz = (v % 2 === 0) ? v / 2 : -(v + 1) / 2;
      out[tag - 1] = zz / 100;
    }
  }
  return out;
}

/** 从场景消息 key 15 提取物件布局：[id, x, y, z, 朝向3, 向量3]；过滤 z[1]<100000 与零坐标 */
export function layout(m: Uint8Array): any[] {
  const items: any[] = [];
  for (const v of vals(m, 15)) {
    const z = fields(v);
    if (z[21] === undefined || z[1] < 100000) continue;
    const pos = fields(z[21]);
    const xyz = [1, 2, 3].map(k => (pos[k] || 0) / 10000);
    if (xyz[0] === 0 && xyz[1] === 0 && xyz[2] === 0) continue;
    items.push([z[2], ...xyz, ...vector(z[7] || new Uint8Array(0)), ...vector(z[8] || new Uint8Array(0))]);
  }
  return items;
}

/** 比较时间序列最后一行与新值（不含时间戳）是否完全相同 */
export function sameRowValues(last: any[], p: any[]): boolean {
  if (last.length - 1 !== p.length) return false;
  for (let i = 0; i < p.length; i++) if (last[i + 1] !== p[i]) return false;
  return true;
}

/** 追加时间序列行：同时间戳覆盖最后一行；与最后一行值相同则跳过 */
export function append(arr: any[], t: number, p: any[]): void {
  const last = arr[arr.length - 1];
  if (last && last[0] === t) arr[arr.length - 1] = [t, ...p];
  else if (!last || !sameRowValues(last, p)) arr.push([t, ...p]);
}

/** 判断字节串是否以指定模式开头 */
export function startsWith(buf: Uint8Array, pat: number[]): boolean {
  if (buf.length < pat.length) return false;
  for (let i = 0; i < pat.length; i++) if (buf[i] !== pat[i]) return false;
  return true;
}

/** 在 upto 限定的前缀范围内查找连续子序列 */
export function containsSeq(buf: Uint8Array, seq: number[], upto?: number): boolean {
  const lim = Math.min(buf.length, upto || buf.length);
  for (let i = 0; i + seq.length <= lim; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}
