/* ============================================================================
 * 浮光超自然工具箱 —— 工具箱首页 list.html 的全部逻辑（TypeScript 源，esbuild → js/list.js）
 * ----------------------------------------------------------------------------
 * 模块地图（搜关键字即可定位）：
 *   · 录像列表：scan / render / pumpMeta / 搜索·筛选·排序·收藏
 *   · 3D 回放跳转：openGame / sheet 动作面板 / 下载录像
 *   · 公告 notice：noticeCfg / openNotice / homeNoticeHTML（notice.json 多源拉取）
 *   · 赞赏榜 sponsor：sponsorCfg / renderSponsor / openSponsor / fetchSponsor
 *       - 每天首次强制弹 3 秒；打开/回前台自动刷新线上 sponsors.json（带时间戳防缓存）
 *       - 「💝 赞赏码」海报一键保存；「📝 我要上榜」提交申请（ID+金额+付款截图）
 *       - 「💎 兑换码 / 虚拟充值」：redeemCode（coin / item / pack / combo）
 *   · 云更新 update：checkUpdate / showUpdateDialog / startUpdateDownload
 *       - updater.notesHTML：支持 `# 分组头` / `- 要点` / `! 高亮` 的更新说明排版
 *   · 设置 settings：openSettings / closeSettings / 主题·背景·图标
 *   · 插件 / AI 接口：CZR_AI（state/data/click/...）、CZR_TAVERN 无关
 * localStorage 键（czr_*）：czr_sponsor_day/remote/local/used、czr_notice_cfg/day/id、
 *   czr_upd_ts、czr_skip_version、czr_favs、czr_prefs、czr_theme、czr_ui_theme、czr_tv_coins / czr_tv_inv（与酒馆共用）
 * ========================================================================== */
