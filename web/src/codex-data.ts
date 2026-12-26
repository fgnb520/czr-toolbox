/* 资料库纯逻辑（codex-data）：皮肤枚举 roleSkins / 技能卡 / hash 解析，不碰 DOM，方便复用与单测 */
/* 浮光超自然工具箱 · 资料库纯逻辑（codex.html 用，不碰 DOM）
   数据来自 window.WARDROBE / window.CZR_SKILLS / window.ICONS，由 codex.ts 注入。 */

/**
 * 角色条目元组：[角色名, 该角色拥有的服装 id 列表]。
 * 用于描述单个角色的基础资料与默认部件。
 */
export type RoleEntry = [name: string, outfitIds: number[]];

/** 角色表：角色 id（字符串）→ 角色条目。 */
export type RoleMap = Record<string, RoleEntry>;

/**
 * 服装条目元组：[类型, 名称, 模型名]（类型 2 发型 / 3、4 头饰 / 7 套装 等）。
 * 用于按套装名归并同一皮肤的部件。
 */
export type ClothesEntry = [type: number, name: string, model: string];

/** 服装表：服装 id（字符串）→ 服装条目。 */
export type ClothesMap = Record<string, ClothesEntry>;

/** 角色头像表：角色 id → 头像图片地址。 */
export type IconMap = Record<string, string>;

/**
 * 技能数据条目：n=技能名、d=描述、i=图标、cd=冷却毫秒、
 * hint=提示、cls=职业/分类、hc=高亮色，其余字段按数据原样透传。
 */
export interface SkillEntry {
  n?: string;
  d?: string;
  i?: string;
  cd?: number;
  hint?: string;
  cls?: number;
  hc?: string;
  [key: string]: unknown;
}

/** 技能表：技能 id（字符串）→ 技能条目。 */
export type SkillMap = Record<string, SkillEntry>;

/**
 * 资料库技能数据集：skills 为技能表，roles 为角色 id → 技能 id 列表。
 */
export interface SkillsData {
  skills?: SkillMap;
  roles?: Record<string, number[]>;
}

/**
 * 一个可选皮肤：name 为皮肤名（原皮为「原皮」），
 * models 为组成该皮肤的模型名列表，base 标记是否为原皮。
 */
export interface Skin {
  name: string;
  models: string[];
  base?: boolean;
}

/** 角色皮肤枚举结果：skins 为原皮在前的皮肤列表。 */
export interface RoleSkinsResult {
  skins: Skin[];
}

/**
 * HTML 转义函数签名：接收任意值，返回转义后的字符串。
 * 由调用方注入，避免本模块依赖 DOM。
 */
export type EscapeFn = (v: unknown) => string;

/** 资料库顶部切换页签：角色页或技能页。 */
export type TabKey = "roles" | "skills";

/**
 * 取出真正的角色 id 列表（保持原键顺序）。
 * 只列角色（1-19）；≥100 的是怪物（土拨鼠/精绝女皇/狐妖），不算角色。
 * @param roles 角色表
 * @returns 数值小于 100 的角色 id 字符串数组
 */
export function roleIds(roles: RoleMap): string[] {
  return Object.keys(roles || {}).filter((id) => Number(id) < 100);
}

/**
 * 角色皮肤枚举：原皮 + 同前缀 g_character_xxx_ 的套装/发型/头饰组合。
 * 缺少专属头发/头模的皮肤会回退到原皮部件，缺 suit 的同前缀条目直接忽略。
 * @param rid 角色 id
 * @param roles 角色表
 * @param clothes 服装表
 * @returns 原皮在前的皮肤列表；角色不存在时返回空列表
 */
