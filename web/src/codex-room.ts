/* ============================================================================
 * 梦居小房间（酒馆背景层用）—— 从 codex.ts 拆出的纯 three 场景搭建模块
 * 入口：buildRoom(T, scene, floorY) → 返回房间 Group（失败返回 null）
 * 依赖：只依赖传入的 THREE（T）和 scene，不碰 DOM / 全局状态，方便单测与换引擎
 * 家具清单：木地板 / 双层地毯 / 后墙+左墙(带墙裙) / 夜景窗+窗框 / 床+枕+被 /
 *           床头柜+台灯 / 书桌+书+盆栽 / 挂画 / 彩灯串 / 圆凳 / 暖色点光源
 * floorY = 模型脚底的世界 Y（由 codex.ts refit() 计算后传入），房间据此对齐地面
 * ========================================================================== */

export function buildRoom(T: any, scene: any, floorY: number): any | null {
  if (!T || !scene) return null;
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
  return g;
}
