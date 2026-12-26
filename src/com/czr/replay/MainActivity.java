/*
 * 浮光超自然工具箱 —— Android 壳（WebView + JS Bridge + Shizuku / 更新服务）
 * 关键 Bridge（@JavascriptInterface）：status/scanRecordings/prep/saveRecording/shareHtml/saveImage/
 *   saveAiReport/saveSponsorApply（保存上榜申请到 Download/DSH-Go/赞赏申请/）/downloadUpdate/installUpdate/applyHot...
 * 注意：JS 只应通过 window.Android.* 调这里；新增桥接方法请写清用途注释。
 */
package com.czr.replay;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.content.pm.PackageManager;
import android.content.pm.ActivityInfo;
import android.Manifest;
import android.os.Environment;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.widget.EditText;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

import rikka.shizuku.Shizuku;

public class MainActivity extends Activity {
    public static MainActivity inst = null;
    public static volatile boolean fg = false;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private volatile String streamPath;
    private static final int REQ_FILE = 1001;
    private static final int REQ_FOLDER = 1002;
    private static final int REQ_SHIZUKU = 0;
    private static final String RECORD_GLOB =
        "/sdcard/Android/data/com.pi.czrxdfirst/files/Record/*/*.rcd";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        inst = this;
        try { getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); } catch (Throwable ignored) {}
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (u != null && "czr.local".equals(u.getHost())) return openRecording();
                // 热更新覆盖：/android_asset/3d/<rel> 若 files/hot/<rel> 存在则优先用热更文件
                try {
                    String p = u == null ? null : u.getPath();
                    if (p != null && p.startsWith("/android_asset/3d/")) {
                        WebResourceResponse hr = serveHot(p.substring("/android_asset/3d/".length()));
                        if (hr != null) return hr;
                    }
                } catch (Throwable ignored) {}
                return null;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                fileCallback = cb;
                try { startActivityForResult(params.createIntent(), REQ_FILE); return true; }
                catch (Exception e) { fileCallback = null; return false; }
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                                      final JsPromptResult result) {
                final EditText edit = new EditText(MainActivity.this);
                edit.setText(defaultValue == null ? "" : defaultValue);
                new AlertDialog.Builder(MainActivity.this)
                    .setTitle(message)
                    .setView(edit)
                    .setPositiveButton("确定", new android.content.DialogInterface.OnClickListener() {
                        @Override public void onClick(android.content.DialogInterface d, int w) {
                            result.confirm(edit.getText().toString());
                        }
                    })
                    .setNegativeButton("取消", new android.content.DialogInterface.OnClickListener() {
                        @Override public void onClick(android.content.DialogInterface d, int w) { result.cancel(); }
                    })
                    .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                        @Override public void onCancel(android.content.DialogInterface d) { result.cancel(); }
                    })
                    .show();
                return true;
            }
        });
        setContentView(web);
        web.post(new Runnable() { @Override public void run() { hideBars(); } });
        final String startPath = (getIntent() != null && getIntent().getStringExtra("path") != null)
                ? getIntent().getStringExtra("path") : "";
        web.loadUrl("file:///android_asset/3d/list.html");
        initShizuku();
    }

    private void hideBars() {
        try {
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,
                                 WindowManager.LayoutParams.FLAG_FULLSCREEN);
        } catch (Throwable ignored) {}
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) {
                    c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                View decor = getWindow().getDecorView();
                if (decor != null) decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f) hideBars();
    }

    @Override
    protected void onResume() {
        super.onResume();
        fg = true;
        notifyStatus();
    }

    @Override
    protected void onPause() {
        fg = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (inst == this) inst = null;
        super.onDestroy();
    }

    /** 线程安全地执行一段 JS（供 UpdateService 回调进度/结果） */
    public void evalJs(final String js) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try { if (web != null) web.evaluateJavascript(js, null); } catch (Throwable ignored) {}
            }
        });
    }

    /** 用我们自己的 ApkProvider(content://) 生成安装 Intent，系统安装器可稳定打开 */
    public static Intent installIntent(android.content.Context ctx, java.io.File apk) {
        Uri uri = ApkProvider.uriFor(apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try { i.setClipData(android.content.ClipData.newRawUri("apk", uri)); } catch (Throwable ignored) {}
        return i;
    }

    private void notifyStatus() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web != null) web.evaluateJavascript(
                    "window.onStatus&&window.onStatus()", null);
            }
        });
    }

    // ---------------- Shizuku ----------------

    private void initShizuku() {
        try {
            Shizuku.addBinderReceivedListenerSticky(new Shizuku.OnBinderReceivedListener() {
                @Override public void onBinderReceived() { notifyState(); }
            });
            Shizuku.addBinderDeadListener(new Shizuku.OnBinderDeadListener() {
                @Override public void onBinderDead() { notifyState(); }
            });
            Shizuku.addRequestPermissionResultListener(new Shizuku.OnRequestPermissionResultListener() {
                @Override public void onRequestPermissionResult(int requestCode, int grantResult) { notifyState(); }
            });
        } catch (Throwable ignored) {}
        notifyState();
    }

    // ---------------- 热更新（web 资源覆盖） ----------------
    private java.io.File hotDir() { return new java.io.File(getFilesDir(), "hot"); }

    private static String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private WebResourceResponse serveHot(String rel) {
        try {
            if (rel.contains("..")) return null;
            java.io.File f = new java.io.File(hotDir(), rel);
            if (!f.exists() || !f.isFile()) return null;
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            return new WebResourceResponse(mimeOf(rel), "utf-8", in);
        } catch (Throwable t) {
            return null;
        }
    }

    private static void delRec(java.io.File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            java.io.File[] cs = f.listFiles();
            if (cs != null) for (java.io.File c : cs) delRec(c);
        }
        f.delete();
    }

    private static void unzip(java.io.File zip, java.io.File dir) throws Exception {
        java.util.zip.ZipInputStream zis = new java.util.zip.ZipInputStream(new java.io.FileInputStream(zip));
        java.util.zip.ZipEntry e;
        byte[] buf = new byte[65536];
        String root = dir.getCanonicalPath() + java.io.File.separator;
        while ((e = zis.getNextEntry()) != null) {
            String n = e.getName();
            if (n.startsWith("__MACOSX") || n.endsWith(".DS_Store")) { zis.closeEntry(); continue; }
            java.io.File out = new java.io.File(dir, n);
            if (!out.getCanonicalPath().startsWith(root)) throw new RuntimeException("zip 路径非法");
            if (e.isDirectory()) out.mkdirs();
            else {
                java.io.File par = out.getParentFile();
                if (par != null) par.mkdirs();
                java.io.FileOutputStream os = new java.io.FileOutputStream(out);
                int k;
                while ((k = zis.read(buf)) > 0) os.write(buf, 0, k);
                os.close();
            }
            zis.closeEntry();
        }
        zis.close();
    }

    private void publishPending(Uri uri) {
        try {
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(uri, done, null, null);
        } catch (Throwable ignored) {}
    }

    private String shizukuState() {
        try {
            boolean alive = Shizuku.pingBinder();
            boolean granted = alive && Shizuku.checkSelfPermission() == 0;
            int uid = alive ? Shizuku.getUid() : -1;
            boolean installed = false;
            try { installed = getPackageManager().getPackageInfo("moe.shizuku.privileged.api", 0) != null; } catch (Throwable ignored) {}
            return "{\"alive\":" + alive + ",\"granted\":" + granted + ",\"uid\":" + uid + ",\"installed\":" + installed + "}";
        } catch (Throwable t) {
            return "{\"alive\":false,\"granted\":false,\"uid\":-1,\"installed\":false}";
        }
    }

    private void notifyState() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web != null) web.evaluateJavascript(
                    "window.onShizukuState&&window.onShizukuState(" + shizukuState() + ")", null);
            }
        });
    }

    private void requestShizukuPerm() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (!Shizuku.pingBinder() || Shizuku.isPreV11()) return;
                    if (Shizuku.checkSelfPermission() != 0) Shizuku.requestPermission(REQ_SHIZUKU);
                } catch (Throwable ignored) {}
            }
        });
    }

    private String sh(final String cmd) {
        Process p = null;
        try {
            Method m = Shizuku.class.getDeclaredMethod("newProcess",
                String[].class, String[].class, String.class);
            m.setAccessible(true);
            p = (Process) m.invoke(null, new String[]{"sh", "-c", cmd}, null, null);
            final Process fp = p;
            final java.util.concurrent.atomic.AtomicBoolean done = new java.util.concurrent.atomic.AtomicBoolean(false);
            Thread watchdog = new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        Thread.sleep(7000);
                        if (!done.get()) {
                            try { fp.destroy(); } catch (Throwable ignored) {}
                        }
                    } catch (Throwable ignored) {}
                }
            });
            watchdog.setDaemon(true);
            watchdog.start();
            InputStream is = p.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            done.set(true);
            try { p.waitFor(); } catch (Throwable ignored) {}
            return bos.toString("UTF-8");
        } catch (Throwable t) {
            try { if (p != null) p.destroy(); } catch (Throwable ignored) {}
            return "ERR:" + t;
        }
    }

    private byte[] readProcessWithTimeout(final Process proc, final int timeoutMs) {
        if (proc == null) return null;
        try {
            final java.util.concurrent.atomic.AtomicBoolean done = new java.util.concurrent.atomic.AtomicBoolean(false);
            Thread watchdog = new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        Thread.sleep(timeoutMs);
                        if (!done.get()) {
                            try { proc.destroy(); } catch (Throwable ignored) {}
                        }
                    } catch (Throwable ignored) {}
                }
            });
            watchdog.setDaemon(true);
            watchdog.start();
            InputStream is = proc.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[32768];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            done.set(true);
            try { proc.waitFor(); } catch (Throwable ignored) {}
            return bos.toByteArray();
        } catch (Throwable t) {
            try { proc.destroy(); } catch (Throwable ignored) {}
            return null;
        }
    }

    // ---------------- 数据统计：后台线程解析 + 通知栏进度 ----------------
    private Thread statsThread = null;
    private static final int STATS_NOTIFY_ID = 9001;
    private static final String STATS_CHANNEL = "czr_stats";

    private void notifyStats(int done, int total, boolean finished) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(STATS_CHANNEL, "数据统计", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, STATS_CHANNEL) : new Notification.Builder(this);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(finished ? "数据统计 · 完成" : "数据统计 · 解析中")
                .setContentText(done + " / " + total + (finished ? "" : " · 可切后台挂机"))
                .setOngoing(!finished)
                .setOnlyAlertOnce(true);
            if (total > 0) b.setProgress(total, done, false);
            Intent it = new Intent(this, MainActivity.class);
            it.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            PendingIntent pi = PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.setContentIntent(pi);
            nm.notify(STATS_NOTIFY_ID, b.build());
        } catch (Throwable ignored) {}
    }

    private void cancelStatsNotify() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(STATS_NOTIFY_ID);
        } catch (Throwable ignored) {}
    }

    // 流式读：Shizuku cat 的 stdout 直接喂解析器（不再整文件进内存，避免大录像 OOM / 读失败）
    private static class Sbr {
        final InputStream in;
        final byte[] buf = new byte[1 << 16];
        int p = 0, n = 0;
        Sbr(InputStream in) { this.in = in; }
        int read() throws IOException {
            if (p >= n) { n = in.read(buf); p = 0; if (n <= 0) return -1; }
            return buf[p++] & 255;
        }
        /** 返回 -1 表示 EOF */
        long vint() throws IOException {
            long v = 0; int sh = 0; int x;
            while ((x = read()) >= 0) {
                v |= (long) (x & 127) << sh;
                if (x < 128) return v;
                sh += 7;
                if (sh > 63) break;
            }
            return -1;
        }
        byte[] readBytes(int len) throws IOException {
            byte[] o = new byte[len]; int off = 0;
            while (off < len) {
                if (p < n) { int c = Math.min(len - off, n - p); System.arraycopy(buf, p, o, off, c); p += c; off += c; }
                else { int r = in.read(o, off, len - off); if (r <= 0) break; off += r; }
            }
            return off == len ? o : java.util.Arrays.copyOf(o, off);
        }
        void skipBytes(long cnt) throws IOException {
            while (cnt > 0) {
                if (p < n) { int c = (int) Math.min(cnt, n - p); p += c; cnt -= c; }
                else { long r = in.skip(cnt); if (r <= 0) break; cnt -= r; }
            }
        }
    }

    private void scanStatsFile(final String path, JSONObject out) throws Exception {
        InputStream in = null; Process proc = null;
        File f = new File(path);
        if (f.canRead()) {
            in = new FileInputStream(f);
        } else {
            String q = path.replace("'", "'\\''");
            Method m = Shizuku.class.getDeclaredMethod("newProcess", String[].class, String[].class, String.class);
            m.setAccessible(true);
            proc = (Process) m.invoke(null, new String[]{"sh", "-c", "cat '" + q + "'"}, null, null);
            if (proc == null) throw new Exception("no process");
            final Process fp = proc;
            Thread wd = new Thread(new Runnable() { @Override public void run() {
                try { Thread.sleep(120000); } catch (Throwable ignored) {}
                try { fp.destroy(); } catch (Throwable ignored) {}
            }});
            wd.setDaemon(true); wd.start();
            in = proc.getInputStream();
        }
        try {
            JSONObject st = statsFromStream(in);
            out.put("k", st.optLong("k")); out.put("d", st.optLong("d")); out.put("dur", st.optLong("dur"));
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
            if (proc != null) try { proc.destroy(); } catch (Throwable ignored) {}
        }
    }

    // 轻量统计（对齐 web/src/rcd.ts 的 stats()）：只取玩家名单/uid 与 hp 死亡事件 → 击杀、死亡、时长
    private static JSONObject statsFromStream(InputStream in) throws IOException {
        long duration = 0;
        long[] own = new long[]{0};
        java.util.HashMap<Long, Boolean> pnames = new java.util.HashMap<Long, Boolean>();
        java.util.HashMap<Long, Long> eByUid = new java.util.HashMap<Long, Long>();
        java.util.HashMap<Long, Integer> kills = new java.util.HashMap<Long, Integer>();
        java.util.HashMap<Long, Integer> deaths = new java.util.HashMap<Long, Integer>();
        Sbr r = new Sbr(in);
        while (true) {
            long tag = r.vint();
            if (tag < 0) break;
            int field = (int) (tag >>> 3), wire = (int) (tag & 7);
            if (wire == 0) { r.vint(); continue; }
            if (wire == 2) {
                long ll = r.vint();
                if (ll < 0) throw new IOException("len");
                int len = (int) ll;
                if (field != 1) { r.skipBytes(len); continue; }
                byte[] chunk = r.readBytes(len);
                long t = 0; int typ = 0; int as = -1, ae = -1;
                Pbr c = new Pbr(chunk, 0, chunk.length);
                while (c.more()) {
                    long tg = c.vint(); int f = (int) (tg >>> 3), w = (int) (tg & 7);
                    if (f == 1 && w == 0) t = c.vint();
                    else if (f == 2 && w == 0) typ = (int) c.vint();
                    else if (f == 3 && w == 2) { int l = c.len(); as = c.p; ae = Math.min(as + l, chunk.length); c.p = ae; }
                    else c.skip(w);
                }
                if (t > duration) duration = t;
                if (as >= 0) statsChunk(chunk, typ, as, ae, own, pnames, eByUid, kills, deaths);
            } else if (wire == 1) r.skipBytes(8);
            else if (wire == 5) r.skipBytes(4);
            else throw new IOException("wire " + wire);
        }
        JSONObject out = new JSONObject();
        try {
            Long eOwn = eByUid.get(own[0]);
            long eo = eOwn == null ? 0 : eOwn.longValue();
            Integer k = eo == 0 ? null : kills.get(eo), d = eo == 0 ? null : deaths.get(eo);
            out.put("k", k == null ? 0 : k.intValue());
            out.put("d", d == null ? 0 : d.intValue());
            out.put("dur", duration);
        } catch (Throwable ignored) {}
        return out;
    }

    private static void statsChunk(byte[] buf, int typ, int as, int ae, long[] own,
                                   java.util.HashMap<Long, Boolean> pnames,
                                   java.util.HashMap<Long, Long> eByUid,
                                   java.util.HashMap<Long, Integer> kills,
                                   java.util.HashMap<Long, Integer> deaths) {
        if (typ == 196609 || typ == 196614) {
            int ps = as, pe = ae;
            if (typ == 196609) {
                Pbr m = new Pbr(buf, as, ae);
                ps = -1; pe = -1;
                while (m.more()) {
                    long tg = m.vint(); int f = (int) (tg >>> 3), w = (int) (tg & 7);
                    if (f == 2 && w == 0) own[0] = m.vint();
                    else if (f == 5 && w == 2) { int l = m.len(); ps = m.p; pe = Math.min(ps + l, ae); m.p = pe; }
                    else m.skip(w);
                }
                if (ps < 0) return;
            }
            Pbr pl = new Pbr(buf, ps, pe);
            while (pl.more()) {
                long tg = pl.vint(); int f = (int) (tg >>> 3), w = (int) (tg & 7);
                if (f == 1 && w == 2) {
                    int l = pl.len(); int a0 = pl.p, z0 = Math.min(a0 + l, pe); pl.p = z0;
                    Pbr pp = new Pbr(buf, a0, z0);
                    long e = 0, uid = 0;
                    while (pp.more()) {
                        long t2 = pp.vint(); int f2 = (int) (t2 >>> 3), w2 = (int) (t2 & 7);
                        if (f2 == 1 && w2 == 0) e = pp.vint();
                        else if (f2 == 2 && w2 == 0) uid = pp.vint();
                        else if (f2 == 3 && w2 == 2) { int l3 = pp.len(); pp.p = Math.min(pp.p + l3, z0); }
                        else pp.skip(w2);
                    }
                    pnames.put(e, Boolean.TRUE);
                    if (uid != 0) eByUid.put(uid, e);
                } else pl.skip(w);
            }
        } else if (typ == 197460) {
            Pbr a = new Pbr(buf, as, ae);
            while (a.more()) {
                long tg = a.vint(); int f = (int) (tg >>> 3), w = (int) (tg & 7);
                if (!(f == 6 && w == 2)) { a.skip(w); continue; }
                int l = a.len(); int s6 = a.p, e6 = Math.min(s6 + l, ae); a.p = e6;
                Pbr ent = new Pbr(buf, s6, e6);
                long eid = -1;
                while (ent.more()) {
                    long tg2 = ent.vint(); int f2 = (int) (tg2 >>> 3), w2 = (int) (tg2 & 7);
                    if (f2 == 1 && w2 == 0) { eid = ent.vint(); break; }
                    ent.skip(w2);
                }
                if (eid < 0 || !pnames.containsKey(eid)) continue;
                while (ent.more()) {
                    long tg2 = ent.vint(); int f2 = (int) (tg2 >>> 3), w2 = (int) (tg2 & 7);
                    if (f2 == 4 && w2 == 2) {
                        int l4 = ent.len(); int s4 = ent.p, e4 = Math.min(s4 + l4, e6); ent.p = e4;
                        Pbr pr = new Pbr(buf, s4, e4);
                        int kind = 0; int vs = -1, ve = -1;
                        while (pr.more()) {
                            long t3 = pr.vint(); int f3 = (int) (t3 >>> 3), w3 = (int) (t3 & 7);
                            if (f3 == 1 && w3 == 0) kind = (int) pr.vint();
                            else if (f3 == 3 && w3 == 2) { int l5 = pr.len(); vs = pr.p; ve = Math.min(vs + l5, e4); pr.p = ve; }
                            else pr.skip(w3);
                        }
                        if (kind == 31 && vs >= 0) {
                            Pbr v = new Pbr(buf, vs, ve);
                            int cnt = 0;
                            long hp = 1, att = 0;
                            while (v.more()) {
                                long x = v.vint();
                                if (cnt == 0) hp = x;
                                else if (cnt == 3) att = x;
                                cnt++;
                            }
                            if (cnt >= 5 && hp <= 0) {
                                Integer d0 = deaths.get(eid); deaths.put(eid, d0 == null ? 1 : d0 + 1);
                                if (att != 0) { Integer k0 = kills.get(att); kills.put(att, k0 == null ? 1 : k0 + 1); }
                            }
                        }
                    } else ent.skip(w2);
                }
            }
        }
    }

    private void pushStatsResult(final JSONArray arr) {
        if (arr == null || arr.length() == 0) return;
        final String js = "window.onStatsResult&&window.onStatsResult(" + arr.toString() + ")";
        try {
            web.post(new Runnable() { @Override public void run() { try { web.evaluateJavascript(js, null); } catch (Throwable ignored) {} } });
        } catch (Throwable ignored) {}
    }

    private void pushStatsDone() {
        try {
            web.post(new Runnable() { @Override public void run() { try { web.evaluateJavascript("window.onStatsDone&&window.onStatsDone()", null); } catch (Throwable ignored) {} } });
        } catch (Throwable ignored) {}
    }

    private void runStatsScan(String itemsJson) {
        JSONArray items = null;
        try { items = new JSONArray(itemsJson); } catch (Throwable ignored) {}
        int total = items == null ? 0 : items.length();
        int done = 0;
        notifyStats(0, total, false);
        JSONArray batch = new JSONArray();
        long lastPush = 0;
        for (int i = 0; i < total; i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            String key = it.optString("key");
            String path = it.optString("path");
            JSONObject r = new JSONObject();
            try {
                scanStatsFile(path, r);
            } catch (Throwable t) {
                try { r.put("err", String.valueOf(t)); } catch (Throwable ignored) {}
            }
            try { r.put("key", key); batch.put(r); } catch (Throwable ignored) {}
            done++;
            long now = System.currentTimeMillis();
            if (batch.length() >= 1 || i == total - 1 || now - lastPush > 1500) { // 逐条推送：解析一条就刷新一条
                pushStatsResult(batch);
                batch = new JSONArray();
                lastPush = now;
            }
            notifyStats(done, total, false);
        }
        pushStatsResult(batch);
        pushStatsDone();
        notifyStats(total, total, true);
        try { Thread.sleep(2500); } catch (Throwable ignored) {}
        cancelStatsNotify();
    }

    public class Bridge {
        @JavascriptInterface
        public void statsScan(final String itemsJson) {
            try {
                if (statsThread != null && statsThread.isAlive()) return;
                if (Build.VERSION.SDK_INT >= 33) {
                    try {
                        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                            runOnUiThread(new Runnable() { @Override public void run() {
                                try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 9911); } catch (Throwable ignored) {}
                            }});
                        }
                    } catch (Throwable ignored) {}
                }
                statsThread = new Thread(new Runnable() {
                    @Override public void run() { runStatsScan(itemsJson); }
                });
                statsThread.setDaemon(true);
                statsThread.start();
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public String state() { return shizukuState(); }

        @JavascriptInterface
        public void request() { requestShizukuPerm(); }

        @JavascriptInterface
        public void openShizuku() {
            try {
                Intent i = getPackageManager().getLaunchIntentForPackage("moe.shizuku.privileged.api");
                if (i != null) startActivity(i);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            if (url == null || url.isEmpty()) return;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public boolean hasDouyin() {
            try { return getPackageManager().getLaunchIntentForPackage("com.ss.android.ugc.aweme") != null; } catch (Throwable t) { return false; }
        }

        @JavascriptInterface
        public void openDouyin(final String url) {
            if (url == null || url.isEmpty()) return;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        if (getPackageManager().getLaunchIntentForPackage("com.ss.android.ugc.aweme") != null) {
                            try {
                                Intent d = new Intent(i);
                                d.setPackage("com.ss.android.ugc.aweme");
                                startActivity(d);
                                return;
                            } catch (Throwable ignored) {}
                        }
                        startActivity(i);
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void pickFolder() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        startActivityForResult(i, REQ_FOLDER);
                    } catch (Throwable t) {
                        if (web != null) web.evaluateJavascript(
                            "window.onPickFolder&&window.onPickFolder(false,'')", null);
                    }
                }
            });
        }

        @JavascriptInterface
        public String list() {
            return sh("ls -lt " + RECORD_GLOB + " 2>/dev/null | head -120");
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return "{\"code\":" + pi.versionCode + ",\"name\":" +
                    org.json.JSONObject.quote(pi.versionName == null ? "" : pi.versionName) + "}";
            } catch (Throwable t) {
                return "{\"code\":0,\"name\":\"\"}";
            }
        }

        @JavascriptInterface
        public void fetchText(final String reqId, final String url) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                        c.setConnectTimeout(10000);
                        c.setReadTimeout(10000);
                        c.setRequestProperty("User-Agent", "czr-replay-update");
                        int code = c.getResponseCode();
                        InputStream in = c.getInputStream();
                        ByteArrayOutputStream bo = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                        in.close();
                        c.disconnect();
                        final String text = new String(bo.toByteArray(), StandardCharsets.UTF_8);
                        final boolean ok = code >= 200 && code < 300;
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript("window.onFetch&&window.onFetch(" +
                                org.json.JSONObject.quote(reqId) + "," + (ok ? "true" : "false") + "," +
                                org.json.JSONObject.quote(text) + ")", null);
                        }});
                    } catch (final Throwable t) {
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript("window.onFetch&&window.onFetch(" +
                                org.json.JSONObject.quote(reqId) + ",false," +
                                org.json.JSONObject.quote(String.valueOf(t)) + ")", null);
                        }});
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void downloadUpdate(final String url, final String name, final String sha256) {
            try {
                if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("需要 Android 10 及以上");
                // Android 13+ 通知权限（不给也能后台下载，只是通知栏可能看不到）
                try {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                        != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 77);
                    }
                } catch (Throwable ignored) {}
                Intent it = new Intent(MainActivity.this, UpdateService.class);
                it.putExtra("url", url);
                it.putExtra("name", name);
                it.putExtra("sha", sha256 == null ? "" : sha256);
                startForegroundService(it);
            } catch (final Throwable t) {
                runOnUiThread(new Runnable() { @Override public void run() {
                    if (web != null) web.evaluateJavascript(
                        "window.onUpdateResult&&window.onUpdateResult(false," +
                        org.json.JSONObject.quote(String.valueOf(t)) + ")", null);
                }});
            }
        }

        @JavascriptInterface
        public void installUpdate(final String sha256) {
            try {
                String tag = (sha256 != null && sha256.length() >= 12) ? sha256.substring(0, 12) : "";
                java.io.File f = new java.io.File(getCacheDir(), "update_" + tag + ".apk");
                if (!f.exists() || f.length() == 0) {
                    if (web != null) web.evaluateJavascript(
                        "window.onUpdateResult&&window.onUpdateResult(false," +
                        org.json.JSONObject.quote("还没有下载完成的安装包，请先点「立即更新」下载") + ")", null);
                    return;
                }
                if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                    try {
                        Intent si2 = new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES",
                            Uri.parse("package:" + getPackageName()));
                        si2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(si2);
                    } catch (Throwable ignored) {}
                    if (web != null) web.evaluateJavascript(
                        "window.onUpdateResult&&window.onUpdateResult(false," +
                        org.json.JSONObject.quote("请先允许“安装未知应用”，再点一次「立即安装」") + ")", null);
                    return;
                }
                startActivity(installIntent(MainActivity.this, f));
            } catch (final Throwable t) {
                if (web != null) web.evaluateJavascript(
                    "window.onUpdateResult&&window.onUpdateResult(false," +
                    org.json.JSONObject.quote("打开安装器失败：" + t) + ")", null);
            }
        }

        @JavascriptInterface
        public String hotId() {
            try {
                java.io.File f = new java.io.File(getFilesDir(), "hot_id.txt");
                if (!f.exists()) return "";
                byte[] b = new byte[(int) f.length()];
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                in.read(b);
                in.close();
                return new String(b, "UTF-8").trim();
            } catch (Throwable t) {
                return "";
            }
        }

        @JavascriptInterface
        public void applyHot(final String url, final String sha256, final String id, final String name) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        java.io.File zip = new java.io.File(getCacheDir(), "hot.zip");
                        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(30000);
                        c.setInstanceFollowRedirects(true);
                        c.setRequestProperty("User-Agent", "czr-hot");
                        c.connect();
                        if (c.getResponseCode() != 200) throw new RuntimeException("HTTP " + c.getResponseCode());
                        java.io.InputStream in = c.getInputStream();
                        java.io.FileOutputStream os = new java.io.FileOutputStream(zip);
                        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) { os.write(buf, 0, n); md.update(buf, 0, n); }
                        os.close();
                        in.close();
                        c.disconnect();
                        StringBuilder sb = new StringBuilder();
                        for (byte x : md.digest()) sb.append(String.format("%02x", x));
                        if (sha256 != null && sha256.length() > 0 && !sb.toString().equalsIgnoreCase(sha256.trim()))
                            throw new RuntimeException("热更新校验失败（SHA-256 不一致）");
                        java.io.File next = new java.io.File(getFilesDir(), "hot_next");
                        delRec(next);
                        next.mkdirs();
                        unzip(zip, next);
                        if (!new java.io.File(next, "list.html").exists() || !new java.io.File(next, "js/list.js").exists())
                            throw new RuntimeException("热更新包不完整");
                        java.io.File old = new java.io.File(getFilesDir(), "hot_old");
                        delRec(old);
                        java.io.File hd = hotDir();
                        if (hd.exists()) hd.renameTo(old);
                        if (!next.renameTo(hd)) throw new RuntimeException("应用热更新失败");
                        java.io.FileOutputStream mf = new java.io.FileOutputStream(new java.io.File(getFilesDir(), "hot_id.txt"));
                        mf.write((id == null ? "" : id).getBytes("UTF-8"));
                        mf.close();
                        zip.delete();
                        final String okid = id == null ? "" : id;
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript("window.onHotResult&&window.onHotResult(true," + org.json.JSONObject.quote(okid) + ")", null);
                            if (web != null) web.reload();
                        }});
                    } catch (final Throwable t) {
                        final String msg = t.getMessage() == null ? String.valueOf(t) : t.getMessage();
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript("window.onHotResult&&window.onHotResult(false," + org.json.JSONObject.quote(msg) + ")", null);
                        }});
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void clearHot() {
            try {
                delRec(hotDir());
                new java.io.File(getFilesDir(), "hot_id.txt").delete();
                delRec(new java.io.File(getFilesDir(), "hot_old"));
            } catch (Throwable ignored) {}
            runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.reload(); }});
        }

        @JavascriptInterface
        public void saveImage(final String dataUrl, final String name) {
            try {
                if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("需要 Android 10 及以上");
                String b64 = dataUrl == null ? "" : dataUrl;
                int comma = b64.indexOf(',');
                if (comma >= 0) b64 = b64.substring(comma + 1);
                byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) throw new RuntimeException("图片内容为空");
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/浮光回放");
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new RuntimeException("无法创建图片文件");
                OutputStream os = getContentResolver().openOutputStream(uri);
                os.write(bytes);
                os.close();
                publishPending(uri);
                final String msg = "已保存到相册：Pictures/浮光回放/" + name;
                runOnUiThread(new Runnable() { @Override public void run() {
                    if (web != null) web.evaluateJavascript(
                        "window.onShotSaved&&window.onShotSaved(true," +
                        org.json.JSONObject.quote(msg) + ")", null);
                }});
            } catch (final Throwable t) {
                runOnUiThread(new Runnable() { @Override public void run() {
                    if (web != null) web.evaluateJavascript(
                        "window.onShotSaved&&window.onShotSaved(false," +
                        org.json.JSONObject.quote("保存失败：" + t) + ")", null);
                }});
            }
        }

        @JavascriptInterface
        public void saveModel(final String name, final String b64) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("need Android 10+");
                        byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                        if (bytes == null || bytes.length == 0) throw new RuntimeException("empty");
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                        cv.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                        cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/浮光模型");
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new RuntimeException("insert failed");
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        os.write(bytes);
                        os.close();
                        publishPending(uri);
                        final String msg = "已保存到 Download/浮光模型/" + name;
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript(
                                "window.onModelSaved&&window.onModelSaved(true," +
                                org.json.JSONObject.quote(msg) + ")", null);
                        }});
                    } catch (final Throwable t) {
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript(
                                "window.onModelSaved&&window.onModelSaved(false," +
                                org.json.JSONObject.quote("保存失败：" + t) + ")", null);
                        }});
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void saveAiReport(final String name, final String b64) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("need Android 10+");
                        byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                        if (bytes == null || bytes.length == 0) throw new RuntimeException("empty");
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                        cv.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                        cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/浮光AI");
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new RuntimeException("insert failed");
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        os.write(bytes);
                        os.close();
                        publishPending(uri);
                        final String msg = "已保存到 Download/浮光AI/" + name;
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript(
                                "window.onAiSaved&&window.onAiSaved(true," +
                                org.json.JSONObject.quote(msg) + ")", null);
                        }});
                    } catch (final Throwable t) {
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript(
                                "window.onAiSaved&&window.onAiSaved(false," +
                                org.json.JSONObject.quote("保存失败：" + t) + ")", null);
                        }});
                    }
                }
            }).start();
        }

        // ---- CzrData 单一数据层桥接（A3）：原生 ⇄ WebView 共用键值 ----
        @JavascriptInterface
        public String dataGet(final String key) {
            try { return com.czr.replay.core.CzrData.INSTANCE.get(MainActivity.this, key, ""); } catch (Throwable t) { return ""; }
        }

        @JavascriptInterface
        public void dataSet(final String key, final String value) {
            try { com.czr.replay.core.CzrData.INSTANCE.set(MainActivity.this, key, value); } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public String dataAll() {
            try { return com.czr.replay.core.CzrData.INSTANCE.all(MainActivity.this); } catch (Throwable t) { return "{}"; }
        }

        @JavascriptInterface
        public int dataImport(final String json) {
            try { return com.czr.replay.core.CzrData.INSTANCE.importJson(MainActivity.this, json); } catch (Throwable t) { return -1; }
        }

        @JavascriptInterface
        public void saveSponsorApply(final String json) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("need Android 10+");
                        String name = "apply_" + System.currentTimeMillis() + ".json";
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                        cv.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                        cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/DSH-Go/赞赏申请");
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new RuntimeException("insert failed");
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        os.write(json.getBytes(StandardCharsets.UTF_8));
                        os.close();
                        publishPending(uri);
                    } catch (Throwable ignored) {}
                }
            }).start();
        }

        @JavascriptInterface
        public void shareHtml(final String name, final String html) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        if (Build.VERSION.SDK_INT < 29) throw new RuntimeException("需要 Android 10 及以上");
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                        cv.put(MediaStore.Downloads.MIME_TYPE, "text/html");
                        cv.put(MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/超自然回放");
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        final Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new RuntimeException("insert failed");
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        os.write(html.getBytes(StandardCharsets.UTF_8));
                        os.close();
                        publishPending(uri);
                        runOnUiThread(new Runnable() { @Override public void run() {
                            try {
                                Intent i = new Intent(Intent.ACTION_SEND);
                                i.setType("text/html");
                                i.putExtra(Intent.EXTRA_STREAM, uri);
                                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                startActivity(Intent.createChooser(i, "分享回放"));
                            } catch (Throwable ignored) {}
                            if (web != null) web.evaluateJavascript(
                                "window.onShareResult&&window.onShareResult(true,'')", null);
                        }});
                    } catch (final Throwable t) {
                        runOnUiThread(new Runnable() { @Override public void run() {
                            if (web != null) web.evaluateJavascript(
                                "window.onShareResult&&window.onShareResult(false," +
                                org.json.JSONObject.quote(String.valueOf(t)) + ")", null);
                        }});
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public String status() {
            return "{\"storage\":" + hasStorage() + ",\"shizuku\":" + shizukuState() + "}";
        }

        @JavascriptInterface
        public void requestStorage() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        if (Build.VERSION.SDK_INT >= 30) {
                            Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                Uri.parse("package:" + getPackageName()));
                            startActivity(i);
                        } else {
                            requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 2001);
                        }
                    } catch (Throwable t) {
                        try {
                            startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                        } catch (Throwable t2) {}
                    }
                }
            });
        }

    @JavascriptInterface
    public void scanRecordingsAsync(final String reqId) {
        new Thread(new Runnable() {
            @Override public void run() {
                String light = "[]";
                try {
                    // 异步回调走 evaluateJavascript，体积太大（400+ 局 × 玩家列表）会超过 Binder 限制导致回调丢失；
                    // 这里只回传录像基础信息，角色/时长由后续 parseMetaBatchAsync 分批填充（缓存命中时很快）
                    JSONArray full = new JSONArray(scanRecordings());
                    JSONArray slim = new JSONArray();
                    for (int i = 0; i < full.length(); i++) {
                        JSONObject o = full.optJSONObject(i);
                        if (o == null) continue;
                        o.remove("players");
                        o.put("metaDone", false);
                        slim.put(o);
                    }
                    light = slim.toString();
                } catch (Throwable ignored) {}
                final String out = light;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        try {
                            if (web != null) web.evaluateJavascript(
                                "window.onScanRecordings&&window.onScanRecordings(" +
                                org.json.JSONObject.quote(reqId) + "," +
                                org.json.JSONObject.quote(out) + ")", null);
                        } catch (Throwable ignored) {}
                    }
                });
            }
        }).start();
    }

        @JavascriptInterface
        public void saveRecordingAsync(final String reqId, final String path, final String destDir) {
            new Thread(new Runnable() {
                @Override public void run() {
                    final String out = saveRecording(path, destDir);
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            try {
                                if (web != null) web.evaluateJavascript(
                                    "window.onSaveRecording&&window.onSaveRecording(" +
                                    org.json.JSONObject.quote(reqId) + "," +
                                    org.json.JSONObject.quote(out) + ")", null);
                            } catch (Throwable ignored) {}
                        }
                    });
                }
            }).start();
        }

        @JavascriptInterface
        public String saveRecording(String path, String destDir) {
            try {
                File src = new File(path);
                if (!src.exists()) return "{\"ok\":false,\"error\":\"源文件不存在\"}";
                String dir = destDir == null ? "" : destDir.trim();
                if (dir.startsWith("/storage/emulated/0/"))
                    dir = "/sdcard/" + dir.substring("/storage/emulated/0/".length());
                if (!(dir.equals("/sdcard/Download") || dir.startsWith("/sdcard/Download/")))
                    return "{\"ok\":false,\"error\":\"只能保存到下载目录内\"}";
                if (dir.contains("..")) return "{\"ok\":false,\"error\":\"非法目录\"}";
                File d = new File(dir);
                if (!d.exists() && !d.mkdirs()) return "{\"ok\":false,\"error\":\"无法创建目录\"}";
                String base = src.getName();
                File dst = new File(d, base);
                int n = 1;
                while (dst.exists()) {
                    String stem = base.replaceAll("(?i)\\.rcd$", "");
                    dst = new File(d, stem + "-" + n + ".rcd");
                    n++;
                }
                boolean ok = false;
                String err = "";
                try {
                    if (src.canRead()) {
                        java.io.InputStream in = new java.io.FileInputStream(src);
                        java.io.OutputStream out = new java.io.FileOutputStream(dst);
                        byte[] buf = new byte[65536];
                        int r;
                        while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
                        in.close();
                        out.close();
                        ok = dst.length() == src.length();
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t);
                }
                if (!ok) {
                    try { if (dst.exists()) dst.delete(); } catch (Throwable ignored) {}
                    try {
                        String q1 = path.replace("'", "'\\''"), q2 = dst.getAbsolutePath().replace("'", "'\\''");
                        String cmd = "cat '" + q1 + "' > '" + q2 + "'";
                        Method m = Shizuku.class.getDeclaredMethod("newProcess",
                            String[].class, String[].class, String.class);
                        m.setAccessible(true);
                        Process p = (Process) m.invoke(null, new String[]{"sh", "-c", cmd}, null, null);
                        boolean done = p.waitFor(120, java.util.concurrent.TimeUnit.SECONDS);
                        if (!done) {
                            try { p.destroy(); } catch (Throwable ignored) {}
                            err = "写入超时";
                        } else {
                            ok = dst.exists() && dst.length() == src.length();
                            if (!ok && err.isEmpty()) err = "写入失败";
                        }
                    } catch (Throwable t) {
                        err = String.valueOf(t);
                    }
                }
                if (ok)
                    return "{\"ok\":true,\"path\":" + org.json.JSONObject.quote(dst.getAbsolutePath()) +
                        ",\"size\":" + dst.length() + "}";
                return "{\"ok\":false,\"error\":" + org.json.JSONObject.quote(err.isEmpty() ? "写入失败" : err) + "}";
            } catch (Throwable t) {
                return "{\"ok\":false,\"error\":" + org.json.JSONObject.quote(String.valueOf(t)) + "}";
            }
        }

        @JavascriptInterface
        public String scanRecordings() {
            try {
                List<JSONObject> out = new ArrayList<JSONObject>();
                Set<String> seen = new HashSet<String>();
                scanDir(new File("/sdcard/Download/超自然回放"), "下载", 1, out, seen);
                scanDir(new File("/sdcard/Download/DSH-Go/Record-export"), "下载", 1, out, seen);
                scanDir(new File("/sdcard/Download/DSH-Go"), "下载", 1, out, seen);
                scanDir(new File("/sdcard/Android/data/com.pi.czrxdfirst/files/Record"), "游戏录像", 2, out, seen);
                // Android/data 受 Scoped Storage 限制，再经 Shizuku 列一遍游戏录像目录
                scanShizukuList(
                    "stat -c '%n|%s|%Y' /sdcard/Android/data/com.pi.czrxdfirst/files/Record/*/*.rcd 2>/dev/null",
                    "游戏录像", out, seen);
                JSONObject cache = loadMetaCache();
                for (JSONObject o : out) {
                    String path = o.optString("path");
                    long sz = o.optLong("size"), mt = o.optLong("mtime");
                    String key = path + "|" + mt + "|" + sz;
                    JSONObject meta = cache.optJSONObject(key);
                    boolean ok = meta != null && meta.has("own") && meta.has("dur") && meta.optJSONArray("players") != null;
                    o.put("players", ok ? meta.optJSONArray("players") : new JSONArray());
                    o.put("own", ok ? meta.optLong("own", 0) : 0);
                    o.put("dur", ok ? meta.optInt("dur", 0) : 0);
                    o.put("metaDone", ok);
                }
                Collections.sort(out, new Comparator<JSONObject>() {
                    @Override public int compare(JSONObject a, JSONObject b) {
                        try { return Long.compare(b.getLong("mtime"), a.getLong("mtime")); }
                        catch (Throwable t) { return 0; }
                    }
                });
                JSONArray arr = new JSONArray();
                for (JSONObject o : out) arr.put(o);
                return arr.toString();
            } catch (Throwable t) {
                return "[]";
            }
        }

        @JavascriptInterface
        public String parseMetaBatch(String itemsJson) {
            return buildMetaBatch(itemsJson);
        }

        @JavascriptInterface
        public void parseMetaBatchAsync(final String reqId, final String itemsJson) {
            new Thread(new Runnable() {
                @Override public void run() {
                    final String out = buildMetaBatch(itemsJson);
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            try {
                                if (web != null) web.evaluateJavascript(
                                    "window.onMetaBatch&&window.onMetaBatch(" +
                                    org.json.JSONObject.quote(reqId) + "," +
                                    org.json.JSONObject.quote(out) + ")", null);
                            } catch (Throwable ignored) {}
                        }
                    });
                }
            }).start();
        }

        private String buildMetaBatch(String itemsJson) {
            JSONArray res = new JSONArray();
            try {
                JSONObject cache = loadMetaCache();
                JSONArray items = new JSONArray(itemsJson);
                int n = items.length();
                JSONObject[] metas = new JSONObject[n];
                List<Integer> shellIdx = new ArrayList<Integer>();
                List<String> shellPaths = new ArrayList<String>();
                boolean changed = false;
                for (int i = 0; i < n; i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    String path = it.optString("path");
                    long sz = it.optLong("size"), mt = it.optLong("mtime");
                    String key = path + "|" + mt + "|" + sz;
                    JSONObject meta = cache.optJSONObject(key);
                    if (meta == null || !meta.has("own") || !meta.has("dur") || meta.optJSONArray("players") == null) {
                        if (new File(path).canRead()) {
                            meta = readMeta(path);
                            cache.put(key, meta);
                            changed = true;
                        } else {
                            shellIdx.add(i);
                            shellPaths.add(path);
                        }
                    }
                    metas[i] = meta;
                }
                if (!shellPaths.isEmpty()) {
                    // 一次 Shizuku 进程批量读取多个文件的头部+尾部，避免每个文件都 spawn
                    StringBuilder sb = new StringBuilder();
                    for (String p : shellPaths) {
                        String q = p.replace("'", "'\\''");
                        sb.append(" '").append(q).append("'");
                    }
                    String cmd = "for f in" + sb + "; do head -c 240000 \"$f\" 2>/dev/null; printf '__CZRS__'; tail -c 1024 \"$f\" 2>/dev/null; printf '__CZRE__'; done";
                    byte[] out = runShizukuBytes(cmd);
                    byte[] MS = "__CZRS__".getBytes(StandardCharsets.UTF_8);
                    byte[] ME = "__CZRE__".getBytes(StandardCharsets.UTF_8);
                    int pos = 0;
                    boolean broken = out == null;
                    if (!broken) {
                        for (int k = 0; k < shellPaths.size(); k++) {
                            int sIdx = indexOfBytes(out, MS, pos);
                            if (sIdx < 0) { broken = true; break; }
                            int eIdx = indexOfBytes(out, ME, sIdx + MS.length);
                            if (eIdx < 0) { broken = true; break; }
                            byte[] head = java.util.Arrays.copyOfRange(out, pos, sIdx);
                            byte[] tail = java.util.Arrays.copyOfRange(out, sIdx + MS.length, eIdx);
                            JSONObject meta = parseMetaFromHead(head);
                            int dur = parseDurationTail(tail);
                            if (dur > 0) meta.put("dur", dur);
                            if (!meta.has("dur")) meta.put("dur", 0);
                            JSONObject it = items.optJSONObject(shellIdx.get(k));
                            String key = shellPaths.get(k) + "|" + it.optLong("mtime") + "|" + it.optLong("size");
                            cache.put(key, meta);
                            metas[shellIdx.get(k)] = meta;
                            changed = true;
                            pos = eIdx + ME.length;
                        }
                    }
                    if (broken) {
                        // 批量失败时退回逐个读取
                        for (int k = 0; k < shellPaths.size(); k++) {
                            JSONObject meta = readMeta(shellPaths.get(k));
                            JSONObject it = items.optJSONObject(shellIdx.get(k));
                            String key = shellPaths.get(k) + "|" + it.optLong("mtime") + "|" + it.optLong("size");
                            cache.put(key, meta);
                            metas[shellIdx.get(k)] = meta;
                            changed = true;
                        }
                    }
                }
                for (int i = 0; i < n; i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    JSONObject meta = metas[i];
                    JSONObject o = new JSONObject();
                    o.put("path", it.optString("path"));
                    o.put("own", meta != null ? meta.optLong("own", 0) : 0);
                    o.put("dur", meta != null ? meta.optInt("dur", 0) : 0);
                    o.put("players", meta != null && meta.optJSONArray("players") != null ? meta.optJSONArray("players") : new JSONArray());
                    res.put(o);
                }
                if (changed) saveMetaCache(cache);
            } catch (Throwable ignored) {}
            return res.toString();
        }

        private byte[] runShizukuBytes(String cmd) {
            try {
                Method m = Shizuku.class.getDeclaredMethod("newProcess",
                    String[].class, String[].class, String.class);
                m.setAccessible(true);
                Process proc = (Process) m.invoke(null, new String[]{"sh", "-c", cmd}, null, null);
                byte[] out = readProcessWithTimeout(proc, 15000);
                try { proc.destroy(); } catch (Throwable ignored) {}
                return out;
            } catch (Throwable t) {
                return null;
            }
        }

        @JavascriptInterface
        public void setOrientation(String mode) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        if ("landscape".equals(mode))
                            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                        else if ("portrait".equals(mode))
                            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                        else if ("sensor".equals(mode))
                            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR); // 跟随重力感应（横竖屏自动适配）
                        else
                            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    } catch (Throwable ignored) {}
                }
            });
        }

        private void scanShizukuList(String cmd, String group, List<JSONObject> out, Set<String> seen) {
            String res = sh(cmd);
            if (res == null || res.indexOf("ERR:") == 0) return;
            for (String line : res.split("\n")) {
                String[] p = line.trim().split("\\|");
                if (p.length < 3) continue;
                String path = p[0];
                if (seen.contains(path)) continue;
                seen.add(path);
                try {
                    JSONObject o = new JSONObject();
                    o.put("path", path);
                    o.put("name", new File(path).getName());
                    o.put("size", Long.parseLong(p[1].trim()));
                    o.put("mtime", Long.parseLong(p[2].trim()) * 1000L);
                    o.put("group", group);
                    out.add(o);
                } catch (Throwable ignored) {}
            }
        }

        private byte[] readHeadTail(String path, int max, int tailLen) {
            try {
                File f = new File(path);
                if (f.canRead()) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    FileInputStream in = new FileInputStream(f);
                    byte[] tmp = new byte[16384];
                    int n;
                    while (bos.size() < max && (n = in.read(tmp, 0, Math.min(tmp.length, max - bos.size()))) > 0)
                        bos.write(tmp, 0, n);
                    in.close();
                    bos.write("__CZRTAIL__".getBytes(StandardCharsets.UTF_8));
                    long sz = f.length();
                    long off = Math.max(0, sz - tailLen);
                    java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r");
                    raf.seek(off);
                    int tl = (int) Math.min(tailLen, sz - off);
                    byte[] tb = new byte[tl];
                    int got = raf.read(tb);
                    raf.close();
                    if (got > 0) bos.write(tb, 0, got);
                    return bos.toByteArray();
                }
                String q = path.replace("'", "'\\''");
                String cmd = "head -c " + max + " '" + q + "' 2>/dev/null; printf '__CZRTAIL__'; tail -c " +
                    tailLen + " '" + q + "' 2>/dev/null";
                Method m = Shizuku.class.getDeclaredMethod("newProcess",
                    String[].class, String[].class, String.class);
                m.setAccessible(true);
                Process proc = (Process) m.invoke(null, new String[]{"sh", "-c", cmd}, null, null);
                byte[] out = readProcessWithTimeout(proc, 10000);
                try { proc.destroy(); } catch (Throwable ignored) {}
                return out;
            } catch (Throwable t) {
                return null;
            }
        }

        private JSONObject readMeta(String path) {
            JSONObject meta = new JSONObject();
            try {
                byte[] buf = readHeadTail(path, 240000, 1024);
                if (buf != null) {
                    int sep = indexOfBytes(buf, "__CZRTAIL__".getBytes(StandardCharsets.UTF_8));
                    byte[] head = sep >= 0 ? java.util.Arrays.copyOfRange(buf, 0, sep) : buf;
                    byte[] tail = sep >= 0 ? java.util.Arrays.copyOfRange(buf, sep + 10, buf.length) : new byte[0];
                    meta = parseMetaFromHead(head);
                    int dur = parseDurationTail(tail);
                    if (dur > 0) meta.put("dur", dur);
                }
            } catch (Throwable ignored) {}
            if (!meta.has("players")) {
                try { meta.put("players", new JSONArray()); } catch (Throwable ignored) {}
            }
            try { if (!meta.has("dur")) meta.put("dur", 0); } catch (Throwable ignored) {}
            return meta;
        }

        private JSONObject loadMetaCache() {
            try {
                File f = new File(getFilesDir(), "record_meta.json");
                if (!f.isFile()) return new JSONObject();
                byte[] b = new byte[(int) f.length()];
                FileInputStream in = new FileInputStream(f);
                int off = 0, n;
                while (off < b.length && (n = in.read(b, off, b.length - off)) > 0) off += n;
                in.close();
                return new JSONObject(new String(b, 0, off, StandardCharsets.UTF_8));
            } catch (Throwable t) {
                return new JSONObject();
            }
        }

        private void saveMetaCache(JSONObject obj) {
            try {
                File f = new File(getFilesDir(), "record_meta.json");
                FileOutputStream out = new FileOutputStream(f);
                out.write(obj.toString().getBytes(StandardCharsets.UTF_8));
                out.close();
            } catch (Throwable ignored) {}
        }

        private void scanShizuku(String cmd, String group, List<JSONObject> out, Set<String> seen) {
            String res = sh(cmd);
            if (res == null || res.indexOf("ERR:") == 0) return;
            for (String line : res.split("\n")) {
                String[] p = line.trim().split("\\|");
                if (p.length < 3) continue;
                String path = p[0];
                if (seen.contains(path)) continue;
                seen.add(path);
                try {
                    JSONObject o = new JSONObject();
                    o.put("path", path);
                    o.put("name", new File(path).getName());
                    o.put("size", Long.parseLong(p[1].trim()));
                    o.put("mtime", Long.parseLong(p[2].trim()) * 1000L);
                    o.put("group", group);
                    out.add(o);
                } catch (Throwable ignored) {}
            }
        }

        @JavascriptInterface
        public String prep(String path) {
            // 不复制文件：记下路径，由 WebView 请求 https://czr.local/recording.rcd 时
            // 通过 Shizuku 进程直接流式读取游戏录像目录
            File f = new File(path);
            if (!f.canRead()) {
                String q = path.replace("'", "'\\''");
                String r = sh("[ -r '" + q + "' ] && echo OK || echo NO");
                if (!r.contains("OK")) return "ERR:无法读取该录像文件";
            }
            streamPath = path;
            return "https://czr.local/recording.rcd";
        }
    }

    private WebResourceResponse openRecording() {
        String path = streamPath;
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-store");
        if (path == null) return emptyResponse(404, "Not Found", headers);
        String q = path.replace("'", "'\\''");
        try {
            File f = new File(path);
            InputStream is;
            long size = 0;
            if (f.canRead()) {
                size = f.length();
                is = new java.io.FileInputStream(f);
            } else {
                String sizeText = sh("stat -c %s '" + q + "' 2>/dev/null").trim();
                try { size = Long.parseLong(sizeText); } catch (Throwable ignored) {}
                Method m = Shizuku.class.getDeclaredMethod("newProcess",
                    String[].class, String[].class, String.class);
                m.setAccessible(true);
                Process p = (Process) m.invoke(null, new String[]{"sh", "-c", "cat '" + q + "'"}, null, null);
                is = p.getInputStream();
            }
            if (size > 0) headers.put("Content-Length", String.valueOf(size));
            return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers, is);
        } catch (Throwable t) {
            return emptyResponse(500, "Error", headers);
        }
    }

    private WebResourceResponse emptyResponse(int code, String reason, Map<String, String> headers) {
        try {
            return new WebResourceResponse("text/plain", "utf-8", code, reason, headers,
                new java.io.ByteArrayInputStream(("" + code).getBytes(StandardCharsets.UTF_8)));
        } catch (Throwable t) {
            return null;
        }
    }

    private boolean hasStorage() {
        try {
            if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
            return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            return false;
        }
    }

    private void scanDir(File dir, String group, int depth, List<JSONObject> out, Set<String> seen) {
        if (dir == null || !dir.isDirectory() || depth < 0) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) {
                if (depth > 0) scanDir(f, group, depth - 1, out, seen);
                continue;
            }
            String name = f.getName();
            if (!name.toLowerCase().endsWith(".rcd")) continue;
            String path = f.getAbsolutePath();
            if (seen.contains(path)) continue;
            seen.add(path);
            try {
                JSONObject o = new JSONObject();
                o.put("path", path);
                o.put("name", name);
                o.put("size", f.length());
                o.put("mtime", f.lastModified());
                o.put("group", group);
                out.add(o);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        notifyStatus();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FOLDER) {
            String path = "";
            if (res == RESULT_OK && data != null && data.getData() != null) {
                try {
                    String docId = android.provider.DocumentsContract.getTreeDocumentId(data.getData());
                    path = treeDocToPath(docId);
                } catch (Throwable ignored) {}
            }
            final String fp = path;
            if (web != null) web.evaluateJavascript(
                "window.onPickFolder&&window.onPickFolder(" + (fp.length() > 0 ? "true" : "false") + "," +
                org.json.JSONObject.quote(fp) + ")", null);
            return;
        }
        if (req == REQ_FILE && fileCallback != null) {
            Uri[] uris = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    uris = new Uri[n];
                    for (int i = 0; i < n; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    uris = new Uri[]{ data.getData() };
                }
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    private static String treeDocToPath(String docId) {
        if (docId == null) return "";
        int c = docId.indexOf(':');
        if (c < 0) return "";
        String vol = docId.substring(0, c);
        String rel = docId.substring(c + 1);
        String base = "primary".equalsIgnoreCase(vol) ? "/sdcard" : "/storage/" + vol;
        return rel.isEmpty() ? base : base + "/" + rel;
    }

    private static int indexOfBytes(byte[] buf, byte[] pat) {
        return indexOfBytes(buf, pat, 0);
    }

    private static int indexOfBytes(byte[] buf, byte[] pat, int from) {
        outer:
        for (int i = Math.max(0, from); i + pat.length <= buf.length; i++) {
            for (int j = 0; j < pat.length; j++) if (buf[i + j] != pat[j]) continue outer;
            return i;
        }
        return -1;
    }

    // 尾部元数据（顶层 field 3，字段 9 = 对局时长秒）
    private static int parseDurationTail(byte[] t) {
        for (int i = 0; i + 2 < t.length; i++) {
            if ((t[i] & 255) != 0x1a) continue;
            int len = t[i + 1] & 255;
            if (len < 5 || i + 2 + len > t.length) continue;
            Pbr p = new Pbr(t, i + 2, i + 2 + len);
            int dur = 0, mode = 0;
            boolean ok = true;
            try {
                while (p.more()) {
                    long tag = p.vint();
                    int f = (int) (tag >>> 3), w = (int) (tag & 7);
                    if (f == 9 && w == 0) dur = (int) p.vint();
                    else if (f == 5 && w == 0) mode = (int) p.vint();
                    else p.skip(w);
                }
            } catch (Throwable ex) { ok = false; }
            if (ok && dur > 0 && dur < 86400 && mode > 0) return dur;
        }
        return 0;
    }

    private static class Pbr {
        final byte[] b;
        int p, end;
        Pbr(byte[] b, int s, int e) { this.b = b; this.p = s; this.end = Math.min(e, b.length); }
        boolean more() { return p < end; }
        long vint() {
            long v = 0; int sh = 0;
            while (p < end) {
                int x = b[p++] & 255;
                v |= (long) (x & 127) << sh;
                if (x < 128) break;
                sh += 7;
                if (sh > 63) break;
            }
            return v;
        }
        int len() { return (int) vint(); }
        void skip(int wire) {
            if (wire == 0) vint();
            else if (wire == 1) p += 8;
            else if (wire == 5) p += 4;
            else if (wire == 2) { int n = len(); p += n; }
        }
    }

    private static JSONObject parseMetaFromHead(byte[] buf) {
        JSONArray out = new JSONArray();
        Set<Long> seen = new HashSet<Long>();
        long[] own = new long[]{0};
        Pbr top = new Pbr(buf, 0, buf.length);
        while (top.more()) {
            long tag = top.vint();
            int field = (int) (tag >>> 3), wire = (int) (tag & 7);
            if (field == 1 && wire == 2) {
                int len = top.len();
                int s = top.p, e = Math.min(s + len, buf.length);
                parseChunk(buf, s, e, out, seen, own);
                top.p = e;
            } else top.skip(wire);
        }
        JSONObject meta = new JSONObject();
        try {
            meta.put("players", out);
            if (own[0] != 0) meta.put("own", own[0]);
        } catch (Throwable ignored) {}
        return meta;
    }

    private static void parseChunk(byte[] b, int s, int e, JSONArray out, Set<Long> seen, long[] own) {
        Pbr c = new Pbr(b, s, e);
        int type = 0, ps = -1, pe = -1;
        while (c.more()) {
            long tag = c.vint();
            int field = (int) (tag >>> 3), wire = (int) (tag & 7);
            if (field == 2 && wire == 0) type = (int) c.vint();
            else if (field == 3 && wire == 2) {
                int len = c.len();
                ps = c.p;
                pe = Math.min(ps + len, e);
                c.p = pe;
            } else c.skip(wire);
        }
        if (ps < 0 || (type != 196614 && type != 196609)) return;
        if (type == 196614) {
            parsePlayerList(b, ps, pe, out, seen);
        } else {
            Pbr m = new Pbr(b, ps, pe);
            while (m.more()) {
                long tag = m.vint();
                int field = (int) (tag >>> 3), wire = (int) (tag & 7);
                if (field == 2 && wire == 0) own[0] = m.vint();
                else if (field == 5 && wire == 2) {
                    int len = m.len();
                    int a = m.p, z = Math.min(a + len, pe);
                    parsePlayerList(b, a, z, out, seen);
                    m.p = z;
                } else m.skip(wire);
            }
        }
    }

    private static void parsePlayerList(byte[] b, int s, int e, JSONArray out, Set<Long> seen) {
        Pbr l = new Pbr(b, s, e);
        while (l.more()) {
            long tag = l.vint();
            int field = (int) (tag >>> 3), wire = (int) (tag & 7);
            if (field == 1 && wire == 2) {
                int len = l.len();
                int a = l.p, z = Math.min(a + len, e);
                parsePlayer(b, a, z, out, seen);
                l.p = z;
            } else l.skip(wire);
        }
    }

    private static void parsePlayer(byte[] b, int s, int e, JSONArray out, Set<Long> seen) {
        Pbr p = new Pbr(b, s, e);
        long uid = 0;
        String name = "";
        int role = 0, team = 0;
        while (p.more()) {
            long tag = p.vint();
            int field = (int) (tag >>> 3), wire = (int) (tag & 7);
            if (field == 2 && wire == 0) uid = p.vint();
            else if (field == 3 && wire == 2) {
                int len = p.len();
                int a = p.p, z = Math.min(a + len, e);
                name = new String(b, a, z - a, StandardCharsets.UTF_8);
                p.p = z;
            } else if (field == 38 && wire == 2) {
                int len = p.len();
                int a = p.p, z = Math.min(a + len, e);
                Pbr r = new Pbr(b, a, z);
                while (r.more()) {
                    long t2 = r.vint();
                    int f2 = (int) (t2 >>> 3), w2 = (int) (t2 & 7);
                    if (f2 == 1 && w2 == 0) role = (int) r.vint();
                    else r.skip(w2);
                }
                p.p = z;
            } else if (field == 44 && wire == 0) team = (int) p.vint();
            else p.skip(wire);
        }
        if (!name.isEmpty() && !seen.contains(uid)) {
            seen.add(uid);
            try {
                JSONObject o = new JSONObject();
                o.put("uid", uid);
                o.put("name", name);
                o.put("role", role);
                o.put("team", team);
                out.put(o);
            } catch (Throwable ignored) {}
        }
    }

    private boolean backBusy = false;

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        if (backBusy) return;
        backBusy = true;
        try {
            // 先问页面：会不会用返回键（关弹层 / 复盘回工具箱首页）
            web.evaluateJavascript(
                "(function(){try{return (window.czrBack&&window.czrBack())?1:0}catch(e){return 0}})()",
                new ValueCallback<String>() {
                    @Override public void onReceiveValue(String v) {
                        backBusy = false;
                        if (v != null && v.contains("1")) return;
                        if (web.canGoBack()) {
                            // 从 3D 回放页返回工具箱：恢复竖屏（横屏只在看录像时用）
                            try { setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT); } catch (Throwable ignored) {}
                            web.goBack();
                        } else { try { finish(); } catch (Throwable ignored) {} }
                    }
                });
            return;
        } catch (Throwable ignored) { backBusy = false; }
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
