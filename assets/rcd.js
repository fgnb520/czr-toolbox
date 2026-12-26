/* .rcd parser — JS port of Jiaozi06/Preternatural-Match-Replay-System replay.py
 * 许可：BY-NC-SA-NCA 1.0（非商业、署名、相同方式共享，原作者 Jiaozi06）
 */
"use strict";
(function (root) {
  const TD = new TextDecoder();

  const P2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768,
    65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216, 33554432,
    67108864, 134217728, 268435456, 536870912, 1073741824, 2147483648, 4294967296,
    8589934592, 17179869184, 34359738368, 68719476736, 137438953472, 274877906944,
    549755813888, 1099511627776, 2199023255552, 4398046511104, 8796093022208,
    17592186044416, 35184372088832, 70368744177664, 140737488355328, 281474976710656];

  // 常见值（≤ 2^49）用 Number 累加；只有真正的 64 位大数才回退 BigInt
  function varint(buf, i) {
    const i0 = i;
    let b = buf[i++];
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

  function varintBig(buf, i) {
    let big = 0n, s = 0n, b;
    do { b = buf[i++]; big |= BigInt(b & 127) << s; s += 7n; } while (b >= 128);
    return [Number(big >= (1n << 63n) ? big - (1n << 64n) : big), i];
  }

  function readAll(buf) {
    const out = [];
    let i = 0;
    while (i < buf.length) {
      let t;
      [t, i] = varint(buf, i);
      const w = t & 7;
      let v;
      if (w === 0) { [v, i] = varint(buf, i); }
      else if (w === 2) { let n; [n, i] = varint(buf, i); v = buf.subarray(i, i + n); i += n; }
      else if (w === 1) { v = buf.subarray(i, i + 8); i += 8; }
      else if (w === 5) { v = buf.subarray(i, i + 4); i += 4; }
      else throw new Error("wire " + w);
      out.push([t >> 3, v]);
    }
    return out;
  }

  function fields(b) {
    const o = {};
    if (!b) return o;
    let i = 0;
    while (i < b.length) {
      let t; [t, i] = varint(b, i);
      const w = t & 7, f = t >> 3;
      let v;
      if (w === 0) { [v, i] = varint(b, i); }
      else if (w === 2) { let n; [n, i] = varint(b, i); v = b.subarray(i, i + n); i += n; }
      else if (w === 1) { v = b.subarray(i, i + 8); i += 8; }
      else if (w === 5) { v = b.subarray(i, i + 4); i += 4; }
      else throw new Error("wire " + w);
      o[f] = v;
    }
    return o;
  }

  function vals(a, key) {
    if (!a) return [];
    const out = [];
    let i = 0;
    while (i < a.length) {
      let t; [t, i] = varint(a, i);
      const w = t & 7;
      let v;
      if (w === 0) { [v, i] = varint(a, i); }
      else if (w === 2) { let n; [n, i] = varint(a, i); v = a.subarray(i, i + n); i += n; }
      else if (w === 1) { v = a.subarray(i, i + 8); i += 8; }
      else if (w === 5) { v = a.subarray(i, i + 4); i += 4; }
      else throw new Error("wire " + w);
      if ((t >> 3) === key) out.push(v);
    }
    return out;
  }

  function packed(x) {
    if (!x) return [];
    const out = [];
    let i = 0;
    while (i < x.length) { let v; [v, i] = varint(x, i); out.push(v); }
    return out;
  }

  function vector(a) {
    const out = [0, 0, 0];
    let i = 0;
    while (i < a.length) {
      const tag = a[i] >> 3; i++;
      let v; [v, i] = varint(a, i);
      if (tag >= 1 && tag <= 3) {
        const zz = (v % 2 === 0) ? v / 2 : -(v + 1) / 2;
        out[tag - 1] = zz / 100;
      }
    }
    return out;
  }

  function layout(m) {
    const items = [];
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

  function sameValues(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function append(arr, t, p) {
    const last = arr[arr.length - 1];
    if (last && last[0] === t) arr[arr.length - 1] = [t, ...p];
    else if (!last || !sameValues(last.slice(1), p)) arr.push([t, ...p]);
  }

  const EXTRA_KINDS = [13, 17, 23, 32, 36, 37, 44, 78, 79, 136, 140, 149, 303, 306, 308];

  function startsWith(buf, pat) {
    if (buf.length < pat.length) return false;
    for (let i = 0; i < pat.length; i++) if (buf[i] !== pat[i]) return false;
    return true;
  }
  function containsSeq(buf, seq, upto) {
    const lim = Math.min(buf.length, upto || buf.length);
    for (let i = 0; i + seq.length <= lim; i++) {
      let ok = true;
      for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  function convert(b, id) {
    const players = new Map();
    const objects = {}, finishes = {}, levels = {}, rounds = {}, reserve = {};
    const chat = [];
    const bullets = new Map();
    const entities = new Map();
    const voices = [];
    let duration = 0, mode = 0, own = 0, start = 0, scene = null;

    for (const [key, raw] of readAll(b)) {
      if (key === 2) { scene = raw; continue; }
      if (key !== 1) continue;
      const w = fields(raw);
      const t = w[1] || 0;
      const typ = w[2];
      let a = w[3] || new Uint8Array(0);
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
          p.role = fields(z[38]).get ? undefined : undefined;
          p.role = (fields(z[38])[1] || 1);
          p.clothes = packed(z[16] || new Uint8Array(0));
          for (const k of ["inventory", "actions", "movement", "velocity", "jump", "ground"]) if (!p[k]) p[k] = [];
          const outfit = {};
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
              const slots = [];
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

    if (mode !== 10006 || !scene || ![80006, 80007, 80008].includes(fields(scene)[1])) {
      throw new Error("这版只支持古蜀遗迹四队对抗的 80006、80007、80008 地图");
    }
    if (!players.size || !scene) throw new Error("没有玩家或地图数据");

    const mid = fields(scene)[1];
    const roster = [...players.values()];
    for (const p of roster) {
      for (const key of ["pos", "look", "energy", "hp", "velocity", "jump", "ground", "actions", "inventory"]) {
        p[key].sort((a, b) => a[0] - b[0]);
      }
      let dist = 0; const trans = [];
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
    const template = {};
    for (const z of vals(scene, 15).map(fields)) template[z[1]] = z[2];
    const used = new Set();
    for (const p of roster) for (const v of p.inventory) for (const e of v.slice(2)) if (e) used.add(e);
    for (const p of roster) for (const a of p.actions) used.add(a[1]);
    const equipment = {};
    for (const e of used) equipment[e] = [template[objects[e]] || 0, finishes[e] || [], levels[e] || [], rounds[e] || [], reserve[e] || []];

    return {
      id: id || "",
      mode, own, start, map: mid, duration,
      count: roster.length,
      samples: roster.reduce((s, p) => s + p.pos.length, 0),
      players: roster, chat, layout: layout(scene), equipment,
      bullets: [...bullets.values()], voices, entities: [...entities.values()],
    };
  }

  root.rcdParse = { convert, readAll, fields, vals, packed, vector, layout };
  if (typeof module !== "undefined" && module.exports) module.exports = root.rcdParse;
})(typeof window !== "undefined" ? window : globalThis);
