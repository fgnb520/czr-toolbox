// 经典脚本（非模块）：由 index.html 直接加载，顶层 let/const/function 与其它 3D 脚本共享全局词法作用域；不要改成模块、IIFE 或 bundle。
"use strict";
window.REPLAY_MODELS = Object.create(null);
const pool: Map<string, any> = new Map(),
  geoBank: Map<string, any> = new Map(),
  looks: WeakMap<object, any> = new WeakMap();
const rigRest: number[][] = [
  [0, 1.19, -0.03],
  [0, 1.23, -0.04],
  [0, 1.48, -0.04],
  [0, 1.69, -0.04],
  [0, 1.91, 0],
  [0, 2.02, 0],
];
const parents: number[] = [-1, 0, 1, 2, 3, 4];
for (const sign of [-1, 1]) {
  const k = rigRest.length;
  rigRest.push(
    [sign * 0.12, 1.19, -0.03],
    [sign * 0.12, 0.69, 0],
    [sign * 0.12, 0.15, 0.05],
    [sign * 0.04, 1.86, 0.01],
    [sign * 0.17, 1.83, 0.01],
    [sign * 0.47, 1.65, 0.01],
    [sign * 0.75, 1.48, -0.02],
  );
  parents.push(0, k, k + 1, 3, k + 3, k + 4, k + 5);
}
function profile(p: any): any {
  if (looks.has(p)) return looks.get(p);
  const role = WARDROBE.roles[p.role] || ["角色 " + (p.role || "—"), []];
  const baseAll = (role[1] || []).filter((i: number) => WARDROBE.clothes[i]?.[2]);
  const wornIds = (p.clothes || []).filter((i: number) => {
    const c = WARDROBE.clothes[i];
    return c && ![19, 20].includes(c[0]);
  });
  // 只要穿了任何模型缺失/未绑定的皮肤部件，整套回退到角色原皮，避免半套皮肤混搭/穿模
  const unresolved = wornIds.some((i: number) => !WARDROBE.clothes[i][2]);
  const worn = wornIds.filter((i: number) => WARDROBE.clothes[i][2]);
  const useOriginal = unresolved || worn.length === 0;
  const chosen = [];
  const extras = [];
  let complete = true;
  if (useOriginal) {
    const cover = baseAll.find((i: number) => WARDROBE.clothes[i][0] === 4);
    for (const t of [2, 3, 7]) {
      if (cover && (t === 2 || t === 3)) continue;
      const i = baseAll.find((x: number) => WARDROBE.clothes[x][0] === t);
      if (i) chosen.push(i);
      else complete = false;
    }
    for (const i of baseAll) {
      const t = WARDROBE.clothes[i][0];
      if ([2, 3, 7].includes(t)) continue;
      if (t === 4 || t === 8) chosen.push(i);
      else if (t === 5 || t === 12) extras.push({ type: t, model: WARDROBE.clothes[i][2] });
    }
  } else {
    const slot: Record<number, any> = {};
    for (const i of worn) slot[WARDROBE.clothes[i][0]] = i;
    const hasCover = !!slot[4];
    for (const t of [2, 3, 7]) {
      if (hasCover && (t === 2 || t === 3)) continue; // 头套已经盖住头和头发，避免穿模
      const i = slot[t] || baseAll.find((x: number) => WARDROBE.clothes[x]?.[0] === t);
      if (i) chosen.push(i);
      else complete = false;
    }
    for (const i of worn) {
      const t = WARDROBE.clothes[i][0];
      if ([2, 3, 7].includes(t)) continue;
      const m = WARDROBE.clothes[i][2];
      if (!m) continue;
      if (t === 4 || t === 8) chosen.push(i);
      else if (t === 5 || t === 12) extras.push({ type: t, model: m });
    }
  }
  const missing = (role[1] || []).filter((i: number) => !WARDROBE.clothes[i]?.[2]);
  let models = [...new Set(chosen.map((i) => WARDROBE.clothes[i][2]).filter(Boolean))];
  // 没有套装模型时（例如小黄默认装部件缺失），用通用身体模型补底，只保留头套避免重叠
  if (!chosen.some((i) => WARDROBE.clothes[i][0] === 7)) {
    const covers = chosen.filter((i) => WARDROBE.clothes[i][0] === 4).map((i) => WARDROBE.clothes[i][2]);
    models = ["baseplayer_program", ...covers];
  }
  const obj = {
    role: role[0],
    name: complete ? (useOriginal ? "角色原皮" : "初始装") : "通用替代",
    models: models.length ? models : ["baseplayer_program"],
    extras,
    label: complete ? "本机匹配" : "初始模型缺失",
    missing,
    complete,
    fallbackOriginal: useOriginal,
  };
  looks.set(p, obj);
  return obj;
}
function requestModel(n: string): Promise<any> {
  if (!n || !/^[a-z0-9_ -]+$/i.test(n)) return Promise.resolve(null);
  if (!pool.has(n)) {
    pool.set(
      n,
      new Promise((resolve: (value: any) => void) => {
        const s = document.createElement("script");
        s.src = "data/models/" + n + ".js";
        s.onload = () => {
          s.remove();
          resolve(REPLAY_MODELS[n]);
          dirty = true;
        };
        s.onerror = () => {
          s.remove();
          resolve(null);
        };
        document.body.append(s);
      }),
    );
  }
  return pool.get(n);
}
// 部分套装的手腕饰品（手环/袖饰）在导出时错误地绑到了躯干骨骼（bone 3），
// 导致移动时手环不跟手。按外形范围识别这类小部件，改绑到对应的手骨骼（19 右手 / 12 左手）。
function fixWristAccessoryWeights(arr: any): void {
  if (!arr || arr.length < 13 * 8) return;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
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
        if (bi === 11 || bi === 12 || bi === 18 || bi === 19) armWeight += w;
      }
    }
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const w = maxX - minX, h = maxY - minY, d = maxZ - minZ;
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
function shapeParts(n: string): any[] {
  if (geoBank.has(n)) return geoBank.get(n);
  const data = REPLAY_MODELS[n];
  if (!data) return [];
  const materials = new Map();
  const shapes = data.parts.map(([encoded, indices, groups]: any[]) => {
    const geo = new T.BufferGeometry();
    const arr = binary(encoded, Float32Array),
      size = data.kind ? 13 : 5;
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
    geo.computeBoundingSphere();
    const mats = groups.map(([start, count, id]: any[], i: number) => {
      geo.addGroup(start, count, i);
      if (!materials.has(id)) {
        let map = null;
        let texId: any = id;
        if (!texId) {
          const ks = Object.keys(data.images || {});
          if (ks.length) texId = ks[0]; // 空材质 id 的部件回退到该模型贴图（原来会变灰）
        }
        if (texId && data.images[texId]) {
          map = new T.TextureLoader().load(data.images[texId], () => (dirty = true));
          map.colorSpace = T.SRGBColorSpace;
          map.wrapS = map.wrapT = T.RepeatWrapping;
          map.anisotropy = 4;
        }
        const m = new T.MeshLambertMaterial({
          map,
          color: map ? 0xffffff : 0x6a6372,
          side: T.DoubleSide,
          emissive: map ? 0x454545 : 0x111111,
          emissiveMap: map,
        });
        lightCharacter(m);
        materials.set(id, m);
      }
      return materials.get(id);
    });
    return { geo, mats };
  });
  geoBank.set(n, shapes);
  return shapes;
}
function buildBody(p: any): any {
  const body = new T.Group(),
    rig = new T.Group(),
    proxy = explorer(colors[p.team]);
  body.add(proxy, rig);
  // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
  body.userData = { proxy, rig, id: game.id };
  const pf = profile(p);
  const extras = pf.extras || [];
  const want = [...pf.models, ...extras.map((e: any) => e.model)];

  window.CZR_CHAR_PENDING = (window.CZR_CHAR_PENDING || 0) + 1;
  Promise.all(want.map(requestModel)).then((loaded) => {
    window.CZR_CHAR_PENDING = Math.max(0, (window.CZR_CHAR_PENDING || 1) - 1);
    if (!body.parent || body.userData.retired) return;
    let okModels = pf.models.filter((n: string, i: number) => loaded[i]);
    if (!okModels.length) {
      // 皮肤模型全部缺失时回退到通用角色模型，避免角色一直不出现
      window.CZR_CHAR_PENDING = (window.CZR_CHAR_PENDING || 0) + 1;
      requestModel("baseplayer_program").then((m: any) => {
        window.CZR_CHAR_PENDING = Math.max(0, (window.CZR_CHAR_PENDING || 1) - 1);
        if (!m || !body.parent || body.userData.retired) return;
        buildRigBody(body, rig, proxy, p, ["baseplayer_program"], extras, loaded);
      });
      return;
    }
    buildRigBody(body, rig, proxy, p, okModels, extras, loaded);
  });
  return body;
}