/* 浮光超自然工具箱 · list.html 主页面逻辑（由内联脚本迁出，原样保留） */
      "use strict";
      declare const Android: any;
      declare const WARDROBE: any;
      declare global {
        interface Window {
          WARDROBE: any;
          ICONS: any;
          onScanRecordings: any;
          onSaveRecording: any;
          onMetaBatch: any;
          onPickFolder: any;
          onFetch: any;
          onUpdateProgress: any;
          onUpdateResult: any;
          onStatus: any;
          onShizukuState: any;
          CZR_NOTICE: any;
          CZR_UTIL: any;
          CZR_UPDATER: any;
          CZR_THEME: any;
          czrBack: any;
        }
      }
      interface Rec {
        path: string;
        name: string;
        size: number;
        mtime: number;
        group: string;
        dur?: number;
        own?: any;
        players?: any[];
        metaDone?: boolean;
      }
      const $ = (id: string): any => document.getElementById(id);
      const hasAndroid = () => typeof Android !== "undefined" && Android !== null;
      const ROLES = (window.WARDROBE && WARDROBE.roles) || {};
      const ICONS = window.ICONS || {};
      let status: any = { storage: false, shizuku: { alive: false, granted: false } };
      let records: Rec[] | null = null;
      let scanning = false;
      let askedShizuku = false;
      let shizukuReady = false;
      const loadJSON = (k: string, d: any): any => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
      const saveJSON = (k: string, v: any) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
      const favs = new Set(loadJSON("czr_favs", []));
      const prefs = loadJSON("czr_prefs", {});
      let filterRole: string = prefs.role || "all";
      let range: string = prefs.range || "all";
      let sort: string = prefs.sort || "new";
      let searchText = "";
      let scope: string = prefs.scope || "owner";
      let cardMap: Map<any, any> = new Map();
      let recordMap: Map<string, Rec> = new Map();
      let metaRunning = false;
      let searchTimer = 0;
      let composing = false;
      let recentCache: any = null;
      const hv0 = String(location.hash || "").replace(/^#/, "");
      let view = hv0 === "home" || hv0 === "replay" || hv0 === "stats" ? hv0 : "init"; // hash 记住当前页面，返回/重载不串页（"init" → "home" → "replay"/"stats"）
      const savePrefs = () => saveJSON("czr_prefs", { role: filterRole, range, sort, scope });

      const roleName = (r: any) => (ROLES[String(r)] ? ROLES[String(r)][0] : r ? "角色" + r : "未知");
      const esc = (window as any).CZR_UTIL.escHtml as (v: any) => string; // 共享 util.ts 的 HTML 转义（单一实现）
      const roleIcon = (r: any) => ICONS[String(r)] || "";
      const ownerOf = (r: any) => {
        const ps = r.players || [];
        return (r.own && ps.find((p: any) => p.uid === r.own)) || null;
      };
      const p2 = (n: any) => String(n).padStart(2, "0");
      const fmtTime = (ms: number) => {
        const d = new Date(ms);
        return p2(d.getHours()) + ":" + p2(d.getMinutes());
      };
      const dateKey = (ms: number) => {
        const d = new Date(ms);
        return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
      };
      const dateLabel = (key: string) => {
        const today = dateKey(Date.now());
        const y = dateKey(Date.now() - 86400000);
        if (key === today) return "今天";
        if (key === y) return "昨天";
        return key;
      };
      const fmtSize = (n: number) => (n / 1048576).toFixed(1) + " MB";
      const fmtDur = (sec: number) => {
        sec = Math.max(0, Math.round(sec || 0));
        const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = sec % 60;
        return (h ? h + ":" + p2(m) : m) + ":" + p2(ss);
      };
      // 录像时长：直接按录像时间轴（秒）显示 → 17:54
      const fmtReal = (sec: number) => fmtDur(sec);

      function ready() {
        return status.shizuku && status.shizuku.alive && status.shizuku.granted;
      }

      function pulseApp() {
        try {
          const a2 = $("app");
          a2.classList.remove("vin");
          void a2.offsetWidth;
          a2.classList.add("vin");
        } catch (e) {}
      }
      function renderShell(html: string) {
        $("app").innerHTML = html;
        pulseApp();
      }

      function renderGates() {
        if (!status.shizuku || !status.shizuku.alive) {
          renderShell(
            '<div class="replay-head"><b>回放复盘</b></div>' +
              '<div class="card step"><h2><span class="num">1</span>启动 Shizuku</h2>' +
              '<p>需要 Shizuku 读取游戏目录里的录像文件。请先启动 Shizuku（无线调试或 USB 调试）。</p>' +
              '<button class="btn" id="goShizuku">打开 Shizuku</button>' +
              '<button class="btn ghost wide" id="dlShizuku" style="margin-top:9px">⬇ 没有 Shizuku？点此直接下载</button>' +
              '<p style="margin-top:8px"><button type="button" class="link" id="dlShizukuRepo">打不开 / 想要仓库页？点这里（备用）</button></p>' +
              '<p style="margin-top:10px">启动后回到本页会自动继续。</p></div>'
          );
          $("goShizuku").onclick = () => { try { Android.openShizuku(); } catch (e) {} };
          $("dlShizuku").onclick = () => downloadShizuku();
          $("dlShizukuRepo").onclick = () => openShizukuRepo();
          return false;
        }
        if (!status.shizuku.granted) {
          if (!askedShizuku) {
            askedShizuku = true;
            try { Android.request(); } catch (e) {}
          }
          renderShell(
            '<div class="replay-head"><b>回放复盘</b></div>' +
              '<div class="card step"><h2><span class="num">1</span>Shizuku 授权</h2>' +
              '<p>Shizuku 已运行，请在弹窗里点「允许」授权本应用。没有弹窗时点下面的按钮再请求一次。</p>' +
              '<button class="btn" id="goGrant">请求授权</button></div>'
          );
          $("goGrant").onclick = () => Android.request();
          return false;
        }
        return true;
      }

      let scanReqId = 0;
      function scan() {
        if (!ready() || scanning) return;
        scanning = true;
        // 新一轮扫描：作废仍在跑的 meta 批处理（旧回调不再改 metaRunning / 不串数据）
        metaGen++;
        metaRunning = false;
        const reqId = String(++scanReqId);
        renderShell('<div class="loading"><div class="spin"></div>正在读取录像信息…<br/><span style="font-size:11px">首次扫描会读取每局角色，稍等几秒</span></div>');
        let finished = false;
        const finish = (list: any) => {
          if (finished) return;
          finished = true;
          records = Array.isArray(list) ? list : [];
          scanning = false;
          cardMap = new Map();
          recordMap = new Map(records.map((r: any): [string, Rec] => [r.path, r]));
          if (view === "replay") renderList();
          else if (view === "stats") renderStats();
          pumpMeta();
        };
        if (Android.scanRecordingsAsync) {
          window.onScanRecordings = (id: any, out: any) => {
            if (id !== reqId) return;
            let list = [];
            try { list = JSON.parse(out || "[]"); } catch (e) { list = []; }
            finish(list);
          };
          try {
            Android.scanRecordingsAsync(reqId);
          } catch (e) {
            finish([]);
            return;
          }
          // 超时兜底：4 秒没回调用同步扫描再试一次（Java 端 sh 已有 4 秒超时）
          setTimeout(() => {
            if (finished || reqId !== String(scanReqId)) return;
            try {
              let list = [];
              try { list = JSON.parse(Android.scanRecordings() || "[]"); } catch (e) { list = []; }
              finish(list);
            } catch (e) {
              finish([]);
            }
          }, 4000);
        } else {
          setTimeout(() => {
            let list = [];
            try { list = JSON.parse(Android.scanRecordings() || "[]"); } catch (e) { list = []; }
            finish(list);
          }, 60);
        }
      }

      const RANGE_L: Record<string, string> = { all: "全部时间", today: "今天", d7: "近 7 天", d30: "近 30 天" };
      const SORT_L: Record<string, string> = { new: "最新优先", old: "最早优先", fav: "收藏优先", recent: "最近打开" };
      const getRecent = (): any => {
        if (recentCache) return recentCache;
        try { return (recentCache = JSON.parse(localStorage.getItem("czr_recent") || "{}")); } catch (e) { return (recentCache = {}); }
      };
      document.addEventListener("click", () => {
        document.querySelectorAll(".dd.open").forEach((x) => x.classList.remove("open"));
      });

      function computeList() {
        const now = Date.now();
        const limits: Record<string, number> = { today: 1, d7: 7, d30: 30 };
        let list = records!.slice();
        if (limits[range]) {
          const cut = now - limits[range] * 86400000;
          list = list.filter((r) => (range === "today" ? dateKey(r.mtime) === dateKey(now) : r.mtime >= cut));
        }
        const q = searchText.trim().toLowerCase();
        if (q) {
          list = list.filter((r) => {
            if (r.name.toLowerCase().includes(q)) return true;
            for (const p of r.players || []) {
              if ((p.name || "").toLowerCase().includes(q)) return true;
              if (Number(p.role) < 100 && roleName(p.role).toLowerCase().includes(q)) return true;
            }
            return false;
          });
        }
        if (filterRole === "fav") {
          list = list.filter((r) => favs.has(r.path));
        } else if (filterRole !== "all") {
          list = list.filter((r) => {
            const ps = r.players || [];
            const o = ownerOf(r);
            if (filterRole === "none") return !o || !o.role;
            if (scope === "owner") return !!o && String(o.role) === filterRole;
            return ps.some((p) => p !== o && String(p.role) === filterRole);
          });
        }
        if (sort === "fav") {
          list.sort((a, b) => ((favs.has(b.path) as any) - (favs.has(a.path) as any)) || (b.mtime - a.mtime));
        } else if (sort === "recent") {
          const rc = getRecent();
          list.sort((a, b) => (rc[b.path] || 0) - (rc[a.path] || 0) || b.mtime - a.mtime);
        } else {
          list.sort((a, b) => (sort === "new" ? b.mtime - a.mtime : a.mtime - b.mtime));
        }
        return list;
      }

      function summaryHTML(list: Rec[]) {
        return "共 " + list.length + " 个录像" +
          (filterRole !== "all" && filterRole !== "fav"
            ? " · 筛选：" + (filterRole === "none" ? "未识别" : roleName(filterRole) + "（" + (scope === "owner" ? "主角" : "他人") + "）")
            : filterRole === "fav"
              ? " · 只看收藏"
              : "") +
          (range !== "all" ? " · " + (({ today: "今天", d7: "近7天", d30: "近30天" } as Record<string, string>)[range] || "") : "") +
          '<span id="metaProg"></span>';
      }

      function renderCards(list: Rec[]) {
        const box = document.createElement("div");
        box.id = "recList";
        if (!list.length) {
          box.innerHTML = '<div class="empty">没有符合条件的录像<br/>可切换筛选或点右上角刷新</div>';
        } else {
          let lastDate = "";
          for (const r of list) {
            const dk = dateKey(r.mtime);
            if (dk !== lastDate) {
              lastDate = dk;
              const h = document.createElement("div");
              h.className = "datehead";
              h.textContent = dateLabel(dk);
              box.appendChild(h);
            }
            const card = document.createElement("button");
            card.className = "rec";
            card.innerHTML = cardInner(r);
            card.onclick = () => openSheet(r);
            cardMap.set(r.path, card);
            box.appendChild(card);
          }
        }
        const old = $("recList");
        if (old) old.replaceWith(box);
        else $("app").appendChild(box);
        updateProgress();
      }

      // 搜索时只重绘列表与统计，不重建输入框（避免中文输入法被打断）
      function refreshCards() {
        if (records === null) return;
        const list = computeList();
        const sm = $("summary");
        if (sm) sm.innerHTML = summaryHTML(list);
        renderCards(list);
      }

      function syncHomeBack() {
        const hb = $("homeBack");
        if (hb) hb.hidden = view !== "replay" && view !== "stats";
      }
      function setView(v: string) {
        if (["home", "replay", "stats", "init"].indexOf(v) < 0) v = "home";
        view = v;
        if (v !== "init") manualInit = false;
        try { history.replaceState(null, "", "#" + v); } catch (e) {}
        try { window.scrollTo(0, 0); } catch (e) {}
        render();
      }
      // ---------------- 第 1 页：权限检查 / 初始化 ----------------
      let initAutoEnter = false;
      let manualInit = hv0 === "init"; // true：从设置「权限检查」进来 → 不自动跳回首页，可看检查结果
      function initSteps() {
        const z = status.shizuku || {};
        return [
          { key: "storage", ok: !!status.storage, t: "存储权限", d: "读取游戏录像、保存导出文件", act: "去授权",
            go: () => { try { Android.requestStorage(); } catch (e) {} } },
          { key: "installed", ok: !!z.installed, t: "Shizuku 应用", d: "没有安装可点右边直接下载（下完自动弹安装；不行再走仓库备用）", act: "下载 Shizuku",
            go: () => { downloadShizuku(); } },
          { key: "alive", ok: !!z.alive, t: "Shizuku 服务", d: "用于读取游戏目录里的录像文件", act: "打开 Shizuku",
            go: () => { try { Android.openShizuku(); } catch (e) {} } },
          { key: "granted", ok: !!z.granted, t: "Shizuku 授权", d: "允许本应用通过 Shizuku 读取录像", act: "请求授权",
            go: () => { try { Android.request(); } catch (e) {} } },
        ];
      }
      function renderInit() {
        syncHomeBack();
        const steps = initSteps();
        const allOk = steps.every((x) => x.ok);
        const rows = steps.map((x) =>
          '<div class="init-step ' + (x.ok ? "done" : "") + '">' +
            '<div class="is-ico">' + (x.ok ? "✓" : "•") + '</div>' +
            '<div class="is-body"><b>' + x.t + '</b><small>' + x.d + '</small></div>' +
            (x.ok ? "" : '<button type="button" data-k="' + x.key + '"' + (x.key === "installed" ? ' id="dlShizuku"' : "") + ">" + x.act + "</button>") +
          '</div>').join("");
        $("app").innerHTML =
          '<div id="initWrap">' +
            '<div class="init-hero">' +
              '<div class="ih-logo"><img src="' + logoSrc() + '" alt="" /></div>' +
              '<h2>浮光超自然工具箱</h2>' +
              '<p>' + (allOk ? "初始化完成" : "正在检查权限 · 初始化") + '</p>' +
            '</div>' +
            '<div class="init-list">' + rows + '</div>' +
            (allOk
              ? (manualInit
                  ? '<div class="init-done">✓ 全部就绪</div><div class="init-foot"><button type="button" class="link" id="initSkip">← 返回工具箱</button></div>'
                  : '<div class="init-done">✓ 全部就绪，正在进入工具箱…</div>')
              : '<div class="init-foot"><button type="button" class="link" id="initSkip">先进入工具箱，稍后再授权 →</button></div>') +
          '</div>';
        $("app").querySelectorAll(".init-step button").forEach((b: any) => {
          const st = steps.find((x) => x.key === b.dataset.k);
          if (st) b.onclick = st.go;
        });
        const sk = $("initSkip");
        if (sk) sk.onclick = () => { manualInit = false; setView("home"); };
        if (allOk && !manualInit) {
          if (!initAutoEnter) {
            initAutoEnter = true;
            setTimeout(() => { if (view === "init" && !manualInit) setView("home"); }, 650);
          }
        } else if (!allOk) initAutoEnter = false;
      }
      function fillHomeVer() {
        try {
          const el = document.getElementById("homeVer");
          if (!el) return;
          let vn = "", vc = "";
          try { const av = JSON.parse((Android.appVersion && Android.appVersion()) || "{}"); vn = String(av.name || "").split("｜")[0]; vc = av.code || ""; } catch (e) {}
          let hid = "";
          try { hid = (Android.hotId && Android.hotId()) || ""; } catch (e) {}
          el.textContent = (vn ? "v" + vn : "") + (vc ? " (" + vc + ")" : "") + (hid ? " · 热更 #" + hid : "");
        } catch (e) {}
      }
      function renderHome() {
        syncHomeBack();
        let vn = "", vc0 = "", hid0 = "";
        try { const av = JSON.parse((Android.appVersion && Android.appVersion()) || "{}"); vn = String(av.name || "").split("｜")[0]; vc0 = av.code || ""; } catch (e) {}
        try { hid0 = (Android.hotId && Android.hotId()) || ""; } catch (e) {}
        $("app").innerHTML =
          '<div class="h3-top">' +
            '<div class="h3-logo"><img id="homeLogo" src="' + logoSrc() + '" alt="" /></div>' +
            '<div class="h3-tt"><h2>超自然工具箱</h2><p>抖音浮光制作 · 录像回放 / 复盘分析</p></div>' +
            '<span class="h3-ver">' + (vn ? "v" + escHtml(vn) : "") + (vc0 ? " · " + escHtml(String(vc0)) : "") + (hid0 ? " · 热更" : "") + '</span>' +
          '</div>' +
          homeNoticeHTML() +
          '<div class="home-sec">功能</div>' +
          '<button class="h3-feature" id="fnReplay" type="button">' +
            '<span class="f-ico">🎬</span>' +
            '<span class="f-body"><b>回放复盘</b><small>超自然对局录像 · 3D 还原回放与分析</small></span>' +
            '<span class="f-go">›</span>' +
          '</button>' +
          '<div class="h3-grid">' +
            '<button class="h3-cell" id="fnStats" type="button"><span class="c-ico">📊</span><b>数据统计</b><small>击杀 / KD / 时长 · 分账号</small></button>' +
            '<button class="h3-cell" id="fnTavern" type="button"><span class="c-ico">💬</span><b>对话💬</b><small>独家酒馆 · 角色 / 皮肤 / 人设 / 3D</small></button>' +
            '<button class="h3-cell" id="fnCodex" type="button"><span class="c-ico">📚</span><b>资料库</b><small>角色 / 皮肤 3D 模型 · 技能介绍</small></button>' +
            '<div class="h3-cell soon"><span class="c-ico">✨</span><b>敬请期待</b><small>持续更新中…</small></div>' +
          '</div>' +
          '<div class="h3-foot">浮光超自然工具箱 · 抖音浮光制作<br><span id="homeStar" style="cursor:pointer;color:var(--gold)">喜欢的话去 GitHub 点个 Star ★</span></div>';
        const rep = $("fnReplay");
        if (rep) rep.onclick = () => setView("replay");
        const tav = $("fnTavern");
        if (tav) tav.onclick = () => { try { history.replaceState(null, "", "#home"); } catch (e) {} location.href = "tavern.html"; };
        const cx = $("fnCodex");
        if (cx) cx.onclick = () => {
          // 把当前这条历史记录标成 #home：从资料库返回时直接是工具箱首页（不重播启动、不进初始化页）
          try { history.replaceState(null, "", "#home"); } catch (e) {}
          location.href = "codex.html";
        };
        const fst = $("fnStats");
        if (fst) fst.onclick = () => setView("stats");
        const fol = $("hnFollow");
        if (fol) fol.onclick = (e: any) => { if (e && e.stopPropagation) e.stopPropagation(); try { if (noticeAction() === "update") checkUpdate(true); else openLink(noticeCfg().link); } catch (err) {} };
        const hn = $("homeNotice");
        if (hn) hn.onclick = () => { try { openNotice(); } catch (e) {} };
        const hs = $("homeStar");
        if (hs) hs.onclick = (e: any) => { if (e && e.stopPropagation) e.stopPropagation(); try { openLink(GITHUB_URL); } catch (err) {} };
      }
      function renderList() {
        syncHomeBack();
        if (!renderGates()) return;
        if (records === null) {
          scan();
          return;
        }
        const list = computeList();

        // 角色筛选 chips：按当前范围收集录像里实际出现的角色（名字/头像来自完整角色表）
        const roleSet = new Set();
        for (const r of records) {
          const o = ownerOf(r);
          if (scope === "owner") {
            if (o && o.role && Number(o.role) < 100) roleSet.add(String(o.role));
          } else {
            for (const p of r.players || [])
              if (p !== o && p.role && Number(p.role) < 100) roleSet.add(String(p.role));
          }
        }
        let chips =
          '<span class="seg"><button data-scope="owner" class="' + (scope === "owner" ? "on" : "") + '">主角玩的</button>' +
          '<button data-scope="others" class="' + (scope === "others" ? "on" : "") + '">别人玩的</button></span>' +
          '<button class="chip' + (filterRole === "fav" ? " active" : "") + '" data-role="fav">★ 收藏 ' +
          favs.size + "</button>";
        chips += '<button class="chip' + (filterRole === "all" ? " active" : "") + '" data-role="all">全部</button>';
        for (const r of [...roleSet].sort((a, b) => Number(a) - Number(b))) {
          const ic = roleIcon(r);
          chips +=
            '<button class="chip' + (filterRole === r ? " active" : "") + '" data-role="' +
            r + '">' + (ic ? '<img src="' + ic + '" alt="" />' : "") + roleName(r) + "</button>";
        }
        if (scope === "owner" && records.some((r) => !ownerOf(r) || !ownerOf(r).role)) {
          chips += '<button class="chip' + (filterRole === "none" ? " active" : "") + '" data-role="none">未识别</button>';
        }

        let html =
          '<div class="replay-head"><b>回放复盘</b><span class="rh-sub">超自然对局录像 · 3D 还原</span></div>' +
          (!status.storage
            ? '<div class="banner">读取下载目录需要「所有文件访问权限」<button class="toolbtn" id="goStorage">开启</button></div>'
            : "") +
          '<div class="toolbar"><input id="searchInput" type="search" placeholder="搜索录像号 / 玩家 / 角色" value="' + esc(searchText) + '"/>' +
          '<div class="dd" id="rangeDD"><button class="dd-btn" id="rangeBtn">' + RANGE_L[range] + '</button><div class="dd-menu" id="rangeMenu">' +
          Object.keys(RANGE_L).map((k) => '<button class="dd-item' + (k === range ? " on" : "") + '" data-v="' + k + '">' + RANGE_L[k] + "</button>").join("") +
          '</div></div>' +
          '<div class="dd" id="sortDD"><button class="dd-btn" id="sortBtn">' + SORT_L[sort] + '</button><div class="dd-menu" id="sortMenu">' +
          Object.keys(SORT_L).map((k) => '<button class="dd-item' + (k === sort ? " on" : "") + '" data-v="' + k + '">' + SORT_L[k] + "</button>").join("") +
          '</div></div>' +
          '</div>' +
          '<div class="chips">' + chips + "</div>" +
          '<div class="summary" id="summary">' + summaryHTML(list) + "</div>";
        $("app").innerHTML = html;
        const si = $("searchInput");
        if (si) {
          const schedule = () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(refreshCards, 90);
          };
          si.oninput = () => {
            searchText = si.value;
            if (!composing) schedule();
          };
          si.addEventListener("compositionstart", () => { composing = true; });
          si.addEventListener("compositionend", () => {
            composing = false;
            searchText = si.value;
            schedule();
          });
        }
        const bindDD = (ddId: string, btnId: string, onPick: (v: any) => void) => {
          const dd = $(ddId);
          if (!dd) return;
          $(btnId).onclick = (e: any) => {
            e.stopPropagation();
            const open = dd.classList.contains("open");
            document.querySelectorAll(".dd.open").forEach((x) => x.classList.remove("open"));
            if (!open) dd.classList.add("open");
          };
          dd.querySelectorAll(".dd-item").forEach((it: any) => {
            it.onclick = (e: any) => {
              e.stopPropagation();
              dd.classList.remove("open");
              onPick(it.dataset.v);
            };
          });
        };
        bindDD("rangeDD", "rangeBtn", (v) => { range = v; savePrefs(); renderList(); });
        bindDD("sortDD", "sortBtn", (v) => { sort = v; savePrefs(); renderList(); });
        for (const c of document.querySelectorAll(".chip") as any) {
          c.onclick = () => { filterRole = c.dataset.role; savePrefs(); renderList(); };
        }
        for (const b of document.querySelectorAll(".seg [data-scope]") as any) {
          b.onclick = () => {
            scope = b.dataset.scope;
            if (filterRole === "none") filterRole = "all";
            savePrefs();
            renderList();
          };
        }
        if ($("goStorage")) $("goStorage").onclick = () => Android.requestStorage();
        renderCards(list);
      }

      function closeSheet() {
        const w = $("sheetWrap");
        document.body.classList.remove("sheet-open");
        if (w) { w.classList.remove("closing"); w.hidden = true; w.innerHTML = ""; }
      }

      // 点空白处关闭：先让面板下滑、遮罩淡出，再收起
      function closeSheetAnimated() {
        const w = $("sheetWrap");
        const sheet = w && w.querySelector(".sheet");
        if (!sheet || w.hidden) return closeSheet();
        if (sheet._closing) return;
        sheet._closing = true;
        w.classList.add("closing");
        sheet.style.transition = "transform .18s ease-out";
        sheet.style.transform = "translateY(105%)";
        setTimeout(() => {
          if (w.querySelector(".sheet") === sheet) closeSheet();
        }, 180);
      }

      // 拖柄下滑关闭：拖动期间跟手位移，松手后回弹或关闭；手势不穿透到后面的列表
      function bindSheetDrag(wrap: any) {
        const sheet = wrap.querySelector(".sheet");
        const handle = wrap.querySelector(".sheet-handle");
        if (!sheet || !handle) return;
        document.body.classList.add("sheet-open");
        wrap.classList.remove("closing");
        handle.setAttribute("role", "button");
        handle.setAttribute("aria-label", "下滑关闭");
        let id: any = null,
          startY = 0,
          dy = 0,
          lastY = 0,
          lastT = 0,
          vel = 0;
        handle.addEventListener("pointerdown", (e: any) => {
          if (e.button > 0) return;
          id = e.pointerId;
          startY = lastY = e.clientY;
          lastT = performance.now();
          dy = vel = 0;
          try { handle.setPointerCapture(id); } catch (err) {}
          sheet.style.transition = "none";
          handle.style.cursor = "grabbing";
        });
        handle.addEventListener("pointermove", (e: any) => {
          if (e.pointerId !== id) return;
          const now = performance.now(),
            dt = now - lastT;
          if (dt > 0) vel = (e.clientY - lastY) / dt;
          lastY = e.clientY;
          lastT = now;
          dy = Math.max(0, e.clientY - startY);
          sheet.style.transform = "translateY(" + dy + "px)";
          if (dy > 0 && e.cancelable) e.preventDefault();
        });
        const end = (e: any) => {
          if (e.pointerId !== id) return;
          id = null;
          try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
          handle.style.cursor = "";
          const h = sheet.offsetHeight || 1;
          if (dy > Math.min(100, h * 0.28) || (dy > 24 && vel > 0.55)) {
            sheet.style.transition = "transform .16s ease-out";
            sheet.style.transform = "translateY(105%)";
            wrap.classList.add("closing");
            setTimeout(() => {
              if (wrap.querySelector(".sheet") === sheet) closeSheet();
            }, 150);
          } else {
            sheet.style.transition = "transform .18s cubic-bezier(.2,.8,.3,1)";
            sheet.style.transform = "";
            setTimeout(() => {
              if (sheet.style.transition) sheet.style.transition = "";
            }, 200);
          }
        };
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      }

      function openSheet(r: Rec) {
        const wrap = $("sheetWrap");
        const ps = (r.players || []).slice().sort((a, b) => ((Number(a.team) || 99) - (Number(b.team) || 99)));
        const own = ownerOf(r);
        const fav = favs.has(r.path);
        if (!wrap) return;
        // 按队伍分组，每个队伍一行并用分隔线隔开
        const tgroups = new Map();
        for (const p of ps) {
          const key = Number(p.team) || 0;
          if (!tgroups.has(key)) tgroups.set(key, []);
          tgroups.get(key).push(p);
        }
        const TEAM_COLORS = ["#93a4b8", "#59cedf", "#ffbd69", "#c999ff", "#75dea0"];
        const plHTML = (p: any) => {
          const ic = roleIcon(p.role);
          const isOwn = p === own;
          return '<span class="pl' + (isOwn ? " owner" : "") + '">' + (ic ? '<img src="' + ic + '" alt="" />' : "") +
            (isOwn ? "★ " : "") + esc(p.name) + " <em>" + roleName(p.role) + "</em></span>";
        };
        const playersHTML = ps.length
          ? [...tgroups].map(([team, list]) => {
              const col = TEAM_COLORS[team] || "#93a4b8";
              return '<div class="team-row"><span class="team-tag" style="color:' + col + '">' + (team ? "队伍 " + team : "未分队") + "</span>" +
                list.map(plHTML).join("") + "</div>";
            }).join("")
          : "未识别玩家信息";
        wrap.hidden = false;
        wrap.innerHTML =
          '<div class="sheet-mask"></div><div class="sheet">' +
          '<div class="sheet-handle"></div>' +
          '<div class="sheet-title">' + esc(r.name.replace(/\.rcd$/i, "")) + "</div>" +
          '<div class="sheet-meta">' + dateKey(r.mtime) + " " + fmtTime(r.mtime) + " · " + fmtSize(r.size) + " · " + esc(r.group) + "</div>" +
          '<div class="sheet-players">' + playersHTML + "</div>" +
          '<button class="btn wide" id="shOpen">▶ 打开回放</button>' +
          '<button class="btn ghost wide" id="shDl">⬇ 下载录像</button>' +
          '<button class="btn ghost wide" id="shFav">' + (fav ? "★ 取消收藏" : "☆ 收藏") + "</button>" +
          '<button class="btn ghost wide" id="shCancel">取消</button>' +
          "</div>";
        wrap.querySelector(".sheet-mask").onclick = closeSheetAnimated;
        bindSheetDrag(wrap);
        $("shCancel").onclick = closeSheetAnimated;
        $("shOpen").onclick = () => {
          const rc = getRecent();
          rc[r.path] = Date.now();
          saveJSON("czr_recent", rc);
          closeSheet();
          location.href = "index.html?path=" + encodeURIComponent(r.path);
        };
        $("shFav").onclick = () => {
          if (favs.has(r.path)) favs.delete(r.path);
          else favs.add(r.path);
          saveJSON("czr_favs", [...favs]);
          closeSheet();
          renderList();
        };
        $("shDl").onclick = () => showDownloadSheet(r);
      }

      let dlReqId = 0;
      let dlPickRecord: any = null;
      window.onPickFolder = (ok: any, path: any) => {
        const msg = $("dlMsg");
        if (!ok || !path) { if (msg) msg.textContent = "没有选择文件夹"; return; }
        if (dlPickRecord) startDownload(dlPickRecord, path);
      };
      function showDownloadSheet(r: Rec) {
        const wrap = $("sheetWrap");
        if (!wrap) return;
        dlPickRecord = r;
        let last = "/sdcard/Download/超自然回放";
        try { last = localStorage.getItem("czr_dl_dir") || last; } catch (e) {}
        const dests = [
          ["/sdcard/Download/超自然回放", "下载 / 超自然回放", "推荐 · 复盘报告同目录"],
          ["/sdcard/Download", "下载根目录", "直接放 Download 根目录"],
        ];
        const custom = last && !dests.some((d) => d[0] === last) ? [[last, "上次选择的文件夹", "自定义位置"]] : [];
        const all = custom.concat(dests);
        wrap.hidden = false;
        wrap.innerHTML =
          '<div class="sheet-mask"></div><div class="sheet">' +
          '<div class="sheet-handle"></div>' +
          '<div class="sheet-title">下载录像</div>' +
          '<div class="sheet-meta">' + esc(r.name) + " · " + fmtSize(r.size) + '</div>' +
          '<div class="dl-list">' +
          all.map(([dir, title, sub]) =>
            '<button class="dl-item' + (dir === last ? " on" : "") + '" data-dir="' + esc(dir) + '">' +
            '<b>' + esc(title) + '</b><em>' + esc(sub) + '　' + esc(dir) + '</em></button>'
          ).join("") +
          "</div>" +
          '<button class="dl-item" id="dlPick"><b>选择其他文件夹…</b><em>打开文件管理器，自己选保存位置</em></button>' +
          '<div id="dlMsg" class="dl-msg"></div>' +
          '<button class="btn ghost wide" id="dlBack">← 返回</button>' +
          "</div>";
        wrap.querySelector(".sheet-mask").onclick = closeSheetAnimated;
        bindSheetDrag(wrap);
        $("dlBack").onclick = () => openSheet(r);
        wrap.querySelectorAll(".dl-item[data-dir]").forEach((b: any) => {
          b.onclick = () => startDownload(r, b.dataset.dir);
        });
        $("dlPick").onclick = () => {
          if (typeof Android === "undefined" || !Android.pickFolder) { $("dlMsg").textContent = "当前环境不支持选择文件夹"; return; }
          $("dlMsg").textContent = "请在文件管理器里选择保存文件夹…";
          try { Android.pickFolder(); } catch (e) { $("dlMsg").textContent = "打开文件管理器失败：" + e; }
        };
      }

      function startDownload(r: Rec, dir: string) {
        const wrap = $("sheetWrap");
        const msg = $("dlMsg");
        if (msg) msg.textContent = "正在保存到 " + dir + " …";
        try { localStorage.setItem("czr_dl_dir", dir); } catch (e) {}
        const showResult = (obj: any) => {
          if (!msg) return;
          if (obj && obj.ok) {
            msg.innerHTML = '<b style="color:#8ef0b0">已保存</b><br/>' + esc(obj.path) + "（" + fmtSize(obj.size || 0) + "）";
          } else {
            msg.innerHTML = '<b style="color:#ffb0a0">保存失败</b><br/>' + esc((obj && obj.error) || "未知错误");
          }
        };
        const reqId = String(++dlReqId);
        if (Android.saveRecordingAsync) {
          window.onSaveRecording = (id: any, out: any) => {
            if (id !== reqId) return;
            let obj = null;
            try { obj = JSON.parse(out || "{}"); } catch (e) {}
            showResult(obj);
          };
          try { Android.saveRecordingAsync(reqId, r.path, dir); } catch (e) { showResult({ ok: false, error: String(e) }); }
        } else {
          let obj = null;
          try { obj = JSON.parse(Android.saveRecording(r.path, dir) || "{}"); } catch (e) { obj = { ok: false, error: String(e) }; }
          showResult(obj);
        }
      }

      function cardInner(r: Rec) {
        const ps = r.players || [];
        const own = ownerOf(r);
        const ownRole = own ? own.role : ps.length ? ps[0].role : 0;
        const ic = ownRole ? roleIcon(ownRole) : "";
        const av =
          '<div class="avs">' +
          (ic
            ? '<img src="' + ic + '" title="' + roleName(ownRole) + '" alt="" />'
            : '<span class="ph">' + (ownRole ? roleName(ownRole).slice(0, 1) : "?") + "</span>") +
          "</div>";
        const others = ps.filter((p) => p !== own).map((p) => esc(p.name));
        let pline;
        if (!r.metaDone) {
          pline = '<span style="color:#6f8196">角色信息读取中…</span>';
        } else if (own) {
          pline = "主角：" + esc(own.name) + " · " + roleName(own.role) + (own.team ? "（队" + own.team + "）" : "") +
            (others.length ? "　其他：" + others.join("、") : "");
        } else if (ps.length) {
          pline = ps.map((p) => esc(p.name) + "·" + roleName(p.role)).join("  ");
        } else {
          pline = "未识别玩家信息";
        }
        if (filterRole !== "all" && filterRole !== "fav" && filterRole !== "none" && r.metaDone) {
          const hits = ps.filter(
            (p) => String(p.role) === filterRole && (scope === "owner" ? p === own : p !== own),
          );
          if (hits.length) {
            pline =
              '<b class="hit">' + (scope === "owner" ? "主角命中：" : "他人命中：") +
              hits.map((p) => esc(p.name) + " · " + roleName(p.role) + (p.team ? "（队" + p.team + "）" : "")).join("、") +
              "</b>　" + pline;
          }
        }
        return (
          av +
          '<div class="body"><div class="name">' + esc(r.name.replace(/\.rcd$/i, "")) +
          (favs.has(r.path) ? ' <span class="star">★</span>' : "") +
          (getRecent()[r.path] ? ' <span style="font-size:10px;color:#8fa2b6">最近</span>' : "") + "</div>" +
          '<div class="meta">' + dateKey(r.mtime) + " " + fmtTime(r.mtime) + " · " +
            (r.dur ? "时长 " + fmtReal(r.dur) + " · " : "") + fmtSize(r.size) + "</div>" +
          '<div class="players">' + pline + "</div></div>" +
          '<div class="right"><span class="group">' + esc(r.group) + '</span><span class="arrow">›</span></div>'
        );
      }

      function updateProgress() {
        const el = $("metaProg");
        if (!el || !records) return;
        const left = records.filter((r) => !r.metaDone).length;
        el.textContent = left ? " · 角色信息读取中 " + (records.length - left) + "/" + records.length : "";
      }

      function applyMetaBatch(res: any[], todo: Rec[]) {
        for (const m of res) {
          const r = recordMap.get(m.path);
          if (!r) continue;
          r.own = m.own;
          r.dur = m.dur || 0;
          r.players = m.players || [];
          r.metaDone = true;
          const c = cardMap.get(r.path);
          if (c) c.innerHTML = cardInner(r);
        }
        if (!res.length) for (const r of todo) r.metaDone = true;
        updateProgress();
      }

      let metaReqId = 0;
      let metaGen = 0;
      function pumpMeta() {
        if (metaRunning || !records) return;
        if (!records.some((r) => !r.metaDone)) return;
        metaRunning = true;
        const gen = ++metaGen;
        const step = () => {
          if (gen !== metaGen) return; // 过期的一轮（已重新扫描）：作废，不动新一轮的 metaRunning
          if (!records) { metaRunning = false; return; }
          const todo = records.filter((r) => !r.metaDone).slice(0, 16);
          if (!todo.length) {
            metaRunning = false;
            updateProgress();
            const si = $("searchInput");
            if (document.activeElement !== si) {
              if (view === "replay") renderList();
              else if (view === "stats") renderStats();
            }
            return;
          }
          const items = JSON.stringify(todo.map((r) => ({ path: r.path, size: r.size, mtime: r.mtime })));
          const finish = (res: any[]) => {
            if (gen !== metaGen) return; // 过期的一轮：丢弃结果
            if (!records) { metaRunning = false; return; }
            applyMetaBatch(res, todo);
            setTimeout(step, 0);
          };
          if (Android.parseMetaBatchAsync) {
            const reqId = String(++metaReqId);
            let done = false;
            const safeFinish = (res: any[]) => {
              if (done) return;
              done = true;
              finish(res);
            };
            window.onMetaBatch = (id: any, out: any) => {
              if (id !== reqId) return;
              let res = [];
              try { res = JSON.parse(out || "[]"); } catch (e) { res = []; }
              safeFinish(res);
            };
            try {
              Android.parseMetaBatchAsync(reqId, items);
            } catch (e) {
              safeFinish([]);
              return;
            }
            // 6 秒回调超时：退回同步解析这一小批（Java 端有超时保护）
            setTimeout(() => {
              if (done || gen !== metaGen) return;
              let res = [];
              try { res = JSON.parse(Android.parseMetaBatch(items) || "[]"); } catch (e) { res = []; }
              safeFinish(res);
            }, 6000);
          } else {
            let res = [];
            try { res = JSON.parse(Android.parseMetaBatch(items) || "[]"); } catch (e) { res = []; }
            finish(res);
          }
        };
        setTimeout(step, 0);
      }

      const gateOf = (st: any) =>
        (st.storage ? 1 : 0) + "|" + (st.shizuku && st.shizuku.alive ? 1 : 0) + "|" + (st.shizuku && st.shizuku.granted ? 1 : 0);
      let lastGate = "";
      function render() {
        syncHomeBack();
        try { document.body.dataset.view = view; } catch (e) {}
        if (!hasAndroid()) {
          renderShell('<div class="card"><h2>请在 App 内打开</h2></div>');
          return;
        }
        try {
          status = JSON.parse(Android.status());
        } catch (e) {
          status = { storage: false, shizuku: { alive: false, granted: false } };
        }
        lastGate = gateOf(status);
        if (view === "init") {
          renderInit();
          return;
        }
        if (view === "home") {
          renderHome();
          return;
        }
        if (view === "stats") {
          if (!ready()) { records = null; scanning = false; renderGates(); return; }
          if (records === null) { if (!scanning) scan(); else showScanLoading(); return; }
          if (!scanning) renderStats();
          return;
        }
        const ok = ready();
        if (!ok) {
          records = null;
          scanning = false;
        }
        if (ok && records === null && !scanning) scan();
        else if (ok && records === null && scanning) showScanLoading();
        else if (ok && !scanning) renderList();
        else renderGates();
      }

      function showScanLoading() {
        renderShell('<div class="loading"><div class="spin"></div>正在读取录像信息…<br/><span style="font-size:11px">首次扫描会读取每局角色，稍等几秒</span></div>');
      }
      window.onStatus = render;
      window.onShizukuState = render;
      // 兜底轮询：Shizuku 授权/启动回调偶发丢失时也能自动读取录像
      setInterval(() => {
        if (!hasAndroid() || scanning || (view !== "replay" && view !== "init" && view !== "stats")) return;
        try {
          const st = JSON.parse(Android.status());
          const gate = gateOf(st);
          if (view === "init") {
            if (gate !== lastGate) { lastGate = gate; status = st; renderInit(); }
            return;
          }
          if (view === "stats") {
            if (gate !== lastGate) { lastGate = gate; status = st; render(); }
            return;
          }
          const okNow = st.shizuku && st.shizuku.alive && st.shizuku.granted;
          if (gate !== lastGate) {
            lastGate = gate;
            status = st;
            if (okNow && records === null) scan();
            else if (okNow) {
              if (document.activeElement && document.activeElement.id === "searchInput") {
                status = st;
              } else renderList();
            }
            else renderGates();
          }
        } catch (e) {}
      }, 1500);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (view === "init" || view === "stats") { render(); return; }
        if (ready() && view === "replay") {
          try {
            status = JSON.parse(Android.status());
          } catch (e) {}
          if (records === null && !scanning) scan();
        }
      });
      $("refresh").onclick = () => {
        if (view !== "replay") {
          render();
        } else if (ready()) {
          records = null;
          scan();
        } else render();
      };
      if ($("homeBack")) $("homeBack").onclick = () => setView("home");
      // 工具箱/主页固定竖屏（纯触屏）；横竖屏只在看录像（3D 回放页）里切换
      try {
        if (typeof Android !== "undefined" && Android.setOrientation) Android.setOrientation("portrait");
      } catch (e) {}
      // 启动动画：本次会话只播一次；从资料库等子页面返回（页面重载）时直接跳过，不再重播
      try {
        const spv = document.getElementById("spVer");
        if (spv) {
          let vn = "", vc = "";
          try { const av = JSON.parse((Android.appVersion && Android.appVersion()) || "{}"); vn = String(av.name || "").split("｜")[0]; vc = av.code || ""; } catch (e) {}
          let hid = "";
          try { hid = (Android.hotId && Android.hotId()) || ""; } catch (e) {}
          spv.textContent = (vn ? "v" + vn : "") + (vc ? " · " + vc : "") + (hid ? " · 热更 " + hid : "");
        }
      } catch (e) {}
      try {
        if (sessionStorage.getItem("czr_splash_shown")) {
          const sp0 = $("splash");
          if (sp0) sp0.remove();
        } else {
          sessionStorage.setItem("czr_splash_shown", "1");
          setTimeout(() => {
            const sp = $("splash");
            if (!sp) return;
            sp.classList.add("out");
            setTimeout(() => sp.remove(), 600);
          }, 2300);
        }
      } catch (e) {
        setTimeout(() => {
          const sp = $("splash");
          if (!sp) return;
          sp.classList.add("out");
          setTimeout(() => sp.remove(), 600);
        }, 1900);
      }
      // ---------------- 公告（云公告 notice.json → 失败回退 localStorage 缓存 / 默认文案） ----------------
      const DOUYIN_URL = "https://v.douyin.com/gJhQjyCobws/";
      const NOTICE_URLS = [
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/notice.json",
        "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/notice.json",
        "https://gcore.jsdelivr.net/gh/fgnb520/czr-toolbox@main/notice.json"
      ];
      const NOTICE_DEFAULT = {
        show: true, id: "default", badge: "公告", title: "抖音超自然浮光",
        text: "本应用由 抖音超自然浮光 加工制造 · 推荐关注抖音获取最新版本",
        link: DOUYIN_URL, linkText: "去抖音关注", popup: true, home: true,
      };
      let noticeRemote: any = null;
      function noticeCfg() {
        let cached = null;
        try { cached = JSON.parse(localStorage.getItem("czr_notice_cfg") || "null"); } catch (e) {}
        return window.CZR_NOTICE.merge(NOTICE_DEFAULT, cached, noticeRemote);
      }
      function openLink(url?: string) {
        const u = url || DOUYIN_URL;
        try {
          if (typeof Android !== "undefined") {
            if (/douyin\.com/i.test(u) && Android.openDouyin) { Android.openDouyin(u); return; }
            if (Android.openExternal) { Android.openExternal(u); return; }
          }
        } catch (e) {}
        try { window.open(u, "_blank"); } catch (e) {}
      }
      function openDouyin() { openLink(noticeCfg().link); }
      const escHtml = window.CZR_UTIL.escHtml;
      function homeNoticeHTML() {
        return window.CZR_NOTICE.homeHTML(noticeCfg(), escHtml);
      }
      function applyNoticeToPopup() {
        const c = noticeCfg();
        try { $("ntBadge").textContent = c.badge || "公告"; } catch (e) {}
        try { $("ntTitle").textContent = c.title || ""; } catch (e) {}
        try { $("ntText").textContent = c.text || ""; } catch (e) {}
        try { $("ntFollow").textContent = c.linkText || "去抖音关注"; } catch (e) {}
      }
      const noticeAction = (): string => { try { return String((noticeCfg() as any).action || ""); } catch (e) { return ""; } };
      function fetchNotice() {
        if (typeof Android === "undefined" || !Android.fetchText) return;
        let idx = 0;
        const next = () => {
          if (idx >= NOTICE_URLS.length) return;
          fetchText(NOTICE_URLS[idx++], (ok, text) => {
            if (!ok) { next(); return; }
            try {
              const d = JSON.parse(text);
              if (!d || typeof d !== "object") { next(); return; }
              noticeRemote = d;
              try { localStorage.setItem("czr_notice_cfg", JSON.stringify(d)); } catch (e) {}
              applyNoticeToPopup();
              if (view === "home") render();
            } catch (e) { next(); }
          });
        };
        next();
      }
      (function maybeNotice() {
        const wk = $("noticeWrap");
        if (!wk) return;
        applyNoticeToPopup();
        const c = noticeCfg();
        let today = "";
        try { today = window.CZR_NOTICE.todayStr(); } catch (e) {}
        let seen = "", seenId = "";
        try { seen = localStorage.getItem("czr_notice_day") || ""; } catch (e) {}
        try { seenId = localStorage.getItem("czr_notice_id") || ""; } catch (e) {}
        if (!window.CZR_NOTICE.shouldPopup(c, today, seen, seenId)) return;
        setTimeout(() => { wk.hidden = false; }, 2300);
        try { $("ntFollow").onclick = () => { if (noticeAction() === "update") { wk.hidden = true; checkUpdate(true); } else openLink(noticeCfg().link); }; } catch (e) {}
        try { $("ntClose").onclick = () => { wk.hidden = true; }; } catch (e) {}
        wk.onclick = (e: any) => { if (e.target === wk) wk.hidden = true; };
        try { localStorage.setItem("czr_notice_day", today); localStorage.setItem("czr_notice_id", c.id || ""); } catch (e) {}
      })();

      // ---------------- 赞赏榜（sponsors.json：本机编辑 > 远端 > 默认） ----------------
      const SPONSOR_URLS = [
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/sponsors.json",
        "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/sponsors.json",
        "https://gcore.jsdelivr.net/gh/fgnb520/czr-toolbox@main/sponsors.json"
      ];
      const SPONSOR_DEFAULT = {
        id: "2026-12-25", badge: "赞赏榜", title: "感谢每一份支持",
        list: [{ id: "怨策", amount: 5.2 }, { id: "矜宋", amount: 1.52 }],
        note: "感谢各位赞助人的支持与鼓励！",
        disclaimer: "本榜为「浮光超自然工具箱」的赞赏名单：所有赞助均为自愿、无偿的鼓励与支持，非购买、非付费服务，不提供任何游戏内特权或作弊功能；未成年人请在监护人同意后再支持。感谢每一份心意 💛",
        coinPerYuan: 1000000,
        codes: [] as any[]
      };
      let sponsorRemote: any = null;
      let spTick: any = null;
      function sponsorRemoteCached(): any {
        try { return JSON.parse(localStorage.getItem("czr_sponsor_remote") || "null"); } catch (e) { return null; }
      }
      function sponsorCfg(): any {
        let loc: any = null;
        try { loc = JSON.parse(localStorage.getItem("czr_sponsor_local") || "null"); } catch (e) {}
        return Object.assign({}, SPONSOR_DEFAULT, sponsorRemote || sponsorRemoteCached() || {}, loc || {});
      }
      function sponsorListHTML(cfg: any): string {
        const list = (cfg.list || []).slice().sort((a: any, b: any) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
        return list.length
          ? list.map((x: any, i: number) => '<div class="sp-row"><span class="sp-rank">' + (i === 0 ? "👑" : String(i + 1)) + '</span><span class="sp-id">🆔 ' + escHtml(x.id) + '</span><span class="sp-amt">' + escHtml(String(x.amount)) + 'r</span></div>').join("")
          : '<div class="sp-empty">虚位以待…</div>';
      }
      function renderSponsor() {
        const c = sponsorCfg();
        try { $("spBadge").textContent = c.badge || "赞赏榜"; } catch (e) {}
        try { $("spTitle").textContent = c.title || "感谢每一份支持"; } catch (e) {}
        try { $("spNote").textContent = c.note || ""; } catch (e) {}
        try { $("spDisc").textContent = c.disclaimer || ""; } catch (e) {}
        try { $("spList").innerHTML = sponsorListHTML(c); } catch (e) {}
        try {
          const list = c.list || [];
          const sum = list.reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0);
          $("spCount").textContent = "共 " + list.length + " 位 · 合计 " + (Math.round(sum * 100) / 100) + "r";
        } catch (e) {}
      }
      function openSponsor(forced?: boolean) {
        const wk = $("sponsorWrap"); if (!wk) return;
        renderSponsor();
        try { $("spApplyWrap").hidden = true; } catch (e) {}
        try { $("spRedeemWrap").hidden = true; } catch (e) {}
        wk.hidden = false;
        try { fetchSponsor(); } catch (e) {}
        const btn = $("spClose");
        if (!btn) return;
        if (spTick) { clearInterval(spTick); spTick = null; }
        if (forced) {
          let left = 3;
          btn.disabled = true;
          btn.textContent = "请稍候（" + left + "s）";
          spTick = setInterval(() => {
            left--;
            if (left > 0) { btn.textContent = "请稍候（" + left + "s）"; }
            else { if (spTick) { clearInterval(spTick); spTick = null; } btn.disabled = false; btn.textContent = "感谢支持 · 关闭"; }
          }, 1000);
        } else {
          btn.disabled = false;
          btn.textContent = "关闭";
        }
      }
      function closeSponsor() {
        const btn = $("spClose");
        if (btn && btn.disabled) return;
        if (spTick) { clearInterval(spTick); spTick = null; }
        const wk = $("sponsorWrap"); if (wk) wk.hidden = true;
        try { localStorage.setItem("czr_sponsor_day", window.CZR_NOTICE.todayStr()); } catch (e) {}
      }
      function sponsorText(cfg: any): string {
        return (cfg.list || []).map((x: any) => "🆔" + x.id + " " + x.amount + "r").join("\n");
      }
      function parseSponsorText(txt: string): any[] {
        const out: any[] = [];
        String(txt || "").split(/\n+/).forEach((line) => {
          const s = line.trim().replace(/^🆔\s*/, "");
          if (!s) return;
          const m = s.match(/^(.*?)\s*([0-9]+(?:\.[0-9]+)?)\s*r?$/i);
          if (!m) return;
          const id = m[1].trim(), amt = parseFloat(m[2]);
          if (id && amt > 0) out.push({ id: id, amount: amt });
        });
        return out;
      }
      // ---- 兑换码 / 虚拟充值（与赞赏榜同一份 sponsors.json：codes / coinPerYuan） ----
      // 兑换码结构：{ code, label?, coins?, amount?（元→按汇率换铲铲币）, item?（道具名）, items?（礼包可选项/多道具）, type?: "pack" }
      const SHOP_ITEM_EMOJI: Record<string, string> = {
        "桃木剑": "🗡️", "琵琶": "🎻", "音响": "📻", "应急针": "💉", "转轮手枪": "🔫", "长鞭": "🪢",
        "腰包": "🎒", "伞": "☂️", "手电": "🔦", "专业手电": "🔦", "铲子": "⛏️", "刺刀": "🔪",
        "折扇": "🪭", "长枪": "🔱", "爆炸弓": "🏹", "电击枪": "⚡", "黄牛能量饮料": "🥤", "摸金符": "🧿",
        "罗盘": "🧭", "传送按钮": "🔘", "短管猎枪": "🔫", "猎枪子弹": "🧨", "闪光弹": "💥", "夜视仪": "🥽",
        "喷气背包": "🚀", "除颤仪": "⚡", "急救包": "🧰", "葫芦": "🍐", "额外的背包": "🎒", "诱饵弹": "🎯",
        "栓动狙击枪": "🔫", "平安果": "🍎", "护宝莲盏": "🪔", "绣球": "🧶", "如意": "🪄", "纸锤": "🔨", "符咒": "📜", "对讲机": "📻",
      };
      const itemInfo = (id: string): [string, string] => [String(id || ""), SHOP_ITEM_EMOJI[String(id || "")] || "🎁"];
      const coinPerYuan = (): number => { const v = Number(sponsorCfg().coinPerYuan); return v > 0 ? v : 1000000; };
      const fmtNum = (n: number): string => Number(n || 0).toLocaleString();
      function getTvCoins(): number { try { return Math.max(0, parseInt(localStorage.getItem("czr_tv_coins") || "8000", 10) || 0); } catch (e) { return 8000; } }
      function addTvCoins(n: number): number { const v = getTvCoins() + Math.round(n); try { localStorage.setItem("czr_tv_coins", String(v)); } catch (e) {} return v; }
      function addTvItem(id: string, n?: number): number {
        let inv: any = {};
        try { inv = JSON.parse(localStorage.getItem("czr_tv_inv") || "{}") || {}; } catch (e) {}
        inv[id] = (inv[id] || 0) + (n || 1);
        try { localStorage.setItem("czr_tv_inv", JSON.stringify(inv)); } catch (e) {}
        return inv[id];
      }
      function usedCodes(): any { try { return JSON.parse(localStorage.getItem("czr_sponsor_used") || "{}") || {}; } catch (e) { return {}; } }
      function setUsedCode(code: string): void { const u = usedCodes(); u[code] = Date.now(); try { localStorage.setItem("czr_sponsor_used", JSON.stringify(u)); } catch (e) {} }
      function showRedeemFx(kind: string, p: any): void {
        const fx = $("redeemFx"); if (!fx) return;
        $("fxChoice").innerHTML = "";
        if (kind === "coin") {
          $("fxIco").textContent = "💰";
          $("fxAmt").textContent = "+" + fmtNum(p.coins) + " 铲铲币";
          $("fxLabel").textContent = p.label || "赞赏回礼";
          $("fxSub").textContent = "当前余额：" + fmtNum(getTvCoins()) + " 铲铲币 · 可在「对话💬 · 独家酒馆」使用";
        } else if (kind === "combo") {
          const info = itemInfo(p.items && p.items[0]);
          $("fxIco").textContent = info[1];
          $("fxAmt").textContent = "+" + fmtNum(p.coins) + " 铲铲币 + " + (p.items || []).map((x: string) => "「" + itemInfo(x)[0] + "」").join("");
          $("fxLabel").textContent = p.label || "赞赏回礼";
          $("fxSub").textContent = "当前余额：" + fmtNum(getTvCoins()) + " 铲铲币 · 道具已放进酒馆背包";
        } else {
          const info = itemInfo(p.item);
          $("fxIco").textContent = info[1];
          $("fxAmt").textContent = (p.items && p.items.length > 1) ? (p.items || []).map((x: string) => "「" + itemInfo(x)[0] + "」").join("") : info[0];
          $("fxLabel").textContent = p.label || "道具 +1";
          $("fxSub").textContent = "已放进酒馆背包（商城 / 赠送里能看到）";
        }
        $("fxOk").hidden = false;
        fx.hidden = false;
      }
      function openPackFx(code: string, pack: any, coins: number): void {
        const fx = $("redeemFx"); if (!fx) return;
        const items: string[] = (Array.isArray(pack.items) ? pack.items : []).map((x: any) => String(x)).filter((x: string) => x.length > 0);
        if (!items.length) { toast("礼包是空的"); return; }
        $("fxIco").textContent = "🎁";
        $("fxAmt").textContent = pack.label || "自选礼包";
        $("fxLabel").textContent = "选一样你喜欢的吧～" + (coins > 0 ? "（还送 " + fmtNum(coins) + " 铲铲币）" : "");
        $("fxSub").textContent = "";
        $("fxOk").hidden = true;
        const ch = $("fxChoice");
        ch.innerHTML = items.map((id: string) => '<button type="button" data-pk="' + id + '">' + itemInfo(id)[1] + " " + itemInfo(id)[0] + "</button>").join("");
        ch.querySelectorAll("button").forEach((b: any) => {
          b.onclick = () => {
            const id = b.getAttribute("data-pk");
            addTvItem(id, 1);
            if (coins > 0) addTvCoins(coins);
            setUsedCode(code);
            ch.innerHTML = "";
            const info = itemInfo(id);
            $("fxIco").textContent = info[1];
            $("fxAmt").textContent = info[0] + (coins > 0 ? " + " + fmtNum(coins) + " 铲铲币" : "");
            $("fxLabel").textContent = (pack.label || "自选礼包") + " · 已到账";
            $("fxSub").textContent = "已放进酒馆背包" + (coins > 0 ? " · 当前余额 " + fmtNum(getTvCoins()) + " 铲铲币" : "");
            $("fxOk").hidden = false;
          };
        });
        fx.hidden = false;
      }
      function redeemCode(raw: string): void {
        const code = String(raw || "").trim();
        const tip = $("spCodeTip");
        if (!code) { if (tip) tip.textContent = "先输入兑换码～"; return; }
        const cfg = sponsorCfg();
        const codes: any[] = Array.isArray(cfg.codes) ? cfg.codes : [];
        const hit = codes.filter((c: any) => String(c.code || "").trim().toLowerCase() === code.toLowerCase())[0];
        if (!hit) { if (tip) tip.textContent = "兑换码不对或已失效，检查一下大小写～"; toast("兑换码不对或已失效"); return; }
        const key = String(hit.code).trim();
        if (usedCodes()[key]) { if (tip) tip.textContent = "这个兑换码已经用过了～"; toast("这个兑换码已经用过了"); return; }
        const type = String(hit.type || "");
        const isPack = type === "pack" || hit.pack === true;
        const itemList: string[] = [];
        if (hit.item) itemList.push(String(hit.item));
        if (Array.isArray(hit.items)) hit.items.forEach((x: any) => { if (x) itemList.push(String(x)); });
        const coins = Number(hit.coins) > 0 ? Math.round(Number(hit.coins)) : Math.round((Number(hit.amount) || 0) * coinPerYuan());
        if (!coins && !itemList.length) { toast("兑换码配置有误"); return; }
        if (isPack) { $("spCodeInput").value = ""; openPackFx(key, hit, coins); return; }
        // 一次性发放（铲铲币 / 道具 / 铲铲币+道具）
        if (coins > 0) addTvCoins(coins);
        itemList.forEach((id) => addTvItem(id, Number(hit.count) || 1));
        setUsedCode(key);
        $("spCodeInput").value = "";
        const label = hit.label || (itemList.length ? "道具奖励" : "赞赏回礼");
        if (coins > 0 && itemList.length) {
          if (tip) tip.textContent = "兑换成功：+" + fmtNum(coins) + " 铲铲币 + " + itemList.join("、");
          showRedeemFx("combo", { coins: coins, items: itemList, label: label });
        } else if (coins > 0) {
          if (tip) tip.textContent = "兑换成功：+" + fmtNum(coins) + " 铲铲币";
          showRedeemFx("coin", { coins: coins, label: label });
        } else {
          if (tip) tip.textContent = "兑换成功：" + itemList.join("、");
          showRedeemFx("item", { item: itemList[0], items: itemList, label: label });
        }
      }
      const bust = (u: string): string => u + (u.indexOf("?") >= 0 ? "&" : "?") + "_=" + Date.now();
      function fetchSponsor() {
        if (typeof Android === "undefined" || !Android.fetchText) return;
        let idx = 0;
        const next = () => {
          if (idx >= SPONSOR_URLS.length) return;
          fetchText(bust(SPONSOR_URLS[idx++]), (ok, text) => {
            if (!ok) { next(); return; }
            try {
              const d = JSON.parse(text);
              if (!d || typeof d !== "object" || !Array.isArray(d.list)) { next(); return; }
              sponsorRemote = d;
              try { localStorage.setItem("czr_sponsor_remote", JSON.stringify(d)); } catch (e) {}
              const wk = $("sponsorWrap");
              if (wk && !wk.hidden) renderSponsor();
            } catch (e) { next(); }
          });
        };
        next();
      }
      // ---- 上榜申请：客户端只提交（ID + 金额 + 付款截图），由管理台审核 ----
      let sponsorApplyShot = "";
      function compressShot(dataUrl: string, cb: (s: string) => void): void {
        try {
          const img = new Image();
          img.onload = () => {
            const maxW = 720;
            const sc = Math.min(1, maxW / img.width);
            const cv = document.createElement("canvas");
            cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
            const g = cv.getContext("2d");
            if (g) { g.drawImage(img, 0, 0, cv.width, cv.height); cb(cv.toDataURL("image/jpeg", 0.62)); } else cb(dataUrl);
          };
          img.onerror = () => cb(dataUrl);
          img.src = dataUrl;
        } catch (e) { cb(dataUrl); }
      }
      function submitSponsorApply(): void {
        const id = String(($("spApplyId") && $("spApplyId").value) || "").trim();
        const amt = String(($("spApplyAmt") && $("spApplyAmt").value) || "").trim();
        const tip = $("spApplyTip");
        if (!id) { if (tip) tip.textContent = "先填你的 ID / 昵称"; return; }
        if (!sponsorApplyShot) { if (tip) tip.textContent = "请选择付款截图"; return; }
        compressShot(sponsorApplyShot, (shot) => {
          const payload = { id: id, amount: amt ? Number(amt) : 0, shot: shot, time: Date.now() };
          const txt = JSON.stringify(payload);
          let ok = false;
          try { if (typeof Android !== "undefined" && (Android as any).saveSponsorApply) { (Android as any).saveSponsorApply(txt); ok = true; } } catch (e) {}
          if (ok) {
            if (tip) tip.textContent = "✅ 已提交！等作者在管理台审核，通过后自动上榜";
            toast("已提交申请，等作者审核～");
            try { $("spApplyId").value = ""; $("spApplyAmt").value = ""; sponsorApplyShot = ""; } catch (e) {}
          } else {
            copyText(txt);
            if (tip) tip.textContent = "已复制申请内容，发给作者即可（管理台可粘贴审核）";
            toast("已复制申请内容");
          }
        });
      }
      try { (window as any).onShotSaved = (ok: boolean, msg: string) => { try { toast(msg || (ok ? "已保存到相册" : "保存失败")); } catch (e) {} }; } catch (e) {}
      (function maybeSponsor() {
        const wk = $("sponsorWrap"); if (!wk) return;
        try {
          $("spClose").onclick = () => closeSponsor();
          $("spQrBtn").onclick = () => {
            const w = $("spQrWrap");
            const im = $("spQrImg");
            if (im && !im.getAttribute("src") && (window as any).SPONSOR_QR) im.setAttribute("src", (window as any).SPONSOR_QR);
            w.hidden = !w.hidden;
          };
          $("spQrSave").onclick = () => {
            const d = (window as any).SPONSOR_QR;
            if (!d) { toast("赞赏码还没加载好"); return; }
            try {
              if (typeof Android !== "undefined" && (Android as any).saveImage) { (Android as any).saveImage(d, "浮光赞赏码-感谢支持.png"); toast("正在保存到相册…"); return; }
            } catch (e) {}
            copyText(d); toast("已复制，长按/粘贴到相册吧");
          };
          $("spQrWechat").onclick = () => { try { if (typeof Android !== "undefined" && (Android as any).openExternal) { (Android as any).openExternal("weixin://"); return; } } catch (e) {} try { window.open("weixin://", "_blank"); } catch (e) {} };
          $("spApplyBtn").onclick = () => {
            const w = $("spApplyWrap");
            w.hidden = !w.hidden;
          };
          $("spApplyFile").onchange = (e: any) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            const fr = new FileReader();
            fr.onload = () => {
              sponsorApplyShot = String(fr.result || "");
              const p = $("spApplyPrev");
              if (p) { p.src = sponsorApplyShot; p.style.display = "block"; }
            };
            fr.readAsDataURL(f);
          };
          $("spApplyGo").onclick = () => submitSponsorApply();
          $("spRedeemBtn").onclick = () => {
            const w = $("spRedeemWrap");
            w.hidden = !w.hidden;
            if (!w.hidden) {
              const r = $("spRate");
              if (r) r.textContent = "虚拟充值 · 1r = " + fmtNum(coinPerYuan()) + " 铲铲币（当前 " + fmtNum(getTvCoins()) + "）· 兑换码由作者发放";
            }
          };
          $("spCodeGo").onclick = () => redeemCode($("spCodeInput").value);
          $("spCodeInput").addEventListener("keydown", (e: any) => { if (e.key === "Enter") redeemCode($("spCodeInput").value); });
          $("fxOk").onclick = () => { $("redeemFx").hidden = true; };
          $("redeemFx").onclick = (e: any) => { if (e.target === $("redeemFx")) $("redeemFx").hidden = true; };
        } catch (e) {}
        let today = "", seen = "";
        try { today = window.CZR_NOTICE.todayStr(); } catch (e) {}
        try { seen = localStorage.getItem("czr_sponsor_day") || ""; } catch (e) {}
        try { document.addEventListener("visibilitychange", () => { if (!document.hidden) fetchSponsor(); }); } catch (e) {}
        if (seen === today) return;
        setTimeout(() => openSponsor(true), 900);
      })();
      fetchSponsor();

      // ---------------- 云更新 ----------------
      // 更新清单 update.json 的地址：改这里，或在 localStorage 写 czr_update_url
      const UPDATE_URLS = [
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/update.json",
        "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/update.json",
        "https://gcore.jsdelivr.net/gh/fgnb520/czr-toolbox@main/update.json"
      ];
      const updateUrls = () => { try { const u = localStorage.getItem("czr_update_url"); if (u) return [u]; } catch (e) {} return UPDATE_URLS; };
      const fetchCbs: Record<string, (ok: boolean, text: string) => void> = {};
      let fetchSeq = 0;
      window.onFetch = (id: string, ok: boolean, text: string) => { const cb = fetchCbs[id]; if (cb) { delete fetchCbs[id]; cb(ok, text); } };
      function fetchText(url: string, cb: (ok: boolean, text: string) => void) {
        if (typeof Android === "undefined" || !Android.fetchText) { cb(false, "需要在 App 内使用"); return; }
        const id = "u" + (++fetchSeq);
        fetchCbs[id] = cb;
        try { Android.fetchText(id, url); } catch (e) { delete fetchCbs[id]; cb(false, String(e)); }
      }
      let updPending: any = null, updUrls: any[] = [], updIdx = 0;
      let updDownloading = false;
      let updDone = false;
      const updUrlList = (info: any) => window.CZR_UPDATER.urlList(info);
      function startUpdateDownload() {
        if (!updPending || !updUrls.length || typeof Android === "undefined" || !Android.downloadUpdate) return;
        updDownloading = true;
        updDone = false;
        $("updGo").disabled = true;
        $("updGo").textContent = "下载中…";
        $("updState").textContent = updIdx > 0 ? "换源重试(" + (updIdx + 1) + "/" + updUrls.length + ")…" : "开始下载（可切后台，通知栏看进度）…";
        const name = updPending.fileName || ("浮光超自然工具箱-v" + (updPending.versionName || updPending.versionCode) + ".apk");
        Android.downloadUpdate(updUrls[updIdx], name, updPending.sha256 || "");
      }
      function showUpdateDialog(info: any, cur: any, force: boolean) {
        updPending = info;
        updDone = false;
        updUrls = updUrlList(info);
        updIdx = 0;
        try { $("updProgress").classList.remove("on"); $("updBar").style.width = "0%"; } catch (e) {}
        try { $("updBadge").textContent = force ? "强制更新" : "发现新版本"; } catch (e) {}
        $("updTitle").textContent = "v" + String(info.versionName || info.versionCode || "").replace(/^v/i, "") + (force ? " · 强制更新" : "");
        const nh = window.CZR_UPDATER.notesHTML(info.notes);
        $("updNotes").innerHTML = nh;
        try {
          const cnt = (nh.match(/class="upd-li/g) || []).length;
          if ($("updCnt")) $("updCnt").textContent = cnt ? cnt + " 项" : "";
          if ($("updCur")) $("updCur").textContent = "当前 v" + String(cur.name || cur.code || "").split("｜")[0] + (cur.code ? " (" + cur.code + ")" : "");
        } catch (e) {}
        $("updState").textContent = force ? "此版本为强制更新，请下载安装后继续使用" : "";
        $("updGo").disabled = false;
        $("updGo").textContent = "立即更新";
        const later = $("updLater");
        if (later) later.hidden = !!force;
        const skip = $("updSkip");
        if (skip) skip.hidden = !!force || (updPending && updPending.skippable === false);
        $("updateWrap").hidden = false;
      }
      // 强更缓存：用户没更新就直接杀进程，下次启动仍弹（强制更新不能靠"稍后"绕过）
      function applyForceUpdate() {
        try {
          const raw = localStorage.getItem("czr_force_update");
          if (!raw) return false;
          const info = JSON.parse(raw);
          if (!info || !info.versionCode) return false;
          let cur = { code: 0, name: "" };
          try { cur = JSON.parse((Android.appVersion && Android.appVersion()) || "{}"); } catch (e) {}
          if ((Number(info.versionCode) || 0) > (Number(cur.code) || 0)) {
            showUpdateDialog(info, cur, true);
            return true;
          }
          localStorage.removeItem("czr_force_update");
        } catch (e) {}
        return false;
      }
      function checkUpdate(manual?: boolean) {
        const urls = updateUrls();
        const btn = $("updateBtn");
        if (btn) btn.textContent = "检查中…";
        let idx = 0;
        const handle = (text: string): boolean => {
          const info = window.CZR_UPDATER.parse(text);
          if (!info) return false;
          let cur = { code: 0, name: "" };
          try { cur = JSON.parse((Android.appVersion && Android.appVersion()) || "{}"); } catch (e) {}
          try { localStorage.setItem("czr_upd_ts", String(Date.now())); } catch (e) {}
          if (window.CZR_UPDATER.isNewer(info, cur.code)) {
            // 强制更新：update.json 里 force=true 或 minVersionCode > 当前 versionCode
            const force = window.CZR_UPDATER.isForce(info, cur.code);
            let skipped = 0;
            try { skipped = Number(localStorage.getItem("czr_skip_version") || 0); } catch (e) {}
            if (!force && !manual && skipped === Number(info.versionCode)) {
              return true; // 点过「跳过此版本」只跳过自动弹窗；手动检查仍可打开更新
            }
            try {
              if (force) localStorage.setItem("czr_force_update", JSON.stringify(info));
              else localStorage.removeItem("czr_force_update");
            } catch (e) {}
            showUpdateDialog(info, cur, force);
          } else {
            try { localStorage.removeItem("czr_force_update"); } catch (e) {}
            if (manual) toast("已是最新版本" + (cur.name ? "（v" + String(cur.name).split("｜")[0] + "）" : ""));
          }
          return true;
        };
        const next = () => {
          if (idx >= urls.length) {
            if (btn) btn.textContent = "更新";
            if (manual) toast("检查更新失败：网络不可用");
            return;
          }
          fetchText(urls[idx++], (ok, text) => {
            if (ok && handle(text)) { if (btn) btn.textContent = "更新"; return; }
            next();
          });
        };
        next();
      }
      // ---------------- 下载 Shizuku（权限检查页 / 启动 Shizuku 页）：直接下载 APK 并弹安装；仓库页仅作备用 ----------------
      const SHIZUKU_URL = "https://github.com/RikkaApps/Shizuku/releases/latest";
      let shizukuDl = false;
      function openShizukuRepo() {
        try { Android.openExternal(SHIZUKU_URL); } catch (e) {}
      }
      function downloadShizuku() {
        if (shizukuDl) { toast("Shizuku 正在下载…"); return; }
        if (updDownloading) { toast("更新包正在下载，稍后再试"); return; }
        if (typeof Android === "undefined" || !Android.downloadUpdate) { toast("当前环境不支持下载，已打开仓库页"); openShizukuRepo(); return; }
        shizukuDl = true;
        toast("正在获取 Shizuku 最新版下载地址…");
        fetchText("https://api.github.com/repos/RikkaApps/Shizuku/releases/latest", (ok, text) => {
          if (!ok) { shizukuDl = false; toast("获取地址失败，已打开仓库页（备用）"); openShizukuRepo(); return; }
          try {
            const j = JSON.parse(text || "{}");
            const assets = j.assets || [];
            const a =
              assets.find((x: any) => /\.apk$/i.test(x.name || "") && /shizuku/i.test(x.name || "")) ||
              assets.find((x: any) => /\.apk$/i.test(x.name || ""));
            if (!a || !a.browser_download_url) { shizukuDl = false; toast("没找到安装包，已打开仓库页（备用）"); openShizukuRepo(); return; }
            toast("开始下载 Shizuku：" + (a.name || "Shizuku.apk"));
            Android.downloadUpdate(a.browser_download_url, a.name || "Shizuku.apk", "");
          } catch (e) { shizukuDl = false; toast("获取地址失败，已打开仓库页（备用）"); openShizukuRepo(); }
        });
      }
      window.onUpdateProgress = (pct: any) => {
        if (shizukuDl) {
          const b = $("dlShizuku");
          if (b) b.textContent = "Shizuku 下载中 " + pct + "%";
          else toast("Shizuku 下载中 " + pct + "%");
          return;
        }
        const st = $("updState");
        if (st) st.textContent = "正在下载更新包… " + pct + "%";
        try {
          $("updProgress").classList.add("on");
          $("updBar").style.width = Math.max(0, Math.min(100, pct)) + "%";
        } catch (e) {}
      };
      window.onUpdateResult = (ok: any, msg: any) => {
        if (shizukuDl) {
          shizukuDl = false;
          const b = $("dlShizuku");
          if (b) b.textContent = "⬇ 没有 Shizuku？点此直接下载";
          toast(ok ? "Shizuku 已下载并打开安装器" : "Shizuku 下载失败：" + (msg || "未知错误"));
          return;
        }
        updDownloading = false;
        const st = $("updState"), bt = $("updGo");
        if (ok) {
          updDone = true;
          if (st) st.textContent = "下载完成 · 点「立即安装」打开系统安装器";
          if (bt) { bt.disabled = false; bt.textContent = "立即安装"; }
        }
        else if (/请先允许|再点一次|手动安装|已下载|点击安装/.test(String(msg || ""))) {
          if (st) st.textContent = String(msg);
          if (bt) { bt.disabled = false; bt.textContent = "重试 / 安装"; }
        } else if (updIdx + 1 < updUrls.length) {
          updIdx++;
          startUpdateDownload();
        } else {
          if (st) st.textContent = "更新失败：" + (msg || "未知错误");
          if (bt) { bt.disabled = false; bt.textContent = "重试下载"; }
        }
      };
      try {
        const ub0 = $("updateBtn");
        if (ub0) ub0.onclick = () => checkUpdate(true); // 顶栏「更新」已移到设置里，这里兼容旧按钮
        $("updGo").onclick = () => {
          if (shizukuDl) { toast("Shizuku 正在下载，稍后再试"); return; }
          if (!updPending || typeof Android === "undefined") return;
          const sk = $("updSkip");
          if (sk) sk.hidden = true; // 开始下载后隐藏「跳过此版本」，防误触双点
          // 已下载完成 → 直接安装，绝不重复下载
          if (updDone && Android.installUpdate) {
            try { Android.installUpdate(updPending.sha256 || ""); return; } catch (e) {}
          }
          if (!Android.downloadUpdate) return;
          updIdx = 0;
          startUpdateDownload();
        };
        $("updLater").onclick = () => { $("updateWrap").hidden = true; };
        $("updSkip").onclick = () => {
          if (!updPending) return;
          try { localStorage.setItem("czr_skip_version", String(updPending.versionCode || "")); } catch (e) {}
          $("updateWrap").hidden = true;
        };
      } catch (e) {}
      // 启动 / 回到前台：先看有没有没完成的强制更新；24 小时内不重复自动检查（同 dsh-go）；同时拉云公告
      function autoCheckUpdate() {
        if (applyForceUpdate()) return;
        let ts = 0;
        try { ts = Number(localStorage.getItem("czr_upd_ts") || 0); } catch (e) {}
        if (Date.now() - ts > 86400000) checkUpdate(false);
      }
      setTimeout(autoCheckUpdate, 3200);
      try {
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden) { autoCheckUpdate(); fetchNotice(); }
        });
      } catch (e) {}
      setTimeout(fetchNotice, 1600);
      // ---------------- toast / 外观自定义 / 设置面板 ----------------
      let toastTimer = 0;
      function toast(msg: any, ms?: number) {
        const t = $("toast");
        if (!t) return;
        t.textContent = msg;
        t.hidden = false;
        t.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          t.classList.remove("show");
          setTimeout(() => { t.hidden = true; }, 250);
        }, ms || 2200);
      }
      function confirmDlg(title: string, text: string, onOk: () => void, okLabel?: string) {
        const old = document.getElementById("czrConfirm");
        if (old) old.remove();
        const el = document.createElement("div");
        el.id = "czrConfirm";
        el.className = "st-modal";
        el.innerHTML =
          '<div class="st-card" style="max-width:340px"><div class="st-head"><b>' + esc(title) + '</b></div>' +
          '<div class="st-body"><p style="font-size:13px;line-height:1.6;opacity:.9">' + esc(text) + '</p>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
          '<button type="button" class="st-btn ghost" id="cfNo">取消</button>' +
          '<button type="button" class="st-btn" id="cfYes" style="border-color:#ff8a7a;color:#ffb4a8">' + esc(okLabel || "确认") + '</button></div></div></div>';
        document.body.appendChild(el);
        el.onclick = (e) => { if (e.target === el) el.remove(); };
        $("cfNo").onclick = () => el.remove();
        $("cfYes").onclick = () => { el.remove(); try { onOk(); } catch (e) {} };
      }
      const ACCENTS = window.CZR_THEME.ACCENTS;
      let themeCache: any = null;
      function getTheme(): any {
        if (themeCache) return themeCache;
        const t = Object.assign({}, window.CZR_THEME.DEFAULT);
        try {
          const raw = JSON.parse(localStorage.getItem("czr_theme") || "null");
          if (raw && typeof raw === "object") Object.assign(t, raw);
        } catch (e) {}
        themeCache = t;
        return t;
      }
      function saveTheme(t: any) {
        themeCache = t;
        try { localStorage.setItem("czr_theme", JSON.stringify(t)); } catch (e) { toast("图片太大，保存失败"); }
      }
      function logoSrc() { return getTheme().logo || "img/app_logo.png"; }
      function applyTheme() {
        const t = getTheme();
        try { window.CZR_THEME.applyAccent(t); } catch (e) {}
        try {
          document.body.classList.toggle("has-bg", !!t.bg);
          if (t.bg) {
            const bst = document.body.style;
            bst.setProperty("--bg-img", 'url("' + t.bg + '")');
            bst.setProperty("--bg-blur", (+t.bgBlur || 0) + "px");
            bst.setProperty("--bg-dim", String(Math.max(0, Math.min(0.95, (+t.bgDim || 0) / 100))));
            bst.setProperty("--bg-frost", (+t.bgFrost || 0) + "px");
          }
        } catch (e) {}
        document.querySelectorAll<HTMLImageElement>(".ih-logo img, #homeLogo").forEach((im) => { im.src = logoSrc(); });
      }
      function openNotice() {
        const wk = $("noticeWrap");
        if (!wk) return;
        applyNoticeToPopup();
        try {
          $("ntFollow").onclick = () => openLink(noticeCfg().link);
          $("ntClose").onclick = () => { wk.hidden = true; };
          wk.onclick = (e: any) => { if (e.target === wk) wk.hidden = true; };
        } catch (e) {}
        wk.hidden = false;
      }
      function renderSettings() {
        const t = getTheme();
        let vn = "";
        let vcode: any = "";
        try {
          const av = JSON.parse((Android.appVersion && Android.appVersion()) || "{}");
          vn = String(av.name || "").split("｜")[0];
          vcode = av.code || "";
        } catch (e) {}
        try { $("setVer").textContent = (vn ? "v" + vn : "当前版本") + (vcode ? " (" + vcode + ")" : ""); } catch (e) {}
        try {
          const hid = (typeof Android !== "undefined" && Android.hotId) ? Android.hotId() : "";
          const hs = $("setHotState");
          if (hs) hs.textContent = hid ? "热更 #" + hid + " ›" : "检查 ›";
        } catch (e) {}
        try { $("setAbout").textContent = "浮光超自然工具箱" + (vn ? " · v" + vn : "") + " ｜ 抖音浮光制作"; } catch (e) {}
        const ac = ACCENTS[t.accent] || ACCENTS.gold;
        try { $("setAccentName").textContent = ac.n; } catch (e) {}
        try { $("setBgState").textContent = t.bg ? "已设置" : "未设置"; } catch (e) {}
        try { $("setLogoState").textContent = t.logo ? "自定义" : "默认"; } catch (e) {}
        // 背景预览
        try {
          const pv = $("bgPreview");
          pv.querySelectorAll("img,.bgp-dim").forEach((el: any) => el.remove());
          const emp = $("bgPreviewEmpty");
          if (t.bg) {
            const img = document.createElement("img");
            img.src = t.bg;
            img.style.filter = "blur(" + (+t.bgBlur || 0) / 2 + "px)";
            const dim = document.createElement("div");
            dim.className = "bgp-dim";
            dim.style.background = "rgba(4,8,14," + Math.max(0, Math.min(0.95, (+t.bgDim || 0) / 100)) + ")";
            pv.insertBefore(dim, pv.firstChild);
            pv.insertBefore(img, pv.firstChild);
            if (emp) emp.style.display = "none";
          } else if (emp) emp.style.display = "";
        } catch (e) {}
        try { $("bgBlur").value = +t.bgBlur || 0; $("bgBlurVal").textContent = +t.bgBlur || 0; } catch (e) {}
        try { const dv = t.bgDim == null ? 55 : +t.bgDim; $("bgDim").value = dv; $("bgDimVal").textContent = dv + "%"; } catch (e) {}
        try { $("bgFrost").value = +t.bgFrost || 0; $("bgFrostVal").textContent = +t.bgFrost || 0; } catch (e) {}
        try { $("logoPreview").src = logoSrc(); } catch (e) {}
        const sw = $("setSwatches");
        if (!sw) return;
        sw.innerHTML = Object.keys(ACCENTS).map((k) =>
          '<button type="button" data-a="' + k + '" class="' + (t.accent === k ? "on" : "") + '" title="' + ACCENTS[k].n + '"' +
          ' style="background:' + ACCENTS[k].c + ';background:linear-gradient(135deg,' + ACCENTS[k].s + ',' + ACCENTS[k].c + ' 55%,' + ACCENTS[k].d + ')"></button>').join("");
        sw.querySelectorAll("button").forEach((b: any) => {
          b.onclick = () => { const th = getTheme(); th.accent = b.dataset.a; saveTheme(th); applyTheme(); renderSettings(); };
        });
      }
      function openSettings() {
        const w = $("settingsWrap");
        if (!w) return;
        renderSettings();
        w.hidden = false;
      }
      function closeSettings() {
        const w = $("settingsWrap");
        if (w) w.hidden = true;
      }
      function pickThemeImage(file: any, kind: string) {
        if (!file) return;
        try {
          const fr = new FileReader();
          fr.onload = () => {
            const img = new Image();
            img.onload = () => {
              try {
                const max = kind === "logo" ? 256 : 1280;
                let w = img.width, h = img.height;
                const sc = Math.min(1, max / Math.max(w, h));
                w = Math.max(1, Math.round(w * sc)); h = Math.max(1, Math.round(h * sc));
                const cv = document.createElement("canvas");
                cv.width = w; cv.height = h;
                cv.getContext("2d")!.drawImage(img, 0, 0, w, h);
                const url = cv.toDataURL("image/jpeg", kind === "logo" ? 0.9 : 0.8);
                const th = getTheme();
                th[kind] = url;
                saveTheme(th);
                applyTheme();
                renderSettings();
                toast(kind === "logo" ? "首页图标已更换" : "背景图已更换");
              } catch (e) { toast("图片处理失败"); }
            };
            img.onerror = () => toast("图片读取失败");
            img.src = fr.result as string;
          };
          fr.readAsDataURL(file);
        } catch (e) { toast("选择图片失败"); }
      }
      // ---------------- 数据统计（击杀 / 死亡 / KD / 平均时长，按账号/角色/时间筛选） ----------------
      const STATS_KEY = "czr_match_stats_v1";
      let statsCache: Record<string, any> = {};
      try { statsCache = JSON.parse(localStorage.getItem(STATS_KEY) || "{}") || {}; } catch (e) { statsCache = {}; }
      let statsRunning = false; // JS 回退方案跑批
      let statsNative = false; // 原生后台扫描（通知栏进度）
      let statAcc = "all";
      let statRole = "all";
      let statRange = "all";
      let statKill = "all";
      let statOpen = false; // 筛选面板展开/收起
      let statsRetry: string[] = []; // Java 解析失败的 key → 用 JS 路径再试一次
      const statScroll = { acc: 0, role: 0, range: 0, kill: 0 };
      const statKey = (r: Rec) => r.path + "|" + (r.mtime || 0) + "|" + (r.size || 0);
      function statsSave() {
        try { localStorage.setItem(STATS_KEY, JSON.stringify(statsCache)); } catch (e) {}
      }
      function statInRange(mt: number, rg: string): boolean {
        if (rg === "all") return true;
        const now = new Date();
        const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        if (rg === "today") return mt >= day0;
        if (rg === "d3") return mt >= day0 - 2 * 86400000;
        if (rg === "d7") return mt >= day0 - 6 * 86400000;
        if (rg === "d30") return mt >= day0 - 29 * 86400000;
        return true;
      }
      // 原生后台扫描（Java 线程 + 通知栏进度），结果回调 window.onStatsResult / onStatsDone
      let statsLast = 0;
      let statsRenderAt = 0;
      let statsRenderPending = false;
      // 扫描时结果很密集：整页重绘节流到 ~300ms 一次，避免每来一条就重建统计页
      function scheduleStatsRender() {
        if (view !== "stats") return;
        const now = Date.now();
        if (now - statsRenderAt > 300) { statsRenderAt = now; renderStats(); return; }
        if (statsRenderPending) return;
        statsRenderPending = true;
        setTimeout(() => {
          statsRenderPending = false;
          statsRenderAt = Date.now();
          if (view === "stats") renderStats();
        }, 320);
      }
      window.onStatsResult = (items: any[]) => {
        statsLast = Date.now();
        try {
          for (const it of items || []) {
            if (!it || !it.key) continue;
            if (it.err) {
              // Java 侧失败：先记下来，等这轮结束后用 JS 路径（rcd.js stats）再试一次
              if (statsRetry.indexOf(it.key) < 0) statsRetry.push(it.key);
              continue;
            }
            statsCache[it.key] = { k: it.k | 0, d: it.d | 0, dur: it.dur | 0 };
          }
          statsSave();
          scheduleStatsRender();
        } catch (e) {}
      };
      window.onStatsDone = () => {
        statsLast = Date.now();
        const keys = statsRetry.splice(0);
        if (!keys.length) {
          statsNative = false;
          if (view === "stats") renderStats();
          return;
        }
        const todo = keys.map((k) => (records || []).find((r) => statKey(r) === k)).filter(Boolean) as Rec[];
        let i = 0;
        const step = () => {
          if (i >= todo.length) {
            statsNative = false;
            if (view === "stats") renderStats();
            return;
          }
          const r = todo[i++];
          const fin = (c: any) => {
            statsCache[statKey(r)] = c || { err: 1 };
            statsSave();
            if (view === "stats") renderStats();
            setTimeout(step, 0);
          };
          readStatsFor(r).then(fin, () => fin(null));
        };
        step();
      };
      // 读单个录像 → 轻量统计（Worker 里 rcdParse.stats；不支持时回退主线程）— 原生不可用时的回退
      function readStatsFor(r: Rec): Promise<any> {
        return new Promise((resolve, reject) => {
          let uri = "";
          try { uri = Android.prep(r.path); } catch (e) { return reject(e); }
          if (!uri || String(uri).indexOf("ERR") === 0) return reject(new Error("无法读取"));
          const x = new XMLHttpRequest();
          x.open("GET", uri, true);
          x.responseType = "arraybuffer";
          x.onload = () => {
            if (!(x.status === 0 || x.status === 200)) return reject(new Error("HTTP " + x.status));
            const buf = new Uint8Array(x.response);
            let w: any = null, done = false;
            const fb = () => {
              if (done) return;
              done = true;
              try { const st = (window as any).rcdParse.stats(buf); resolve({ k: st.kills || 0, d: st.deaths || 0, dur: st.duration || 0 }); }
              catch (e) { reject(e); }
            };
            try { w = new Worker("rcd_worker.js"); } catch (e) { return fb(); }
            const timer = setTimeout(() => { try { w.terminate(); } catch (e) {} fb(); }, 60000);
            w.onmessage = (ev: any) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              try { w.terminate(); } catch (e) {}
              const d = ev.data || {};
              if (d.ok && d.obj) resolve({ k: d.obj.kills || 0, d: d.obj.deaths || 0, dur: d.obj.duration || 0 });
              else reject(new Error(d.error || "解析失败"));
            };
            w.onerror = () => { clearTimeout(timer); try { w.terminate(); } catch (e) {} fb(); };
            try {
              const copy = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
              w.postMessage({ stats: true, buf: copy }, [copy]);
            } catch (e) { clearTimeout(timer); try { w.terminate(); } catch (e2) {} fb(); }
          };
          x.onerror = () => reject(new Error("读取失败"));
          x.send();
        });
      }
      function pumpStats(list: Rec[]) {
        const todo = list.filter((r) => !statsCache[statKey(r)]);
        if (!todo.length) return;
        if (statsNative) return;
        // 优先：Java 后台线程解析 + 通知栏进度（可切后台挂机）
        if (Android.statsScan) {
          statsNative = true;
          statsLast = Date.now();
          try { Android.statsScan(JSON.stringify(todo.map((r) => ({ path: r.path, key: statKey(r) })))); }
          catch (e) { statsNative = false; }
          return;
        }
        if (statsRunning) return;
        statsRunning = true;
        let i = 0;
        const step = () => {
          if (view !== "stats") { statsRunning = false; return; }
          if (i >= todo.length) { statsRunning = false; if (view === "stats") renderStats(); return; }
          const r = todo[i];
          const done = (c: any) => {
            statsCache[statKey(r)] = c || { err: 1 };
            statsSave();
            i++;
            if (view === "stats") renderStats();
            setTimeout(step, 0);
          };
          readStatsFor(r).then(done, () => done(null));
        };
        step();
      }
      // 原生统计扫描看门狗：15s 无任何回调（Java 线程忙/回调丢失）→ 复位，下次渲染重新发起
      setInterval(() => {
        if (statsNative && statsLast && Date.now() - statsLast > 15000) {
          statsNative = false;
          if (view === "stats") renderStats();
        }
      }, 3000);
      function renderStats() {
        syncHomeBack();
        const all = records || [];
        // 账号分组：meta.own = 账号 uid
        const accMap = new Map<string, { uid: string; name: string; n: number }>();
        for (const r of all) {
          const uid = String(r.own || 0);
          if (!uid || uid === "0") continue;
          let a = accMap.get(uid);
          if (!a) { const o: any = ownerOf(r); a = { uid, name: o ? o.name : "", n: 0 }; accMap.set(uid, a); }
          a.n++;
          if (!a.name) { const o: any = ownerOf(r); if (o && o.name) a.name = o.name; }
        }
        const accs = [...accMap.values()].sort((x, y) => y.n - x.n);
        if (statAcc !== "all" && !accMap.has(statAcc)) statAcc = "all";
        const accFiltered = all.filter((r) => statAcc === "all" || String(r.own || 0) === statAcc);
        // 角色分组（主角玩的角色，来自 meta.players）
        const roleMap = new Map<string, { role: string; name: string; n: number }>();
        for (const r of accFiltered) {
          const o: any = ownerOf(r);
          const role = String((o && o.role) || 0);
          if (!role || role === "0") continue;
          let it = roleMap.get(role);
          if (!it) { it = { role, name: roleName(role), n: 0 }; roleMap.set(role, it); }
          it.n++;
        }
        const roles = [...roleMap.values()].sort((x, y) => y.n - x.n);
        if (statRole !== "all" && !roleMap.has(statRole)) statRole = "all";
        const list = accFiltered.filter((r) => {
          if (statRole !== "all") {
            const o: any = ownerOf(r);
            if (String((o && o.role) || 0) !== statRole) return false;
          }
          return statInRange(r.mtime || 0, statRange);
        });
        const rows: any[] = [];
        let pend = 0, bad = 0;
        for (const r of list) {
          const c = statsCache[statKey(r)];
          if (!c) { pend++; continue; }
          if (c.err) { bad++; continue; }
          if (statKill !== "all" && (c.k || 0) < Number(statKill)) continue;
          rows.push({ r, c });
        }
        // c.dur 来自 rcd 解析（毫秒），r.dur 来自 Java meta（游戏秒）→ 统一成游戏秒
        const sum = rows.reduce((a, x) => { a.k += x.c.k || 0; a.d += x.c.d || 0; a.dur += x.c.dur ? x.c.dur / 1000 : x.r.dur || 0; return a; }, { k: 0, d: 0, dur: 0 });
        const n = rows.length;
        const kd = n ? (sum.d > 0 ? (sum.k / sum.d).toFixed(2) : sum.k > 0 ? sum.k.toFixed(2) : "0.00") : "—";
        const avgDur = n ? Math.round(sum.dur / n) : 0;
        const killOpts = [["all", "全部"], ["1", "≥1 杀（屏蔽 0 杀）"], ["2", "≥2 杀"], ["3", "≥3 杀"], ["4", "≥4 杀"], ["5", "≥5 杀"]];
        const killChips = '<div class="chips" id="killChips">' +
          killOpts.map(([v, lb]) => '<button class="chip ' + (statKill === v ? "active" : "") + '" data-kill="' + v + '" type="button">' + lb + "</button>").join("") +
          "</div>";
        const accChips = '<div class="chips" id="accChips">' +
          '<button class="chip ' + (statAcc === "all" ? "active" : "") + '" data-acc="all" type="button">全部账号（' + all.length + '）</button>' +
          accs.map((a) => '<button class="chip ' + (statAcc === a.uid ? "active" : "") + '" data-acc="' + esc(a.uid) + '" type="button">' + esc(a.name || "账号" + a.uid) + '（' + a.n + '）</button>').join("") +
          "</div>";
        const roleChips = '<div class="chips" id="roleChips">' +
          '<button class="chip ' + (statRole === "all" ? "active" : "") + '" data-strole="all" type="button">全部角色（' + accFiltered.length + '）</button>' +
          roles.map((rr) => '<button class="chip ' + (statRole === rr.role ? "active" : "") + '" data-strole="' + esc(rr.role) + '" type="button">' + esc(rr.name) + '（' + rr.n + '）</button>').join("") +
          "</div>";
        const rangeOpts = [["all", "全部时间"], ["today", "今天"], ["d3", "近3天"], ["d7", "近7天"], ["d30", "近30天"]];
        const rangeChips = '<div class="chips" id="rangeChips">' +
          rangeOpts.map(([v, lb]) => '<button class="chip ' + (statRange === v ? "active" : "") + '" data-range="' + v + '" type="button">' + lb + "</button>").join("") +
          "</div>";
        const accLabel = statAcc === "all" ? "全部账号" : (accMap.get(statAcc)?.name || "账号" + statAcc);
        const roleLabel = statRole === "all" ? "全部角色" : (roleMap.get(statRole)?.name || roleName(statRole));
        const rangeLabel = (({ all: "全部时间", today: "今天", d3: "近3天", d7: "近7天", d30: "近30天" }) as Record<string, string>)[statRange] || "全部时间";
        const killLabel = statKill === "all" ? "全部击杀" : "≥" + statKill + " 杀";
        const filterBar = '<button class="st-filter" id="statFilterBtn" type="button"><span>筛选：' + esc(accLabel) + " · " + esc(roleLabel) + " · " + esc(rangeLabel) + " · " + esc(killLabel) + '</span><em>' + (statOpen ? "收起 ▴" : "展开 ▾") + "</em></button>";
        const filterPanel = statOpen
          ? '<div class="st-panel"><div class="st-sub">账号</div>' + accChips + '<div class="st-sub">角色</div>' + roleChips +
            '<div class="st-sub">时间</div>' + rangeChips + '<div class="st-sub">击杀</div>' + killChips + "</div>"
          : "";
        const cards =
          '<div class="st-hero">' +
          '<div class="st-hero-k"><small>总击杀</small><b>' + sum.k + "</b><em>场均 " + (n ? (sum.k / n).toFixed(1) : "—") + " 杀</em></div>" +
          '<div class="st-hero-s"><div><span>KD</span><b>' + kd + '</b></div><div><span>对局</span><b>' + n + "</b></div></div></div>" +
          '<div class="st-minis">' +
          '<div class="st-mini"><b>' + sum.d + "</b><small>总死亡</small></div>" +
          '<div class="st-mini"><b>' + (n ? (sum.k / n).toFixed(1) : "—") + "</b><small>场均击杀</small></div>" +
          '<div class="st-mini"><b>' + (avgDur ? fmtReal(avgDur) : "—") + "</b><small>平均时长</small></div>" +
          "</div>";
        const prog = pend
          ? '<div class="st-prog" id="statProg">正在后台解析录像（' + rows.length + "/" + list.length + "）… 可切到后台挂机，通知栏有进度</div>"
          : bad ? '<div class="st-prog" id="statProg">' + bad + " 个录像不支持/解析失败（已跳过）</div>" : '<div class="st-prog" id="statProg"></div>';
        rows.sort((a, b) => (b.r.mtime || 0) - (a.r.mtime || 0));
        // 按日期分组
        const groups: any[] = [];
        for (const row of rows) {
          const dk = dateKey(row.r.mtime);
          let g = groups[groups.length - 1];
          if (!g || g.day !== dk) { g = { day: dk, rows: [] }; groups.push(g); }
          g.rows.push(row);
        }
        const listHtml = groups.map((g) => {
          const dayRows = g.rows.map(({ r, c }: any) => {
            const o: any = ownerOf(r);
            const kdRow = c.d ? ((c.k || 0) / c.d).toFixed(1) : String(c.k || 0);
            const gsec = c.dur ? c.dur / 1000 : r.dur || 0;
            const ic = o && o.role ? roleIcon(o.role) : "";
            const fname = esc(String(r.name).replace(/\.rcd$/i, ""));
            const head = o ? esc(roleName(o.role)) + " · " + esc(o.name) : fname;
            return '<button class="st-it" data-path="' + esc(r.path) + '" type="button">' +
              '<span class="st-av">' + (ic ? '<img src="' + ic + '" alt="" />' : "<i>" + esc((o ? roleName(o.role) : "?").slice(0, 1)) + "</i>") + "</span>" +
              '<span class="st-tx"><b>' + head + "</b><small>" + fmtTime(r.mtime) + (gsec ? " · 时长 " + fmtReal(gsec) : "") + " · " + fname + "</small></span>" +
              '<span class="st-num"><b>' + (c.k || 0) + '</b><small>杀 ' + (c.d || 0) + ' 死</small><em>KD ' + kdRow + "</em></span>" +
              "</button>";
          }).join("");
          return '<div class="st-day"><span>' + esc(g.day) + "</span><em>" + g.rows.length + " 局</em></div>" + dayRows;
        }).join("");
        $("app").innerHTML =
          '<div class="st-top"><h2>数据统计</h2><small>自动解析全部录像 · 可切后台挂机</small></div>' +
          cards + filterBar + filterPanel + prog +
          (rows.length ? '<div class="st-sec">对局列表<em>' + rows.length + " 局</em></div>" + listHtml : pend ? "" : '<div class="empty">还没有符合条件的录像</div>') +
          '<div class="hint" style="font-size:11px;color:#6f8298;text-align:center;margin-top:14px">击杀 = 造成对方阵亡的次数 · KD = 总击杀 / 总死亡 · 点一条先选「更多面板」或「查看回放」</div>';
        // 恢复/记录横向滚动位置（避免解析刷新时名单"闪回"）
        const bindScroll = (id: string, key: "acc" | "role" | "range" | "kill") => {
          const el = $(id);
          if (!el) return;
          el.scrollLeft = statScroll[key];
          el.onscroll = () => { statScroll[key] = el.scrollLeft; };
        };
        bindScroll("accChips", "acc");
        bindScroll("roleChips", "role");
        bindScroll("rangeChips", "range");
        bindScroll("killChips", "kill");
        const fb = $("statFilterBtn");
        if (fb) fb.onclick = () => { statOpen = !statOpen; renderStats(); };
        $("app").querySelectorAll(".chip[data-kill]").forEach((b: any) => {
          b.onclick = () => { statKill = b.dataset.kill; renderStats(); };
        });
        $("app").querySelectorAll(".chip[data-acc]").forEach((b: any) => {
          b.onclick = () => { statAcc = b.dataset.acc; statRole = "all"; renderStats(); };
        });
        $("app").querySelectorAll(".chip[data-strole]").forEach((b: any) => {
          b.onclick = () => { statRole = b.dataset.strole; renderStats(); };
        });
        $("app").querySelectorAll(".chip[data-range]").forEach((b: any) => {
          b.onclick = () => { statRange = b.dataset.range; renderStats(); };
        });
        $("app").querySelectorAll(".st-it[data-path]").forEach((b: any) => {
          b.onclick = () => {
            const path = b.dataset.path;
            const hit = rows.find((x) => x.r.path === path);
            const r = (hit && hit.r) || recordMap.get(path) || all.find((x) => x.path === path);
            if (r) openStatDialog(r, hit ? hit.c : statsCache[statKey(r)] || { k: 0, d: 0, dur: 0 });
          };
        });
        pumpStats(list);
      }

      // 点战绩：先弹确认框 → 更多分析（玻璃面板）或 查看回放
      function openStatDialog(r: Rec, c: any) {
        const old = document.getElementById("statModal");
        if (old) old.remove();
        const o: any = ownerOf(r);
        const gsec = c.dur ? c.dur / 1000 : r.dur || 0;
        const kd = c.d ? ((c.k || 0) / c.d).toFixed(2) : String(c.k || 0);
        const el = document.createElement("div");
        el.id = "statModal";
        el.className = "st-modal";
        el.innerHTML =
          '<div class="st-mcard">' +
          '<div class="st-mtitle">对局战绩</div>' +
          '<div class="st-mgrid">' +
          "<span><b>" + (c.k || 0) + "</b>击杀</span><span><b>" + (c.d || 0) + "</b>死亡</span><span><b>" + kd + "</b>KD</span>" +
          "<span><b>" + (gsec ? fmtReal(gsec) : "—") + "</b>时长</span></div>" +
          '<div class="st-mmeta">' + dateKey(r.mtime) + " " + fmtTime(r.mtime) + (o ? " · " + esc(o.name) + " · " + roleName(o.role) : "") + "</div>" +
          '<div class="st-mbtns">' +
          '<button type="button" class="st-mbtn ghost" id="stCancel">取消</button>' +
          '<button type="button" class="st-mbtn ghost" id="stMoreBtn">更多分析 ▾</button>' +
          '<button type="button" class="st-mbtn" id="stReplay">查看回放</button>' +
          "</div></div>";
        document.body.appendChild(el);
        const close = () => { try { el.remove(); } catch (e) {} };
        el.onclick = (e) => { if (e.target === el) close(); };
        $("stCancel").onclick = close;
        $("stReplay").onclick = () => {
          close();
          location.href = "index.html?path=" + encodeURIComponent(r.path);
        };
        $("stMoreBtn").onclick = () => {
          close();
          location.href = "index.html?path=" + encodeURIComponent(r.path) + "&analysis=1";
        };
      }

      // 系统返回键 / 左滑返回：先收弹层 → 复盘回工具箱 → 其余交回系统
      window.czrBack = function () {
        try {
          const sm = document.getElementById("statModal");
          if (sm) { try { sm.remove(); } catch (e) {} return true; }
          const shw = $("sheetWrap");
          if (shw && !shw.hidden) { closeSheetAnimated(); return true; }
          const sw = $("settingsWrap");
          if (sw && !sw.hidden) { closeSettings(); return true; }
          const spw = $("sponsorWrap");
          if (spw && !spw.hidden) {
            const sb = $("spClose");
            if (sb && sb.disabled) return true;
            closeSponsor();
            return true;
          }
          const nw = $("noticeWrap");
          if (nw && !nw.hidden) { nw.hidden = true; return true; }
          const uw = $("updateWrap");
          if (uw && !uw.hidden) {
            let forced = false;
            try { forced = !!localStorage.getItem("czr_force_update"); } catch (e) {}
            if (!forced) uw.hidden = true;
            return true;
          }
          if (view === "replay") { setView("home"); return true; }
          if (view === "stats") { setView("home"); return true; }
          if (view === "init") { setView("home"); return true; }
        } catch (e) {}
        return false;
      };
      window.addEventListener("hashchange", () => {
        try {
          const hv = String(location.hash || "").replace(/^#/, "");
          if (["home", "replay", "stats", "init"].indexOf(hv) >= 0 && hv !== view) setView(hv);
        } catch (e) {}
      });
      const GITHUB_URL = "https://github.com/fgnb520/czr-toolbox";
      try {
        $("settingsBtn").onclick = openSettings;
        $("setStar").onclick = () => { closeSettings(); openLink(GITHUB_URL); };
        $("settingsClose").onclick = closeSettings;
        $("settingsWrap").onclick = (e: any) => { if (e.target === $("settingsWrap")) closeSettings(); };
        $("setNotice").onclick = () => { closeSettings(); openNotice(); };
        $("setSponsor").onclick = () => { closeSettings(); openSponsor(false); };
        $("setPerm").onclick = () => { closeSettings(); manualInit = true; setView("init"); };
        $("setAi").onclick = () => { closeSettings(); openAiDoc(); };
        $("setUpdate").onclick = () => { closeSettings(); checkUpdate(true); };
        $("setHot").onclick = () => { closeSettings(); checkHot(true); };
        $("setHotClear").onclick = () => {
          confirmDlg("还原内置界面", "将删除已下载的热更新文件，恢复内置界面并重新加载。确定？", () => {
            if (typeof Android !== "undefined" && Android.clearHot) { Android.clearHot(); toast("已还原内置界面"); }
          }, "还原");
        };
        $("setPlugins").onclick = () => { closeSettings(); openPlugins(); };
        $("setDouyin").onclick = () => { closeSettings(); openLink(noticeCfg().link); };
        $("setBg").onclick = () => $("setBgFile").click();
        $("setLogo").onclick = () => $("setLogoFile").click();
        $("setBgFile").onchange = (e: any) => pickThemeImage(e.target.files && e.target.files[0], "bg");
        $("setLogoFile").onchange = (e: any) => pickThemeImage(e.target.files && e.target.files[0], "logo");
        $("setBgClear").onclick = () => confirmDlg("清除背景图", "确定清除自定义背景图？", () => { const th = getTheme(); th.bg = ""; saveTheme(th); applyTheme(); renderSettings(); toast("已清除背景图"); }, "清除");
        $("setLogoClear").onclick = () => confirmDlg("恢复默认图标", "确定恢复默认图标？", () => { const th = getTheme(); th.logo = ""; saveTheme(th); applyTheme(); renderSettings(); toast("已恢复默认图标"); }, "恢复");
        const bgSlider = (id: string, key: string, fmt?: any) => {
          const el = $(id);
          if (!el) return;
          const lab = $(id + "Val");
          const showVal = () => { if (lab) lab.textContent = key === "bgDim" ? (+el.value || 0) + "%" : String(+el.value || 0); };
          // 拖动时只改内存值 + 立即预览（不逐帧 JSON.stringify/重建弹窗）；松手(change)才落盘
          el.oninput = () => {
            const th = getTheme();
            th[key] = +el.value || 0;
            applyTheme();
            showVal();
          };
          el.onchange = () => {
            const th = getTheme();
            th[key] = +el.value || 0;
            saveTheme(th);
            applyTheme();
          };
        };
        bgSlider("bgBlur", "bgBlur");
        bgSlider("bgDim", "bgDim");
        bgSlider("bgFrost", "bgFrost");
        $("setReset").onclick = () => confirmDlg("恢复默认外观", "将重置主题色、背景图、图标与模糊/暗度设置。确定？", () => { saveTheme({ accent: "gold", bg: "", logo: "", bgBlur: 0, bgDim: 55, bgFrost: 0 }); applyTheme(); renderSettings(); toast("已恢复默认外观"); }, "恢复默认");
      } catch (e) {}
      // ---------------- AI 操控接口 / AI 鉴挂接口 / 科普 ----------------
      function copyText(t: string) {
        const fallback = () => {
          try {
            const ta = document.createElement("textarea");
            ta.value = t; document.body.appendChild(ta); ta.select();
            const ok = document.execCommand("copy"); ta.remove();
            toast(ok ? "已复制" : "复制失败");
          } catch (e) { toast("复制失败"); }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(t).then(() => toast("已复制"), () => fallback());
            return;
          }
        } catch (e) {}
        fallback();
      }
      const AI_GUIDE = "# 浮光超自然工具箱 · AI 理解文档（给 AI 看的总说明书）\n\n> 目的：让任何 AI 读完这一篇就能 **调用接口 / 读全部数据 / 写插件 / 写主题**。\n> 相关：`docs/AI接口.md`（接口细表）、`docs/插件开发.md`（插件开发）、`plugins/README.md`（投稿审核）、`themes/README.md`（主题投稿）。\n\n---\n\n## 1. 应用是什么（30 秒版）\nAndroid WebView 工具箱（包名 `com.czr.replay`），页面与脚本都在 APK 的 `assets/3d/` 里：\n| 页面 | 文件 | 脚本入口 | 作用 |\n|---|---|---|---|\n| 工具箱 | `list.html` | `js/list.js` | 首页 / 回放列表 / 数据统计 / 权限检查 / 设置 / 公告 / 插件市场 / 热更新 |\n| 3D 回放 | `index.html` | `player.js` + `analysis.js` + … | 录像 3D 还原、瞄准射线、准星牵引、鉴挂分析 |\n| 资料库 | `codex.html` | `js/codex.js` | 角色皮肤 3D 模型 / 动作 |\nUI 样式全部独立文件：`ui/list.css`（工具箱基础）、`ui/github-glass.css`（默认 GitHub Glass 主题）、`ui.css`（3D 页）、`loadout.css`。**换肤 = 覆盖这些 CSS**。\n两端桥梁：Java `Android` 对象（fetchText / appVersion / hotId / applyHot / downloadUpdate / installUpdate / …）。\n\n## 2. AI 接口（window.CZR_AI，直接语义调用，不是模拟点击）\n\n### 工具箱页（list）\n```js\nCZR_AI.state()                 // {page, view, ready, records, statsCached}\nCZR_AI.data()                  // 全量快照：view/ready/prefs/records[]/stats/statsCount/plugins[]/theme/hotId\nCZR_AI.setView(v)              // \"home\" | \"replay\" | \"stats\" | \"init\"\nCZR_AI.openReplay(path,{analysis:true})\nCZR_AI.stats()                 // 统计缓存\nCZR_AI.buttons()               // 所有按钮：[{id,text,hidden}]\nCZR_AI.click(id)               // 真实点击某个按钮（辅助）\nCZR_AI.toast(msg)\nCZR_AI.openDocs() / openPlugins() / checkHot(manual)\nCZR_AI.plugins()               // 已装插件 [{id,enabled,installed}]\nCZR_AI.testPlugin(code)        // 沙箱试跑插件 → {ok,error}\nCZR_AI.installPlugin({id,code})/removePlugin(id)/setPluginEnabled(id,on)/runPlugin(id)\nCZR_AI.setTheme(css)/clearTheme()/themes()   // UI 美化\n```\n\n### 3D 回放页（index）\n```js\nCZR_AI.data()      // {ready,duration,players[],alerts,shots,damages,events,report, ...state}\nCZR_AI.state()     // 当前时间/速度/模式/选中玩家\nCZR_AI.players()   // [{e,uid,name,role,team}]\nCZR_AI.alerts()    // 告警：aim/pitch_limit/bag_swap/interval/melee_range\nCZR_AI.damages(n) / shots(n) / events(n)   // 明细（n=最近n条）\nCZR_AI.cheatReport()   // 鉴挂 JSON：czr-ai-cheat-v1 {players[],alerts[{certain,...}],flags[{type,e,name,detail}]}\nCZR_AI.seek(ms)/play()/pause()/setSpeed(x)/setMode(mode)/select(e)\nCZR_AI.nextFight()/prevFight()/gotoFight(i)/openAnalysis()/analysis()\nCZR_AI.set(key,val)   // 直接改显示设置（aimBeam/namePitch/nameHeld/nameInv/aimGuide/aimGuideColor/...）\n```\n\n### 资料库（codex）\n```js\nCZR_AI.state() / openRole(id) / toList() / exitFull()\n```\n\n## 3. 插件怎么写（AI 造插件流程）\n插件 = 一段 JS，运行在工具箱页，注入 `API`：\n| API | 说明 |\n|---|---|\n| `API.AI` | 即 `window.CZR_AI`（上面全部接口） |\n| `API.toast(text)` | 提示 |\n| `API.addButton(label, onClick)` | 左下角插件栏加按钮 |\n| `API.setTheme(css)` / `API.clearTheme()` | 换肤（CSS 注入 `<style id=\"czrUiThemeCss\">`，存 localStorage `czr_ui_theme`） |\n| `API.storage.get(k)` / `set(k,v)` | 插件私有存储（带 id 隔离） |\n| `API.version` | 1 |\n\n最小示例：\n```js\nAPI.addButton(\"可疑玩家\", () => {\n  const r = API.AI.data && API.AI.data();\n  API.toast(\"录像 \" + (r.records || []).length + \" 条\");\n});\n```\nAI 现场生成 → 验证 → 安装：\n```js\nconst code = `API.addButton(\"我的按钮\", () => API.toast(\"hi\"));`;\nCZR_AI.testPlugin(code);                       // {ok:true}\nCZR_AI.installPlugin({ id: \"my-btn\", code });  // 存 localStorage + 启用（刷新后出现在左下角插件栏）\n```\n存储键：`czr_plugin_code_<id>`（源码）、`czr_plugin_on`（{id:true}）。\n\n## 4. 主题怎么改（UI 美化插件）\n- 基础：`ui/list.css`（工具箱）/ `ui.css`（3D 页）；默认主题 `ui/github-glass.css` 后加载。\n- 换肤只需 `API.setTheme(\"...css...\")`（或 `CZR_AI.setTheme`），覆盖变量与类即可：\n  - 颜色变量：`--gold`, `--gold-rgb`, `--gold-soft`, `--gold-text` 等\n  - 主要类：`.h3-top/.h3-logo/.h3-tt/.h3-ver`（首页头部）、`.home-notice`（公告条）、`.h3-feature/.h3-cell`（功能卡）、`.settings-panel/.set-row/.set-sec`（设置抽屉）、`.st-modal/.st-card`（弹窗）、`.toast`\n- 一键 GitHub Glass 默认主题即 `ui/github-glass.css`（可整份覆盖）。\n- 投稿：`themes/<id>.css` + `plugins/<id>/plugin.js` 里 `API.setTheme(...)`，按 `themes/README.md` 提 PR。\n\n## 5. 热更新 / 版本 / 安装接口（JS 可调）\n- `Android.appVersion()` → `{code,name}`；`Android.hotId()` → 热更 id 字符串\n- `Android.applyHot(url, sha256, id, name)`：下载 zip → 校验 → 解压 `files/hot/` → 覆盖 `/android_asset/3d/*` → reload\n- `Android.clearHot()`：还原内置\n- `Android.downloadUpdate(url, name, sha256)`：前台服务 6 线程分片下载 + 通知栏进度\n- `Android.installUpdate(sha256)`：用 `ApkProvider(content://com.czr.replay.apkprovider)` 拉起系统安装器\n- `CZR_AI.checkHot(manual)`、`CZR_AI.openPlugins()`\n\n## 6. 页面按钮 id 速查（给 AI 联动用）\n- 工具箱通用：`homeBack` `refresh` `settingsBtn` `fnReplay` `fnStats` `fnCodex` `hnFollow` `homeStar`\n- 设置：`settingsClose` `setNotice` `setPerm` `setAi` `setUpdate` `setHot` `setHotClear` `setPlugins` `setDouyin` `setSwatches` `setBg` `setLogo` `setBgClear` `setLogoClear` `setReset` `stGlass` `stDockHeader` `stDockBottom` `stDockReset`\n- 更新弹窗：`updGo` `updLater` `updSkip`\n- 3D 回放：`immersive` `analysis` `styleBtn` `stats` `help` `game` `play` `back` `forward` `stepBack` `stepFwd` `speed` `speedBtn` `prev` `next` `displayBtn` `loop` `names` `sound` `shot` `wide` `full` `reset` `labelBtn` `exitImmersive` `events` `sideDockToggle`\n\n## 7. 写插件/主题的红线（审核会看）\n- 必须写清 **用途 desc**；代码可读、不混淆；≤ 200KB；不引外部网络资源\n- 不读取与用途无关的数据、不上传用户数据、不改系统设置、不破坏按钮/弹窗\n- 主题 CSS 不得隐藏弹窗、不得遮挡关键按钮\n- 提交路径：`plugins/<id>/plugin.js` + `meta.json` + 在 `plugins/index.json` 追加条目（`verified:false`），提 PR；审核通过才会标 ✔已审核\n";
      const AI_GUIDE_URL = "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/docs/AI%E7%90%86%E8%A7%A3%E6%96%87%E6%A1%A3.md";
      const AI_MUST_READ = "【必读·规定】任何被链接到本应用的 AI 必须先完整阅读《浮光超自然工具箱 · AI 理解文档》（下面粘贴全文，或在线 " + AI_GUIDE_URL + "），了解接口与规则后再操作/制作插件。\n\n";
      const AI_PROMPT_CTRL = AI_MUST_READ + "你是浮光超自然工具箱的 AI 操作员。页面暴露了 window.CZR_AI 接口：\n" +
        "· 工具箱（list 页）：state() / setView('home'|'replay'|'stats') / openReplay(path,{analysis:true}) / stats() / toast(text)\n" +
        "· 3D 回放页：state() / seek(ms) / play() / pause() / setSpeed(x) / setMode('third'|'first'|'map'|'free') / select(玩家e或名字) / nextFight() / prevFight() / gotoFight(i) / openAnalysis() / analysis() / cheatReport()\n" +
        "· 资料库（codex）：state() / openRole(id) / toList()\n" +
        "先 state() 确认当前页面，再按步骤调用并读返回值，不要猜数据。";
      const AI_PROMPT_CHEAT = AI_MUST_READ + "这是《超自然行动组》的回放分析数据（format=czr-ai-cheat-v1；ready=false 时字段为空）。字段：players[] 每名玩家 shots/hits/hitRate(%)/dmg/kills/deaths/dist/alerts；alerts[] 每条 {t,kind,certain,shooter,name,weapon,angle?,pitch?,dt?,minMs?,dist?,limit?,item?,prevItem?}，kind=bag_swap(腰包异常换装·绝对)/pitch_limit(视角解限，certain=持续≥80°)/aim(静默自瞄·弹道偏离视角)/interval(射速异常)/melee_range(近战距离异常)；flags[] 每条 {type,e,name,detail}（type=certain_cheat 表示绝对）。请综合判断可疑玩家排名、依据（引用数值/时间）、可信度（高/中/低）、需人工复核点；不要只看命中率，注意样本量。";
      function openAiDoc() {
        const old = document.getElementById("statModal");
        if (old) old.remove();
        const el = document.createElement("div");
        el.id = "statModal"; el.className = "st-modal";
        el.innerHTML =
          '<div class="st-mcard" style="width:min(430px,94vw)">' +
            '<div class="st-mtitle">AI 接口 · 科普</div>' +
            '<div style="margin:2px 0 8px;padding:8px 10px;border-radius:10px;border:1px solid rgba(56,139,253,.4);background:rgba(56,139,253,.12);font-size:11.5px;line-height:1.6;color:#9ecbff">' +
              '📌 规定：任何被链接的 AI 必须先读《AI 理解文档》。点下面「复制给 AI（含文档全文）」把文档+提示词一起发给它。' +
            '</div>' +
            '<div style="max-height:50vh;overflow-y:auto;font-size:12px;line-height:1.75;color:#cfe0f1;padding:4px 2px">' +
              '<b style="color:var(--gold-text)">① AI 操控接口 window.CZR_AI</b><br>' +
              '每个页面的 JS 里都挂了 <code>window.CZR_AI</code>，AI/脚本可直接调：<br>' +
              '· 工具箱（list）：state() / setView("home"|"replay"|"stats") / openReplay(path,{analysis:true}) / stats() / toast(text)<br>' +
              '· 回放（index）：state() / seek(ms) / play() / pause() / setSpeed(x) / setMode("third"|"first"|"map"|"free") / select(e或名字) / nextFight() / prevFight() / gotoFight(i) / openAnalysis() / analysis() / cheatReport()<br>' +
              '· 资料库（codex）：state() / openRole(id) / toList()<br>' +
              '· URL 直达：index.html?path=录像路径（加 &amp;analysis=1 自动开分析面板）<br><br>' +
              '<b style="color:var(--gold-text)">② AI 鉴挂接口 cheatReport()</b><br>' +
              '回放页 <code>CZR_AI.cheatReport()</code> 返回 JSON（format=czr-ai-cheat-v1）：<br>' +
              '· players[]：name / team / shots / hits / hitRate / dmg / kills / deaths / dist / alerts<br>' +
              '· alerts[]：bag_swap（腰包异常换装·绝对）、pitch_limit（视角解限，持续≥80° 才标 certain）、aim（静默自瞄·弹道偏离视角）、interval（射速异常）、melee_range（近战距离异常）→ 时间 / 玩家 / 数值<br>' +
              '· flags[]：规则提示（命中率≥75% 且开火≥30 次；有规则告警）<br>' +
              '· 导出：回放 → 分析 →「AI 鉴挂」→ 保存 JSON 到 Download/浮光AI/AI鉴挂-&lt;id&gt;.json<br><br>' +
              '<b style="color:var(--gold-text)">③ 怎么用（科普）</b><br>' +
              '1. 打开一局回放 → 分析 → AI 鉴挂 → 保存 JSON，把文件给 AI 让它判断<br>' +
              '2. 会脚本的可在页面控制台/自动化里直接调 window.CZR_AI（方法见上）<br>' +
              '3. 提示词可直接点下面的按钮复制<br>' +
              '<span style="color:#8ea1b6">说明：鉴挂数据只是录像采样统计 + 规则告警，供 AI/人工复核参考，不是封号依据。</span>' +
              '<details style="margin-top:10px"><summary style="cursor:pointer;color:var(--gold-text);font-size:12px">《AI 理解文档》全文（必读）</summary>' +
              '<pre style="white-space:pre-wrap;font-size:11px;line-height:1.65;color:#a9bacd;margin-top:6px">' + esc(AI_GUIDE) + '</pre></details>' +
            '</div>' +
            '<div class="st-mbtns">' +
              '<button type="button" class="st-mbtn ghost" id="aiClose">关闭</button>' +
              '<button type="button" class="st-mbtn ghost" id="aiCopyGuide">复制给 AI（含文档全文）</button>' +
              '<button type="button" class="st-mbtn ghost" id="aiCopyCtrl">复制操控提示词</button>' +
              '<button type="button" class="st-mbtn" id="aiCopyCheat">复制鉴挂提示词</button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(el);
        const close = () => { try { el.remove(); } catch (e) {} };
        el.onclick = (e) => { if (e.target === el) close(); };
        $("aiClose").onclick = close;
        $("aiCopyGuide").onclick = () => copyText(AI_MUST_READ + AI_PROMPT_CTRL.replace(AI_MUST_READ, "") + "\n\n====================\n" + AI_GUIDE);
        $("aiCopyCtrl").onclick = () => copyText(AI_PROMPT_CTRL);
        $("aiCopyCheat").onclick = () => copyText(AI_PROMPT_CHEAT);
      }
      // ---------------- 热更新（免安装，下载代码包覆盖界面/脚本） ----------------
      const HOT_URLS = [
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/hot.json",
        "https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/hot.json",
      ];
      let hotInfo: any = null, hotUrls: string[] = [], hotIdx = 0;
      (window as any).onHotResult = (ok: any, msg: any) => {
        if (ok) { try { toast("热更新已应用（" + msg + "）"); } catch (e) {} return; }
        if (hotInfo && hotIdx < hotUrls.length) {
          const u = hotUrls[hotIdx++];
          try { Android.applyHot(u, hotInfo.sha256, String(hotInfo.id), String(hotInfo.name || "")); return; } catch (e) {}
        }
        toast("热更新失败：" + msg);
      };
      function checkHot(manual?: boolean) {
        if (typeof Android === "undefined" || !Android.applyHot) { if (manual) toast("需要在 App 内使用"); return; }
        let idx = 0;
        const next = () => {
          if (idx >= HOT_URLS.length) { if (manual) toast("热更新检查失败（网络）"); return; }
          fetchText(HOT_URLS[idx++], (ok, text) => {
            if (!ok) return next();
            let info: any = null;
            try { info = JSON.parse(text); } catch (e) {}
            if (!info || !info.id || !info.sha256 || !info.urls || !info.urls.length) return next();
            let curId = "";
            try { curId = Android.hotId ? Android.hotId() : ""; } catch (e) {}
            if (String(info.id) === String(curId)) { if (manual) toast("热更新已是最新（" + (info.name || info.id) + "）"); return; }
            hotInfo = info; hotUrls = info.urls.slice(); hotIdx = 0;
            toast("发现热更新 " + (info.name || "") + "，开始下载…");
            const u = hotUrls[hotIdx++];
            try { Android.applyHot(u, info.sha256, String(info.id), String(info.name || "")); }
            catch (e) { if (manual) toast("热更新失败"); }
          });
        };
        next();
      }
      (window as any).checkHot = checkHot;
      setTimeout(() => { try { checkHot(false); } catch (e) {} }, 2600);

      // ---------------- 插件市场（用户插件，经仓库审核后上架） ----------------
      const PLUGIN_INDEX_URLS = [
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/plugins/index.json",
        "https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/plugins/index.json",
      ];
      const pluginOn = () => { try { return JSON.parse(localStorage.getItem("czr_plugin_on") || "{}"); } catch (e) { return {} as any; } };
      const pluginSaveOn = (m: any) => { try { localStorage.setItem("czr_plugin_on", JSON.stringify(m)); } catch (e) {} };
      const pluginCode = (id: string) => { try { return localStorage.getItem("czr_plugin_code_" + id) || ""; } catch (e) { return ""; } };
      const pluginBar = () => {
        let el = document.getElementById("pluginBar");
        if (!el) { el = document.createElement("div"); el.id = "pluginBar"; document.body.appendChild(el); }
        return el;
      };
      // ---- UI 美化插件（CSS 覆盖层）：可上传到仓库 themes/，也可由插件/ AI 直接注入 ----
      function applyUiTheme(css: string, remember?: boolean) {
        let st = document.getElementById("czrUiThemeCss") as any;
        if (!st) {
          st = document.createElement("style");
          st.id = "czrUiThemeCss";
          document.head.appendChild(st);
        }
        st.textContent = String(css || "");
        if (remember !== false) {
          try { localStorage.setItem("czr_ui_theme", String(css || "")); } catch (e) {}
        }
      }
      function clearUiTheme() {
        const st = document.getElementById("czrUiThemeCss");
        if (st && st.parentNode) st.parentNode.removeChild(st);
        try { localStorage.removeItem("czr_ui_theme"); } catch (e) {}
      }
      try {
        const saved = localStorage.getItem("czr_ui_theme");
        if (saved) applyUiTheme(saved, false);
      } catch (e) {}
      (window as any).CZR_UI_THEME = { apply: applyUiTheme, clear: clearUiTheme };

      function runPlugin(id: string) {
        const code = pluginCode(id);
        if (!code) return;
        const API = {
          version: 1,
          AI: (window as any).CZR_AI,
          toast: (m: any) => toast(String(m || "")),
          setTheme: (css: string) => { applyUiTheme(String(css || "")); },
          clearTheme: () => { clearUiTheme(); },
          addButton: (label: string, onClick: any) => {
            const b = document.createElement("button");
            b.type = "button"; b.textContent = String(label || "插件");
            b.onclick = () => { try { onClick && onClick(); } catch (e) { toast("插件出错：" + e); } };
            pluginBar().appendChild(b);
          },
          storage: {
            get: (k: string) => { try { return localStorage.getItem("czr_plug_" + id + "_" + k); } catch (e) { return null; } },
            set: (k: string, v: any) => { try { localStorage.setItem("czr_plug_" + id + "_" + k, String(v)); } catch (e) {} },
          },
        };
        try { new Function("API", code)(API); } catch (e) { console.error("plugin " + id, e); }
      }
      function startPlugins() {
        const on = pluginOn();
        for (const id in on) if (on[id]) { try { runPlugin(id); } catch (e) {} }
      }
      startPlugins();
      function openPlugins() {
        const old = document.getElementById("plugModal");
        if (old) old.remove();
        const el = document.createElement("div");
        el.id = "plugModal";
        el.className = "st-modal";
        el.innerHTML =
          '<div class="st-card"><div class="st-head"><b>插件市场</b><button class="st-x" id="plugClose" type="button">✕</button></div>' +
          '<div class="st-body" id="plugBody">正在读取插件列表…</div></div>';
        document.body.appendChild(el);
        el.onclick = (e) => { if (e.target === el) el.remove(); };
        $("plugClose").onclick = () => el.remove();
        const body = $("plugBody");
        let idx = 0;
        const next = () => {
          if (idx >= PLUGIN_INDEX_URLS.length) { body.innerHTML = '<p class="ahint">读取插件列表失败（检查网络）</p>'; return; }
          fetchText(PLUGIN_INDEX_URLS[idx++], (ok, text) => {
            if (!ok) return next();
            let data: any = null;
            try { data = JSON.parse(text); } catch (e) {}
            if (!data || !data.plugins) return next();
            renderPlug(data.plugins);
          });
        };
        const renderPlug = (list: any[]) => {
          if (!list.length) { body.innerHTML = '<p class="ahint">还没有插件。欢迎按仓库 docs/插件开发.md 投稿！</p>'; return; }
          body.innerHTML = list.map((pl) => {
            const on = !!pluginOn()[pl.id];
            const has = !!pluginCode(pl.id);
            return '<div class="plug-item" style="padding:8px 2px;border-bottom:1px solid rgba(255,255,255,.08)">' +
              '<b>' + esc(pl.name || pl.id) + '</b> <span style="opacity:.6;font-size:11px">v' + esc(pl.version || "1") + ' · ' + esc(pl.author || "匿名") + (pl.verified ? ' · ✔已审核' : '') + '</span>' +
              '<div style="font-size:12px;opacity:.85;margin:3px 0">用途：' + esc(pl.desc || "（未填写用途，未审核）") + '</div>' +
              '<button type="button" data-pl="' + esc(pl.id) + '" data-act="' + (has ? (on ? "off" : "on") : "install") + '" class="st-btn" style="padding:4px 10px">' + (has ? (on ? "停用" : "启用") : "安装") + '</button>' +
              (has ? ' <button type="button" data-pl="' + esc(pl.id) + '" data-act="del" class="st-btn ghost" style="padding:4px 10px">卸载</button>' : '') +
              '</div>';
          }).join("");
          body.querySelectorAll("button[data-pl]").forEach((b: any) => {
            b.onclick = () => {
              const id = b.dataset.pl, act = b.dataset.act;
              const pl = list.find((x: any) => x.id === id) || {};
              if (act === "install") {
                fetchText(pl.url, (ok, code) => {
                  if (!ok || !code) { toast("下载插件失败"); return; }
                  try { localStorage.setItem("czr_plugin_code_" + id, code); } catch (e) {}
                  const m = pluginOn(); m[id] = true; pluginSaveOn(m);
                  toast("已安装插件：" + (pl.name || id) + "（刷新后生效）");
                  renderPlug(list);
                });
              } else if (act === "on" || act === "off") {
                const m = pluginOn(); m[id] = act === "on"; pluginSaveOn(m);
                toast(act === "on" ? "已启用（刷新后生效）" : "已停用（刷新后生效）");
                renderPlug(list);
              } else if (act === "del") {
                confirmDlg("卸载插件", "确定卸载插件「" + (pl.name || id) + "」？", () => {
                  try { localStorage.removeItem("czr_plugin_code_" + id); } catch (e) {}
                  const m = pluginOn(); delete m[id]; pluginSaveOn(m);
                  toast("已卸载"); renderPlug(list);
                }, "卸载");
              }
            };
          });
        };
        next();
      }
      (window as any).openPlugins = openPlugins;

      (window as any).CZR_AI = {
        version: 1,
        page: "list",
        state: () => ({
          page: "list",
          view,
          ready: ready(),
          records: (records || []).map((r) => ({ path: r.path, name: r.name, mtime: r.mtime, size: r.size, dur: r.dur || 0 })),
          statsCached: Object.keys(statsCache).length,
        }),
        setView: (v: string) => { try { setView(v); return true; } catch (e) { return false; } },
        openReplay: (path: string, opts?: any) => {
          location.href = "index.html?path=" + encodeURIComponent(path) + (opts && opts.analysis ? "&analysis=1" : "");
          return true;
        },
        stats: () => statsCache,
        toast: (m: string) => toast(String(m || "")),
        openDocs: () => openAiDoc(),
        checkHot: (manual?: boolean) => { try { checkHot(!!manual); return true; } catch (e) { return false; } },
        openPlugins: () => { try { openPlugins(); return true; } catch (e) { return false; } },
        buttons: () =>
          Array.from(document.querySelectorAll("button[id]")).map((b: any) => ({
            id: b.id,
            text: String(b.textContent || "").trim().slice(0, 24),
            hidden: !!b.hidden || b.offsetParent === null,
          })),
        click: (id: string) => {
          const b = document.getElementById(id) as any;
          if (!b) return false;
          try { b.click(); return true; } catch (e) { return false; }
        },
        // ---- 后台语义接口（直接读写数据 / 调内部函数，不依赖点按钮） ----
        data: () => ({
          view,
          ready: ready(),
          prefs: { role: filterRole, range, sort, scope },
          records: (records || []).map((r) => ({ path: r.path, name: r.name, dur: r.dur || 0, own: r.own || 0, players: (r.players || []).length, metaDone: !!r.metaDone })),
          statsCount: Object.keys(statsCache).length,
          stats: statsCache,
          plugins: Object.keys(pluginOn()).map((id) => ({ id, enabled: !!pluginOn()[id], installed: !!pluginCode(id) })),
          theme: getTheme(),
          hotId: (typeof Android !== "undefined" && Android.hotId) ? Android.hotId() : "",
        }),
        plugins: () => ({
          index: PLUGIN_INDEX_URLS,
          installed: Object.keys(pluginOn()).map((id) => ({ id, enabled: !!pluginOn()[id], installed: !!pluginCode(id) })),
        }),
        // 在沙箱里试跑插件代码（AI 造插件时先验证语法/运行是否报错）
        testPlugin: (code: string) => {
          try {
            new Function("API", String(code || ""))({
              version: 1,
              AI: (window as any).CZR_AI,
              toast: () => {},
              addButton: () => {},
              storage: { get: () => null, set: () => {} },
            });
            return { ok: true, error: "" };
          } catch (e: any) {
            return { ok: false, error: String(e && e.message ? e.message : e) };
          }
        },
        // AI 造好的插件直接装到本机（保存代码 + 启用）
        installPlugin: (pl: any) => {
          if (!pl || !pl.id || !pl.code) return false;
          try {
            localStorage.setItem("czr_plugin_code_" + pl.id, String(pl.code));
            const m = pluginOn();
            m[pl.id] = true;
            pluginSaveOn(m);
            return true;
          } catch (e) {
            return false;
          }
        },
        removePlugin: (id: string) => {
          try {
            localStorage.removeItem("czr_plugin_code_" + id);
            const m = pluginOn();
            delete m[id];
            pluginSaveOn(m);
            return true;
          } catch (e) {
            return false;
          }
        },
        setPluginEnabled: (id: string, on: boolean) => {
          const m = pluginOn();
          m[id] = !!on;
          pluginSaveOn(m);
          return true;
        },
        runPlugin: (id: string) => {
          try { runPlugin(String(id)); return true; } catch (e) { return false; }
        },
        // UI 美化：注入/清除整页 CSS（等价于一个 UI 主题插件；可用 API.setTheme 长期生效）
        setTheme: (css: string) => { applyUiTheme(String(css || "")); return true; },
        clearTheme: () => { clearUiTheme(); return true; },
        themes: () => [
          "ui/list.css（基础样式）",
          "ui/github-glass.css（默认主题，可被覆盖）",
          "插件里调用 API.setTheme(css) 即可长期生效（存 localStorage czr_ui_theme）",
        ],
      };
      applyTheme();
      render();
      export {};
