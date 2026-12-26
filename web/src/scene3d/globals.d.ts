// 3D 回放页：data/*.js 注入的全局数据 + 浏览器扩展（只做环境声明，不产 JS）
declare const LIBRARY: any;
declare const WORLD: any;
declare const MOTION: any;
declare const UNITY_POSES: any;
declare const AVATAR_POSES: any;
declare const WEAPON_FIRE: any;
declare const CZR_SKILLS: any;
declare const CZR_SOUNDS: any;
declare const ICONS: any;
declare const WARDROBE: any;
declare const ITEM_NAMES: any;
declare const REPLAY_MODELS: any;
declare const REPLAY_CACHE: any;

interface Window {
  THREE: any;
  [key: string]: any;
}
