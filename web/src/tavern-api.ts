/* ============================================================================
 * 酒馆 · 免费 API 预设 & 配置规范化（纯逻辑，从 tavern.ts 拆出）
 * 配置存 localStorage czr_tv_api = { url, key, model }（OpenAI 兼容接口）
 * ========================================================================== */

export interface ApiCfg { url: string; key: string; model: string }
export interface ApiPreset { n: string; url: string; model: string; key: string; tip: string }

/** 预设列表（名称 / 接口地址 / 默认模型 / 领 key 地址 / 提示） */
export const API_PRESETS: ApiPreset[] = [
  { n: "智谱 GLM-4-Flash · 免费", url: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", key: "https://open.bigmodel.cn/usercenter/apikeys", tip: "注册 → API Keys 新建；glm-4-flash 长期免费（新一点的 glm-4.7-flash 也能试）" },
  { n: "硅基流动 · 注册送+免费模型", url: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct", key: "https://cloud.siliconflow.cn/account/ak", tip: "注册送额度；模型中心标「免费」的都能用，模型名可自己改" },
  { n: "Google Gemini · 免费额度", url: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.0-flash", key: "https://aistudio.google.com/apikey", tip: "AI Studio 领 Key，每天有免费次数" },
  { n: "讯飞星火 Lite · 免费", url: "https://spark-api-open.xf-yun.com/v1", model: "lite", key: "https://console.xfyun.cn/", tip: "星火 Lite 模型免费" },
  { n: "OpenRouter · :free 模型", url: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-r1:free", key: "https://openrouter.ai/keys", tip: "模型名去 openrouter.ai/models?max_price=0 找带 :free 的填进来" },
  { n: "DeepSeek 官方 · 便宜", url: "https://api.deepseek.com/v1", model: "deepseek-chat", key: "https://platform.deepseek.com/api_keys", tip: "官方 API，几块钱能用很久" },
];

/** 规范化 API 配置（去空格、缺字段 → 空串；非对象 → 全空） */
export function normApiCfg(v: any): ApiCfg {
  const s = v && typeof v === "object" ? v : {};
  return {
    url: String(s.url || "").trim(),
    key: String(s.key || "").trim(),
    model: String(s.model || "").trim(),
  };
}

/** 配置是否可直接请求（url + key + model 都非空） */
export function apiReady(c: ApiCfg): boolean {
  return !!(c && c.url && c.key && c.model);
}

/** 把预设套到现有配置（保留空字段兜底） */
export function applyPresetCfg(cur: ApiCfg, idx: number): ApiCfg {
  const p = API_PRESETS[idx];
  if (!p) return normApiCfg(cur);
  return { url: p.url, model: p.model, key: (cur && cur.key) || "" };
}