export function roleSkins(rid: string, roles: RoleMap, clothes: ClothesMap): RoleSkinsResult {
  const role: RoleEntry | undefined = roles[rid];
  if (!role) return { skins: [] };
  const baseIds = (role[1] || []).filter((i) => clothes[i] && clothes[i][2]);
  const baseModels = baseIds.map((i) => clothes[i][2]);
  // 原皮的头发(2) / 头(3/4)：没专属部件的皮肤要回退到它们，否则会缺脸/缺头发
  let baseHair = "";
  let baseHead = "";
  for (const i of baseIds) {
    const c: ClothesEntry | undefined = clothes[i];
    if (!c) continue;
    if (c[0] === 2 && !baseHair) baseHair = c[2];
    else if (c[0] === 3 && !baseHead) baseHead = c[2];
  }
  if (!baseHead) {
    for (const i of baseIds) {
      const c: ClothesEntry | undefined = clothes[i];
      if (c && c[0] === 4 && !baseHead) baseHead = c[2];
    }
  }
  let prefix = "";
  for (const m of baseModels) {
    const mm = /^(g_character_[a-z0-9]+)_/.exec(m);
    if (mm) {
      prefix = mm[1];
      break;
    }
  }
  const skins: Skin[] = [{ name: "原皮", models: baseModels, base: true }];
  const seen = new Set<string>();
  if (prefix) {
    const byName: Record<string, { suit?: string; hair?: string; head?: string; headgear?: string }> = {};
    for (const id in clothes) {
      const c: ClothesEntry | undefined = clothes[id];
      if (!c || !c[2] || !c[2].startsWith(prefix + "_")) continue;
      const t = c[0];
      const name = c[1];
      if (!name || /^@/.test(name)) continue;
      if (t === 7) (byName[name] = byName[name] || {}).suit = c[2];
      else if (t === 2) (byName[name] = byName[name] || {}).hair = c[2];
      else if (t === 3) (byName[name] = byName[name] || {}).head = c[2];
      else if (t === 4) (byName[name] = byName[name] || {}).headgear = c[2];
    }
    for (const nm in byName) {
      const g = byName[nm];
      if (!g.suit) continue;
      if (baseModels.includes(g.suit)) continue;
      // 缺头发/缺脸模的用原皮补上；头饰(4)单独作为附加件
      const models = [g.suit, g.hair || baseHair, g.head || baseHead, g.headgear].filter(Boolean) as string[];
      const k = models.join(",");
      if (seen.has(k)) continue;
      seen.add(k);
      skins.push({ name: nm, models });
    }
  }
  return { skins };
}

/**
 * 某角色拥有的技能 id 列表。
 * @param rid 角色 id
 * @param data 技能数据集
 * @returns 技能 id 数组；无数据时返回空数组
 */
export function roleSkillIds(rid: string, data: SkillsData): number[] {
  return (data.roles && data.roles[String(rid)]) || [];
}

/**
 * 全部技能 id，按技能名排序。
 * @param data 技能数据集
 * @returns 按技能名 localeCompare 排好序的技能 id 字符串数组
 */
export function sortedSkillIds(data: SkillsData): string[] {
  const skills: SkillMap = data.skills || {};
  return Object.keys(skills).sort((a, b) => (skills[a].n || "").localeCompare(skills[b].n || ""));
}

/**
 * 冷却文案：cd > 0 → "冷却 Ns"，否则 "被动 / 无冷却"。
 * @param cd 冷却毫秒数（可为数字、字符串或空值）
 * @returns 展示用冷却文案
 */
export function cooldownText(cd?: number | string | null): string {
  const n = Number(cd) || 0;
  return n > 0 ? "冷却 " + n / 1000 + "s" : "被动 / 无冷却";
}

/**
 * 技能卡列表 HTML。
 * @param ids 要渲染的技能 id 列表
 * @param data 技能数据集
 * @param esc HTML 转义函数
 * @param playable 是否渲染为可点击播放动作的卡片，默认 true
 * @returns 拼接好的技能卡 HTML 字符串
 */
export function skillCards(
  ids: Array<string | number> | null | undefined,
  data: SkillsData,
  esc: EscapeFn,
  playable: boolean = true
): string {
  const skills: SkillMap = data.skills || {};
  return (ids || [])
    .map((id) => {
      const sk: SkillEntry | undefined = skills[String(id)];
      if (!sk) return "";
      const cdTxt = cooldownText(sk.cd);
      return (
        '<div class="skill-card' +
        (playable ? " playable" : "") +
        '" data-skill="' +
        esc(String(id)) +
        '"' +
        (playable ? ' title="点击播放动作"' : "") +
        ">" +
        (sk.i ? '<img src="' + sk.i + '" alt="" />' : "") +
        '<div class="s-body"><b>' +
        esc(sk.n || "") +
        '</b><div class="s-meta">' +
        cdTxt +
        "</div>" +
        "<p>" +
        esc(sk.d || "暂无描述") +
        "</p></div></div>"
      );
    })
    .join("");
}

