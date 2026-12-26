/* 经典脚本（非模块）：顶层 let/const/function 与其它 assets/3d/*.js 共享全局词法作用域，构建时用 esbuild 非 bundle 转译，勿加 import/export。 */
// First person uses the selected outfit's forearm, cropped by skin weights.
const sleeveCache = new Map<string, any>();
let sleeve: any;
function updateSleeve(held: any): void {
  const spec = profile(active);
  const suit = spec.models.find((k: any) => REPLAY_MODELS[k]?.kind === 7);
  if (!suit) {
    if (sleeve) sleeve.visible = false;
    return;
  }
  if (!sleeveCache.has(suit)) {
    const arm = new T.Group();
    for (const { geo, mats } of shapeParts(suit)) {
      const attr = geo.attributes,
        pos = attr.position,
        indices = geo.index.array,
        allowed = [];
      for (let i = 0; i < pos.count; i++) {
        let weight = 0;
        for (let j = 0; j < 4; j++) {
          const ident = attr.skinIndex.data.array[i * 13 + 5 + j];
          if (ident === 18 || ident === 19) weight += attr.skinWeight.data.array[i * 13 + 9 + j];
        }
        allowed[i] = weight > 0.33 && pos.getX(i) > 0.46;
      }
      const parts = [],
        sub = new T.BufferGeometry();
      for (const k of ["position", "normal", "uv"]) sub.setAttribute(k, attr[k]);
      for (const group of geo.groups) {
        const start = parts.length;
        for (let j = group.start; j < group.start + group.count; j += 3) {
          const a = indices[j],
            b = indices[j + 1],
            c = indices[j + 2];
          if (allowed[a] && allowed[b] && allowed[c]) parts.push(a, b, c);
        }
        sub.addGroup(start, parts.length - start, group.materialIndex);
      }
      if (!parts.length) continue;
      sub.setIndex(parts);
      const piece = new T.Mesh(sub, mats);
      piece.position.set(-0.846, -1.427, 0.025);
      arm.add(piece);
    }
    sleeveCache.set(suit, arm);
  }
  if (sleeve !== sleeveCache.get(suit)) {
    if (sleeve) handScene.remove(sleeve);
    sleeve = sleeveCache.get(suit);
    handScene.add(sleeve);
  }
  sleeve.visible = true;
  sleeve.position.copy(viewItem.position);
  sleeve.scale.setScalar(0.61);
  sleeve.position.y -= 0.016;
  sleeve.quaternion.setFromUnitVectors(
    new T.Vector3(0.86, -0.51, -0.04).normalize(),
    new T.Vector3(-0.56, 0.39, -0.73).normalize(),
  );
}
