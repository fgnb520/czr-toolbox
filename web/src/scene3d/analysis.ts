// 经典脚本（非模块）：由 index.html 逐文件加载，顶层声明共享全局词法作用域，勿改为 module/IIFE，禁止 bundle。
"use strict";
/* 3D 页分析扩展：弹道 / 瞄准 / 伤害标记 / 事件板 / 战报 / 道具栏 / 局内记录
   数据来自 rcd.js 现场解析（bullets / entities / voices / extra）或预生成数据 */
window.CZR_ANALYSIS = (function () {
  const A: {
    show: Record<string, any>;
    shots: any[];
    damages: any[];
    events: any[];
    records: any[];
    report: any[];
    alerts: any[];
    ready: boolean;
    page: any;
    sub: Record<string, any>;
    [key: string]: any;
  } = {
    show: {
      bullet: (window.CZR_STYLE || {}).bullet !== false,
      aim: false,
      hit: (window.CZR_STYLE || {}).hit !== false,
      bars: (window.CZR_STYLE || {}).bars !== false,
      dist: (window.CZR_STYLE || {}).dist !== false,
      aimBeam: (window.CZR_STYLE || {}).aimBeam !== false,
    },
    shots: [],
    damages: [],
    events: [],
    records: [],
    report: [],
    alerts: [],
    ready: false,
    page: "ov",
    sub: {},
  };
  let byE: Map<any, any> = new Map();
  let bulletCache: any = null,
    bulletCacheFor: any = null,
    bulletMaxDur = 0;

  function el(id: string): any {
    return document.getElementById(id);
  }
  function at(arr: any, t: number): any {
    if (!arr || !arr.length) return null;
    let lo = 0,
      hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    return arr[lo][0] <= t ? arr[lo] : null;
  }
  // 取 t 时刻及之前最后一条 look 采样（绝不向后插值；没有则返回 null）——甩枪（开枪后把枪口移开）不算偏离
  function lookLE(rows: any, t: number): any {
    if (!rows || !rows.length) return null;
    let lo = 0,
      hi = rows.length - 1,
      ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][0] <= t) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans >= 0 ? rows[ans] : null;
  }
  // 在时间 t 对 look 采样做线性插值（与渲染 sample 一致的向量方向），返回 [?,dx,dy,dz]
  function lookDirAt(rows: any, t: number): any {
    if (!rows || !rows.length) return null;
    let lo = 0,
      hi = rows.length - 1;
    if (t <= rows[0][0]) return rows[0];
    if (t >= rows[hi][0]) return rows[hi];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (rows[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = rows[lo],
      b = rows[lo + 1];
    if (!b || b[0] - a[0] > 300 || b[0] === a[0]) return a;
    const f = (t - a[0]) / (b[0] - a[0]);
    return [a[0], a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
  }
  function atIdx(arr: any, t: number): number {
    if (!arr || !arr.length) return -1;
    let lo = 0,
      hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    return arr[lo][0] <= t ? lo : -1;
  }
  function angleDeg(u: number[], v: number[]): number {
    const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const n = Math.hypot(u[0], u[1], u[2]) * Math.hypot(v[0], v[1], v[2]) || 1;
    return (Math.acos(Math.max(-1, Math.min(1, d / n))) * 180) / Math.PI;
  }
  // 取弹道前几个轨迹点做三维直线最小二乘拟合，返回 { p:[x,y,z], d:[dx,dy,dz] }（d 为单位方向）
  function fitBulletRay(pts: any[]): { p: number[]; d: number[] } | null {
    const n = Math.min(pts.length, 5);
    let T = 0, TT = 0, Sx = 0, Sy = 0, Sz = 0, Tx = 0, Ty = 0, Tz = 0;
    for (let i = 0; i < n; i++) {
      const q = pts[i];
      T += q[0];
      TT += q[0] * q[0];
      Sx += q[1];
      Sy += q[2];
      Sz += q[3];
      Tx += q[0] * q[1];
      Ty += q[0] * q[2];
      Tz += q[0] * q[3];
    }
    const mt = T / n,
      dt = TT - n * mt * mt;
    if (!(dt > 0)) return null;
    const mx = Sx / n, my = Sy / n, mz = Sz / n;
    let dx = (Tx - n * mt * mx) / dt,
      dy = (Ty - n * mt * my) / dt,
      dz = (Tz - n * mt * mz) / dt;
    const dl = Math.hypot(dx, dy, dz);
    if (!(dl > 1e-6)) return null;
    return { p: [mx, my, mz], d: [dx / dl, dy / dl, dz / dl] };
  }
  function medianOf(arr: number[]): number {
    if (!arr.length) return 0;
    const a = arr.slice().sort((x, y) => x - y);
    return a[a.length >> 1];
  }
  // 玩家在 t 处的垂直速度（m/s；pos 单位 mm、时间单位 ms）
  function verticalSpeed(p: any, t: number): number {
    const arr = p.pos;
    if (!arr || arr.length < 2) return 0;
    const i = atIdx(arr, t);
    if (i < 0 || i + 1 >= arr.length) return 0;
    const a = arr[i], b = arr[i + 1];
    const dt = b[0] - a[0];
    return dt > 0 ? (b[2] - a[2]) / dt : 0;
  }
  // 本地时间格式化：不依赖 player.js 的全局 fmt，方便单独加载/测试
  const fmt = (t: number): string =>
    [Math.floor(t / 60000), Math.floor(t / 1000) % 60].map((x) => String(x).padStart(2, "0")).join(":");
  // 按 .t 升序的数组二分：first >= t / first > t
  function lowerBoundT(arr: any[], t: number): number {
    let lo = 0,
      hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function upperBoundT(arr: any[], t: number): number {
    let lo = 0,
      hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function itemAt(p: any, t: number): any {
    const inv = at(p.inventory, t);
    if (!inv) return null;
    const e = inv[2 + inv[1]];
    if (!e) return null;
    try {
      return getGear(e, t);
    } catch (err) {
      return null;
    }
  }
  function alertTitle(a: any): string {
    if (a.kind === "bag_swap") return "腰包异常换装（绝对是挂）";
    if (a.kind === "pitch_limit") return a.certain ? "视角解限（绝对是挂）" : "视角俯仰异常";
    if (a.kind === "aim") return "静默自瞄（弹道偏离视角）";
    if (a.kind === "interval") return "射速异常";
    return "近战距离异常";
  }
  function alertDetail(a: any): string {
    if (a.kind === "bag_swap")
      return "没打开腰包，手持从「" + (a.prevItem || a.was) + "」变成「" + (a.item || a.now) + "」，原本在腰包里的到了手上、原手持物进了腰包";
    if (a.kind === "pitch_limit") return "视角俯仰 " + a.pitch + "°（正常上限 ±56°）";
    if (a.kind === "aim") return "弹道与开火瞬间视角夹角 " + a.angle.toFixed(1) + "°（≥20°，视角瞄准与枪口解偶）";
    if (a.kind === "interval") return "开枪间隔 " + Math.round(a.dt) + "ms（低于 " + a.minMs + "ms）";
    return "近战攻击距离 " + a.dist.toFixed(1) + "m（常规上限 " + a.limit.toFixed(1) + "m）";
  }
  function alertTeamText(a: any): string {
    const t = a && a.team != null ? a.team | 0 : 0;
    return t >= 1 && t <= 4 ? teamLabel(t) + " · " : "";
  }
  function isSus(s: any): boolean {
    // 复核口径（v11.3）：
    //  - 命中 + 开火时刻准星几乎正对命中点（≤3°）+ 250ms 内视角快速甩动（≥15°）
    //  - 近战不走瞄准线，不参与；贴脸（<6m）角度对位置过于敏感，排除
    //  - 多弹丸/多段命中时 aimAt 取离准星最近的一个命中点（build 中已按 min 计算）
    if (!s.hit || s.melee || s.aimAt == null || s.snap == null) return false;
    if (s.attackDist != null && s.attackDist < 6) return false;
    return s.aimAt <= 3 && s.snap >= 15;
  }
  // 受击行 [t,attacker,weapon,count, x1,y1,z1, ..., dmg, ...]：
  // 多段命中时坐标有 count 组，部分段坐标为 0（缺失），只取有效的坐标。
  function hitPointList(h: any): any[] {
    const cnt = Math.max(1, h[3] || 1);
    const pts = [];
    for (let k = 0; k < cnt; k++) {
      const x = h[4 + 3 * k], y = h[5 + 3 * k], z = h[6 + 3 * k];
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && (x || y || z))
        pts.push({ x: x / 1000, y: y / 1000, z: z / 1000 });
    }
    return pts;
  }
  // 坐标缺失时回退到受击者当前位置，避免算出天文数字距离
  function rowHitPoints(h: any, q: any): any[] {
    const pts = hitPointList(h);
    if (pts.length) return pts;
    const pr = q && at(q.pos, h[0]);
    if (pr && Number.isFinite(pr[1]) && (pr[1] || pr[2] || pr[3]))
      return [{ x: pr[1] / 1000, y: pr[2] / 1000, z: pr[3] / 1000, fallback: true }];
    return [];
  }
  // 近战武器常规攻击距离（米），用于识别远距离异常
  const MELEE_RANGE: Record<string, number> = { 10215: 12, 10217: 5.5, 10214: 3.8, 10248: 4.2, 10281: 7, 10269: 2.5 };
  function meleeLimit(name: any, id: any): number {
    return MELEE_RANGE[id] || MELEE_RANGE[name] || 4;
  }
  // 当前时间可能还需要绘制的弹道（按首点时间排序 + 二分裁剪，避免每帧扫描全部子弹）
  function bulletsAt(t: number): any[] {
    if (bulletCacheFor !== game || !bulletCache) {
      const arr = [];
      bulletMaxDur = 0;
      for (const b of game.bullets || []) {
        const pts = b.pts;
        // 单点弹（左轮等只有 1 个采样点的子弹）也保留，由 shot 兜底线补全弹道
        if (!pts || pts.length < 1) continue;
        const t0 = pts[0][0],
          tLast = pts[pts.length - 1][0];
        arr.push({ b, t0, tLast });
        if (tLast - t0 > bulletMaxDur) bulletMaxDur = tLast - t0;
      }
      arr.sort((a, b) => a.t0 - b.t0);
      bulletCacheFor = game;
      bulletCache = arr;
    }
    const arr = bulletCache;
    const life = trailLife();
    const loT = t - life - bulletMaxDur;
    let lo = 0,
      hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].t0 < loT) lo = mid + 1;
      else hi = mid;
    }
    const res = [];
    for (let i = lo; i < arr.length && arr[i].t0 <= t + 60; i++)
      if (arr[i].tLast >= t - life) res.push(arr[i].b);
    return res;
  }

  // ---------------- 数据构建 ----------------

  function build() {
    A.shots = [];
    A.damages = [];
    A.events = [];
    A.records = [];
    A.report = [];
    A.ready = false;
    if (!game || !game.players) return;
    const P = game.players;
    // 玩家索引：替换掉热循环里的 P.find(o => o.e === ...) / uid 查找
    byE = new Map();
    const byUid = new Map();
    for (const p of P) {
      if (!byE.has(p.e)) byE.set(p.e, p);
      if (!byUid.has(p.uid)) byUid.set(p.uid, p);
    }
    // 受击行（extra[37]）按攻击者索引并按时间排序：开火/近战只取时间窗口内的行
    const hitIndex: Map<any, any[]> = new Map();
    for (const q of P) {
      for (const h of (q.extra && q.extra[37]) || []) {
        if (!(h[3] >= 1)) continue;
        const att = h[1];
        let arr = hitIndex.get(att);
        if (!arr) hitIndex.set(att, (arr = []));
        arr.push({ h, q, t: h[0] });
      }
    }
    for (const arr of hitIndex.values()) arr.sort((a, b) => a.t - b.t);
    // 掉血（hp 行负 delta）按攻击者索引 + 前缀和：窗口求和 O(log n)
    const hpIndex: Map<any, any[]> = new Map();
    for (const q of P) {
      for (const r of q.hp || []) {
        if (!(r[2] < 0)) continue;
        const att = r[4];
        let arr = hpIndex.get(att);
        if (!arr) hpIndex.set(att, (arr = []));
        arr.push({ t: r[0], loss: -r[2] });
      }
    }
    for (const arr of hpIndex.values()) {
      arr.sort((a, b) => a.t - b.t);
      let sum = 0;
      for (const r of arr) {
        sum += r.loss;
        r.prefix = sum;
      }
    }
    const sumHpLoss = (att: any, lo: number, hi: number): number => {
      const arr = hpIndex.get(att);
      if (!arr || !arr.length) return 0;
      const a = lowerBoundT(arr, lo),
        b = upperBoundT(arr, hi);
      if (b <= a) return 0;
      return arr[b - 1].prefix - (a > 0 ? arr[a - 1].prefix : 0);
    };

    // 开火（extra[78]）与命中（extra[37]）匹配
    const bulletsAtTime: Map<any, any[]> = new Map();
    for (const b of game.bullets || []) {
      const t0 = b.pts && b.pts[0] && b.pts[0][0];
      if (t0 == null) continue;
      let arr = bulletsAtTime.get(t0);
      if (!arr) bulletsAtTime.set(t0, (arr = []));
      arr.push(b);
    }
    for (const p of P) {
      const ex = p.extra || {};
      for (const sh of (ex[78] || []).filter((r: any) => r[1] === 0)) {
        const tt = sh[0];
        // 收集这次开火窗口内的所有命中行（霰弹/多弹片会有多条，每条带各自伤害）
        const hitRows = [],
          hitArr = hitIndex.get(p.e) || [];
        for (let i = lowerBoundT(hitArr, tt), end = tt + 800; i < hitArr.length && hitArr[i].t <= end; i++) {
          const row = hitArr[i];
          if (row.q !== p) hitRows.push(row);
        }
        let hit = null,
          victim = null,
          totalDmg = 0;
        const byV = new Map(),
          hitPts = [];
        for (const { h, q } of hitRows) {
          const cnt = Math.max(1, h[3] || 1);
          const dmg = h[4 + 3 * cnt] || 0;
          totalDmg += dmg;
          const e = byV.get(q.e) || { e: q.e, name: q.name || "#" + q.e, dmg: 0, count: 0 };
          e.dmg += dmg;
          e.count++;
          byV.set(q.e, e);
          const pts = rowHitPoints(h, q);
          if (pts.length) hitPts.push({ x: pts[0].x, y: pts[0].y, z: pts[0].z, dmg, victim: q.e, fallback: !!pts[0].fallback });
          if (!hit) {
            hit = h;
            victim = q;
          }
        }
        const victims = [...byV.values()].sort((a, b) => b.dmg - a.dmg);
        const vname = victims.length ? victims.map((v) => v.name).join("、") : null;
        // 实际扣血：取录像 HP 事件中该开火者导致的掉血
        const hpLoss = sumHpLoss(p.e, tt - 20, tt + 420);
        // 莉莉附身 30% 免伤：逐颗弹丸向下取整 (dmg × 0.7)
        let mitDmg = 0;
        for (const { h } of hitRows) {
          const cnt = Math.max(1, h[3] || 1);
          const d = h[4 + 3 * cnt] || 0;
          mitDmg += Math.floor(d * 0.7);
        }
        // 展示伤害：无减免=原始伤害；有减免=减免后伤害（42 / 84 等）；斩杀截断时仍显示减免后理论值
        let displayDmg = totalDmg;
        if (totalDmg > 0 && hpLoss > 0 && hpLoss < totalDmg) {
          displayDmg = hpLoss >= mitDmg - 1 ? hpLoss : mitDmg;
        }
        const pr = at(p.pos, tt),
          lk = at(p.look, tt),
          gear = itemAt(p, tt);
        // 转轮手枪（10205）固定伤害 60；数据缺失时补齐
        if (hitRows.length && gear && gear.id === 10205 && totalDmg <= 0) {
          totalDmg = 60;
          displayDmg = 60;
        }
        const rec: any = {
          t: tt,
          shooter: p.e,
          sname: p.name || "#" + p.e,
          victim: victim ? victim.e : 0,
          vname,
          victims,
          hitPts,
          pellets: hitRows.length,
          hit: !!hit,
          aimErr: null,
          aimAt: null,
          aimDt: null,
          snap: null,
          moved: null,
          hx: null,
          hy: null,
          hz: null,
          dmg: totalDmg,
          dmgAfter: displayDmg,
          dmgActual: hpLoss || totalDmg,
          hpLoss,
          mitigated: displayDmg < totalDmg,
          weapon: gear ? gear.name : null,
          weaponId: gear ? gear.id : 0,
          bullets: (bulletsAtTime.get(tt) || []).length,
        };
        let hp0 = hitPts[0] || null;
        if (pr && lk && hit && hitPts.length) {
          const L = [lk[1] / 10000, lk[2] / 10000, lk[3] / 10000];
          // 多弹丸/多段命中：取离准星方向最近的一个命中点，避免首发弹丸偏移造成误判
          let bestAim = null;
          for (const hp of hitPts) {
            const a = angleDeg(L, [hp.x - pr[1] / 1000, hp.y - pr[2] / 1000, hp.z - pr[3] / 1000]);
            if (bestAim === null || a < bestAim) {
              bestAim = a;
              hp0 = hp;
            }
          }
          const D = [hp0.x - pr[1] / 1000, hp0.y - pr[2] / 1000, hp0.z - pr[3] / 1000];
          rec.aimAt = bestAim;
          rec.hx = hp0.x;
          rec.hy = hp0.y;
          rec.hz = hp0.z;
          const i0 = atIdx(p.look, Math.min(tt + 100, hit[0] || tt));
          let bestE = null,
            bestT = null;
          for (let k = i0; k >= 0; k--) {
            const r0 = p.look[k];
            if (r0[0] < tt - 500) break;
            const e = angleDeg([r0[1] / 10000, r0[2] / 10000, r0[3] / 10000], D);
            if (bestE === null || e < bestE) {
              bestE = e;
              bestT = r0[0];
            }
          }
          if (bestE !== null) {
            rec.aimErr = bestE;
            rec.aimDt = tt - bestT;
          }
          const lk0 = at(p.look, tt - 250);
          if (lk0) rec.snap = angleDeg(L, [lk0[1] / 10000, lk0[2] / 10000, lk0[3] / 10000]);
          const lkh = at(p.look, hit[0]);
          if (lkh) rec.moved = angleDeg(L, [lkh[1] / 10000, lkh[2] / 10000, lkh[3] / 10000]);
        }
        if (pr && hp0) {
          const dx = hp0.x - pr[1] / 1000,
            dy = hp0.y - pr[2] / 1000,
            dz = hp0.z - pr[3] / 1000;
          rec.attackDist = Math.round(Math.hypot(dx, dy, dz) * 100) / 100;
        }
        // —— 逐颗子弹：偏角 / 是否打中 / 哪颗打歪 ——
        {
          const bArr = bulletsAtTime.get(tt) || [];
          const aimRaw = lk ? [lk[1] / 10000, lk[2] / 10000, lk[3] / 10000] : null;
          const aimLen = aimRaw ? Math.hypot(aimRaw[0], aimRaw[1], aimRaw[2]) || 1 : 1;
          const aimN = aimRaw ? [aimRaw[0] / aimLen, aimRaw[1] / aimLen, aimRaw[2] / aimLen] : null;
          const bulletsInfo: any[] = bArr.map((b) => {
            const pts = b.pts.map((q: any) => [q[0], q[1], q[2], q[3]]);
            const p0 = pts[0], p1 = pts[pts.length - 1];
            let dir = null;
            if (pts.length >= 2) {
              const dx = p1[1] - p0[1], dy = p1[2] - p0[2], dz = p1[3] - p0[3];
              const dl = Math.hypot(dx, dy, dz);
              if (dl > 1e-4) dir = [dx / dl, dy / dl, dz / dl];
            }
            if (!dir && aimN) dir = aimN.slice();
            if (!dir) dir = [0, 0, -1];
            const bdist = pts.length >= 2 ? Math.hypot(p1[1] - p0[1], p1[2] - p0[2], p1[3] - p0[3]) : 0;
            const bdur = pts.length >= 2 ? p1[0] - p0[0] : 0;
            return {
              pts, dir,
              angle: aimN ? angleDeg(dir, aimN) : null,
              hit: false, off: null, dmg: 0,
              dist: bdist,
              speed: bdur > 0 ? (bdist / bdur) * 1000 : null,
            };
          });
          if (bulletsInfo.length) {
            const used = new Set();
            for (const hp of hitPts) {
              let best = -1, bestD = 1e9;
              for (let bi = 0; bi < bulletsInfo.length; bi++) {
                if (used.has(bi)) continue;
                const b = bulletsInfo[bi], o = b.pts[0];
                const wx = hp.x - o[1], wy = hp.y - o[2], wz = hp.z - o[3];
                const along = wx * b.dir[0] + wy * b.dir[1] + wz * b.dir[2];
                if (along < 0) continue;
                const qx = o[1] + b.dir[0] * along, qy = o[2] + b.dir[1] * along, qz = o[3] + b.dir[2] * along;
                const d = Math.hypot(hp.x - qx, hp.y - qy, hp.z - qz);
                if (d < bestD) { bestD = d; best = bi; }
              }
              if (best >= 0 && bestD <= 1.2) {
                used.add(best);
                bulletsInfo[best].hit = true;
                bulletsInfo[best].off = bestD;
                bulletsInfo[best].dmg += hp.dmg || 0;
              }
            }
            if (bulletsInfo.length === 1 && rec.hit && !bulletsInfo[0].hit) bulletsInfo[0].hit = true;
          }
          rec.bulletsInfo = bulletsInfo;
          rec.aimDir = aimN;
          rec.shotPos = pr ? [pr[1] / 1000, pr[2] / 1000, pr[3] / 1000] : null;
          rec.hitBullets = bulletsInfo.filter((b) => b.hit).length;
          rec.missBullets = bulletsInfo.length ? bulletsInfo.length - rec.hitBullets : 0;
          // 目标在开枪/命中瞬间的竖直速度：负值=正在下坠（刚好落到弹道上）
          {
            const ve = victims.length ? victims[0].e : 0;
            const vp = ve ? byE.get(ve) : null;
            const vy = vp ? verticalSpeed(vp, hit ? hit[0] : tt) : null;
            rec.victimVy = vy != null && isFinite(vy) && Math.abs(vy) <= 25 ? vy : null;
            rec.victimName = victims.length ? victims[0].name : null;
          }
        }
        A.shots.push(rec);
      }
    }
    A.shots.sort((a, b) => a.t - b.t);

    // 近战/非枪械命中：太刀/剑/长枪/鞭/琵琶/伞等不走开火事件 78，但受击行 37 有记录
    const gunWin: Record<string, any> = {};
    for (const sh of A.shots) (gunWin[sh.shooter] = gunWin[sh.shooter] || []).push([sh.t, sh.t + 800]);
    const inGunWindow = (att: any, t: number): boolean => {
      const w = gunWin[att];
      if (!w || !w.length) return false;
      let lo = 0,
        hi = w.length - 1,
        idx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (w[mid][0] <= t) {
          idx = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return idx >= 0 && t <= w[idx][1];
    };
    const mRows = [];
    for (const q of P)
      for (const h of (q.extra && q.extra[37]) || []) {
        if (!(h[3] >= 1)) continue;
        const att = h[1] | 0;
        const p = byE.get(att);
        if (!p) continue;
        if (inGunWindow(att, h[0])) continue;
        mRows.push({ h, p, q });
      }
    mRows.sort((a, b) => a.h[0] - b.h[0]);
    const mGroups: any[] = [],
      lastGroup: Map<any, any> = new Map();
    for (const r of mRows) {
      let g = lastGroup.get(r.p.e) || null;
      if (!g || r.h[0] - g.t > 350) {
        g = { att: r.p.e, p: r.p, t: r.h[0], rows: [] };
        mGroups.push(g);
        lastGroup.set(r.p.e, g);
      }
      g.rows.push(r);
    }
    for (const g of mGroups) {
      const p = g.p,
        tt = g.t;
      let totalDmg = 0,
        mitDmg = 0;
      const byV = new Map(),
        hitPts = [];
      for (const { h, q } of g.rows) {
        const cn = Math.max(1, h[3] || 1);
        const dm = h[4 + 3 * cn] || 0;
        totalDmg += dm;
        mitDmg += Math.floor(dm * 0.7);
        const e = byV.get(q.e) || { e: q.e, name: q.name || "#" + q.e, dmg: 0, count: 0 };
        e.dmg += dm;
        e.count++;
        byV.set(q.e, e);
        const pts = rowHitPoints(h, q);
        if (pts.length)
          hitPts.push({ x: pts[0].x, y: pts[0].y, z: pts[0].z, dmg: dm, victim: q.e, fallback: !!pts[0].fallback });
      }
      const hpLoss = sumHpLoss(g.att, tt - 20, tt + 450);
      let displayDmg = totalDmg;
      if (totalDmg > 0 && hpLoss > 0 && hpLoss < totalDmg) displayDmg = hpLoss >= mitDmg - 1 ? hpLoss : mitDmg;
      const victims = [...byV.values()].sort((a, b) => b.dmg - a.dmg);
      const wObj = g.rows.length ? g.rows[0].h[2] : 0;
      const wEq = wObj && game.equipment ? game.equipment[wObj] : null;
      const gear =
        itemAt(p, tt) ||
        (wEq
          ? {
              id: wEq[0],
              e: wObj,
              name:
                (window.WARDROBE && window.WARDROBE.items && window.WARDROBE.items[wEq[0]]?.[0]) ||
                "物品 " + wEq[0],
            }
          : null);
      const prM = at(p.pos, tt);
      let attackDist = null;
      if (prM && hitPts.length) {
        let nearest = Infinity;
        for (const pt of hitPts) {
          const d = Math.hypot(pt.x - prM[1] / 1000, pt.y - prM[2] / 1000, pt.z - prM[3] / 1000);
          if (d < nearest) nearest = d;
        }
        if (Number.isFinite(nearest)) attackDist = Math.round(nearest * 100) / 100;
      }
      const first = hitPts[0];
      A.shots.push({
        t: tt,
        shooter: p.e,
        sname: p.name || "#" + p.e,
        victim: victims.length ? victims[0].e : 0,
        vname: victims.map((v) => v.name).join("、") || null,
        victims,
        hitPts,
        pellets: g.rows.length,
        hit: true,
        melee: true,
        aimErr: null,
        aimAt: null,
        aimDt: null,
        snap: null,
        moved: null,
        hx: first ? first.x : null,
        hy: first ? first.y : null,
        hz: first ? first.z : null,
        dmg: totalDmg,
        dmgAfter: displayDmg,
        dmgActual: hpLoss || totalDmg,
        hpLoss,
        mitigated: displayDmg < totalDmg,
        weapon: gear ? gear.name : null,
        weaponId: gear ? gear.id : 0,
        attackDist,
        bullets: 0,
      });
    }
    A.shots.sort((a, b) => a.t - b.t);

    // 弹道方向 vs 瞄准方向：严重不符的提示
    A.alerts = [];
    const originByShot = new Map();
    const aimSeen = new Set<string>();
    for (const b of game.bullets || []) {
      const pts = b.pts;
      if (!pts || pts.length < 2) continue;
      const t0 = pts[0][0];
      const dt = pts[1][0] - pts[0][0] || 1;
      const bd = [
        (pts[1][1] - pts[0][1]) / dt,
        (pts[1][2] - pts[0][2]) / dt,
        (pts[1][3] - pts[0][3]) / dt,
      ];
      const rayFit0 = fitBulletRay(pts);
      const dirB = rayFit0 ? rayFit0.d : bd; // 瞄准/静默自瞄比对用拟合弹道方向（更稳）
      const bl = Math.hypot(bd[0], bd[2]) || 1;
      const dxh = bd[0] / bl,
        dzh = bd[2] / bl;
      let best = null,
        bestScore = 1e9;
      for (let si = lowerBoundT(A.shots, t0 - 100); si < A.shots.length; si++) {
        const sh = A.shots[si];
        if (sh.t > t0 + 100) break;
        if (sh.melee) continue;
        const p = byE.get(sh.shooter);
        if (!p) continue;
        const pr = at(p.pos, t0);
        if (!pr) continue;
        const rx = pts[0][1] - pr[1] / 1000,
          rz = pts[0][3] - pr[3] / 1000;
        const along = rx * dxh + rz * dzh;
        if (along < -1 || along > 40) continue;
        const perp = Math.abs(rx * dzh - rz * dxh);
        if (perp > 1.5) continue;
        // 开火时刻越接近子弹首个采样点权重越高，避免把同一弹道误配给旁边更早开枪的人
        const score = Math.abs(sh.t - t0) / 50 + perp;
        if (score < bestScore) {
          bestScore = score;
          best = { sh, p, pr };
        }
      }
      if (!best) continue;
      // 子弹出射延迟最多 ~50ms：只比对 [t-50, t+50] 窗口内的瞄准射线（外加开火前最后一条 look）
      // 若窗口里没有任何瞄准射线指向这条子弹射线（最小夹角 >=20°）→ 没瞄过去怎么会有这条射线 → 静默自瞄
      const tShot = best.sh.t;
      const lkPre = lookLE(best.p.look, tShot);
      if (!lkPre) continue;
      const preDir = [lkPre[1], lkPre[2], lkPre[3]];
      let ang = angleDeg(preDir, dirB);
      for (const l of best.p.look || []) {
        if (l[0] < tShot - 50) continue;
        if (l[0] > tShot + 50) break;
        const a = angleDeg([l[1], l[2], l[3]], dirB);
        if (a < ang) ang = a;
      }
      if (ang >= 15) {
        best.sh.bulletAim = ang;
        // 排除甩枪：开火后 ~450ms 内视线甩到了弹道方向上（说明确实瞄过那里，只是比开火晚一点）→ 不算静默自瞄
        // （只是乱甩到别处不算，必须与子弹方向 ≤15° 才豁免）
        let flick = false;
        for (const l of best.p.look || []) {
          if (l[0] < tShot) continue;
          if (l[0] > tShot + 450) break;
          if (angleDeg([l[1], l[2], l[3]], dirB) <= 15) { flick = true; break; }
        }
        if (!flick && ang >= 20) {
          // 静默自瞄：子弹射线与开火窗口内任何瞄准射线都对不上（视角瞄准与枪口瞄准解偶）
          const akey = best.sh.shooter + "|" + Math.round(tShot);
          if (!aimSeen.has(akey)) {
            aimSeen.add(akey);
            A.alerts.push({
              kind: "aim",
              t: tShot,
              shooter: best.sh.shooter,
              sname: best.p.name || "#" + best.p.e,
              angle: ang,
              weapon: best.sh.weapon,
            });
          }
        }
      }
      // 弹道起点偏移采样：把弹道直线反推回开火者位置，看枪口是否在正常身体高度。
      // 记录 up（沿视线向上的偏移）、fw（沿视线方向的偏移）、hres（水平残差）与垂直速度。
      const vy = verticalSpeed(best.p, t0);
      const ray = rayFit0;
      if (ray && best.pr) {
        const ln = Math.hypot(lkPre[1], lkPre[2], lkPre[3]) || 1;
        const F = [lkPre[1] / ln, lkPre[2] / ln, lkPre[3] / ln];
        let R = [F[2], 0, -F[0]];
        const rl = Math.hypot(R[0], R[1], R[2]) || 1;
        R = [R[0] / rl, R[1] / rl, R[2] / rl];
        const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
        const eye = [best.pr[1] / 1000, best.pr[2] / 1000 + 1.62, best.pr[3] / 1000];
        const w = [eye[0] - ray.p[0], eye[1] - ray.p[1], eye[2] - ray.p[2]];
        const sp = w[0] * ray.d[0] + w[1] * ray.d[1] + w[2] * ray.d[2];
        const q = [ray.p[0] + ray.d[0] * sp, ray.p[1] + ray.d[1] * sp, ray.p[2] + ray.d[2] * sp];
        const df = [eye[0] - q[0], eye[1] - q[1], eye[2] - q[2]];
        const up = df[0] * U[0] + df[1] * U[1] + df[2] * U[2];
        const fw = df[0] * F[0] + df[1] * F[1] + df[2] * F[2];
        const hres = Math.hypot(df[0], df[2]);
        let g = originByShot.get(best.sh);
        if (!g) originByShot.set(best.sh, (g = []));
        g.push({ up, fw, hres, vy, weaponId: best.sh.weaponId || 0 });
      }
    }
    // 弹道起点异常（头顶/脚底/背后射出）：
    // 基准 = 同武器（≥6 条地面样本）的 up 中位数；不足用全录像中位数；再不足用经验值 0.78m（本样本统计）。
    // 阈值：up 偏离基准 ≥0.55m → 头顶/脚底；最近点在视线后方 >0.35m → 背后；
    // hres ≥0.85 或 |垂直速度| ≥1.5m/s 的样本视为不可靠（跳/落时位置与子弹时间戳不同步）不参与判定。
    {
      const stable = [];
      for (const g of originByShot.values())
        for (const s of g) if (Math.abs(s.vy) < 1.5 && s.hres < 0.85) stable.push(s);
      const byW = new Map();
      for (const s of stable) {
        const k = s.weaponId || 0;
        let arr = byW.get(k);
        if (!arr) byW.set(k, (arr = []));
        arr.push(s.up);
      }
      const globalBase = stable.length >= 12 ? medianOf(stable.map((s) => s.up)) : 0.78;
      for (const [sh, g] of originByShot) {
        const ok = g.filter((s: any) => Math.abs(s.vy) < 1.5 && s.hres < 0.85);
        if (!ok.length || ok.length * 2 < g.length) continue;
        const medUp = medianOf(ok.map((s: any) => s.up));
        const medFw = medianOf(ok.map((s: any) => s.fw));
        const medH = medianOf(ok.map((s: any) => s.hres));
        const wk = sh.weaponId || 0;
        const arrW = byW.get(wk);
        const base = arrW && arrW.length >= 6 ? medianOf(arrW) : globalBase;
        const du = medUp - base;
        const hRel = medUp + 1.62; // 弹道反向延长到玩家位置时，相对脚底的高度（米）
        let part = null;
        if (medFw > 0.35) part = "back";
        else if (hRel < 0.6) part = "foot";
        else if (du < -0.55) part = "head";
        else if (du > 0.55) part = "high";
        if (!part) continue;
        sh.bulletOrigin = part;
        A.alerts.push({
          kind: "origin",
          part,
          t: sh.t,
          shooter: sh.shooter,
          sname: sh.sname || "#" + sh.shooter,
          up: medUp,
          hRel,
          fw: medFw,
          du,
          base,
          hres: medH,
          weapon: sh.weapon,
          weaponId: sh.weaponId,
        });
      }
    }
    // 开枪间隔过短（低于该武器配置的最小间隔）
    const WF = window.WEAPON_FIRE || {};
    const lastShot: Record<string, any> = {};
    for (const sh of A.shots) {
      if (sh.melee) continue;
      const p = byE.get(sh.shooter);
      if (!p) continue;
      const prev = lastShot[sh.shooter];
      lastShot[sh.shooter] = sh;
      if (!prev) continue;
      const dt = sh.t - prev.t;
      if (dt <= 0 || dt > 5000) continue;
      const gear = itemAt(p, sh.t);
      const wid = gear ? gear.id : 0;
      const minMs = WF[wid] || 500;
      if (dt < minMs) {
        A.alerts.push({
          kind: "interval",
          t: sh.t,
          prevT: prev.t,
          dt,
          minMs,
          shooter: sh.shooter,
          sname: p.name || "#" + p.e,
          weapon: gear ? gear.name : sh.weapon || null,
        });
      }
    }
    A.alerts.sort((a, b) => a.t - b.t);

    // 出枪位置仍不判定为异常；弹道偏离（静默自瞄）保留
    A.alerts = A.alerts.filter((a) => a.kind !== "origin");

    // 视角解限：正常俯仰上限约 ±56°（0.98rad）；超 65° 且持续 ≥2 个样本才提示，≥80° 且 ≥2 个样本才算解限外挂
    try {
      for (const p of P) {
        let worst = 0, wt = 0, n65 = 0, n80 = 0;
        for (const l of p.look || []) {
          const len = Math.hypot(l[1], l[2], l[3]) || 1;
          const pitch = (Math.asin(Math.max(-1, Math.min(1, l[2] / len))) * 180) / Math.PI;
          if (Math.abs(pitch) >= 65) n65++;
          if (Math.abs(pitch) >= 80) n80++;
          if (Math.abs(pitch) > Math.abs(worst)) { worst = pitch; wt = l[0]; }
        }
        if (n65 >= 2) {
          A.alerts.push({
            kind: "pitch_limit",
            certain: n80 >= 2,
            t: wt,
            shooter: p.e,
            sname: p.name || "#" + p.e,
            pitch: Math.round(worst * 10) / 10,
          });
        }
      }
    } catch (err) {}

    // 近战攻击距离异常：单次命中距离明显超过该武器常规上限，或远高于同武器其他命中时提醒
    const meleeShots = A.shots.filter((s) => s.melee && s.attackDist != null);
    const distByWeapon = new Map();
    for (const s of meleeShots) {
      const k = s.weaponId || s.weapon || "?";
      let arr = distByWeapon.get(k);
      if (!arr) distByWeapon.set(k, (arr = []));
      arr.push(s.attackDist);
    }
    for (const s of meleeShots) {
      const k = s.weaponId || s.weapon || "?";
      const arr = distByWeapon.get(k) || [];
      const base = meleeLimit(s.weapon, s.weaponId);
      let limit = base * 1.35;
      if (arr.length >= 3) {
        const sorted = arr.slice().sort((a: any, b: any) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)];
        limit = Math.max(base, med * 1.6 + 0.5);
      }
      if (s.attackDist > limit) {
        A.alerts.push({
          kind: "melee_range",
          t: s.t,
          shooter: s.shooter,
          sname: s.sname,
          dist: s.attackDist,
          limit: Math.round(limit * 10) / 10,
          weapon: s.weapon,
          weaponId: s.weaponId,
        });
      }
    }
    A.alerts.sort((a, b) => a.t - b.t);

    // 腰包异常换装（绝对是挂）：没打开腰包（没手持过腰包 10208），手里的物品却和腰包里的换了
    try {
      const itemIdOf = (e: any, t: number): number => {
        try {
          const g = getGear(e, t);
          return g ? g.id | 0 : 0;
        } catch (err) {
          return 0;
        }
      };
      const bagRowAt = (rows: any[], t: number): any => {
        let r: any = null;
        for (const x of rows) {
          if (x[0] <= t) r = x;
          else break;
        }
        return r;
      };
      for (const p of P) {
        const inv = p.inventory || [];
        if (inv.length < 2) continue;
        for (let i = 1; i < inv.length; i++) {
          const prev = inv[i - 1], cur = inv[i];
          if (!prev || !cur || cur[0] - prev[0] > 30000) continue;
          const pI = prev.slice(2), cI = cur.slice(2);
          const h0 = pI[prev[1]], h1 = cI[cur[1]];
          if (!h0 || !h1 || h0 === h1) continue;
          const id0 = itemIdOf(h0, prev[0]), id1 = itemIdOf(h1, cur[0]);
          if (!id0 || !id1 || id0 === id1) continue;
          if (id0 === 10208 || id1 === 10208) continue;
          // 窗口内是否手持过腰包（= 打开腰包；往前多看 5 秒，防止“开包→切回→换装”被误判）
          let heldBag = false;
          for (let k = 0; k < inv.length; k++) {
            const sm = inv[k];
            if (sm[0] < prev[0] - 5000 || sm[0] > cur[0]) continue;
            const hh = sm.slice(2)[sm[1]];
            if (hh && itemIdOf(hh, sm[0]) === 10208) { heldBag = true; break; }
          }
          if (heldBag) continue;
          for (let j = 2; j < cur.length; j++) {
            if (itemIdOf(cur[j], cur[0]) !== 10208) continue;
            const rows = (game.bags || {})[cur[j]];
            if (!rows || !rows.length) continue;
            const rb = bagRowAt(rows, prev[0]); // 交换前的腰包内容（同刻快照已是交换后的）
            if (!rb || rb.indexOf(h1) <= 0) continue; // 新手持物原本在腰包里
            const ra = rows.some((x: any) => x[0] >= cur[0] && x[0] <= cur[0] + 15000 && x.indexOf(h0) > 0);
            if (!ra) continue; // 旧手持物被换进腰包
            const nowGear = getGear(h1, cur[0]), oldGear = getGear(h0, prev[0]);
            A.alerts.push({
              kind: "bag_swap",
              certain: true,
              t: cur[0],
              prevT: prev[0],
              shooter: p.e,
              sname: p.name || "#" + p.e,
              was: id0,
              now: id1,
              prevItem: oldGear ? oldGear.name : "#" + id0,
              item: nowGear ? nowGear.name : "#" + id1,
              bag: cur[j],
            });
            break;
          }
        }
      }
      A.alerts.sort((a, b) => a.t - b.t);
    } catch (err) {}
    // 四队告警归队：每条告警按 shooter 补上队伍编号（team 1..4），供 UI 显示与按队统计。
    for (const a of A.alerts) {
      const sp = a.shooter != null ? byE.get(a.shooter) : null;
      if (a.team == null) a.team = sp ? sp.team | 0 : 0;
    }

    // 伤害 / 回血（同一时刻同一来源的多次弹片伤害合并为一条，保留次数与总伤害）
    const seenDmg: Record<string, any> = {};
    for (const v of P) {
      for (const r of v.hp || []) {
        const delta = r[2];
        if (!delta) continue;
        // 开局把所有玩家重置到满血（+100）不算回血：不提示
        if (delta > 0 && r[1] >= (r[5] || 100) && delta >= (r[5] || 100)) continue;
        const att = r[4] | 0;
        const ap = byE.get(att) || null;
        const key = v.e + "|" + r[0] + "|" + att + "|" + delta + "|" + r[3];
        if (seenDmg[key]) {
          seenDmg[key].count++;
          seenDmg[key].total += delta;
          seenDmg[key].hp = r[1];
          seenDmg[key].max = r[5] || 100;
          continue;
        }
        let w = null;
        if (delta < 0 && ap) {
          const g = itemAt(ap, r[0]);
          if (g) w = g.name;
        }
        const rec = {
          t: r[0],
          delta,
          total: delta,
          count: 1,
          hp: r[1],
          max: r[5] || 100,
          a: att,
          an: ap ? ap.name || "#" + att : "#" + att,
          v: v.e,
          vn: v.name || "#" + v.e,
          w,
          kind: r[3],
        };
        seenDmg[key] = rec;
        A.damages.push(rec);
      }
    }
    A.damages.sort((a, b) => a.t - b.t);

    // 局内事件
    for (const p of P) {
      const ex = p.extra || {},
        nm = p.name || "#" + p.e;
      const push = (rows: any, label: any, fn?: (r: any) => string): void => {
        for (const r of rows || [])
          A.events.push({ t: r[0], e: p.e, text: nm + " · " + (fn ? fn(r) : label) });
      };
      push(ex[44], "严重受伤");
      push(ex[303], "离场");
      push(ex[306], "死亡", (r) => "死亡 #" + r[1]);
      push(ex[149], "技能", (r) => {
        const sk = (p.skills || []).find((o: any) => o.e === r[1]);
        const def = sk && window.CZR_SKILLS && window.CZR_SKILLS.skills && window.CZR_SKILLS.skills[sk.skillId];
        return "技能 · " + ((def && def.n) || "#" + (r[1] || ""));
      });
      push(ex[79], "换弹", (r) => "换弹 " + (r[1] || ""));
      push(ex[23], "传送");
      push(ex[32], "姿态", (r) => (r[1] ? "蹲伏" : "起身"));
      push(ex[13], "阶段", (r) => "阶段 " + (r[1] || ""));
      push(ex[36], "攻击");
      push(ex[136], "瞄准", (r) => (r[1] ? "瞄准开" : "瞄准关"));
    }
    A.events.sort((a, b) => a.t - b.t);

    // 局内记录（聊天 + 语音 + 事件）
    for (const c of game.chat || []) {
      const p = byUid.get(c[1]);
      A.records.push({
        t: c[0],
        kind: "c",
        text: "💬 " + (p ? p.name : "#" + c[1]) + ": " + c[2],
      });
    }
    for (const v of game.voices || []) {
      const p = byUid.get(v.uid);
      A.records.push({ t: v.t, kind: "v", text: "🔊 语音" + (p ? " · " + p.name : ""), link: v.link });
    }
    for (const ev of A.events) A.records.push({ t: ev.t, kind: "e", text: "· " + ev.text });
    A.records.sort((a, b) => a.t - b.t);

    // 战报
    const dmgByAtt = new Map(),
      killsByAtt = new Map(),
      hitsByAtt = new Map();
    for (const q of P)
      for (const r of q.hp || []) {
        const att = r[4];
        if (r[2] < 0) dmgByAtt.set(att, (dmgByAtt.get(att) || 0) - r[2]);
        if (r[1] <= 0) killsByAtt.set(att, (killsByAtt.get(att) || 0) + 1);
      }
    for (const sh of A.shots) if (sh.hit) hitsByAtt.set(sh.shooter, (hitsByAtt.get(sh.shooter) || 0) + 1);
    for (const p of P) {
      A.report.push({
        e: p.e,
        name: p.name || "#" + p.e,
        team: p.team,
        shots: ((p.extra && p.extra[78]) || []).filter((r: any) => r[1] === 0).length,
        hits: hitsByAtt.get(p.e) || 0,
        dmg: dmgByAtt.get(p.e) || 0,
        kills: killsByAtt.get(p.e) || 0,
        deaths: (p.hp || []).filter((r: any) => r[1] <= 0).length,
        dist: p.dist || 0,
      });
    }
    A.report.sort((a, b) => b.dmg - a.dmg);
    A.ready = true;
  }

  function prepare() {
    try {
      build();
    } catch (err: any) {
      console.error("分析构建出错", err);
      A.error = err && (err.message || String(err));
    }
    const ab = document.getElementById("analysis");
    if (ab) ab.textContent = A.alerts.length ? "分析 ⚠" + A.alerts.length : "分析";
    const gt = document.getElementById("guardToast");
    if (gt) gt.hidden = true;
    if (A.page && el("apage")) renderPage();
    if (game && tab === "analysis") {
      const side = el("side");
      if (side) {
        side.innerHTML = sideHTML();
        bindSide(side);
      }
    }
    dirty = true;
  }

  // ---------------- 3D 叠加（overlay 2D canvas，世界坐标投影） ----------------

  const _v = new T.Vector3(),
    _dir = new T.Vector3();
  function proj(x: number, y: number, z: number): number[] | null {
    _v.set(x, y, -z);
    const dx = _v.x - cam.position.x,
      dy = _v.y - cam.position.y,
      dz = _v.z - cam.position.z;
    cam.getWorldDirection(_dir);
    if (dx * _dir.x + dy * _dir.y + dz * _dir.z < 0.2) return null;
    _v.project(cam);
    if (_v.z > 1) return null;
    return [((_v.x + 1) * w) / 2, ((1 - _v.y) * h) / 2];
  }
  function path3D(g: any, pts: any, upto: number, alpha: number): void {
    g.globalAlpha = alpha;
    g.beginPath();
    let started = false,
      prev = null;
    for (let i = 0; i <= upto; i++) {
      const p = pts[i];
      const q = proj(p[1], p[2], p[3]);
      if (!q) {
        prev = null;
        continue;
      }
      // 太远的点直接跳过，避免拖线
      if (prev && Math.hypot(q[0] - prev[0], q[1] - prev[1]) > 900) {
        g.moveTo(q[0], q[1]);
      } else if (!started || !prev) {
        g.moveTo(q[0], q[1]);
      } else {
        g.lineTo(q[0], q[1]);
      }
      started = true;
      prev = q;
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  function sty() {
    return window.CZR_STYLE || {};
  }
  function trailLife() {
    const v = +sty().trailLife;
    return Number.isFinite(v) && v > 0 ? Math.max(200, Math.min(8000, v)) : 900;
  }
  function hexA(hex: any, a: number): string {
    const h = String(hex || "#ffd65a").replace("#", "");
    const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
    const r = parseInt(v.slice(0, 2), 16), g = parseInt(v.slice(2, 4), 16), b = parseInt(v.slice(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + a + ")";
  }
  function hpColor(ratio: number): string {
    const base = sty().hp || "#63ddbe";
    if (sty().hpAlert === false) return base;
    return ratio > 0.5 ? base : ratio > 0.25 ? "#ffbd69" : "#ff806e";
  }
  function staminaColor() {
    return sty().stamina || "#f4c478";
  }
  function aimColor(teamColor: any, sel: any): any {
    const st = sty();
    if (sel && st.aimTeam === false && st.aim) return st.aim;
    return teamColor;
  }
  function projBullet(x: number, y: number, z: number): number[] | null {
    return proj(x, y, z);
  }
  // —— 模型枪口：render.js 的 moveBody 每帧把持枪角色的枪口世界位置/枪管朝向记在 actor.userData.gun ——
  // 这里转回游戏坐标（three 的 z = -game z），让弹道线跟着 3D 模型走
  function actorGun(shooterE: any): any {
    if (shooterE == null || typeof actors === "undefined" || !game || !game.players) return null;
    const p = game.players.find((pp: any) => pp.e === shooterE);
    if (!p) return null;
    const a = actors[game.players.indexOf(p)];
    const gu = a && a.visible && a.userData && a.userData.gun;
    if (!gu || !gu.pos || !gu.dir) return null;
    return { pos: [gu.pos[0], gu.pos[1], -gu.pos[2]], dir: [gu.dir[0], gu.dir[1], -gu.dir[2]] };
  }
  // 按子弹首点时间找对应开火者的模型枪口（±60ms）
  function modelGunAtTime(t0: number): any {
    const shots = A.shots || [];
    for (let si = lowerBoundT(shots, t0 - 60); si < shots.length; si++) {
      const s2 = shots[si];
      if (s2.t > t0 + 60) break;
      if (s2.melee || s2.shooter == null) continue;
      const gu = actorGun(s2.shooter);
      if (gu) return gu;
    }
    return null;
  }
  function strokeTracer(g: any, a: any, b: any, col: any, w: number, alpha: number): void {
    if (!a || !b) return;
    const grad = g.createLinearGradient(a[0], a[1], b[0], b[1]);
    grad.addColorStop(0, hexA(col, 0));
    grad.addColorStop(0.55, hexA(col, alpha * 0.55));
    grad.addColorStop(1, hexA(col, alpha));
    g.strokeStyle = grad;
    g.lineWidth = w;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  function glowDot(g: any, x: number, y: number, r: number, col: any, alpha: number): void {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, hexA(col, 0.95 * alpha));
    rg.addColorStop(0.35, hexA(col, 0.5 * alpha));
    rg.addColorStop(1, hexA(col, 0));
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  function muzzleFlash3D(g: any, p: any, col: any, age: number): void {
    if (!p || age < -20 || age > 110) return;
    const k = 1 - clamp((age + 20) / 130, 0, 1);
    glowDot(g, p[0], p[1], 7.5 * k + 1.5, col, 0.85);
    g.strokeStyle = hexA(col, 0.85 * k);
    g.lineWidth = 1.3;
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const r0 = 2.5 * k + 1,
        r1 = 6.5 * k + 1.5;
      g.beginPath();
      g.moveTo(p[0] + Math.cos(ang) * r0, p[1] + Math.sin(ang) * r0);
      g.lineTo(p[0] + Math.cos(ang) * r1, p[1] + Math.sin(ang) * r1);
      g.stroke();
    }
  }
  function drawOtherLayer(g: any, X: any, Y: any, scale: number, inside: any, mini: any): void {
    if (!mini) return;
    const cx = active && active.state ? active.state.x : null,
      cz = active && active.state ? active.state.z : null;
    if (cx == null || cz == null) return;
    const half = (inside ? 76 : 146) / 2 - 3;
    for (const p of game.players) {
      const q = p.state;
      if (!q || q.inside === inside || q.age > 30000) continue;
      if (window.isPossessing && window.isPossessing(p)) continue;
      if (!mini && window.mapVisible && !window.mapVisible(p)) continue;
      const dx = clamp(q.x - cx, -half, half);
      const dz = clamp(q.z - cz, -half, half);
      const sx = X(cx + dx),
        sy = Y(cz + dz);
      g.save();
      g.strokeStyle = teamColor(p.team);
      g.fillStyle = "rgba(8,12,18,.75)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(sx, sy, 3.2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.font = "9px sans-serif";
      g.textAlign = "center";
      g.fillStyle = teamColor(p.team);
      g.fillText(q.inside ? "↓" : "↑", sx, sy - 5);
      g.restore();
    }
  }

  function drawMapBars(g: any, X: any, Y: any, inside: any, mini: any): void {
    if (A.show.bars === false) return;
    const bw = mini ? 14 : 30;
    for (const p of game.players) {
      const q = p.state;
      if (!q || q.inside !== inside) continue;
      if (window.isPossessing && window.isPossessing(p)) continue;
      if (!mini && window.mapVisible && !window.mapVisible(p)) continue;
      const px = X(q.x),
        py = Y(q.z);
      const r = mini ? 4.5 : p === active ? 10 : 8;
      const x = px - bw / 2,
        y = py + r + 3;
      const ratio = clamp((q.h || 0) / (q.max || 100), 0, 1);
      g.fillStyle = "rgba(4,8,12,.75)";
      g.fillRect(x - 1, y - 1, bw + 2, mini ? 6 : 8);
      g.fillStyle = hpColor(ratio);
      g.fillRect(x, y, bw * ratio, mini ? 2 : 3);
      const e = q.energy || [];
      const er = clamp((e[1] || 0) / (e[2] || 100), 0, 1);
      g.fillStyle = staminaColor();
      g.fillRect(x, y + (mini ? 3 : 4), bw * er, mini ? 1 : 2);
    }
  }

  function bulletState(pts: any, t: number, life: number): any {
    // 完全按录像采样点做线性插值，超过最后一点则沿最后一段速度直线延伸（最多 450ms）
    if (!pts || !pts.length) return null;
    const lifeMs = life > 0 ? life : 900;
    const t0 = pts[0][0],
      tLast = pts[pts.length - 1][0];
    if (t < t0 - 60) return null;
    if (pts.length < 2) {
      // 单点弹：停在采样点，life 内淡出
      const age = t - t0;
      if (age > lifeMs) return null;
      return { x: pts[0][1], y: pts[0][2], z: pts[0][3], vx: 0, vy: 0, vz: 0, age, end: true, single: true };
    }
    // 二分找 pts[i][0] <= t 的最后一个点（原来从 0 线性扫，300 点长弹每帧白扫）
    let lo = 0,
      hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    const i = Math.min(lo, pts.length - 2);
    const a = pts[i],
      b = pts[i + 1];
    const dt = b[0] - a[0] || 1;
    const vx = (b[1] - a[1]) / dt,
      vy = (b[2] - a[2]) / dt,
      vz = (b[3] - a[3]) / dt;
    if (t <= b[0]) {
      const f = clamp((t - a[0]) / dt, 0, 1);
      return {
        x: a[1] + (b[1] - a[1]) * f,
        y: a[2] + (b[2] - a[2]) * f,
        z: a[3] + (b[3] - a[3]) * f,
        vx,
        vy,
        vz,
        age: t - tLast,
        end: false,
      };
    }
    const age = t - tLast;
    if (age > lifeMs) return null;
    return {
      x: b[1] + vx * age,
      y: b[2] + vy * age,
      z: b[3] + vz * age,
      vx,
      vy,
      vz,
      age,
      end: true,
    };
  }

  function draw3D(s: any): void {
    if (!game || !A.ready || !s) return;
    const g = ctx;
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";

    if (A.show.aim) {
      for (const p of game.players) {
        const q = p.state;
        if (!q || q.inside !== s.inside) continue;
        if (window.isPossessing && window.isPossessing(p)) continue;
        const sel = p === active;
        if (!sel && (q.ended || q.h === 0 || q.age > 15000)) continue;
        const c = aimColor(teamColor(p.team), sel);
        const cosT = Math.cos(q.tilt);
        const dx = Math.sin(q.angle) * cosT,
          dy = Math.sin(q.tilt),
          dz = Math.cos(q.angle) * cosT;
        const ox = q.x,
          oy = q.y + (sel ? 1.62 : 1.5),
          oz = q.z;
        const len = sel ? 36 : 8;
        const a = proj(ox, oy, oz);
        const b = proj(ox + dx * len, oy + dy * len, oz + dz * len);
        if (!a || !b) continue;
        const fade = sel ? (q.aimAge > 6000 ? 0.45 : 1) : q.aimAge > 6000 ? 0.1 : 0.28;
        if (sel) {
          // 瞄准射线：近实远淡 + 末端方向箭头
          strokeTracer(g, a, b, c, 1.8, 0.9 * fade);
          const vx = b[0] - a[0],
            vy = b[1] - a[1],
            vl = Math.hypot(vx, vy) || 1;
          const ux = vx / vl,
            uy = vy / vl;
          g.strokeStyle = hexA(c, 0.75 * fade);
          g.lineWidth = 1.4;
          const aw = 6;
          g.beginPath();
          g.moveTo(b[0] - ux * aw - uy * aw * 0.55, b[1] - uy * aw + ux * aw * 0.55);
          g.lineTo(b[0], b[1]);
          g.lineTo(b[0] - ux * aw + uy * aw * 0.55, b[1] - uy * aw - ux * aw * 0.55);
          g.stroke();
          glowDot(g, a[0], a[1], 4.5, c, 0.55 * fade);
        } else {
          strokeTracer(g, a, b, c, 1, 0.45 * fade);
        }
      }
    }

    // 瞄准射线（设置面板「瞄准射线」开关，颜色可调）：所有玩家眼位沿视角中心（准星）向前，
    // 用屏幕方向延伸到画面外 → 视觉上无限长；自由视角下可直接对比瞄准射线与子弹弹道
    if (A.show.aimBeam !== false && s) {
      const stlB = sty();
      const beamCol = stlB.aimBeamColor || "#ffe08a";
      for (const p of game.players) {
        const q = p.state;
        if (!q || q.inside !== s.inside) continue;
        if (window.isPossessing && window.isPossessing(p)) continue;
        const sel = p === active;
        if (!sel && (q.ended || q.h === 0)) continue;
        const cosT = Math.cos(q.tilt);
        const dx = Math.sin(q.angle) * cosT,
          dy = Math.sin(q.tilt),
          dz = Math.cos(q.angle) * cosT;
        const ox = q.x,
          oy = q.y + 1.62,
          oz = q.z;
        const a = proj(ox + dx * 0.8, oy + dy * 0.8, oz + dz * 0.8);
        const b2 = proj(ox + dx * 2.2, oy + dy * 2.2, oz + dz * 2.2);
        if (!a || !b2) continue;
        let ux = b2[0] - a[0],
          uy = b2[1] - a[1];
        const ul = Math.hypot(ux, uy) || 1;
        if (ul < 0.05) continue;
        ux /= ul;
        uy /= ul;
        const L = 4000; // 屏幕像素：一直延伸到画面外（无限长）
        const b = [a[0] + ux * L, a[1] + uy * L];
        const alpha = sel ? 1 : 0.45;
        const grad = g.createLinearGradient(a[0], a[1], b[0], b[1]);
        grad.addColorStop(0, hexA(beamCol, 0.9 * alpha));
        grad.addColorStop(0.25, hexA(beamCol, 0.55 * alpha));
        grad.addColorStop(1, hexA(beamCol, 0));
        g.save();
        g.strokeStyle = grad;
        g.lineWidth = sel ? 1.8 : 1.2;
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
        glowDot(g, a[0], a[1], sel ? 4 : 3, beamCol, 0.5 * alpha);
        g.restore();
      }
    }

    const bulletLife = trailLife(),
      stl = sty(),
      bulletBase = stl.bulletColor || "#ffd65a",
      trailCol = stl.trailColor || bulletBase,
      tailMs = Math.min(560, Math.max(180, bulletLife * 0.4));
    if (A.show.bullet) {
      for (const b of bulletsAt(time)) {
        const pts = b.pts;
        const st = bulletState(pts, time, bulletLife);
        if (!st) continue;
        const bc = bulletBase;
        const fade = st.end ? Math.max(0, 1 - st.age / bulletLife) : 1;
        const headP = projBullet(st.x, st.y, st.z);
        if (!headP) continue;
        g.globalAlpha = fade;
        // 轨迹起点接模型枪口（取得到时）；模型取不到就用录像首点
        const gm = pts.length >= 2 ? modelGunAtTime(pts[0][0]) : null;
        const gmP = gm ? proj(gm.pos[0], gm.pos[1], gm.pos[2]) : null;
        if (stl.bulletLine === true) {
          // 弹道直线：出射点（模型枪口优先）→ 末射点
          const last = pts[pts.length - 1];
          const sp = gmP || projBullet(pts[0][1], pts[0][2], pts[0][3]);
          const ep = projBullet(last[1], last[2], last[3]);
          if (sp && ep) {
            g.globalAlpha = Math.max(0.25, fade);
            g.strokeStyle = hexA(trailCol, 0.9);
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(sp[0], sp[1]);
            g.lineTo(ep[0], ep[1]);
            g.stroke();
            glowDot(g, ep[0], ep[1], 3.5, bc, 0.85 * Math.max(0.25, fade));
          }
          continue;
        }
        // 完整弹道（录像记录的全部采样点，淡色常显）
        g.strokeStyle = hexA(bc, 0.42);
        g.lineWidth = 1.6;
        g.lineCap = "round";
        g.beginPath();
        let prevP = null;
        if (gmP) {
          g.moveTo(gmP[0], gmP[1]);
          prevP = gmP;
        }
        for (let i = 0; i < pts.length; i++) {
          if (pts[i][0] > time) break;
          const pp = projBullet(pts[i][1], pts[i][2], pts[i][3]);
          if (!pp) continue;
          if (prevP) g.lineTo(pp[0], pp[1]);
          else g.moveTo(pp[0], pp[1]);
          prevP = pp;
        }
        if (prevP) g.lineTo(headP[0], headP[1]);
        g.stroke();
        // 尾段：当前时间往前一段的位置（亮色拖尾，颜色与存在时间可在设置里调）
        let tailState = bulletState(pts, time - tailMs, bulletLife);
        if (!tailState) tailState = { x: pts[0][1], y: pts[0][2], z: pts[0][3] };
        const tailP = projBullet(tailState.x, tailState.y, tailState.z);
        if (tailP) {
          g.strokeStyle = hexA(trailCol, 0.24);
          g.lineWidth = 7;
          g.beginPath();
          g.moveTo(tailP[0], tailP[1]);
          g.lineTo(headP[0], headP[1]);
          g.stroke();
          strokeTracer(g, tailP, headP, trailCol, 2.6, 1);
        }
        // 弹头光点
        glowDot(g, headP[0], headP[1], 6.5, trailCol, 0.95 * fade);
        g.fillStyle = "#fffbe8";
        g.beginPath();
        g.arc(headP[0], headP[1], 1.5, 0, Math.PI * 2);
        g.fill();
        // 枪口火光
        if (pts.length >= 2) {
          const startP = gmP || projBullet(pts[0][1], pts[0][2], pts[0][3]);
          muzzleFlash3D(g, startP, trailCol, time - pts[0][0]);
        }
        g.globalAlpha = 1;
      }
      // —— 每一枪弹道兜底：没有多点轨迹子弹的开火（如左轮只有 1 个采样点的子弹）——
      // 用开火位置 + 瞄准方向补一条直线：命中 → 到命中点；否则到单点弹位置 / 沿瞄准方向 25m
      for (let si = lowerBoundT(A.shots, time - bulletLife); si < A.shots.length; si++) {
        const sh = A.shots[si];
        if (sh.t > time + 30) break;
        if (sh.melee) continue;
        const infos = sh.bulletsInfo || [];
        if (infos.some((bi: any) => bi.pts && bi.pts.length >= 2)) continue;
        const sp = sh.shotPos || null;
        const gm = actorGun(sh.shooter);
        const dir = (gm && gm.dir) || sh.aimDir || (infos[0] && infos[0].dir);
        if ((!sp && !gm) || !dir) continue;
        const age = time - sh.t;
        if (age < 0 || age > bulletLife) continue;
        const fade = Math.max(0, 1 - age / bulletLife);
        const sx0 = gm ? gm.pos[0] : sp[0],
          sy0 = gm ? gm.pos[1] : sp[1] + 1.55,
          sz0 = gm ? gm.pos[2] : sp[2];
        let ex, ey, ez;
        if (sh.hit && sh.hx != null) {
          ex = sh.hx; ey = sh.hy; ez = sh.hz;
        } else if (infos[0] && infos[0].pts && infos[0].pts.length === 1 && infos[0].pts[0]) {
          const bp = infos[0].pts[0];
          ex = bp[1]; ey = bp[2]; ez = bp[3];
        } else {
          ex = sx0 + dir[0] * 25; ey = sy0 + dir[1] * 25; ez = sz0 + dir[2] * 25;
        }
        const a = proj(sx0, sy0, sz0), b = proj(ex, ey, ez);
        if (!a || !b) continue;
        g.globalAlpha = fade;
        const grad = g.createLinearGradient(a[0], a[1], b[0], b[1]);
        grad.addColorStop(0, hexA(bulletBase, 0.78));
        grad.addColorStop(1, hexA(trailCol, 0.28));
        g.strokeStyle = grad;
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
        glowDot(g, b[0], b[1], 5, trailCol, 0.7 * fade);
        g.globalAlpha = 1;
      }
    }

      // 琵琶音波（10283）实体光波：路径光带 + 头部光球
      if (!A._waves || A._wavesFor !== game) {
        A._wavesFor = game;
        A._waves = (game.entities || []).filter((e: any) => e.item === 10283 && e.pts && e.pts.length > 1);
      }
      for (const w of A._waves) {
        const pts = w.pts;
        if (pts[0][0] > time || pts[pts.length - 1][0] < time - bulletLife) continue;
        let i = 0;
        while (i < pts.length - 1 && pts[i + 1][0] <= time) i++;
        const p0 = pts[i], p1 = pts[Math.min(i + 1, pts.length - 1)];
        let x = p0[1], y = p0[2], z = p0[3];
        if (p1[0] > p0[0] && time <= p1[0]) {
          const f = clamp((time - p0[0]) / (p1[0] - p0[0]), 0, 1);
          x += (p1[1] - x) * f; y += (p1[2] - y) * f; z += (p1[3] - z) * f;
        }
        const age = time - p0[0];
        if (age > bulletLife) continue;
        const fade = Math.max(0, 1 - age / bulletLife);
        const h = proj(x, y, z);
        if (!h) continue;
        let j = i;
        while (j > 0 && pts[j][0] > time - 200) j--;
        g.globalAlpha = fade;
        g.strokeStyle = hexA("#c98bff", 0.55);
        g.lineWidth = 4;
        g.lineCap = "round";
        g.beginPath();
        let prev = null;
        for (let k = j; k <= i; k++) {
          const pp = proj(pts[k][1], pts[k][2], pts[k][3]);
          if (!pp) continue;
          if (prev) g.lineTo(pp[0], pp[1]); else g.moveTo(pp[0], pp[1]);
          prev = pp;
        }
        if (prev) g.lineTo(h[0], h[1]);
        g.stroke();
        glowDot(g, h[0], h[1], 9, "#c98bff", 0.85 * fade);
        g.fillStyle = "#fff0ff";
        g.beginPath();
        g.arc(h[0], h[1], 2.4, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }

    if (A.show.hit) {
      for (let si = lowerBoundT(A.shots, time - 780); si < A.shots.length; si++) {
        const sh = A.shots[si];
        if (sh.t > time + 30) break;
        if (!sh.hit || sh.hx == null) continue;
        const h = proj(sh.hx, sh.hy, sh.hz);
        if (!h) continue;
        const age = Math.max(0, time - sh.t);
        const k = clamp(1 - age / 780, 0, 1);
        // 格挡成功（命中但实际扣血 hpLoss=0）：对方手持伞/长枪 → 金色/青色格挡环 + 文字
        if (sh.hit && sh.hpLoss === 0 && sh.victim && (sh.dmg > 0 || sh.dmgAfter > 0)) {
          const vp = byE.get(sh.victim);
          const vb = vp ? bagNow(vp) : null;
          const vid = vb && vb.held ? vb.held.id : 0;
          if ((vid === 10248 || vid === 10217) && vp && vp.state) {
            const c = proj(vp.state.x, vp.state.y + 1.2, vp.state.z);
            if (c) {
              g.globalAlpha = k;
              g.strokeStyle = vid === 10248 ? "#9be9ff" : "#ffd86b";
              g.lineWidth = 2.4;
              g.beginPath();
              g.arc(c[0], c[1], 10 + (1 - k) * 26, 0, Math.PI * 2);
              g.stroke();
              g.globalAlpha = k * 0.5;
              g.beginPath();
              g.arc(c[0], c[1], 18 + (1 - k) * 42, 0, Math.PI * 2);
              g.stroke();
              g.globalAlpha = k;
              g.fillStyle = vid === 10248 ? "#c9f4ff" : "#ffe6a8";
              g.font = "bold 12px Microsoft YaHei";
              g.textAlign = "center";
              g.fillText("格挡", c[0], c[1] - 16 - (1 - k) * 10);
              g.globalAlpha = 1;
            }
          }
        }
        // 命中标记：收缩十字 + 扩散圆环
        g.globalAlpha = k;
        g.strokeStyle = "#ffe27a";
        g.lineWidth = 2;
        const r0 = 3 + 5 * (1 - k) + 2;
        g.beginPath();
        g.moveTo(h[0] - r0, h[1] - r0);
        g.lineTo(h[0] - r0 * 0.35, h[1] - r0 * 0.35);
        g.moveTo(h[0] + r0, h[1] - r0);
        g.lineTo(h[0] + r0 * 0.35, h[1] - r0 * 0.35);
        g.moveTo(h[0] - r0, h[1] + r0);
        g.lineTo(h[0] - r0 * 0.35, h[1] + r0 * 0.35);
        g.moveTo(h[0] + r0, h[1] + r0);
        g.lineTo(h[0] + r0 * 0.35, h[1] + r0 * 0.35);
        g.stroke();
        g.globalAlpha = k * 0.7;
        g.strokeStyle = "#ff9a8a";
        g.lineWidth = 1.4;
        g.beginPath();
        g.arc(h[0], h[1], 5 + 9 * (1 - k), 0, Math.PI * 2);
        g.stroke();
        // 飘字伤害
        if (sh.dmg) {
          g.globalAlpha = Math.max(0.2, k);
          g.font = 'bold 13px "Microsoft YaHei",sans-serif';
          g.textAlign = "center";
          g.lineWidth = 3;
          g.strokeStyle = "rgba(0,0,0,.82)";
          const ty = h[1] - 15 - (1 - k) * 20;
          const txt =
            "−" + (sh.dmgAfter != null ? sh.dmgAfter : sh.dmg) +
            (sh.melee && sh.attackDist != null ? " · " + sh.attackDist.toFixed(1) + "m" : "");
          g.strokeText(txt, h[0], ty);
          g.fillStyle = "#ffd9a8";
          g.fillText(txt, h[0], ty);
          g.globalAlpha = 1;
        }
      }
      for (let di = lowerBoundT(A.damages, time - 1100); di < A.damages.length; di++) {
        const d = A.damages[di];
        if (d.t > time) break;
        if (d.delta <= 0) continue;
        const v = byE.get(d.v);
        if (!v) continue;
        const pr = at(v.pos, d.t);
        if (!pr) continue;
        const h = proj(pr[1] / 1000, pr[2] / 1000 + 2.0, pr[3] / 1000);
        if (!h) continue;
        const k = clamp(1 - (time - d.t) / 1100, 0, 1);
        const smallHeal = d.delta <= 5 || d.kind === 3; // 音响等每秒 +1 的小回血：字和偏移都小一号
        g.globalAlpha = smallHeal ? k * 0.8 : k;
        g.font = smallHeal ? 'bold 9px "Microsoft YaHei",sans-serif' : 'bold 12px "Microsoft YaHei",sans-serif';
        g.textAlign = "center";
        g.lineWidth = smallHeal ? 2 : 3;
        g.strokeStyle = "rgba(0,0,0,.7)";
        const ty = h[1] - (1 - k) * (smallHeal ? 8 : 16);
        g.strokeText("+" + d.delta, h[0], ty);
        g.fillStyle = "#8ef0b0";
        g.fillText("+" + d.delta, h[0], ty);
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }

  // ---------------- 战术地图叠加 ----------------

  function drawMap(g: any, X: any, Y: any, scale: any, inside: any, mini: any): void {
    if (!game || !A.ready) return;
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";

    const bulletLifeMap = trailLife(),
      stlMap = sty(),
      bulletBaseMap = stlMap.bulletColor || "#ffd65a",
      trailColMap = stlMap.trailColor || bulletBaseMap,
      tailMsMap = Math.min(560, Math.max(180, bulletLifeMap * 0.4));
    if (A.show.bullet) {
      for (const b of bulletsAt(time)) {
        const pts = b.pts;
        const st = bulletState(pts, time, bulletLifeMap);
        if (!st) continue;
        const mbc = bulletBaseMap;
        const fade = st.end ? Math.max(0, 1 - st.age / bulletLifeMap) : 1;
        const hx = X(st.x),
          hy = Y(st.z);
        g.globalAlpha = fade;
        // 地图轨迹也从模型枪口起（取得到时）
        const gm2 = pts.length >= 2 ? modelGunAtTime(pts[0][0]) : null;
        // 记录的全部路径（淡）
        g.strokeStyle = hexA(mbc, 0.45);
        g.lineWidth = 1.4;
        g.beginPath();
        let prevM = null;
        if (gm2) {
          const gmx = X(gm2.pos[0]),
            gmy = Y(gm2.pos[2]);
          g.moveTo(gmx, gmy);
          prevM = [gmx, gmy];
        }
        for (let i = 0; i < pts.length; i++) {
          if (pts[i][0] > time) break;
          const mx = X(pts[i][1]),
            my = Y(pts[i][3]);
          if (prevM) g.lineTo(mx, my);
          else g.moveTo(mx, my);
          prevM = [mx, my];
        }
        if (prevM) g.lineTo(hx, hy);
        g.stroke();
        // 尾段点
        let tail = bulletState(pts, time - tailMsMap, bulletLifeMap);
        if (!tail) tail = { x: pts[0][1], z: pts[0][3] };
        const tx = X(tail.x),
          ty = Y(tail.z);
        const grd = g.createLinearGradient(tx, ty, hx, hy);
        grd.addColorStop(0, hexA(trailColMap, 0));
        grd.addColorStop(1, hexA(trailColMap, 0.95));
        g.strokeStyle = grd;
        g.lineWidth = mini ? 1.4 : 2;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(hx, hy);
        g.stroke();
        glowDot(g, hx, hy, mini ? 4 : 5.5, trailColMap, 0.9 * fade);
        g.fillStyle = "#fffbe8";
        g.beginPath();
        g.arc(hx, hy, mini ? 1.1 : 1.4, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
      // 地图层同样兜底：没有多点轨迹子弹的开火，用开火位置 → 命中点/单点弹/瞄准方向补线
      for (let si = lowerBoundT(A.shots, time - bulletLifeMap); si < A.shots.length; si++) {
        const sh = A.shots[si];
        if (sh.t > time + 30) break;
        if (sh.melee) continue;
        const infos = sh.bulletsInfo || [];
        if (infos.some((bi: any) => bi.pts && bi.pts.length >= 2)) continue;
        const sp = sh.shotPos || null;
        const gm3 = actorGun(sh.shooter);
        const dir = (gm3 && gm3.dir) || sh.aimDir || (infos[0] && infos[0].dir);
        if ((!sp && !gm3) || !dir) continue;
        const age = time - sh.t;
        if (age < 0 || age > bulletLifeMap) continue;
        const fade = Math.max(0, 1 - age / bulletLifeMap);
        const msx = gm3 ? gm3.pos[0] : sp[0],
          msz = gm3 ? gm3.pos[2] : sp[2];
        let ex, ez;
        if (sh.hit && sh.hx != null) { ex = sh.hx; ez = sh.hz; }
        else if (infos[0] && infos[0].pts && infos[0].pts.length === 1 && infos[0].pts[0]) {
          const bp = infos[0].pts[0];
          ex = bp[1]; ez = bp[3];
        } else {
          ex = msx + dir[0] * 25; ez = msz + dir[2] * 25;
        }
        const ax = X(msx), ay = Y(msz), bx = X(ex), by = Y(ez);
        g.globalAlpha = fade;
        const mg = g.createLinearGradient(ax, ay, bx, by);
        mg.addColorStop(0, hexA(bulletBaseMap, 0.75));
        mg.addColorStop(1, hexA(trailColMap, 0.25));
        g.strokeStyle = mg;
        g.lineWidth = mini ? 1.2 : 1.7;
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(bx, by);
        g.stroke();
        glowDot(g, bx, by, mini ? 3.5 : 5, trailColMap, 0.65 * fade);
        g.globalAlpha = 1;
      }
    }

    if (A.show.aim && !mini) {
      for (const p of game.players) {
        const q = p.state;
        if (!q || q.inside !== inside) continue;
        if (window.isPossessing && window.isPossessing(p)) continue;
        const sel = p === active;
        if (!sel && (q.ended || q.h === 0 || q.age > 15000)) continue;
        const sx = X(q.x),
          sy = Y(q.z);
        const len = (sel ? 34 : 8) * scale;
        const a = q.angle;
        const ex = sx + Math.sin(a) * len,
          ey = sy - Math.cos(a) * len;
        const c = aimColor(teamColor(p.team), sel);
        g.globalAlpha = sel ? 0.95 : 0.3;
        g.strokeStyle = c;
        g.lineWidth = sel ? 1.8 : 1;
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(ex, ey);
        g.stroke();
        if (sel) {
          const ux = Math.sin(a),
            uy = -Math.cos(a);
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(ex - ux * 6 - uy * 4, ey - uy * 6 + ux * 4);
          g.lineTo(ex, ey);
          g.lineTo(ex - ux * 6 + uy * 4, ey - uy * 6 - ux * 4);
          g.stroke();
        }
        g.globalAlpha = 1;
      }
    }

    if (A.show.hit && !mini) {
      for (let si = lowerBoundT(A.shots, time - 780); si < A.shots.length; si++) {
        const sh = A.shots[si];
        if (sh.t > time + 30) break;
        if (!sh.hit || sh.hx == null) continue;
        const bx = X(sh.hx),
          by = Y(sh.hz);
        const k = clamp(1 - (time - sh.t) / 780, 0, 1);
        g.globalAlpha = k;
        g.strokeStyle = "#ffe27a";
        g.lineWidth = 1.6;
        const r = 3 + 4 * (1 - k);
        g.beginPath();
        g.moveTo(bx - r, by - r);
        g.lineTo(bx - r * 0.35, by - r * 0.35);
        g.moveTo(bx + r, by - r);
        g.lineTo(bx + r * 0.35, by - r * 0.35);
        g.moveTo(bx - r, by + r);
        g.lineTo(bx - r * 0.35, by + r * 0.35);
        g.moveTo(bx + r, by + r);
        g.lineTo(bx + r * 0.35, by + r * 0.35);
        g.stroke();
        g.globalAlpha = k * 0.6;
        g.strokeStyle = "#ff9a8a";
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(bx, by, 4 + 7 * (1 - k), 0, Math.PI * 2);
        g.stroke();
        if (sh.dmg) {
          g.globalAlpha = Math.max(0.2, k);
          g.font = "bold 12px sans-serif";
          g.textAlign = "center";
          g.lineWidth = 2.5;
          g.strokeStyle = "rgba(0,0,0,.8)";
          const dtxt =
            "−" + (sh.dmgAfter != null ? sh.dmgAfter : sh.dmg) +
            (sh.melee && sh.attackDist != null ? " " + sh.attackDist.toFixed(1) + "m" : "");
          g.strokeText(dtxt, bx, by - 9 - (1 - k) * 8);
          g.fillStyle = "#ffd9a8";
          g.fillText(dtxt, bx, by - 9 - (1 - k) * 8);
        }
        g.globalAlpha = 1;
      }
    }
    drawMapBars(g, X, Y, inside, mini);
    drawOtherLayer(g, X, Y, scale, inside, mini);
    g.restore();
  }

  // ---------------- 侧栏「分析」 ----------------

  function sideHTML(): string {
    if (!game) return "";
    const hits = A.shots.filter((s) => s.hit);
    const sus = hits.filter(isSus);
    const list = hits
      .slice()
      .sort((a, b) => (isSus(b) ? 1 : 0) - (isSus(a) ? 1 : 0) || (a.aimAt ?? 999) - (b.aimAt ?? 999))
      .slice(0, 80);
    const guns = A.shots.filter((s) => !s.melee);
    let h =
      '<div class="unit">开火 ' +
      guns.length +
      " · 命中 " +
      hits.length +
      " · 可疑 " +
      sus.length +
      "（参考）</div>";
    if (A.alerts.length) {
      h +=
        '<div class="unit" style="color:#ffb35a">⚠ 异常提醒 ' + A.alerts.length + " 处（点击回看）</div>";
      for (const a of A.alerts) {
        const txt = "⚠ " + esc(alertTeamText(a)) + esc(a.sname) + " · " + esc(alertTitle(a)) + " · " + esc(alertDetail(a));
        h +=
          '<button class="line" data-t="' +
          a.t +
          '" data-e="' +
          (a.shooter || "") +
          '"><time>' +
          fmt(a.t) +
          '</time><span style="color:#ffb35a">' +
          txt +
          (a.weapon ? " · " + esc(a.weapon) : "") +
          "</span></button>";
      }
    }
    if (!list.length)
      h += '<p style="padding:8px;color:var(--muted)">本局没有可用的开火/命中记录' +
        (A.shots.length ? "" : "（当前录像缺少分析字段）") + "</p>";
    for (const s of list) {
      h +=
        '<button class="line" data-t="' +
        s.t +
        '" data-e="' +
        s.shooter +
        '"><time>' +
        fmt(s.t) +
        '</time><span style="color:' +
        (isSus(s) ? "#ffb35a" : "#dfe8f5") +
        '">' +
        esc(
          (isSus(s) ? "⚠ " : "") +
            (s.melee ? "近战 " : "") +
            s.sname +
            " → " +
            (s.vname || "命中") +
            (s.dmg ? " −" + (s.dmgAfter != null ? s.dmgAfter : s.dmg) : "") +
            (s.attackDist != null ? " · " + s.attackDist.toFixed(1) + "m" : "") +
            (s.weapon ? " · " + s.weapon : ""),
        ) +
        '</span><div class="fill"></div><em style="font-size:11px;color:#a9bbcd">' +
        (s.aimAt != null ? s.aimAt.toFixed(1) + "°" : "—") +
        "</em></button>";
    }
    return h;
  }
  function bindSide(side: any): void {
    side.querySelectorAll(".line").forEach((b: any) => {
      b.onclick = () => {
        const e = +b.dataset.e;
        const p = e ? game.players.find((o: any) => o.e === e) : null;
        if (p && p !== active) {
          try { select(p, false); } catch (err) {}
        }
        seek(Math.max(0, +b.dataset.t - 1500));
        setPlaying(true);
      };
    });
  }

  // ---------------- 分析面板 ----------------

  function tabsHTML(): string {
    const tabs = [
      ["ov", "总览"],
      ["ana", "瞄准分析"],
      ["stat", "命中统计"],
      ["rpt", "战报"],
      ["dmg", "伤害事件"],
      ["skill", "技能"],
      ["move", "移动"],
      ["inv", "道具栏"],
      ["rec", "局内记录"],
      ["aim", "开枪视野"],
    ];
    return tabs
      .map(
        ([id, label]) =>
          '<button data-atab="' +
          id +
          '" class="' +
          (A.page === id ? "active" : "") +
          '">' +
          label +
          "</button>",
      )
      .join("");
  }

  function b64utf8(t: string): string {
    const b = new TextEncoder().encode(t);
    let bin = "";
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)) as any);
    return btoa(bin);
  }
  function openAiCheat(): void {
    const api = (window as any).CZR_AI;
    const rep = api && api.cheatReport ? api.cheatReport() : null;
    if (!rep) { dialog("AI 鉴挂", "<p>接口未就绪</p>"); return; }
    const pj = (rep.players || [])
      .map((p: any) => '<div class="ana-row"><div class="amain">' + esc(p.name || "#" + p.e) + "　命中率 " +
        (p.hitRate == null ? "—" : p.hitRate + "%") + "（" + p.hits + "/" + p.shots + "）　杀/死 " + p.kills + "/" + p.deaths +
        "　伤害 " + p.dmg + "</div></div>")
      .join("");
    const fl = (rep.flags || []).length
      ? rep.flags.map((f: any) => '<div class="ana-row sus"><div class="amain">' + esc(f.name + " · " + f.type + " · " + f.detail) + "</div></div>").join("")
      : '<p class="hint">没有触发规则提示。</p>';
    dialog(
      "AI 鉴挂",
      '<p class="hint">给 AI/人工看的结构化摘要：命中率 = 命中次数 / 开枪次数；alerts 为录像规则告警（interval 射速异常 / melee_range 近战距离异常）。仅供参考，不是封号依据。完整 JSON 可点下面保存后交给 AI。</p>' +
        "<h4>玩家命中率</h4>" + (pj || '<p class="hint">暂无玩家数据</p>') +
        "<h4>规则提示</h4>" + fl +
        '<div class="expbar"><button id="aiCheatSave">保存 JSON 到 Download/浮光AI</button><span id="aiCheatHint"></span></div>',
    );
    const sv = document.getElementById("aiCheatSave");
    if (sv) sv.onclick = () => {
      const json = JSON.stringify(rep, null, 1);
      const name = "AI鉴挂-" + (rep.id || "match") + ".json";
      const hint = document.getElementById("aiCheatHint");
      try {
        const A = (window as any).Android;
        if (A && A.saveAiReport) {
          A.saveAiReport(name, b64utf8(json));
          if (hint) hint.textContent = "正在保存 " + name + " …";
        } else {
          const u = URL.createObjectURL(new Blob([json], { type: "application/json" }));
          const a = document.createElement("a");
          a.href = u; a.download = name; a.click();
          setTimeout(() => URL.revokeObjectURL(u), 2000);
          if (hint) hint.textContent = "已下载 " + name;
        }
      } catch (e) { if (hint) hint.textContent = "保存失败"; }
    };
  }
  (window as any).onAiSaved = (ok: boolean, msg: string) => {
    try {
      const h = document.getElementById("aiCheatHint");
      if (h) h.textContent = msg || (ok ? "已保存" : "保存失败");
    } catch (e) {}
  };

  function openPanel(): void {
    if (!game) return;
    dialog(
      "分析面板",
      '<div class="atabs">' +
        tabsHTML() +
        '</div><div id="apage"></div><div id="apagebar" class="apagebar"></div><div class="expbar"><button id="expReport">导出复盘报告</button><button id="aiCheat">AI 鉴挂</button><span id="expHint"></span></div>',
    );
    const eb = document.getElementById("expReport");
    if (eb) eb.onclick = () => exportReport();
    const acb = document.getElementById("aiCheat");
    if (acb) acb.onclick = () => openAiCheat();
    for (const b of document.querySelectorAll("[data-atab]") as any) {
      b.onclick = () => setPage(b.dataset.atab);
    }
    safeRenderPage();
    renderPageBar();
    try {
      const cur = document.querySelector("[data-atab].active");
      if (cur) cur.scrollIntoView({ inline: "center", block: "nearest" });
    } catch (e) {}
  }

  function snapshotDataURL(): string {
    try {
      const a = el2("scene"), o = el2("overlay");
      if (!a || !o) return "";
      gl.render(scene, cam);
      const c = document.createElement("canvas");
      c.width = a.width;
      c.height = a.height;
      const x = c.getContext("2d") as any;
      x.fillStyle = "#000";
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(a, 0, 0);
      x.drawImage(o, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.86);
    } catch (e) {
      return "";
    }
  }
  function buildReportHTML(): string {
    const esc = (v: any): string =>
      String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
    const img = snapshotDataURL();
    const now = new Date().toLocaleString("zh-CN");
    let h =
      '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>浮光复盘报告 ' +
      esc(game.id) +
      '</title><style>body{background:#0d131c;color:#e6eef7;font:14px/1.65 system-ui,"Microsoft YaHei",sans-serif;margin:0;padding:18px}h1{font-size:20px;color:#f5d7a3;margin:0 0 6px}h2{font-size:15px;color:#ffd68f;margin:22px 0 6px;border-left:3px solid #d6b06a;padding-left:8px}.meta{color:#93a4b8;font-size:12px;margin-bottom:10px}img{max-width:100%;border-radius:10px;border:1px solid #2a3a4d;margin:10px 0}table{width:100%;border-collapse:collapse;font-size:12.5px}td,th{padding:5px 6px;border-bottom:1px solid #ffffff12;text-align:left;vertical-align:top}th{color:#9fb1c5;font-weight:600}.warn{color:#ffb35a}.sub{color:#93a4b8;font-size:11.5px}.foot{margin-top:24px;color:#7f92a6;font-size:11.5px;text-align:center}</style></head><body>';
    h += "<h1>浮光超自然回放 · 复盘报告</h1>";
    h +=
      '<div class="meta">录像 ' + esc(game.id) + " · 地图 " + esc(game.map) + " · 时长 " + fmt(game.duration) + " · 当前时间 " + fmt(time) + " · 导出 " + esc(now) + "</div>";
    if (img) h += '<img src="' + img + '" alt="snapshot">';
    h += "<h2>战报</h2><table><tr><th>玩家</th><th>队</th><th>伤害</th><th>击杀</th><th>死亡</th><th>开火</th><th>命中</th><th>移动(m)</th></tr>";
    for (const r of A.report) {
      h +=
        "<tr><td>" + esc(r.name) + "</td><td>" + esc(teamLabel(r.team)) + "</td><td>" + r.dmg + "</td><td>" + r.kills + "</td><td>" + r.deaths + "</td><td>" + r.shots + "</td><td>" + r.hits + "</td><td>" + r.dist + "</td></tr>";
    }
    h += "</table>";
    h += "<h2>异常提醒（" + A.alerts.length + "）</h2>";
    if (A.alerts.length) {
      h += "<table><tr><th>时间</th><th>玩家</th><th>类型</th><th>详情</th></tr>";
      for (const a of A.alerts) {
        const detail = alertDetail(a);
        h +=
          "<tr><td>" + fmt(a.t) + "</td><td>" + esc(alertTeamText(a)) + esc(a.sname) + '</td><td class="warn">' + esc(alertTitle(a)) + "</td><td>" + esc(detail) + (a.weapon ? " · " + esc(a.weapon) : "") + "</td></tr>";
      }
      h += "</table>";
    } else h += '<p class="sub">没有发现异常。</p>';
    const shotsAll = A.shots.slice().sort((a, b) => a.t - b.t);
    h += "<h2>开火 / 命中明细（" + shotsAll.length + "）</h2><table><tr><th>时间</th><th>攻击者</th><th>目标</th><th>武器</th><th>距离</th><th>伤害</th><th>实扣</th><th>弹丸</th></tr>";
    for (const s of shotsAll) {
      if (!s.hit) continue;
      h +=
        "<tr><td>" + fmt(s.t) + "</td><td>" + esc(s.sname) + "</td><td>" + esc(s.vname || "—") + "</td><td>" + esc(s.weapon || (s.melee ? "近战" : "—")) + "</td><td>" + (s.attackDist != null ? s.attackDist.toFixed(1) + "m" : "—") + "</td><td>" + (s.dmgAfter != null ? s.dmgAfter : s.dmg) + "</td><td>" + (s.hpLoss || s.dmgActual || "") + "</td><td>" + (s.pellets || 1) + "</td></tr>";
    }
    h += "</table>";
    h += "<h2>伤害事件（" + A.damages.length + "）</h2><table><tr><th>时间</th><th>来源</th><th>目标</th><th>扣血</th><th>HP</th></tr>";
    for (const d of A.damages) {
      const tot = d.total != null ? d.total : d.delta;
      h +=
        "<tr><td>" + fmt(d.t) + "</td><td>" + esc(d.an) + "</td><td>" + esc(d.vn) + "</td><td>" + (d.delta < 0 ? "−" + -tot + (d.count > 1 ? "（" + d.count + "×" + Math.abs(d.delta) + "）" : "") : "+" + tot) + "</td><td>" + Math.round(d.hp) + "/" + Math.round(d.max) + "</td></tr>";
    }
    h += "</table>";
    if (game.chat && game.chat.length) {
      h += "<h2>聊天记录</h2>";
      for (const [t, uid, msg] of game.chat) {
        const p = game.players.find((o: any) => o.uid === uid);
        h += '<div><span class="sub">' + fmt(t) + " · " + esc(p ? p.name : uid) + "</span>　" + esc(msg) + "</div>";
      }
    }
    h += '<div class="foot">浮光超自然工具箱 1.1308 ｜ 抖音浮光制作</div></body></html>';
    return h;
  }
  function exportReport(): void {
    const hint = el2("expHint");
    try {
      const html = buildReportHTML();
      const name = "浮光复盘_" + String(game.id || "replay") + ".html";
      // @ts-ignore Android 为 WebView 注入的全局对象
      if (typeof Android !== "undefined" && Android.shareHtml) {
        if (hint) hint.textContent = "正在导出…";
        window.onShareResult = (ok: any, msg: any) => {
          if (hint) hint.textContent = ok ? "已保存到 下载/超自然回放" : "导出失败：" + (msg || "");
        };
        // @ts-ignore Android 为 WebView 注入的全局对象
        Android.shareHtml(name, html);
      } else {
        const blob = new Blob([html], { type: "text/html" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        if (hint) hint.textContent = "已下载";
      }
    } catch (err: any) {
      if (hint) hint.textContent = "导出失败：" + (err && err.message ? err.message : err);
    }
  }

  function setSpeedTo(v: number): void {
    const sel = el2("speed");
    if (sel) { for (const o of sel.options) if (Math.abs(parseFloat(o.value) - v) < 1e-6) sel.value = o.value; }
    try { speed = v; } catch (e) {}
    try { if (window.syncSpeedUI) window.syncSpeedUI(); } catch (e) {}
  }
  function exitBulletTime(): void {
    const bt = el2("bulletTime");
    if (bt) bt.hidden = true;
  }
  function enterBulletTime(s: any): void {
    const p = game.players.find((o: any) => o.e === s.shooter);
    if (p && p !== active) { try { select(p, false); } catch (e) {} }
    try { if (typeof mode !== "undefined" && mode === "map") setMode("third"); } catch (e) {}
    setSpeedTo(0.1);
    const bt = el2("bulletTime");
    if (bt) {
      const total = s.bullets || 0;
      const hitN = s.hitBullets != null ? s.hitBullets : s.pellets || 0;
      const info = el2("btInfo");
      if (info)
        info.textContent =
          "0.1× · " + (s.sname || "") + (s.weapon ? " · " + s.weapon : "") + " → " + (s.vname || "空") +
          (total ? " · 命中 " + hitN + "/" + total : "");
      bt.hidden = false;
    }
    $("panel").close();
    seek(Math.max(0, s.t - 800));
    setPlaying(true);
  }

  function safeRenderPage(): void {
    try {
      renderPage();
      try { renderPageBar(); } catch (e) {}
    } catch (err: any) {
      console.error("分析面板渲染出错", err);
      const el = el2("apage");
      if (el) el.textContent = "分析渲染出错：" + (err && (err.message || err));
    }
  }

  function seekTo(t: number, play: any): void {
    $("panel").close();
    seek(Math.max(0, t - (play ? 1500 : 0)));
    setPlaying(!!play);
  }
  function seekToAs(t: number, play: any, p: any): void {
    if (p && p !== active) {
      try { select(p, false); } catch (e) {}
    }
    if (p) {
      $("panel").close();
      seek(Math.max(0, t - (play ? 1500 : 0)));
      setPlaying(!!play);
    } else seekTo(t, play);
  }

  // ---------------- 开枪视野图 ----------------
  function drawAimView(cv: any, s: any): void {
    if (!cv || !cv.getContext) return;
    const g = cv.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(240, cv.clientWidth || 320);
    const H = 250;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.height = H + "px";
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#0b131d";
    g.fillRect(0, 0, W, H);
    let sh = s.shotPos;
    if (!sh) {
      const p = byE.get(s.shooter), r = p && at(p.pos, s.t);
      sh = r ? [r[1] / 1000, r[2] / 1000, r[3] / 1000] : null;
    }
    if (!sh) {
      g.fillStyle = "#8ea1b6";
      g.font = "12px system-ui,sans-serif";
      g.fillText("缺少位置数据", 12, 26);
      return;
    }
    const aim = s.aimDir || [0, 0, -1];
    let ax = aim[0], az = aim[2];
    const al = Math.hypot(ax, az) || 1;
    ax /= al; az /= al;
    let hitDist = 0;
    for (const hp of s.hitPts || []) hitDist = Math.max(hitDist, Math.hypot(hp.x - sh[0], hp.z - sh[2]));
    const viewR = hitDist > 0 ? Math.min(60, Math.max(hitDist * 1.25, 6)) : 12;
    const spread = (22 * Math.PI) / 180;
    const pts = [[sh[0], sh[2]]];
    for (const b of s.bulletsInfo || []) for (const q of b.pts) pts.push([q[1], q[3]]);
    for (const hp of s.hitPts || []) pts.push([hp.x, hp.z]);
    pts.push([sh[0] + ax * viewR, sh[2] + az * viewR]);
    for (const sg of [-1, 1]) {
      const ex = ax * Math.cos(sg * spread) - az * Math.sin(sg * spread);
      const ez = az * Math.cos(sg * spread) + ax * Math.sin(sg * spread);
      pts.push([sh[0] + ex * viewR, sh[2] + ez * viewR]);
    }
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const [x, z] of pts) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
    const pad = 26;
    const spanX = Math.max(1, maxX - minX), spanZ = Math.max(1, maxZ - minZ);
    const sc = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanZ);
    const ox = (W - spanX * sc) / 2 - minX * sc;
    const oy = (H - spanZ * sc) / 2 - minZ * sc;
    const X = (x: number): number => ox + x * sc;
    const Y = (z: number): number => oy + z * sc;

    // 网格
    g.strokeStyle = "rgba(255,255,255,.05)";
    g.lineWidth = 1;
    const stepW = sc > 8 ? 5 : sc > 3 ? 10 : 20;
    for (let gx = Math.floor(minX / stepW) * stepW; gx <= maxX; gx += stepW) { g.beginPath(); g.moveTo(X(gx), 0); g.lineTo(X(gx), H); g.stroke(); }
    for (let gz = Math.floor(minZ / stepW) * stepW; gz <= maxZ; gz += stepW) { g.beginPath(); g.moveTo(0, Y(gz)); g.lineTo(W, Y(gz)); g.stroke(); }

    // 视野锥
    g.beginPath();
    g.moveTo(X(sh[0]), Y(sh[2]));
    for (let i = 0; i <= 8; i++) {
      const a = (-1 + i * 0.25) * spread;
      const ca = ax * Math.cos(a) - az * Math.sin(a);
      const sa = az * Math.cos(a) + ax * Math.sin(a);
      g.lineTo(X(sh[0] + ca * viewR), Y(sh[2] + sa * viewR));
    }
    g.closePath();
    g.fillStyle = "rgba(240,207,148,.07)";
    g.fill();
    g.strokeStyle = "rgba(240,207,148,.25)";
    g.stroke();

    // 子弹
    const bi = s.bulletsInfo || [];
    for (let i = 0; i < bi.length; i++) {
      const b = bi[i], o = b.pts[0], end = b.pts[b.pts.length - 1];
      const len = Math.max(0.5, Math.hypot(end[1] - o[1], end[3] - o[3]));
      const tx = o[1] + b.dir[0] * len, tz = o[3] + b.dir[2] * len;
      g.strokeStyle = b.hit ? "rgba(124,231,164,.85)" : "rgba(255,123,107,.95)";
      g.lineWidth = b.hit ? 1.2 : 1.8;
      g.beginPath();
      g.moveTo(X(o[1]), Y(o[3]));
      g.lineTo(X(tx), Y(tz));
      g.stroke();
      g.fillStyle = b.hit ? "#7ce7a4" : "#ff7b6b";
      g.beginPath();
      g.arc(X(tx), Y(tz), 2.2, 0, Math.PI * 2);
      g.fill();
      if (bi.length <= 14) {
        g.fillStyle = b.hit ? "rgba(180,255,210,.75)" : "#ffb3a6";
        g.font = "9px system-ui,sans-serif";
        g.fillText(String(i + 1), X(tx) + 4, Y(tz) - 3);
      }
    }

    // 命中点
    for (const hp of s.hitPts || []) {
      g.beginPath();
      g.arc(X(hp.x), Y(hp.z), 3.2, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,.85)";
      g.fill();
    }

    // 预瞄方向 + 预瞄点
    g.save();
    g.setLineDash([5, 4]);
    g.strokeStyle = "#f0cf94";
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(X(sh[0]), Y(sh[2]));
    g.lineTo(X(sh[0] + ax * viewR), Y(sh[2] + az * viewR));
    g.stroke();
    g.restore();
    const aimPt = hitDist > 0 ? Math.min(viewR, hitDist) : viewR * 0.8;
    const cx = X(sh[0] + ax * aimPt), cy = Y(sh[2] + az * aimPt);
    g.strokeStyle = "#ffd98a";
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(cx, cy, 5.5, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(cx - 8, cy); g.lineTo(cx + 8, cy);
    g.moveTo(cx, cy - 8); g.lineTo(cx, cy + 8);
    g.stroke();
    g.fillStyle = "#ffd98a";
    g.font = "10px system-ui,sans-serif";
    g.fillText("预瞄", cx + 8, cy - 6);

    // 受害者位置
    for (const v of s.victims || []) {
      const vp = byE.get(v.e), loc = vp && at(vp.pos, s.t);
      if (!loc) continue;
      const vx = loc[1] / 1000, vz = loc[3] / 1000;
      g.strokeStyle = "rgba(255,160,140,.7)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(X(vx), Y(vz), 7, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "rgba(255,180,160,.85)";
      g.font = "10px system-ui,sans-serif";
      g.fillText(v.name || "", X(vx) + 9, Y(vz) + 3);
    }

    // 开火者
    g.beginPath();
    g.arc(X(sh[0]), Y(sh[2]), 4.5, 0, Math.PI * 2);
    g.fillStyle = "#8fd3ff";
    g.fill();
    g.fillStyle = "#dfe8f5";
    g.font = "10px system-ui,sans-serif";
    g.fillText(s.sname || "", X(sh[0]) + 7, Y(sh[2]) + 3);

    // 比例尺 + 图例
    const bar = 5 * sc;
    g.strokeStyle = "#8ea1b6";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(10, H - 12);
    g.lineTo(10 + bar, H - 12);
    g.stroke();
    g.fillStyle = "#8ea1b6";
    g.font = "10px system-ui,sans-serif";
    g.fillText("5m", 12 + bar, H - 9);
    g.fillStyle = "#7ce7a4"; g.fillRect(W - 74, 10, 10, 3);
    g.fillStyle = "#cfe9d8"; g.font = "9px system-ui,sans-serif"; g.fillText("命中", W - 60, 14);
    g.fillStyle = "#ff7b6b"; g.fillRect(W - 74, 22, 10, 3);
    g.fillStyle = "#ffc9c0"; g.fillText("打歪", W - 60, 26);
  }

  // —— 子分层面板（每页内二级切换，避免单页上下过长）——
  function sheetsHTML(page: any, defs: any[]): string {
    if (!A.sub) A.sub = {};
    let cur = A.sub[page];
    if (!cur || !defs.some((d) => d.id === cur)) cur = A.sub[page] = defs[0].id;
    return (
      '<div class="asub">' +
      defs.map((d) => '<button type="button" data-sh="' + d.id + '" class="' + (d.id === cur ? "on" : "") + '">' + d.label + "</button>").join("") +
      '</div><div class="asheets">' +
      defs.map((d) => '<div class="asheet" data-sh="' + d.id + '"' + (d.id === cur ? "" : " hidden") + ">" + (d.html || "") + "</div>").join("") +
      "</div>"
    );
  }
  function bindSheets(el: any, page: any): void {
    el.querySelectorAll(".asub button[data-sh]").forEach((b: any) => {
      b.onclick = () => {
        const id = b.dataset.sh;
        A.sub[page] = id;
        el.querySelectorAll(".asub button[data-sh]").forEach((x: any) => x.classList.toggle("on", x.dataset.sh === id));
        el.querySelectorAll(".asheet").forEach((s: any) => { s.hidden = s.dataset.sh !== id; });
      };
    });
  }
  function kpiHTML(label: any, value: any, sub: any): string {
    return '<div class="kpi"><b>' + value + "</b><span>" + label + "</span>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>";
  }
  function setPage(id: any): void {
    A.page = id;
    for (const x of document.querySelectorAll("[data-atab]") as any) x.classList.toggle("active", x.dataset.atab === A.page);
    try {
      const cur = document.querySelector('[data-atab="' + id + '"]');
      if (cur) cur.scrollIntoView({ inline: "center", block: "nearest" });
    } catch (e) {}
    safeRenderPage();
    renderPageBar();
  }
  function renderPageBar(): void {
    const bar = el2("apagebar");
    if (!bar || !game) return;
    const gunShots = A.shots.filter((s) => !s.melee);
    const gh = gunShots.filter((s) => s.hit);
    const rate = gunShots.length ? ((gh.length * 100) / gunShots.length).toFixed(0) + "%" : "—";
    const susN = A.shots.filter((s) => s.hit && isSus(s)).length;
    const dmgN = A.damages.filter((d) => d.delta < 0).length;
    const skillN = (A.records || []).filter((r) => r.kind === "e" && r.text.indexOf("技能") >= 0).length;
    const items = [
      ["ov", "总览", fmt(game.duration)],
      ["stat", "命中率", rate],
      ["dmg", "伤害", String(dmgN)],
      ["skill", "技能", String(skillN)],
      ["ana", "可疑", String(susN)],
      ["move", "移动", String(roster ? roster.length : game.count) + " 人"],
    ];
    bar.innerHTML = '<span class="pbt">小面板</span>' + items.map(([id, k, v]) =>
      '<button type="button" data-pg="' + id + '" class="' + (A.page === id ? "on" : "") + '"><i>' + v + "</i>" + k + "</button>").join("");
    bar.querySelectorAll("button[data-pg]").forEach((b: any) => { b.onclick = () => setPage(b.dataset.pg); });
  }
  function renderPage(): void {
    const el = el2("apage");
    if (!el) return;
    const hits = A.shots.filter((s) => s.hit);
    const sus = hits.filter(isSus);
    if (A.page === "ov") {
      const gunShots = A.shots.filter((s) => !s.melee);
      const gunHits = hits.filter((s) => !s.melee);
      const susAll = hits.filter(isSus);
      const dmgRows = A.damages.filter((d) => d.delta < 0);
      const healRows = A.damages.filter((d) => d.delta > 0);
      const totalDmg = dmgRows.reduce((a, d) => a + Math.abs(d.total != null ? d.total : d.delta), 0);
      const totalHeal = healRows.reduce((a, d) => a + Math.abs(d.total != null ? d.total : d.delta), 0);
      const rate = gunShots.length ? (gunHits.length * 100) / gunShots.length : 0;
      let skillN = 0;
      for (const p of game.players) skillN += ((p.extra && p.extra[149]) || []).length;
      const kp =
        '<div class="kpi-row">' +
        kpiHTML("对局时长", fmt(game.duration), game.count + " 人") +
        kpiHTML("开火 / 命中", gunShots.length + " / " + gunHits.length, "命中率 " + rate.toFixed(1) + "%") +
        kpiHTML("总伤害", String(Math.round(totalDmg)), healRows.length ? "回血 " + Math.round(totalHeal) : "") +
        kpiHTML("可疑命中", String(susAll.length), "异常 " + A.alerts.length) +
        kpiHTML("技能施放", String(skillN), "近战 " + A.shots.filter((s) => s.melee).length) +
        "</div>";
      const teams = [...new Set(A.report.map((r) => r.team))].sort((a, b) => a - b);
      const alertsByTeam: Record<number, number> = {};
      for (const a of A.alerts) {
        const t = a.team | 0;
        alertsByTeam[t] = (alertsByTeam[t] || 0) + 1;
      }
      let tm = '<div class="atable-wrap"><table class="atable"><thead><tr><th>队伍</th><th>人数</th><th>伤害</th><th>击杀</th><th>死亡</th><th>开火</th><th>命中</th><th>命中率</th><th>移动</th><th>告警</th></tr></thead><tbody>';
      for (const t of teams) {
        const rs = A.report.filter((r) => r.team === t);
        const d = rs.reduce((a, r) => a + r.dmg, 0), k = rs.reduce((a, r) => a + r.kills, 0), dd = rs.reduce((a, r) => a + r.deaths, 0);
        const sh = rs.reduce((a, r) => a + r.shots, 0), hi = rs.reduce((a, r) => a + r.hits, 0), ds = rs.reduce((a, r) => a + r.dist, 0);
        tm += '<tr><td><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + teamColor(t) + ';margin-right:5px"></i>' + esc(teamLabel(t)) + "</td><td>" + rs.length + "</td><td>" + d + "</td><td>" + k + "</td><td>" + dd + "</td><td>" + sh + "</td><td>" + hi + "</td><td>" + (sh ? ((hi * 100) / sh).toFixed(0) + "%" : "—") + "</td><td>" + ds + " m</td><td>" + (alertsByTeam[t] || 0) + "</td></tr>";
      }
      tm += "</tbody></table></div>";
      const wmap = new Map();
      for (const s of gunShots) {
        const w = s.weapon || "未知";
        const o = wmap.get(w) || { n: 0, h: 0 };
        o.n++;
        if (s.hit) o.h++;
        wmap.set(w, o);
      }
      const wlist = [...wmap.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
      const maxW = Math.max(1, ...wlist.map((o) => o[1].n));
      let wd = '<div class="barrows">';
      for (const [w, o] of wlist) {
        wd += '<div class="barrow"><span class="bl">' + esc(w) + '</span><span class="bb"><i style="width:' + ((o.n / maxW) * 100).toFixed(1) + '%"></i></span><span class="bv">' + o.n + " 枪 · " + (o.n ? ((o.h * 100) / o.n).toFixed(0) : 0) + "%</span></div>";
      }
      if (!wlist.length) wd += '<p class="ahint">本局没有开火记录</p>';
      wd += "</div>";
      let rhythm = '<p class="ahint">本局没有伤害记录</p>';
      if (game.duration > 0 && dmgRows.length) {
        const bins = 16, arr = new Array(bins).fill(0);
        for (const d of dmgRows) {
          const k = Math.min(bins - 1, Math.floor((d.t / game.duration) * bins));
          arr[k] += Math.abs(d.total != null ? d.total : d.delta);
        }
        const mx = Math.max(1, ...arr);
        rhythm = '<div class="rhythm">' + arr.map((v, i) => '<i style="height:' + Math.max(2, (v / mx) * 100).toFixed(0) + '%" title="' + fmt((i * game.duration) / bins) + " · 伤害 " + v + '"></i>').join("") + '</div><div class="rhint"><span>0:00</span><span>伤害节奏 · 每段累计</span><span>' + fmt(game.duration) + "</span></div>";
      }
      el.innerHTML = sheetsHTML("ov", [
        { id: "kpi", label: "核心指标", html: kp + '<div class="ahint">对局 ' + fmt(game.duration) + " · " + game.count + " 人 · 开火 " + gunShots.length + " 次 · 命中 " + gunHits.length + " 次 · 可疑 " + susAll.length + " 次</div>" },
        { id: "team", label: "队伍汇总", html: tm },
        { id: "weapon", label: "武器排行", html: wd },
        { id: "rhythm", label: "对局节奏", html: rhythm },
      ]);
      bindSheets(el, "ov");
      return;
    }
    if (A.page === "stat") {
      const gunShots = A.shots.filter((s) => !s.melee);
      const byP = new Map();
      for (const s of gunShots) {
        const o = byP.get(s.shooter) || { n: 0, h: 0, sus: 0, aimSum: 0, aimN: 0, distSum: 0, distN: 0 };
        o.n++;
        if (s.hit) { o.h++; if (isSus(s)) o.sus++; }
        if (s.aimAt != null) { o.aimSum += s.aimAt; o.aimN++; }
        if (s.attackDist != null) { o.distSum += s.attackDist; o.distN++; }
        byP.set(s.shooter, o);
      }
      const porder = [...byP.entries()].sort((a, b) => b[1].n - a[1].n);
      let ph = '<div class="atable-wrap"><table class="atable"><thead><tr><th>玩家</th><th>开火</th><th>命中</th><th>命中率</th><th>平均瞄准角</th><th>平均距离</th><th>可疑</th></tr></thead><tbody>';
      for (const [e, o] of porder) {
        const p = byE.get(e);
        ph += '<tr data-e="' + e + '" class="clk"><td>' + esc(p ? p.name : "#" + e) + "</td><td>" + o.n + "</td><td>" + o.h + '</td><td><b>' + (o.n ? ((o.h * 100) / o.n).toFixed(1) + "%" : "—") + "</b></td><td>" + (o.aimN ? (o.aimSum / o.aimN).toFixed(2) + "°" : "—") + "</td><td>" + (o.distN ? (o.distSum / o.distN).toFixed(1) + " m" : "—") + "</td><td>" + (o.sus ? '<span style="color:#ffb35a">' + o.sus + "</span>" : "0") + "</td></tr>";
      }
      ph += "</tbody></table></div>";
      if (!porder.length) ph = '<p class="ahint">本局没有开火记录</p>';
      const wmap2 = new Map();
      for (const s of gunShots) {
        const w = s.weapon || "未知";
        const o = wmap2.get(w) || { n: 0, h: 0, aimSum: 0, aimN: 0, distSum: 0, distN: 0 };
        o.n++;
        if (s.hit) o.h++;
        if (s.aimAt != null) { o.aimSum += s.aimAt; o.aimN++; }
        if (s.attackDist != null) { o.distSum += s.attackDist; o.distN++; }
        wmap2.set(w, o);
      }
      const worder = [...wmap2.entries()].sort((a, b) => b[1].n - a[1].n);
      let wh = '<div class="atable-wrap"><table class="atable"><thead><tr><th>武器</th><th>开火</th><th>命中</th><th>命中率</th><th>平均瞄准角</th><th>平均交战距离</th></tr></thead><tbody>';
      for (const [w, o] of worder) {
        wh += "<tr><td>" + esc(w) + "</td><td>" + o.n + "</td><td>" + o.h + "</td><td><b>" + (o.n ? ((o.h * 100) / o.n).toFixed(1) + "%" : "—") + "</b></td><td>" + (o.aimN ? (o.aimSum / o.aimN).toFixed(2) + "°" : "—") + "</td><td>" + (o.distN ? (o.distSum / o.distN).toFixed(1) + " m" : "—") + "</td></tr>";
      }
      wh += "</tbody></table></div>";
      if (!worder.length) wh = '<p class="ahint">本局没有武器开火记录</p>';
      const buckets = [[0, 1], [1, 2], [2, 3], [3, 5], [5, 10], [10, 999]];
      const bcount = new Array(buckets.length).fill(0);
      for (const s of gunShots) {
        if (s.aimAt == null) continue;
        for (let i = 0; i < buckets.length; i++) if (s.aimAt >= buckets[i][0] && s.aimAt < buckets[i][1]) { bcount[i]++; break; }
      }
      const bmax = Math.max(1, ...bcount);
      const totalB = bcount.reduce((a, b) => a + b, 0);
      let ah = '<div class="barrows">';
      for (let i = 0; i < buckets.length; i++) {
        const lab = buckets[i][1] > 100 ? "≥10°" : buckets[i][0] + "–" + buckets[i][1] + "°";
        ah += '<div class="barrow"><span class="bl">' + lab + '</span><span class="bb"><i style="width:' + ((bcount[i] / bmax) * 100).toFixed(1) + '%"></i></span><span class="bv">' + bcount[i] + " 次" + (totalB ? " · " + ((bcount[i] * 100) / totalB).toFixed(0) + "%" : "") + "</span></div>";
      }
      ah += "</div>";
      el.innerHTML = sheetsHTML("stat", [
        { id: "player", label: "按玩家", html: ph },
        { id: "weapon", label: "按武器", html: wh },
        { id: "angle", label: "瞄准角分布", html: ah },
      ]);
      bindSheets(el, "stat");
      el.querySelectorAll("tr.clk[data-e]").forEach((tr: any) => {
        tr.onclick = () => {
          const p = byE.get(+tr.dataset.e);
          if (p) { $("panel").close(); try { select(p); } catch (e) {} }
        };
      });
      return;
    }
    if (A.page === "skill") {
      const rows = [];
      const castsAll = [];
      for (const p of game.players) {
        const ex = (p.extra && p.extra[149]) || [];
        for (const sk of p.skills || []) {
          const def = (window.CZR_SKILLS && window.CZR_SKILLS.skills && window.CZR_SKILLS.skills[sk.skillId]) || {};
          const tg = window.CZR_SKILL_TAG ? window.CZR_SKILL_TAG(def) : { name: "技能", color: "#8bc8ff" };
          const arr = ex.filter((r: any) => r[1] === sk.e);
          if (!arr.length) continue;
          rows.push({ p, name: def.n || "#" + sk.e, tag: tg.name, color: tg.color, n: arr.length, last: arr[arr.length - 1][0], first: arr[0][0] });
          for (const r of arr) castsAll.push({ t: r[0], p, name: def.n || "#" + sk.e, tag: tg.name, color: tg.color });
        }
      }
      rows.sort((a, b) => b.n - a.n);
      castsAll.sort((a, b) => a.t - b.t);
      let sh = '<div class="atable-wrap"><table class="atable"><thead><tr><th>玩家</th><th>技能</th><th>效果</th><th>次数</th><th>首次</th><th>最近</th></tr></thead><tbody>';
      for (const r of rows) {
        sh += "<tr><td>" + esc(r.p.name || "#" + r.p.e) + "</td><td>" + esc(r.name) + '</td><td><span style="color:' + r.color + '">' + esc(r.tag) + "</span></td><td><b>" + r.n + "</b></td><td>" + fmt(r.first) + "</td><td>" + fmt(r.last) + "</td></tr>";
      }
      sh += "</tbody></table></div>";
      if (!rows.length) sh = '<p class="ahint">本局没有技能施放记录</p>';
      let ch = '<div class="ahint">共 ' + castsAll.length + " 次施放 · 点击一行跳到施放时刻</div>";
      for (const c of castsAll) {
        ch += '<div class="ana-row" data-t="' + c.t + '" data-e="' + c.p.e + '"><div class="amain"><time>' + fmt(c.t) + "</time> · " + esc(c.p.name || "#" + c.p.e) + " · " + esc(c.name) + ' <span style="color:' + c.color + '">【' + esc(c.tag) + "】</span></div></div>";
      }
      if (!castsAll.length) ch += '<p class="ahint">没有施放记录</p>';
      el.innerHTML = sheetsHTML("skill", [
        { id: "stat", label: "技能统计 " + rows.length, html: sh },
        { id: "casts", label: "施放记录 " + castsAll.length, html: ch },
      ]);
      bindSheets(el, "skill");
      el.querySelectorAll(".ana-row[data-t]").forEach((d: any) => {
        d.onclick = () => seekToAs(+d.dataset.t, false, byE.get(+d.dataset.e));
      });
      return;
    }
    if (A.page === "move") {
      const ms = [];
      for (const p of game.players) {
        let vmax = 0, vsum = 0, vn = 0;
        for (const v of p.velocity || []) {
          const sp = Math.hypot(v[1], v[2], v[3]) * 0.01;
          if (sp > vmax) vmax = sp;
          vsum += sp; vn++;
        }
        ms.push({ p, dist: p.dist || 0, vmax, vavg: vn ? vsum / vn : 0, samples: (p.pos || []).length, trans: (p.trans || []).length });
      }
      ms.sort((a, b) => b.dist - a.dist);
      let dh = '<div class="atable-wrap"><table class="atable"><thead><tr><th>玩家</th><th>路程</th><th>平均速度</th><th>峰值速度</th><th>位置采样</th><th>进出遗迹</th></tr></thead><tbody>';
      for (const m of ms) {
        dh += '<tr data-e="' + m.p.e + '" class="clk"><td>' + esc(m.p.name || "#" + m.p.e) + "</td><td><b>" + m.dist + " m</b></td><td>" + m.vavg.toFixed(1) + " m/s</td><td>" + m.vmax.toFixed(1) + " m/s</td><td>" + m.samples + "</td><td>" + m.trans + "</td></tr>";
      }
      dh += "</tbody></table></div>";
      let th = "";
      for (const p of game.players) {
        const tr = p.trans || [];
        if (!tr.length) continue;
        th += '<div class="ahint" style="margin-top:8px">' + esc(p.name || "#" + p.e) + " · 进出遗迹 " + tr.length + " 次</div>";
        for (const r of tr) th += '<div class="ana-row" data-t="' + r[0] + '" data-e="' + p.e + '"><div class="amain">' + fmt(r[0]) + " · " + esc(p.name || "#" + p.e) + (r[1] ? " 进入遗迹" : " 返回地表") + "</div></div>";
      }
      if (!th) th = '<p class="ahint">本局没有进出遗迹记录</p>';
      el.innerHTML = sheetsHTML("move", [
        { id: "dist", label: "路程与速度", html: dh },
        { id: "trans", label: "进出遗迹", html: th },
      ]);
      bindSheets(el, "move");
      el.querySelectorAll("tr.clk[data-e]").forEach((tr: any) => {
        tr.onclick = () => { const p = byE.get(+tr.dataset.e); if (p) { $("panel").close(); try { select(p); } catch (e) {} } };
      });
      el.querySelectorAll(".ana-row[data-t]").forEach((d: any) => {
        d.onclick = () => seekToAs(+d.dataset.t, false, byE.get(+d.dataset.e));
      });
      return;
    }
    if (A.page === "ana") {
      const list = hits.slice().sort((a, b) => (isSus(b) ? 1 : 0) - (isSus(a) ? 1 : 0) || (a.aimAt ?? 999) - (b.aimAt ?? 999));
      const susList = list.filter(isSus);
      const rowHtml = (s: any) => {
        const l1 =
          (isSus(s) ? "⚠ " : "") +
          (s.melee ? "近战 " : "") +
          fmt(s.t) +
          " · " +
          s.sname +
          " → " +
          (s.vname || "命中") +
          (s.dmg ? " · 伤害 −" + (s.dmgAfter != null ? s.dmgAfter : s.dmg) : "") +
          (s.attackDist != null ? " · 距离 " + s.attackDist.toFixed(1) + "m" : "") +
          (s.weapon ? " · " + s.weapon : "") +
          (s.bullets ? " ×" + s.bullets : "");
        const l2 =
          "开火瞬间 " +
          (s.aimAt != null ? s.aimAt.toFixed(1) + "°" : "—") +
          " · 窗口最佳 " +
          (s.aimErr != null ? s.aimErr.toFixed(1) + "°" : "—") +
          (s.aimDt != null && s.aimDt !== 0 ? "(" + (s.aimDt > 0 ? "提前" : "滞后") + Math.abs(s.aimDt) + "ms)" : "") +
          " · 枪口移动 " +
          (s.moved != null ? s.moved.toFixed(1) + "°" : "—") +
          " · 转向 " +
          (s.snap != null ? s.snap.toFixed(1) + "°" : "—") +
          (isSus(s) ? " · 可疑" : "") +
          (s.pellets > 1 ? " · 弹丸 " + s.pellets + " 颗" : "") +
          (s.mitigated ? " · 基础 " + s.dmg + " → 30%免伤后 " + s.dmgAfter : "") +
          (s.hpLoss && s.hpLoss !== (s.dmgAfter != null ? s.dmgAfter : s.dmg) ? " · 实扣血 " + s.hpLoss : "") +
          (s.bulletAim != null ? " · ⚠弹道偏离 " + s.bulletAim.toFixed(1) + "°" : "") +
          (s.bulletOrigin ? " · ⚠子弹从" + (({ head: "头顶", foot: "脚底", back: "背后" } as Record<string, string>)[s.bulletOrigin] || s.bulletOrigin) + "射出" : "");
        return '<div class="ana-row' + (isSus(s) ? " sus" : "") + '" data-t="' + s.t + '" data-e="' + s.shooter + '"><div class="amain">' + esc(l1) + '</div><div class="asub">' + esc(l2) + "</div></div>";
      };
      let alertsHtml = '<p class="ahint">本局没有检测到异常</p>';
      if (A.alerts.length) {
        alertsHtml = A.alerts.map((a) => {
          const txt = "⚠ " + fmt(a.t) + " · " + alertTeamText(a) + a.sname + " · " + alertTitle(a) + " · " + alertDetail(a);
          return '<div class="ana-row sus" data-t="' + a.t + '" data-e="' + (a.shooter || "") + '"><div class="amain" style="color:#ffcf9b">' + esc(txt) + (a.weapon ? " · " + esc(a.weapon) : "") + '</div><div class="asub">点击跳到该枪前 1.5 秒回看</div></div>';
        }).join("");
      }
      el.innerHTML =
        '<div class="ahint">开火 ' + A.shots.filter((s) => !s.melee).length + " 次 · 命中 " + hits.filter((s) => !s.melee).length + " 次 · 可疑 " + susList.length + " 次（参考指标：命中时瞄准角≤3° 且开火前 250ms 内转向≥15°）</div>" +
        sheetsHTML("ana", [
          { id: "sus", label: "⚠ 可疑命中 " + susList.length, html: susList.map(rowHtml).join("") || '<p class="ahint">本局没有可疑命中</p>' },
          { id: "hits", label: "全部命中 " + list.length, html: list.map(rowHtml).join("") || '<p class="ahint">本局没有命中记录</p>' },
          { id: "alerts", label: "异常提醒 " + A.alerts.length, html: alertsHtml },
        ]);
      bindSheets(el, "ana");
      el.querySelectorAll(".ana-row[data-t]").forEach((d: any) => {
        d.onclick = () => {
          const p = game.players.find((o: any) => o.e === +d.dataset.e);
          seekToAs(+d.dataset.t, true, p);
        };
      });
      return;
    }
    if (A.page === "aim") {
      const list = A.shots
        .filter((s) => !s.melee)
        .sort((a, b) => a.t - b.t);
      if (A.aimS == null) A.aimS = 0;
      const shooterIds = [...new Set(list.map((s) => s.shooter))];
      let h =
        '<div class="ahint">每一枪的开枪视野图：绿色=命中的子弹，红色=打歪的子弹，金色虚线=开枪瞬间的预瞄方向。点下面任意一枪查看。</div>' +
        '<div class="rpt-teams">' +
        '<button class="rpt-chip' + (!A.aimS ? " on" : "") + '" data-aims="0">全部</button>' +
        shooterIds.map((e) => {
          const p = byE.get(e);
          return '<button class="rpt-chip' + (A.aimS === e ? " on" : "") + '" data-aims="' + e + '">' + esc(p ? p.name : "#" + e) + "</button>";
        }).join("") +
        "</div>";
      const shown = A.aimS ? list.filter((s) => s.shooter === A.aimS) : list;
      if (A.aimShot && shown.indexOf(A.aimShot) < 0) A.aimShot = null;
      if (!A.aimShot) A.aimShot = shown[0] || null;
      if (!shown.length) h += '<p class="ahint">本局没有开枪记录</p>';
      if (A.aimShot) {
        h += '<div class="aimview">' +
          '<canvas id="aimCanvas"></canvas><div id="aimInfo" class="aiminfo"></div>' +
          '<div class="aimbtns"><button id="aimSeek">▶ 回看这一枪</button><button id="aimSlow">⏱ 子弹时间</button><button id="aim3D">🧍 3D 视角</button></div></div>';
      }
      h += '<div class="aimlist">';
      shown.forEach((s, i) => {
        const sel = s === A.aimShot;
        const total = s.bullets || 0;
        const hitN = s.hitBullets != null ? s.hitBullets : s.pellets || 0;
        h += '<button class="ana-row aimrow' + (sel ? " sel" : "") + '" data-aimi="' + i + '">' +
          '<div class="amain">' + fmt(s.t) + " · " + esc(s.sname) + (s.weapon ? " · " + esc(s.weapon) : "") + "</div>" +
          '<div class="asub">' + (total ? "子弹 " + total + " 颗 · 命中 " + hitN + " 颗" + (s.missBullets ? " · 打歪 " + s.missBullets + " 颗" : " · 全部命中") : (s.hit ? "命中" : "未命中")) + "</div></button>";
      });
      h += "</div>";
      el.innerHTML = h;
      for (const b of el.querySelectorAll("[data-aims]")) {
        b.onclick = () => { A.aimS = +b.dataset.aims; safeRenderPage(); };
      }
      for (const b of el.querySelectorAll("[data-aimi]")) {
        b.onclick = () => {
          A.aimShot = shown[+b.dataset.aimi];
          safeRenderPage();
          const pn = el2("panel");
          if (pn) pn.scrollTop = 0;
        };
      }
      if (A.aimShot) {
        const s = A.aimShot;
        drawAimView(el2("aimCanvas"), s);
        const info = el2("aimInfo");
        if (info) {
          const total = s.bullets || (s.bulletsInfo || []).length || 0;
          const hitN = s.hitBullets != null ? s.hitBullets : s.pellets || 0;
          const missRows = (s.bulletsInfo || []).map((b: any, i: number) => ({ n: i + 1, b })).filter((o: any) => !o.b.hit);
          const missTxt = missRows.length
            ? "打歪：" + missRows.map((o: any) => "第" + o.n + "颗" + (o.b.angle != null ? "（偏 " + o.b.angle.toFixed(1) + "°）" : "")).join("、")
            : "全部命中";
          const yaw = s.aimDir ? (Math.atan2(s.aimDir[0], -s.aimDir[2]) * 180) / Math.PI : null;
          const pitch = s.aimDir ? (Math.asin(Math.max(-1, Math.min(1, s.aimDir[1]))) * 180) / Math.PI : null;
          const spdList = (s.bulletsInfo || []).map((b: any) => b.speed).filter((v: any) => v != null && v > 0);
          const spdAvg = spdList.length ? spdList.reduce((a: any, b: any) => a + b, 0) / spdList.length : 0;
          const spdMax = spdList.length ? Math.max.apply(null, spdList) : 0;
          const spdMin = spdList.length ? Math.min.apply(null, spdList) : 0;
          info.innerHTML =
            "<div><b>" + fmt(s.t) + "</b> · " + esc(s.sname) + (s.weapon ? " · " + esc(s.weapon) : "") + "</div>" +
            '<div class="aimline"><i class="dot ok"></i>共 ' + total + " 颗 · 命中 " + hitN + " 颗" +
            (missRows.length ? ' · <i class="dot bad"></i>打歪 ' + missRows.length + " 颗" : "") + "</div>" +
            '<div class="aimline">' + esc(missTxt) + "</div>" +
            '<div class="aimline">预瞄方向：水平 ' + (yaw != null ? yaw.toFixed(1) + "°" : "—") + " · 俯仰 " + (pitch != null ? pitch.toFixed(1) + "°" : "—") +
            (s.aimAt != null ? " · 与命中点夹角 " + s.aimAt.toFixed(1) + "°" : "") + "</div>" +
            (s.victimVy != null
              ? '<div class="aimline">目标 ' + esc(s.victimName || "") + "：" +
                (s.victimVy < -0.8
                  ? "正在下坠（" + s.victimVy.toFixed(1) + " m/s）→ 刚好接到这一枪"
                  : s.victimVy > 0.8
                    ? "正在上跳（+" + s.victimVy.toFixed(1) + " m/s）"
                    : "基本水平（" + s.victimVy.toFixed(1) + " m/s）") + "</div>"
              : "") +
            (spdList.length
              ? '<div class="aimline">子弹速度：平均 ' + Math.round(spdAvg) + " m/s（最快 " + Math.round(spdMax) + " / 最慢 " + Math.round(spdMin) + "）</div>"
              : "");
        }
        const sk = el2("aimSeek");
        if (sk) sk.onclick = () => {
          const p = game.players.find((o: any) => o.e === s.shooter);
          seekToAs(s.t, true, p);
        };
        const s3 = el2("aim3D");
        if (s3) s3.onclick = () => enterBulletTime(s);
        const sl = el2("aimSlow");
        if (sl) sl.onclick = () => enterBulletTime(s);
      }
      return;
    }
    if (A.page === "rpt") {
      const teams = [...new Set(A.report.map((r) => r.team))].sort((a, b) => a - b);
      if (A.rptTeam == null) A.rptTeam = 0;
      let h = '<div class="ahint">按队伍分组 · 点击玩家切换视角 · 死亡=该玩家 HP 归零次数</div>';
      h += '<div class="rpt-teams"><button class="rpt-chip' + (!A.rptTeam ? " on" : "") + '" data-team="0">全部</button>';
      for (const t of teams) {
        h +=
          '<button class="rpt-chip' + (A.rptTeam === t ? " on" : "") + '" data-team="' + t + '">' +
          '<i style="background:' + teamColor(t) + '"></i>' + esc(teamLabel(t)) + "</button>";
      }
      h += "</div>";
      const shown = A.rptTeam ? A.report.filter((r) => r.team === A.rptTeam) : A.report;
      const groups = teams.filter((t) => shown.some((r) => r.team === t));
      for (const t of groups) {
        const list = shown.filter((r) => r.team === t).sort((a, b) => b.dmg - a.dmg);
        const sumD = list.reduce((a, r) => a + r.dmg, 0),
          sumK = list.reduce((a, r) => a + r.kills, 0),
          sumDd = list.reduce((a, r) => a + r.deaths, 0);
        h +=
          '<div class="rpt-team-head" style="--c:' + teamColor(t) + '"><b>' + esc(teamLabel(t)) + '</b><span>' +
          list.length + " 人 · 伤害 " + sumD + " · 击杀 " + sumK + " · 死亡 " + sumDd + "</span></div>";
        for (const r of list) {
          const p = roster.find((q) => q.e === r.e);
          const roleName = p && window.WARDROBE && WARDROBE.roles[p.role] ? WARDROBE.roles[p.role][0] : "";
          const ic = p && window.ICONS && ICONS[p.role] ? ICONS[p.role] : "";
          const isAct = p === active;
          h +=
            '<button class="rpt-row' + (isAct ? " cur" : "") + '" data-e="' + r.e + '">' +
            '<span class="rpt-ava">' + (ic ? '<img src="' + ic + '" alt="">' : '<b>' + esc((r.name || "?").slice(0, 1)) + "</b>") + "</span>" +
            '<span class="rpt-main"><span class="rpt-l1"><b style="color:' + teamColor(r.team) + '">' + esc(r.name) + "</b>" +
            (roleName ? '<em>' + esc(roleName) + "</em>" : "") +
            '<i>' + esc(teamLabel(r.team)) + "</i>" + (isAct ? '<u>当前</u>' : "") + "</span>" +
            '<span class="rpt-stats">' +
            '<span><b>' + r.dmg + "</b><small>伤害</small></span>" +
            '<span><b>' + r.kills + "</b><small>击杀</small></span>" +
            '<span><b>' + r.deaths + "</b><small>死亡</small></span>" +
            '<span><b>' + r.shots + "</b><small>开火</small></span>" +
            '<span><b>' + r.hits + "</b><small>命中</small></span>" +
            '<span><b>' + r.dist + "</b><small>移动 m</small></span>" +
            "</span></span></button>";
        }
      }
      if (!shown.length) h += '<p class="ahint">该队伍没有数据</p>';
      el.innerHTML = h;
      el.querySelectorAll(".rpt-chip").forEach((b: any) => {
        b.onclick = () => {
          A.rptTeam = +b.dataset.team || 0;
          renderPage();
        };
      });
      el.querySelectorAll(".rpt-row").forEach((b: any) => {
        b.onclick = () => {
          $("panel").close();
          const p = roster.find((q) => q.e === +b.dataset.e);
          if (p) select(p);
        };
      });
      return;
    }
    if (A.page === "dmg") {
      const hit = A.damages.filter((d) => d.delta < 0), heal = A.damages.filter((d) => d.delta > 0);
      const rowHtml = (d: any) => {
        const tot = d.total != null ? d.total : d.delta;
        const mult = d.count > 1 ? "（" + d.count + "×" + Math.abs(d.delta) + "）" : "";
        const txt =
          d.delta < 0
            ? fmt(d.t) + " · " + (d.w || "—") + " · " + d.an + " → " + d.vn + "  −" + -tot + mult + "  (HP " + Math.round(d.hp) + "/" + Math.round(d.max) + ")"
            : fmt(d.t) + " · 回血 · " + d.vn + "  +" + (d.count > 1 ? tot + mult : d.delta) + "  (HP " + Math.round(d.hp) + "/" + Math.round(d.max) + ")";
        const col = d.delta < 0 ? "#ffd0d0" : "#bfe8c8";
        return '<div class="ana-row" data-t="' + d.t + '" data-e="' + (d.delta < 0 ? d.a : d.v) + '"><div class="amain" style="color:' + col + '">' + esc(txt) + "</div></div>";
      };
      el.innerHTML =
        '<div class="ahint">伤害 ' + hit.length + " 条 · 回血 " + heal.length + " 条 · 武器=当时手持物品（近似）· 点击一行自动切到造成伤害的玩家视角</div>" +
        sheetsHTML("dmg", [
          { id: "hit", label: "伤害 " + hit.length, html: hit.map(rowHtml).join("") || '<p class="ahint">本局没有伤害记录</p>' },
          { id: "heal", label: "回血 " + heal.length, html: heal.map(rowHtml).join("") || '<p class="ahint">本局没有回血记录</p>' },
        ]);
      bindSheets(el, "dmg");
      el.querySelectorAll(".ana-row[data-t]").forEach((row: any) => {
        row.onclick = () => {
          const p = game.players.find((o: any) => o.e === +row.dataset.e);
          seekToAs(+row.dataset.t, false, p);
        };
      });
      return;
    }
    if (A.page === "inv") {
      const p = active;
      const inv = at(p.inventory, time);
      let h =
        '<div class="ahint">' +
        esc(p.name) +
        " · 时间 " +
        fmt(time) +
        " 的道具栏（道具名称来自装备字典）</div>";
      if (!inv) {
        el.innerHTML = h + '<p class="ahint">当前时间没有背包数据</p>';
        return;
      }
      const sel = inv[1];
      h += '<div class="invlist">';
      const slotCount = inv.length - 2;
      const order = slotCount === 7 ? [6, 0, 1, 2, 3, 4, 5] : Array.from({ length: slotCount }, (_, k) => k);
      for (const i of order) {
        const id = inv[2 + i];
        let nm = "空";
        if (id) {
          const g = getGear(id, time);
          nm = g ? g.name : "#" + id;
        }
        h +=
          '<div class="invrow' +
          (i === sel ? " sel" : "") +
          '"><span class="k">' +
          (i + 1) +
          "</span><span>" +
          esc(nm) +
          "</span></div>";
      }
      h += "</div>";
      const selId = inv[2 + sel];
      if (selId) {
        const g = getGear(selId, time);
        if (g) {
          const parts = [];
          if (g.ammo) parts.push("弹药 " + g.ammo[1] + "/" + g.ammo[2]);
          if (g.reserve) parts.push("备弹 " + g.reserve[1] + "/" + g.reserve[2]);
          if (parts.length) h += '<div class="ahint" style="margin-top:8px">' + parts.join("　") + "</div>";
        }
      }
      el.innerHTML = h;
      return;
    }
    if (A.page === "rec") {
      const chat: any[] = [], voice: any[] = [], evs: any[] = [];
      for (const it of A.records) (it.kind === "v" ? voice : it.kind === "c" ? chat : evs).push(it);
      const recRow = (it: any) =>
        '<div class="ana-row' + (it.kind === "v" ? " sus" : "") + '" data-t="' + it.t + '" data-k="' + it.kind + '"' + (it.link ? ' data-link="' + esc(it.link) + '"' : "") + '><div class="amain">' + esc(fmt(it.t) + " · " + it.text) + "</div></div>";
      el.innerHTML =
        '<div class="ahint">聊天 ' + (game.chat || []).length + " · 语音 " + (game.voices || []).length + " · 事件 " + A.events.length + "</div>" +
        sheetsHTML("rec", [
          { id: "chat", label: "聊天 " + chat.length, html: chat.map(recRow).join("") || '<p class="ahint">没有聊天记录</p>' },
          { id: "voice", label: "语音 " + voice.length, html: voice.map(recRow).join("") || '<p class="ahint">没有语音记录</p>' },
          { id: "ev", label: "事件 " + evs.length, html: evs.map(recRow).join("") || '<p class="ahint">没有事件记录</p>' },
        ]);
      bindSheets(el, "rec");
      el.querySelectorAll(".ana-row[data-t]").forEach((row: any) => {
        row.onclick = () => {
          if (row.dataset.k === "v") {
            try { new Audio(row.dataset.link).play().catch(() => {}); } catch (err) {}
          } else seekTo(+row.dataset.t, false);
        };
      });
      return;
    }
  }
  function el2(id: string): any {
    return document.getElementById(id);
  }

  let toastTimer = 0,
    tickPrevT = -1;
  const firedAlerts = new Set<number>();
  function tick(t: number): void {
    if (!A.alerts || !A.alerts.length) return;
    const el = document.getElementById("guardToast");
    if (!el) return;
    // 跳回去重播（或拖动时间轴）→ 之前的告警重新计为未提醒，保证再看一次也会告
    if (tickPrevT >= 0 && t < tickPrevT - 400) firedAlerts.clear();
    tickPrevT = t;
    // 窗口内所有未提醒过的告警都收进来（同一时刻多条会一起显示，每条只提醒一次）
    const fresh: any[] = [];
    for (let i = 0; i < A.alerts.length; i++) {
      if (firedAlerts.has(i)) continue;
      const a = A.alerts[i];
      if (t >= a.t - 60 && t <= a.t + 650) {
        firedAlerts.add(i);
        fresh.push(a);
      }
    }
    if (!fresh.length) return;
    el.hidden = false;
    el.innerHTML =
      fresh.map((a) => "⚠ " + esc(alertTitle(a)) + "：" + esc(alertDetail(a))).join("<br>") + "　<u>点此回看</u>";
    el.onclick = () => {
      seek(Math.max(0, fresh[0].t - 2500));
      setPlaying(true);
      el.hidden = true;
    };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3600);
  }

  // ---------------- 初始化 / 绑定 ----------------

  function init(): void {
    // 分析面板按钮
    const btn = el("analysis");
    if (btn) btn.onclick = openPanel;
    const bx = el("btExit");
    if (bx) bx.onclick = () => { exitBulletTime(); setSpeedTo(1); };
    const spd = el("speed");
    if (spd) spd.addEventListener("change", () => { if (parseFloat(spd.value) > 0.25) exitBulletTime(); });
    // 叠加开关
    // 手机端默认收起侧栏
    try {
      if (window.innerWidth <= 760 || window.innerHeight <= 520) {
        const a = document.querySelector("aside");
        if (a) {
          a.hidden = true;
          a.style.display = "none";
        }
        const wide = el("wide");
        if (wide) wide.textContent = "列表";
      }
    } catch (err) {}
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  return {
    prepare,
    draw3D,
    drawMap,
    sideHTML,
    bindSide,
    openPanel,
    exportReport,
    tick,
    show: A.show,
    data: A,
  };
})();