/**
 * 解析角色 hash 路由：#role=12 → "12"。
 * 只认角色（id<100 且在角色表中），否则返回 null。
 * @param hash 当前 location.hash
 * @param roles 角色表
 * @returns 角色 id 字符串或 null
 */
export function parseRoleHash(hash: string | null | undefined, roles: RoleMap): string | null {
  const m = /role=(\d+)/.exec(hash || "");
  return m && roles[m[1]] && Number(m[1]) < 100 ? m[1] : null;
}

/**
 * 顶部「角色 / 技能」切换条 HTML。
 * @param tab 当前选中的页签
 * @returns 切换条 HTML 字符串
 */
export function tabsHtml(tab: TabKey): string {
  return (
    '<div class="tabs"><button data-tab="roles" class="' +
    (tab === "roles" ? "on" : "") +
    '">角色</button>' +
    '<button data-tab="skills" class="' +
    (tab === "skills" ? "on" : "") +
    '">技能</button></div>'
  );
}

/**
 * 角色网格 HTML。
 * @param roles 角色表
 * @param icons 角色头像表
 * @param esc HTML 转义函数
 * @returns 角色选择网格的 HTML 字符串
 */
export function roleListHtml(roles: RoleMap, icons: IconMap, esc: EscapeFn): string {
  const ids = roleIds(roles);
  return (
    '<div class="sec">选择角色（' +
    ids.length +
    '）</div><div class="role-grid">' +
    ids
      .map((rid) => {
        const r = roles[rid];
        return (
          '<button class="role-btn" data-role="' +
          rid +
          '" type="button">' +
          (icons[rid] ? '<img src="' + icons[rid] + '" alt="" />' : "") +
          "<span>" +
          esc(r[0]) +
          "</span></button>"
        );
      })
      .join("") +
    "</div>" +
    '<div class="hint">点角色头像 → 确认查看 → 进入 3D 模型与技能介绍</div>'
  );
}

/**
 * 全部技能列表 HTML。
 * @param data 技能数据集
 * @param esc HTML 转义函数
 * @returns 按技能名排序的全部技能卡 HTML 字符串
 */
export function skillListHtml(data: SkillsData, esc: EscapeFn): string {
  const ids = sortedSkillIds(data);
  return '<div class="sec">全部技能（' + ids.length + '）</div><div class="skill-list">' + skillCards(ids, data, esc, false) + "</div>";
}

/**
 * 角色详情 HTML（皮肤 chips + 3D 查看器容器 + 技能卡）。
 * @param role 角色条目
 * @param selSkin 当前选中的皮肤下标
 * @param skins 该角色的皮肤列表
 * @param skillIds 该角色的技能 id 列表
 * @param data 技能数据集
 * @param esc HTML 转义函数
 * @returns 角色详情页的 HTML 字符串
 */
export function detailHtml(
  role: RoleEntry,
  selSkin: number,
  skins: Skin[],
  skillIds: Array<string | number>,
  data: SkillsData,
  esc: EscapeFn
): string {
  return (
    '<div class="sec">' +
    esc(role[0]) +
    " · 皮肤 / 3D 模型</div>" +
    '<div class="chips">' +
    skins
      .map(
        (s, i) =>
          '<button class="chip ' +
          (i === selSkin ? "on" : "") +
          '" data-skin="' +
          i +
          '" type="button">' +
          esc(s.name) +
          "</button>"
      )
      .join("") +
    "</div>" +
    '<div id="viewerBox"><canvas id="viewerCanvas"></canvas><div id="viewerLoading">加载模型中…</div><div id="viewerHint">拖动 360° 环绕 · 双指缩放 · 双击全屏</div><button id="viewerExit" type="button">✕ 退出全屏</button></div>' +
    '<div class="dl-row"><button class="dl-btn" id="dlModel" type="button">⬇ 下载这个建模（.json）</button></div>' +
    '<div class="sec">技能背景介绍</div>' +
    (skillIds.length ? skillCards(skillIds, data, esc, true) : '<div class="hint">该角色暂无技能数据</div>') +
    '<div class="hint">点击技能卡播放动作 · 模型为游戏内原始资源</div>'
  );
}