function buildRigBody(body: any, rig: any, proxy: any, p: any, modelNames: any[], extras: any[], loaded: any[]): void {
  {
    const pf = profile(p);
    const bones = rigRest.map(() => new T.Bone());
    bones.forEach((bone, i) => {
      const parent = parents[i];
      bone.position.fromArray(rigRest[i]);
      if (parent >= 0) {
        bone.position.sub(new T.Vector3(...rigRest[parent]));
        bones[parent].add(bone);
      } else rig.add(bone);
    });
    const skeleton = new T.Skeleton(bones);
    const inverse = rigRest.map(([x, y, z]) => new T.Matrix4().makeTranslation(-x, -y, -z));
    skeleton.boneInverses = inverse;
    rig.scale.setScalar(0.759);
    // 骨骼挂点（socket）：所有摆件都挂到命名挂点，避免直接写死偏移导致位置错误
    // 骨骼索引：0 骨盆 1 脊椎 2 胸 3 上胸 4 颈 5 头（6+ 为四肢）
    const sockets: Record<string, any> = {};
    const socket = (name: string, bone: number, x: number, y: number, z: number, ry?: number) => {
      const s = new T.Group();
      s.name = "socket_" + name;
      s.position.set(x, y, z);
      if (ry) s.rotation.y = ry;
      bones[bone].add(s);
      sockets[name] = s;
    };
    socket("back", 3, 0, -0.08, 0.17); // 背包/背饰
    socket("backLow", 2, 0, -0.02, 0.16);
    socket("waistR", 1, 0.13, -0.03, -0.1); // 右侧腰挂饰
    socket("waistL", 1, -0.13, -0.03, -0.1);
    socket("hipBackL", 1, -0.2, -0.05, 0.08); // 无背包时挂饰挂左后腰（第三人称背面可见）
    socket("chest", 3, 0, -0.1, -0.15); // 胸前挂饰
    socket("headTop", 5, 0, 0.06, 0); // 头顶装饰
    // 背包挂饰点：背包左下角（相对 back 挂点，背包模型原点在 back 中心）
    const bagPendant = new T.Group();
    bagPendant.name = "socket_bagPendant";
    bagPendant.position.set(-0.25, -0.4, 0.04);
    sockets.back.add(bagPendant);
    sockets.bagPendant = bagPendant;
    body.userData.sockets = sockets;
    for (const n of modelNames) {
      for (const { geo, mats } of shapeParts(n)) {
        const m = new T.SkinnedMesh(geo, mats);
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = true;
        m.bind(skeleton, new T.Matrix4());
        rig.add(m);
      }
    }
    // 背饰(5) / 挂饰(12) 统一挂到骨骼 socket 上：背包挂后背，挂饰挂背包左下角（无背包时挂左腰）
    const hasBag = extras.some((e: any) => e.type === 5);
    for (let j = 0; j < extras.length; j++) {
      if (!loaded[pf.models.length + j]) continue;
      const ex = extras[j];
      const g = new T.Group();
      g.name = "extra_" + ex.type + "_" + ex.model;
      g.add(modelWeapon(ex.model));
      let sock;
      if (ex.type === 5) sock = sockets.back;
      else if (ex.type === 12) sock = hasBag ? sockets.bagPendant : sockets.hipBackL;
      else sock = sockets.back;
      sock = sock || sockets.back;
      sock.add(g);
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
      g.scale.setScalar(1);
    }
    Object.assign(body.userData, { bones, skeleton, sockets });
    proxy.visible = false;
    dirty = true;
  }
}
function releaseBody(body: any): void {
  const info = body.userData;
  info.retired = true;
  info.skeleton?.dispose();
  info.proxy?.traverse((o: any) => {
    if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
}
function atTime(ar: any, t: any = time): any {
  return ar?.length ? ar[currentPoint(ar, t)] : null;
}
function getGear(e: any, t: any = time, p: any = null): any {
  if (!e) return null;
  // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
  const [id, , uses, ammo, reserves, fuel] = game.equipment?.[e] || [0];
  const item = WARDROBE.items[id] || ["物品 " + (id || e), ""];
  let model = item[1];
  let skin = 0;
  if (p && p.outfit && WARDROBE.skins) {
    for (const s in WARDROBE.skins) {
      const row = WARDROBE.skins[s];
      if (row && row[0] === id && p.outfit[row[1]] === +s) {
        model = row[2];
        skin = +s;
        break;
      }
    }
  }
  return {
    e,
    id,
    skin,
    name: item[0],
    model,
    uses: atTime(uses, t),
    ammo: atTime(ammo, t),
    reserve: atTime(reserves, t),
    fuel: atTime(fuel, t),
  };
}
function modelWeapon(n: string): any {
  const g = new T.Group();
  for (const { geo, mats } of shapeParts(n)) g.add(new T.Mesh(geo, mats));
  return g;
}
function setWhipState(group: any, swing: number, first: boolean): void {
  const model = group.children[0];
  if (!model) return;
  // The default item contains a coiled mesh and a separate extended mesh.
  const extended = swing > 0.25;
  for (const piece of model.children) {
    const geo = piece.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const isLong = geo.boundingBox.max.z - geo.boundingBox.min.z > 2;
    piece.visible = isLong === extended;
  }
  if (extended) group.scale.z = (first ? 0.64 : 0.85) * swing;
  else {
    group.scale.setScalar(first ? 0.54 : 0.76);
    group.rotation.set(-0.31, first ? 0.26 : -0.22, first ? 0.71 : 1.32, "YXZ");
  }
}
// 10208 腰包 / 10189 夜视仪不在手上显示；10188 喷气背包选中时拿在手上，未选中时才背在背后
const WEARABLE: Record<number, number> = { 10208: 1, 10189: 1 };
const _anchorQ1 = new T.Quaternion(),
  _anchorQ2 = new T.Quaternion();
function wornModel(group: any, gear: any): void {
  const n = gear && gear.model ? gear.model : "";
  if (group.userData.key !== n) {
    group.clear();
    group.userData.key = n;
  }
  if (n && !group.children.length) {
    if (!REPLAY_MODELS[n]) requestModel(n);
    else group.add(modelWeapon(n));
  }
}
function makeFlame(): any {
  const g = new T.Group();
  const outer = new T.Mesh(
    new T.ConeGeometry(0.14, 0.62, 10, 1, true),
    new T.MeshBasicMaterial({ color: 0xff8a2b, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
  );
  const inner = new T.Mesh(
    new T.ConeGeometry(0.07, 0.46, 8, 1, true),
    new T.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
  );
  outer.position.y = -0.28;
  inner.position.y = -0.2;
  g.add(outer, inner);
  g.visible = false;
  return g;
}
function attachWeapon(group: any, held: any, floating: boolean): void {
  const n = held?.model || "";
  if (group.userData.key !== n) {
    group.clear();
    group.userData.key = n;
  }
  if (n && !group.children.length) {
    if (!REPLAY_MODELS[n]) requestModel(n);
    else group.add(modelWeapon(n));
  }
  // 伞：一个模型含展开/收拢两套网格，按 bag.floating 切 visible
  if (n && group.children.length) applyUmbrellaMeshState(group, n, !!floating);
}
function alignInBody(
  weapon: any,
  body: any,
  bone: any,
  ex: number,
  ey: number,
  ez: number,
  px: number,
  py: number,
  pz: number,
): void {
  bone.updateWorldMatrix(true, false);
  const hq = new T.Quaternion(), bq = new T.Quaternion();
  bone.getWorldQuaternion(hq);
  body.getWorldQuaternion(bq);
  const desired = new T.Quaternion().setFromEuler(new T.Euler(ex, ey, ez, "YXZ"));
  weapon.quaternion.copy(hq.invert().multiply(bq).multiply(desired));
  weapon.position.set(px || 0, py || 0, pz || 0);
}
function moveBody(body: any, p: any, q: any): void {
  const { bones: b, proxy } = body.userData,
    bag = bagNow(p);
  const motion = motionDrive(p, q);
  const { values: v, gun, castW } = poseInfo(motion, bag);
  const handItem = bag.held && !WEARABLE[bag.held.id] ? bag.held : null;
  const curve = (j: number) => (castW ? motion.values[j] + (v[j] - motion.values[j]) * castW : motion.values[j]);
  const walk = Math.max(motion.walk, motion.lift, motion.land);
  const stride = clamp((curve(29) - curve(21)) * 0.65, -0.7, 0.7) * walk;
  if (!b) {
    for (const { sign, leg, arm, boot } of proxy.userData.limbs) {
      leg.rotation.x = stride * sign;
      arm.rotation.x = 0.44 - stride * sign * 0.7;
      boot.position.z = -Math.sin(stride * sign) * 0.5;
    }
  } else if (motion.values.rig && v.rig) {
    // 技能施放期间按 castW 让全身（含腿部）一起过渡到技能动作，做到真正接管移动动作
    const lowerRig = castW ? mixRig(motion.values.rig, v.rig, castW) : motion.values.rig;
    applyBaked(b, lowerRig, v.rig, q.tilt);
  } else {
    b[0].position.y = 1.19 - 0.062 * walk * Math.abs(stride) - 0.087 * motion.land + 0.038 * motion.lift;
    b[0].rotation.y = 0.065 * stride;
    b[1].rotation.set(-0.08 * walk + 0.17 * v[0], -0.3 * v[2], 0.14 * v[1]);
    b[3].rotation.set(clamp(q.tilt * 0.36, -0.38, 0.38) + 0.21 * v[3], -0.29 * v[5], 0.16 * v[4]);
    b[5].rotation.set(clamp(q.tilt * 0.48, -0.52, 0.52), 0.15 * v[14], 0);
    for (const s of [-1, 1]) {
      const j = s < 0 ? 6 : 13,
        k = s < 0 ? 37 : 46;
      const leg = s < 0 ? 21 : 29;
      const step = clamp((0.25 - curve(leg)) * 1.2, -0.92, 0.85) * walk,
        knee = clamp((0.76 - curve(leg + 3)) * 1.1, 0, 1.48) * walk;
      b[j].rotation.set(
        step + knee * 0.34,
        -s * curve(leg + 2) * 0.14,
        s * (0.048 + curve(leg + 1) * (0.26 + 0.65 * walk)),
      );
      b[j + 1].rotation.x = -knee;
      b[j + 2].rotation.x = knee * 0.54 - step * 0.56 + curve(leg + 5) * 0.24 * walk;
      const armed = !!handItem;
      const swing = bag.swing;
      let up = armed && s > 0 ? 0.47 : 0.08,
        forward = armed && s > 0 ? 0.53 : 0;
      if (armed && s > 0 && !gun && handItem.id !== 10217 && handItem.id !== 10095 && handItem.id !== 10214 && handItem.id !== 10215) {
        if (handItem.id === 10248 || handItem.id === 10281) {
          up = 0.3;
          forward = 0.62;
        } else {
          up = 0.17;
          forward = 0.4;
        }
      }
      if (gun && armed) {
        up = 0.8;
        forward = 1.13 + 0.21 * bag.recoil - 0.5 * bag.dip;
      }
      if (handItem?.id === 10217 && s > 0) {
        up += swing * 0.23;
        forward += swing * 0.72;
      }
      if (bag.drink && s > 0) {
        up = 0.76;
        forward = 0.86;
      }
      const raise = clamp(up + 0.58 * v[k + 2] + 0.46 * swing, 0.01, 1.55);
      const bend = clamp(forward + 0.66 * v[k + 3] - (armed ? 0.22 : 0.7) * step, -0.72, 1.63);
      b[j + 4].rotation.set(bend, -s * 0.08, s * (-1.0 + raise * 0.35), "XYZ");
      const elbow = clamp(
        0.17 + (armed ? 0.31 : 0) - 0.42 * v[k + 5] + (bag.drink && s > 0 ? 0.95 : 0),
        0.07,
        1.65,
      );
      b[j + 5].rotation.set(elbow, 0, -s * 0.18);
      b[j + 6].rotation.set(0.16 * v[k + 7], 0.1 * v[k + 8], 0);
    }
  }
  // ---- 穿戴类道具（喷气背包 / 腰包）----
  const wear = body.userData.wear || (body.userData.wear = {});
  if (!wear.jet) {
    wear.jet = new T.Group();
    body.add(wear.jet);
  }
  if (!wear.pouch) {
    wear.pouch = new T.Group();
    body.add(wear.pouch);
  }
  if (!wear.flames) {
    wear.flames = [makeFlame(), makeFlame()];
    wear.flames.forEach((f: any) => body.add(f));
  }
  // 喷气背包：选中拿在手上时显示在手里（不在背后），未选中才背在背上；腰包只在当前手持/选中时显示
  const jetHoldE = bag.held && bag.held.id === 10188 ? bag.held.e : null;
  const jet = bag.items.find((it: any) => it && it.id === 10188 && it.e !== jetHoldE) || null;
  const pouch = bag.held && bag.held.id === 10208 ? bag.held : null;
  const anchor = (group: any, bone: number, dx: number, dy: number, dz: number) => {
    if (b) {
      // 同一帧内骨骼已更新过就不再整棵子树重算（喷包 + 腰包常同时挂着）
      if (body.userData._anchorT !== time) {
        body.updateWorldMatrix(true, true);
        body.userData._anchorT = time;
      }
      b[bone].getWorldPosition(group.position);
      b[bone].getWorldQuaternion(_anchorQ1);
      body.getWorldQuaternion(_anchorQ2);
      group.quaternion.copy(_anchorQ2.invert().multiply(_anchorQ1));
      body.worldToLocal(group.position);
    } else group.position.set(0, 1.1, 0);
    group.position.x += dx;
    group.position.y += dy;
    group.position.z += dz;
  };
  if (jet) {
    wornModel(wear.jet, jet);
    wear.jet.visible = true;
    wear.jet.rotation.set(0, 0, 0);
    wear.jet.scale.setScalar(0.72);
    if (jet.model && REPLAY_MODELS[jet.model]) anchor(wear.jet, 3, 0, 0.16, 0.17);
    // 背后的喷包：向上飞升/腾空/高速移动时喷火（向上的力量来自喷包）
    const ascending = (q.vy || 0) > 0.8 || motion.lift > 0.15 || motion.airborne;
    const boosting = !!jet && (ascending || q.vel > 4.2);
    const showFlame = boosting && !!wear.jet.children.length;
    for (let fi = 0; fi < 2; fi++) {
      const fl = wear.flames[fi];
      fl.visible = showFlame;
      fl.position.copy(wear.jet.position);
      fl.position.x += fi === 0 ? -0.17 : 0.17; // 左右两侧喷口，不再从中间喷
      fl.position.y -= 0.2;
      fl.position.z += 0.05;
      if (showFlame) {
        const f = 0.8 + 0.25 * Math.sin(time / 45 + fi * 1.7) + 0.12 * Math.sin(time / 23 + fi);
        fl.scale.set(0.72 + 0.12 * Math.sin(time / 70 + fi), f, 0.72 + 0.12 * Math.sin(time / 70 + fi));
      }
    }
  } else {
    wear.jet.visible = false;
    wear.flames.forEach((f: any) => (f.visible = false));
  }
  if (pouch) {
    wornModel(wear.pouch, pouch);
    wear.pouch.visible = true;
    wear.pouch.rotation.set(0, 0, 0);
    wear.pouch.scale.setScalar(0.62);
    if (pouch.model && REPLAY_MODELS[pouch.model]) anchor(wear.pouch, 1, 0.18, -0.08, 0.06);
  } else wear.pouch.visible = false;

  let weapon = body.userData.weapon;
  if (!weapon) {
    weapon = new T.Group();
    body.userData.weapon = weapon;
  }
  attachWeapon(weapon, handItem, bag.floating);
  if (!weapon.children.length) {
    weapon.visible = false;
    // 武器模型缺失/未加载完时也要清掉枪口记录，避免切到非枪道具后仍残留上一把枪的朝向
    body.userData.gun = null;
    return;
  }
  const id = handItem.id;
  const sweep = bag.swing;
  if (b) {
    // 道具绑定到右手骨骼，随手臂动作一起运动
    if (weapon.parent !== b[19]) b[19].add(weapon);
    weapon.visible = true;
    weapon.position.set(0, 0, 0.02);
    const hold = [10215, 10217, 10214].includes(id);
    const size = gun || hold ? 0.8 : id === 10248 ? 0.61 : id === 10095 ? 1.25 : 0.62;
    weapon.scale.setScalar(size / 0.759);
    if (gun) {
      // 枪械：枪口朝向 = 准星方向（俯仰与视角一致，保证「枪口 ↔ 弹道」判定准确），
      // 后坐时微抬枪、换弹/切枪时压枪
      const gp = q.tilt + 0.16 * bag.recoil - 0.45 * bag.dip;
      alignInBody(weapon, body, b[19], gp, 0, 0, 0.02, 0.02, 0.0);
    } else if (id === 10217) {
      // 长枪/矛：枪尖对齐瞄准方向，突刺时略微前压
      alignInBody(weapon, body, b[19], q.tilt + 0.08 + 0.25 * sweep, 0, 0, 0.02, 0.02, 0.0);
    } else if (id === 10215) {
      // 鞭：跟随手骨，修正基准朝向
      weapon.rotation.set(-0.1, 0, 0.15, "YXZ");
      weapon.position.set(0, 0, 0.02);
    } else if (id === 10214) {
      // 剑：跟随手骨
      weapon.rotation.set(0, 0, 0, "YXZ");
      weapon.position.set(0, 0, 0.02);
    } else if (id === 10248) {
      // 伞：保持竖直略倾，不再跟着手骨乱转
      alignInBody(weapon, body, b[19], -0.12, 0.08, 0.12, 0.02, 0.04, 0.02);
    } else if (id === 10281) {
      // 琵琶：斜抱在胸前
      alignInBody(weapon, body, b[19], 0.22, -0.5, -0.55, 0.02, 0.02, 0.02);
    } else if (id === 10095) {
      // 罐/投掷物：举到嘴边
      alignInBody(weapon, body, b[19], -0.35, 0.2, 0.1, 0.0, 0.03, 0.0);
    } else {
      // 其他手持道具：固定斜握姿态
      alignInBody(weapon, body, b[19], 0.2, -0.25, 0.08, 0.02, 0.02, 0.02);
    }
    // 记录枪口世界位置/朝向（供 3D 开枪角度检查）
    if (gun) {
      body.updateWorldMatrix(true, true);
      const gp = weapon.getWorldPosition(new T.Vector3());
      const gq = weapon.getWorldQuaternion(new T.Quaternion());
      const gd = new T.Vector3(0, 0, -1).applyQuaternion(gq); // 枪管轴向（枪口朝 -z）
      body.userData.gun = { pos: [gp.x, gp.y, gp.z], dir: [gd.x, gd.y, gd.z] };
    } else body.userData.gun = null;
  } else {
    if (weapon.parent !== body) body.add(weapon);
    weapon.visible = true;
    weapon.position.set(0.34, 1.06, -0.25);
    weapon.scale.setScalar(0.7);
    weapon.rotation.set(gun ? 0.2 : 0.25, -0.27, gun ? 1.57 : 0, "YXZ");
  }
}
let viewItem: any, handScene: any, handCamera: any;
function firstItem(s: any): void {
  // 第一人称视图模型（手臂 + 手持物）：只在相机真正进到头部附近（camBlend ≤ 0.5）后显示，过渡中不闪烁
  if (mode !== "first" || camBlend > 0.5) return;
  // @ts-ignore active 声明在 render.ts，未标注前按 any 使用
  const bag = bagNow(active);
  if (!bag.held?.model) return;
  if (!viewItem) {
    handScene = new T.Scene();
    // @ts-ignore w/h 声明在 render.ts，未标注前按 any 使用
    handCamera = new T.PerspectiveCamera(63, w / h, 0.018, 12);
    viewItem = new T.Group();
    handScene.add(viewItem, new T.HemisphereLight(0xfff6e8, 0xa9b4c2, 2.1));
    const key = new T.DirectionalLight(0xfff3dd, 1.7);
    key.position.set(1, 3, 2);
    handScene.add(key);
  }
  const id = bag.held.id;
  attachWeapon(viewItem, bag.held, bag.floating);
  if (!viewItem.children.length) return;
  // @ts-ignore w/h 声明在 render.ts，未标注前按 any 使用
  handCamera.aspect = w / h;
  handCamera.updateProjectionMatrix();
  const { gun, swing, recoil, dip } = bag;
  // @ts-ignore active 声明在 render.ts，未标注前按 any 使用
  const motion = motionDrive(active, s);
  const walk = motion.walk * (1 - motion.lift);
  const thrust = id === 10217 ? swing : 0;
  viewItem.position.set(
    0.22 + 0.014 * walk * Math.sin(time * 0.012) - swing * (id === 10217 ? 0.1 : 0.27),
    -0.235 +
      0.01 * walk * Math.sin(time * 0.024) +
      0.075 * swing +
      0.045 * recoil -
      0.135 * dip -
      0.029 * motion.land +
      0.022 * motion.lift,
    -0.395 + 0.063 * recoil - 0.24 * thrust,
  );
  viewItem.scale.setScalar(gun ? 1.05 : 0.64);
  viewItem.rotation.set(
    gun ? 0.12 + recoil * 0.36 - 0.56 * dip : id === 10095 ? -0.23 : 0.25 - 0.21 * swing,
    0.25 + swing * (id === 10217 ? -0.16 : 0.39),
    gun ? 1.57 : -0.13,
    "YXZ",
  );
  if (id === 10215) setWhipState(viewItem, swing, true);
  if (id === 10248) {
    viewItem.rotation.set(0.09, 0, -0.19);
    viewItem.scale.setScalar(0.76);
  }
  if (id === 10095) {
    viewItem.position.y -= 0.03;
    if (bag.drink) {
      viewItem.position.set(0.09, -0.16, -0.22);
      viewItem.rotation.x = -1.18;
    }
  }
  updateSleeve(bag.held);
  // @ts-ignore gl 声明在 render.ts，未标注前按 any 使用
  gl.autoClear = false;
  // @ts-ignore gl 声明在 render.ts，未标注前按 any 使用
  gl.clearDepth();
  // @ts-ignore gl 声明在 render.ts，未标注前按 any 使用
  gl.render(handScene, handCamera);
  // @ts-ignore gl 声明在 render.ts，未标注前按 any 使用
  gl.autoClear = true;
}
