/* .rcd parser — JS port of Jiaozi06/Preternatural-Match-Replay-System replay.py
 * 许可：BY-NC-SA-NCA 1.0（非商业、署名、相同方式共享，原作者 Jiaozi06）
 */

declare const module: any;
declare const BigInt: (value: number | string) => any;

const TD = new TextDecoder();

const P2: number[] = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768,
  65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216, 33554432,
  67108864, 134217728, 268435456, 536870912, 1073741824, 2147483648, 4294967296,
  8589934592, 17179869184, 34359738368, 68719476736, 137438953472, 274877906944,
  549755813888, 1099511627776, 2199023255552, 4398046511104, 8796093022208,
  17592186044416, 35184372088832, 70368744177664, 140737488355328, 281474976710656];

// 常见值（≤ 2^49）用 Number 累加；只有真正的 64 位大数才回退 BigInt
function varint(buf: Uint8Array, i: number): [number, number] {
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

function varintBig(buf: Uint8Array, i: number): [number, number] {
  let big: any = BigInt(0), s: any = BigInt(0), b: number;
  do { b = buf[i++]; big |= BigInt(b & 127) << s; s += BigInt(7); } while (b >= 128);
  return [Number(big >= (BigInt(1) << BigInt(63)) ? big - (BigInt(1) << BigInt(64)) : big), i];
}

function readAll(buf: Uint8Array): [number, any][] {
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

function fields(b: any): Record<number, any> {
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

function vals(a: any, key: number): any[] {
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

function packed(x: any): number[] {
  if (!x) return [];
  const out: number[] = [];
  let i = 0;
  while (i < x.length) { let v: number; [v, i] = varint(x, i); out.push(v); }
  return out;
}

function vector(a: Uint8Array): number[] {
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

function layout(m: Uint8Array): any[] {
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

// last 是 [t, ...值]，p 是新值（不含时间），避免 slice 分配
function sameRowValues(last: any[], p: any[]): boolean {
  if (last.length - 1 !== p.length) return false;
  for (let i = 0; i < p.length; i++) if (last[i + 1] !== p[i]) return false;
  return true;
}

function append(arr: any[], t: number, p: any[]): void {
  const last = arr[arr.length - 1];
  if (last && last[0] === t) arr[arr.length - 1] = [t, ...p];
  else if (!last || !sameRowValues(last, p)) arr.push([t, ...p]);
}

const EXTRA_KINDS = [13, 17, 23, 32, 36, 37, 44, 78, 79, 136, 140, 149, 232, 284, 303, 306, 308, 382];

function startsWith(buf: Uint8Array, pat: number[]): boolean {
  if (buf.length < pat.length) return false;
  for (let i = 0; i < pat.length; i++) if (buf[i] !== pat[i]) return false;
  return true;
}
function containsSeq(buf: Uint8Array, seq: number[], upto?: number): boolean {
  const lim = Math.min(buf.length, upto || buf.length);
  for (let i = 0; i + seq.length <= lim; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

function convert(b: Uint8Array, id?: string): any {
  const players = new Map<any, any>();
  const objects: Record<any, any> = {}, finishes: Record<any, any> = {}, levels: Record<any, any> = {}, rounds: Record<any, any> = {}, reserve: Record<any, any> = {};
  const chat: any[] = [];
  const bullets = new Map<any, any>();
  const entities = new Map<any, any>();
  const skillEnts = new Map<any, any>();
  const bagEnts = new Map<any, any>(); // 腰包/容器（kind 152）内容：bag 实体 e → 时间序列 [t, 6 格 entity]
  const fuels: Record<any, any> = {}; // 喷气背包（kind 107）燃料/耐久：[t, 已消耗, 满值]
  const voices: any[] = [];
  let duration = 0, mode = 0, own = 0, start = 0, scene: any = null;

  for (const [key, raw] of readAll(b)) {
    if (key === 2) { scene = raw; continue; }
    if (key !== 1) continue;
    const w = fields(raw);
    const t = w[1] || 0;
    const typ = w[2];
    let a: any = w[3] || new Uint8Array(0);
    duration = Math.max(t, duration);

    if (typ === 196609) {
      const main = fields(a);
      own = main[2];
      mode = main[6];
      start = main[4];
      a = main[5];
    }
    if (typ === 196609 || typ === 196614) {
      for (const data of vals(a, 1)) {
        const z = fields(data);
        let p = players.get(z[1]);
        if (!p) { p = { e: z[1], pos: [], look: [], hp: [], energy: [], last: t }; players.set(z[1], p); }
        p.uid = z[2];
        p.name = z[3] ? TD.decode(z[3]) : "";
        p.team = z[44] || 0;
        p.role = fields(z[38])[1] || 1;
        p.clothes = packed(z[16] || new Uint8Array(0));
        for (const k of ["inventory", "actions", "movement", "velocity", "jump", "ground"]) if (!p[k]) p[k] = [];
        const outfit: Record<any, any> = {};
        for (const v of vals(z[38] || new Uint8Array(0), 2)) {
          const f = fields(v);
          if (f[1] !== undefined) outfit[f[1]] = f[2];
        }
        p.outfit = outfit;
      }
    } else if (typ === 196668) {
      const z = fields(a);
      chat.push([t, z[1] || 0, z[2] ? TD.decode(z[2]) : ""]);
    } else if (typ === 197466) {
      for (const [k2, v2] of readAll(a)) {
        if (k2 !== 2) continue;
        const outer = fields(v2), ib = outer[2];
        if (!ib) continue;
        const inner = fields(ib), lb = inner[2];
        if (!lb) continue;
        const link = TD.decode(lb);
        if (link.indexOf('https://rec-voice.preternatural.cn/') !== 0) continue;
        const mm = link.match(/_(\d{9,})\.ogg$/);
        const sec = mm ? Number(mm[1]) : 0;
        voices.push({ t: sec ? (sec - start) * 1000 : t, link: link, uid: inner[1] || 0 });
      }
    } else if (typ === 197460) {
      for (const [k, ent] of readAll(a)) {
        if (k !== 6) continue;
        const it = readAll(ent);
        if (!it.length) continue;
        const [tag, e] = it[0];
        if (tag !== 1) continue;
        if (!players.has(e)) {
          const z = fields(ent);
          const ty = z[3], cfg = z[2];
          // 技能实体：84=创建(owner,skillId)，150=冷却(cur,max,…)，151=就绪状态，181=冷却速率
          for (let idx = 1; idx < it.length; idx++) {
            const [attr, val] = it[idx];
            if (attr !== 4) continue;
            const prop = fields(val);
            const kind = prop[1];
            // kind 107：喷气背包燃料/耐久（values = [已消耗, 满值]，满值 1800）
            if (kind === 107) {
              const fv = packed(prop[3] || new Uint8Array(0));
              if (fv.length >= 2) {
                if (!fuels[e]) fuels[e] = [];
                append(fuels[e], t, fv.slice(0, 2));
              }
              continue;
            }
            // kind 152：容器（腰包 10208）内的 6 格内容
            if (kind === 152 && prop[4] !== undefined) {
              const slots: number[] = [];
              for (const [k2, v2] of readAll(prop[4])) {
                if (k2 !== 2) continue;
                const f = fields(v2);
                const index = f[1] || 0;
                if (index >= 0 && index < 64) {
                  while (slots.length <= index) slots.push(0);
                  slots[index] = f[2] || 0;
                }
              }
              if (slots.length) {
                let arr = bagEnts.get(e);
                if (!arr) bagEnts.set(e, (arr = []));
                append(arr, t, slots.slice(0, 6));
              }
              continue;
            }
            if (kind !== 84 && kind !== 150 && kind !== 151 && kind !== 181) continue;
            const v = packed(prop[3] || new Uint8Array(0));
            if (!v.length) continue;
            let sk = skillEnts.get(e);
            if (!sk) skillEnts.set(e, (sk = { e, owner: 0, skillId: 0, link: 0, cd: [], st: [], rate: [] }));
            if (kind === 84) {
              if (v.length >= 3) { sk.owner = v[0]; sk.skillId = v[1]; sk.link = v[2]; }
            } else if (kind === 150) sk.cd.push([t, ...v]);
            else if (kind === 151) sk.st.push([t, ...v]);
            else if (kind === 181) sk.rate.push([t, ...v]);
          }
          if (ty === 2) {
            if (cfg) objects[e] = cfg;
            if (cfg === 25762) {
              for (const block of vals(ent, 4)) {
                const bp = fields(block);
                if (bp[1] === 1) {
                  const v = packed(bp[3] || new Uint8Array(0));
                  if (v.length >= 3) {
                    let b = bullets.get(e);
                    if (!b) { b = { e, pts: [] }; bullets.set(e, b); }
                    b.pts.push([t, v[0] / 1000, v[1] / 1000, v[2] / 1000]);
                  }
                }
              }
            } else {
              for (const block of vals(ent, 4)) {
                if (startsWith(block, [0x08, 0x34]) || startsWith(block, [0x08, 0x50]) || startsWith(block, [0x08, 0x87, 0x01])) {
                  const attr = fields(block);
                  const values = packed(attr[3] || new Uint8Array(0));
                  if (attr[1] === 52 && values.length >= 3 && values[2] > 0) {
                    if (!levels[e]) levels[e] = [];
                    append(levels[e], t, [Math.round(100 * values[1] / values[2]), values[0]]);
                  }
                  if (attr[1] === 80 && values.length) {
                    if (!rounds[e]) rounds[e] = [];
                    append(rounds[e], t, [values.filter(x => x).length, values.length]);
                  }
                  if (attr[1] === 135 && values.length) {
                    if (!reserve[e]) reserve[e] = [];
                    append(reserve[e], t, values.slice(0, 2));
                  }
                }
                if (startsWith(block, [0x08, 0xa2, 0x01])) {
                  const values = packed(fields(block)[3] || new Uint8Array(0));
                  if (values.length) {
                    if (!finishes[e]) finishes[e] = [];
                    append(finishes[e], t, values.slice(0, 2));
                  }
                }
              }
            }
          }
          // 非子弹的实体：带位置的都收（怪 type14、物件 type2、场景 type1）
          if (ty !== undefined && cfg !== 25762) {
            for (const block of vals(ent, 4)) {
              if (block.length < 2 || block[0] !== 8 || block[1] !== 1) continue;
              const bp = fields(block);
              {
                const v = packed(bp[3] || new Uint8Array(0));
                if (v.length >= 3) {
                  let r = entities.get(e);
                  if (!r) { r = { e, ty, cfg, pts: [] }; entities.set(e, r); }
                  r.pts.push([t, Math.round(v[0] / 100), Math.round(v[1] / 100), Math.round(v[2] / 100)]);
                }
              }
            }
          }
          continue;
        }
        const p = players.get(e);
        p.last = t;
        for (let idx = 1; idx < it.length; idx++) {
          const [attr, val] = it[idx];
          if (attr !== 4) continue;
          const prop = fields(val);
          const kind = prop[1];
          if (kind === 164 && prop[4] !== undefined) {
            const slots: number[] = [];
            const bag = prop[4];
            for (const entry of vals(bag, 2)) {
              const slot = fields(entry);
              const index = slot[1] || 0;
              if (index >= 0 && index < 64) {
                while (slots.length <= index) slots.push(0);
                slots[index] = slot[2] || 0;
              }
            }
            if (slots.length) append(p.inventory, t, [fields(bag)[1] || 0, ...slots]);
          }
          const v = packed(prop[3] || new Uint8Array(0));
          if (EXTRA_KINDS.includes(kind)) {
            const ex = p.extra || (p.extra = {});
            (ex[kind] = ex[kind] || []).push([t, ...v]);
          }
          if (![1, 2, 16, 29, 31, 38, 202, 8, 7, 9, 61].includes(kind)) continue;
          if (kind === 7 && v.length === 3) append(p.velocity, t, v);
          else if (kind === 9 && v.length) append(p.jump, t, [v[0]]);
          else if (kind === 61 && v.length) append(p.ground, t, [v[0]]);
          else if (kind === 8 && v.length) append(p.movement, t, [v[v.length - 1]]);
          else if (kind === 38 || kind === 202) {
            if (v.length && v[0] && (kind === 202 || (v.length > 1 && v[1] !== 1))) {
              p.actions.push([t, v[0], kind, v.length > 1 ? v[1] : 0, v.length > 2 ? v[2] : 0]);
            }
          }
          else if (kind === 1 && v.length === 3) append(p.pos, t, v);
          else if (kind === 2 && v.length === 4 && !p.look.length) {
            const [x, y, z, q] = v;
            append(p.look, t, [
              Math.round((x * z + y * q) / 5000),
              Math.round((y * z - x * q) / 5000),
              Math.round(10000 - (x * x + y * y) / 5000),
            ]);
          }
          else if (kind === 16 && v.length >= 6 && (v[3] || v[4] || v[5])) append(p.look, t, v.slice(3, 6));
          else if (kind === 31 && v.length >= 5) p.hp.push([t, ...v.slice(0, 5)]);
          else if (kind === 29 && v.length >= 3) append(p.energy, t, [v[0], v[2]]);
        }
      }
    }
  }

  const mid = scene ? fields(scene)[1] : 0;
  if (mode !== 10006 || !scene || ![80006, 80007, 80008].includes(mid)) {
    throw new Error("这版只支持古蜀遗迹四队对抗的 80006、80007、80008 地图");
  }
  if (!players.size || !scene) throw new Error("没有玩家或地图数据");

  const roster = [...players.values()];
  for (const p of roster) {
    for (const key of ["pos", "look", "energy", "hp", "velocity", "jump", "ground", "actions", "inventory"]) {
      p[key].sort((a: any, b: any) => a[0] - b[0]);
    }
    let dist = 0; const trans: any[] = [];
    for (let i = 0; i < p.pos.length - 1; i++) {
      const a = p.pos[i], c = p.pos[i + 1];
      const dt = c[0] - a[0];
      const ds = Math.hypot(a[1] - c[1], a[2] - c[2], a[3] - c[3]) / 1000;
      if ((a[3] < -150000) !== (c[3] < -150000)) trans.push([c[0], c[3] < -150000 ? 1 : 0]);
      if (dt <= 1500 && ds < Math.max(3, dt * 0.035)) dist += ds;
    }
    p.dist = Math.round(dist);
    p.trans = trans;
  }
  const template: Record<any, any> = {};
  for (const z of vals(scene, 15).map(fields)) template[z[1]] = z[2];
  // 实体模板 cfg → 物品 id（供回放识别琵琶音波 10283 等）
  for (const it of entities.values()) it.item = template[it.cfg] || 0;
  const used = new Set<any>();
  for (const p of roster) for (const v of p.inventory) for (const e of v.slice(2)) if (e) used.add(e);
  for (const p of roster) for (const a of p.actions) used.add(a[1]);
  // 腰包内容里的实体也要生成装备信息（物品 id / 弹药 / 数量），供道具栏展开层显示
  for (const arr of bagEnts.values()) {
    arr.sort((a: any, b: any) => a[0] - b[0]);
    for (const row of arr) for (let k = 1; k < row.length; k++) if (row[k]) used.add(row[k]);
  }
  const equipment: Record<any, any> = {};
  for (const e of used) equipment[e] = [template[objects[e]] || 0, finishes[e] || [], levels[e] || [], rounds[e] || [], reserve[e] || [], fuels[e] || []];
  // 技能实体挂到所属玩家
  const skills = [...skillEnts.values()].filter((sk) => sk.owner);
  for (const sk of skills) {
    const p = players.get(sk.owner);
    if (p) (p.skills || (p.skills = [])).push(sk);
  }
  for (const p of roster) if (p.skills) p.skills.sort((a: any, b: any) => a.skillId - b.skillId || a.e - b.e);

  return {
    id: id || "",
    mode, own, start, map: mid, duration,
    count: roster.length,
    samples: roster.reduce((s, p) => s + p.pos.length, 0),
    players: roster, chat, layout: layout(scene), equipment,
    bullets: [...bullets.values()], voices, entities: [...entities.values()],
    skills, bags: Object.fromEntries(bagEnts),
  };
}

/** 轻量统计：只解析玩家名单 / uid 与 hp 事件（死亡、击杀），跳过位置、弹药、实体等重数据。
 *  返回 { own, duration, me:{e,uid,name,role}|null, kills, deaths } */
function stats(b: Uint8Array): any {
  let duration = 0, own = 0;
  const players = new Map<any, any>();
  const kills: Record<number, number> = Object.create(null);
  const deaths: Record<number, number> = Object.create(null);
  for (const [key, raw] of readAll(b)) {
    if (key !== 1) continue;
    const w: any = fields(raw);
    const t = w[1] || 0;
    const typ = w[2];
    let a: any = w[3] || new Uint8Array(0);
    if (t > duration) duration = t;
    if (typ === 196609) {
      const main: any = fields(a);
      own = main[2];
      a = main[5];
    }
    if (typ === 196609 || typ === 196614) {
      for (const data of vals(a, 1)) {
        const z: any = fields(data);
        let p = players.get(z[1]);
        if (!p) { p = { e: z[1], uid: 0, name: "", role: 1 }; players.set(z[1], p); }
        p.uid = z[2];
        p.name = z[3] ? TD.decode(z[3]) : "";
        p.role = fields(z[38])[1] || 1;
      }
    } else if (typ === 197460) {
      for (const [k, ent] of readAll(a)) {
        if (k !== 6) continue;
        const it = readAll(ent);
        if (!it.length) continue;
        const [tag, e] = it[0];
        if (tag !== 1 || !players.has(e)) continue;
        for (let idx = 1; idx < it.length; idx++) {
          const [attr, val] = it[idx];
          if (attr !== 4) continue;
          const prop: any = fields(val);
          if (prop[1] !== 31) continue; // kind 31 = 血量事件 [hp, dmg, ..., attacker]
          const v = packed(prop[3] || new Uint8Array(0));
          if (v.length >= 5 && v[0] <= 0) {
            deaths[e] = (deaths[e] || 0) + 1;
            const att = v[3] || 0;
            if (att) kills[att] = (kills[att] || 0) + 1;
          }
        }
      }
    }
  }
  let me: any = null;
  for (const p of players.values()) if (own && p.uid === own) me = p;
  const ownE = me ? me.e : 0;
  return {
    own,
    duration,
    me: me ? { e: me.e, uid: me.uid, name: me.name, role: me.role } : null,
    kills: ownE ? kills[ownE] || 0 : 0,
    deaths: ownE ? deaths[ownE] || 0 : 0,
  };
}

const api = { convert, readAll, fields, vals, packed, vector, layout, stats };
const root: any = typeof window !== "undefined" ? window : globalThis;
root.rcdParse = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;


export {};
