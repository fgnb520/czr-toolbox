package com.czr.replay;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.IBinder;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 更新包后台下载（前台 Service + 通知栏进度 + 6 线程分片并行 + 断点续传）。
 * 下载完成后：通知栏「点击安装」（content:// 授权 URI，ApkProvider 提供）。
 * 若 app 在前台则直接拉起系统安装器并回调 JS。
 */
public class UpdateService extends Service {
    public static final String CHANNEL = "czr_update";
    static final int NID = 0x55a1;
    public static volatile boolean running = false;
    private static final int THREADS = 6;

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel(CHANNEL, "应用更新", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("更新下载进度");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        } catch (Throwable ignored) {}
    }

    private Notification buildNotif(int pct, String text, boolean done, PendingIntent pi) {
        Notification.Builder b = new Notification.Builder(this, CHANNEL);
        b.setSmallIcon(done ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_sys_download);
        b.setContentTitle("浮光超自然工具箱 · 更新");
        b.setContentText(text);
        b.setOnlyAlertOnce(true);
        if (done) {
            b.setOngoing(false);
            b.setAutoCancel(true);
        } else {
            b.setOngoing(true);
            b.setProgress(100, Math.max(0, Math.min(100, pct)), pct <= 0);
        }
        if (pi != null) b.setContentIntent(pi);
        return b.build();
    }

    private void notifyProgress(int pct, String text) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            nm.notify(NID, buildNotif(pct, text, false, null));
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        final String url = intent == null ? null : intent.getStringExtra("url");
        final String name = intent == null ? "czr-toolbox.apk" : intent.getStringExtra("name");
        final String sha = intent == null ? "" : String.valueOf(intent.getStringExtra("sha"));
        if (url == null || url.length() == 0) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY; // 已在下载中
        running = true;
        try {
            Notification n = buildNotif(0, "准备下载…", false, null);
            if (Build.VERSION.SDK_INT >= 29) startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(NID, n);
        } catch (Throwable ignored) {}
        new Thread(new Runnable() {
            @Override
            public void run() {
                doWork(url, name, sha);
            }
        }).start();
        return START_NOT_STICKY;
    }

    private void doWork(String url, String name, String sha) {
        boolean ok = false;
        String err = "";
        File apk = null;
        try {
            String tag = (sha != null && sha.length() >= 12)
                ? sha.substring(0, 12)
                : Integer.toHexString((url + "|" + name).hashCode());
            File part = new File(getCacheDir(), "update_" + tag + ".part");
            File finalFile = new File(getCacheDir(), "update_" + tag + ".apk");

            // 已经有了完整包（上次下完没装 / 再次点更新）：直接安装，不重新下载
            if (finalFile.exists() && finalFile.length() > 0
                && (sha == null || sha.length() == 0 || sha.equalsIgnoreCase(sha256(finalFile)))) {
                apk = finalFile;
                ok = true;
            } else {
                finalFile.delete();
                long total = probeTotal(url);
                boolean dl = false;
                if (total >= 3L * 1024 * 1024) {
                    try {
                        if (part.exists() && part.length() != total) part.delete();
                        if (!(part.exists() && part.length() == total)) parallel(url, part, total);
                        if (sha != null && sha.length() > 0 && !sha.equalsIgnoreCase(sha256(part)))
                            throw new RuntimeException("校验失败：SHA-256 不一致");
                        dl = true;
                    } catch (Throwable t) {
                        try { part.delete(); } catch (Throwable ignored) {}
                        dl = false; // 并行失败 → 退回单线程
                    }
                }
                if (!dl) single(url, part, sha);
                if (!part.exists()) throw new RuntimeException("下载失败");
                if (!part.renameTo(finalFile)) {
                    copyFile(part, finalFile);
                    part.delete();
                }
                apk = finalFile;
                ok = true;
            }
        } catch (Throwable t) {
            err = t.getMessage() == null ? String.valueOf(t) : t.getMessage();
        }
        if (ok && apk != null) finishOk(apk, name);
        else finishFail(err);
    }

    // ---------- 下载实现 ----------

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "czr-replay-update");
        return c;
    }

    /** 探测文件总大小；支持 Range 返回 206 才有 Content-Range 总分。失败 -1 */
    private long probeTotal(String url) {
        try {
            HttpURLConnection c = open(url);
            c.setRequestProperty("Range", "bytes=0-0");
            c.connect();
            int code = c.getResponseCode();
            long total = -1;
            if (code == 206) {
                String cr = c.getHeaderField("Content-Range");
                if (cr != null) {
                    int i = cr.lastIndexOf('/');
                    if (i > 0) try { total = Long.parseLong(cr.substring(i + 1).trim()); } catch (Throwable ignored) {}
                }
            } else if (code == 200) {
                total = c.getContentLengthLong();
            }
            c.disconnect();
            return total;
        } catch (Throwable t) {
            return -1;
        }
    }

    private void emitProgress(AtomicLong done, long total, AtomicInteger lastPct) {
        int pct = (int) Math.min(100, done.get() * 100 / Math.max(1, total));
        if (pct != lastPct.get()) {
            lastPct.set(pct);
            notifyProgress(pct, "正在下载 " + pct + "%（可切到后台）");
            if (MainActivity.inst != null)
                MainActivity.inst.evalJs("window.onUpdateProgress&&window.onUpdateProgress(" + pct + ")");
        }
    }

    /** 6 线程 Range 分片并行下载到 part（随机写） */
    private void parallel(final String url, final File part, final long total) throws Exception {
        RandomAccessFile raf = new RandomAccessFile(part, "rw");
        raf.setLength(total);
        raf.close();
        final AtomicLong done = new AtomicLong(0);
        final AtomicInteger lastPct = new AtomicInteger(-1);
        final AtomicReference<Throwable> err = new AtomicReference<Throwable>();
        long chunk = (total + THREADS - 1) / THREADS;
        Thread[] ths = new Thread[THREADS];
        for (int i = 0; i < THREADS; i++) {
            final long start = i * chunk;
            final long end = Math.min(total - 1, start + chunk - 1);
            if (start > end) { ths[i] = null; continue; }
            ths[i] = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        long pos = start;
                        while (pos <= end && err.get() == null) {
                            HttpURLConnection c = open(url);
                            c.setRequestProperty("Range", "bytes=" + pos + "-" + end);
                            c.connect();
                            int code = c.getResponseCode();
                            if (code != 206) throw new RuntimeException("HTTP " + code);
                            InputStream in = c.getInputStream();
                            RandomAccessFile w = new RandomAccessFile(part, "rw");
                            w.seek(pos);
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                w.write(buf, 0, n);
                                pos += n;
                                done.addAndGet(n);
                                emitProgress(done, total, lastPct);
                                if (err.get() != null) break;
                            }
                            w.close();
                            in.close();
                            c.disconnect();
                        }
                    } catch (Throwable t) {
                        err.compareAndSet(null, t);
                    }
                }
            });
        }
        for (Thread t : ths) if (t != null) t.start();
        for (Thread t : ths) if (t != null) t.join();
        if (err.get() != null) throw new RuntimeException("分片下载失败：" + err.get().getMessage());
        if (part.length() != total || done.get() != total) throw new RuntimeException("下载不完整");
    }

    /** 单线程 Range 续传兜底 */
    private void single(String url, File part, String sha) throws Exception {
        long exist = part.exists() ? part.length() : 0;
        HttpURLConnection c = open(url);
        if (exist > 0) c.setRequestProperty("Range", "bytes=" + exist + "-");
        c.connect();
        int code = c.getResponseCode();
        if (code == 416 && exist > 0) {
            c.disconnect();
            part.delete();
            exist = 0;
            c = open(url);
            c.connect();
            code = c.getResponseCode();
        }
        boolean append = code == 206 && exist > 0;
        if (!append) {
            if (code < 200 || code >= 300) throw new RuntimeException("HTTP " + code);
            exist = 0;
        }
        long remaining = c.getContentLengthLong();
        long total = remaining > 0 ? exist + remaining : 0;
        InputStream in = c.getInputStream();
        OutputStream os = new FileOutputStream(part, append);
        byte[] buf = new byte[65536];
        long got = exist;
        int n, lastPct = -1;
        while ((n = in.read(buf)) > 0) {
            os.write(buf, 0, n);
            got += n;
            if (total > 0) {
                final int pct = (int) Math.min(100, got * 100 / total);
                if (pct != lastPct) {
                    lastPct = pct;
                    notifyProgress(pct, "正在下载 " + pct + "%（可切到后台）");
                    if (MainActivity.inst != null)
                        MainActivity.inst.evalJs("window.onUpdateProgress&&window.onUpdateProgress(" + pct + ")");
                }
            }
        }
        os.close();
        in.close();
        c.disconnect();
        if (total > 0 && part.length() != total) throw new RuntimeException("下载中断（" + part.length() + "/" + total + "）");
        if (sha != null && sha.length() > 0 && !sha.equalsIgnoreCase(sha256(part)))
            throw new RuntimeException("校验失败：SHA-256 不一致");
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        FileInputStream in = new FileInputStream(f);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        in.close();
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static void copyFile(File a, File b) throws Exception {
        FileInputStream in = new FileInputStream(a);
        FileOutputStream out = new FileOutputStream(b);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        out.close();
        in.close();
    }

    // ---------- 完成 / 失败 ----------

    private void finishOk(File apk, String name) {
        // 1) 另存一份到 下载/超自然回放（手动安装兜底），失败不影响
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
            cv.put(MediaStore.Downloads.MIME_TYPE, "application/vnd.android.package-archive");
            cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/超自然回放");
            cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri != null) {
                copyFile(apk, uri);
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(uri, done, null, null);
            }
        } catch (Throwable ignored) {}

        // 2) 通知栏「点击安装」
        Intent ii = MainActivity.installIntent(this, apk);
        PendingIntent pi = PendingIntent.getActivity(this, 1, ii,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            Notification n = buildNotif(100, "下载完成 · 点击安装", true, pi);
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_DETACH);
            else stopForeground(false);
            nm.notify(NID, n);
        } catch (Throwable ignored) {}

        // 3) app 在前台：直接拉起安装器 + 回调 JS；在后台：只留通知
        boolean fg = MainActivity.inst != null && MainActivity.fg;
        boolean canInstall = true;
        try {
            canInstall = Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
        } catch (Throwable ignored) {}
        if (fg) {
            if (canInstall) {
                MainActivity.inst.evalJs("window.onUpdateResult&&window.onUpdateResult(true,'')");
                try {
                    startActivity(MainActivity.installIntent(this, apk));
                } catch (Throwable t) {
                    MainActivity.inst.evalJs("window.onUpdateResult&&window.onUpdateResult(false," +
                        org.json.JSONObject.quote("已下载完成，请点通知栏或到 下载/超自然回放 手动安装") + ")");
                }
            } else {
                try {
                    Intent si = new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES",
                        Uri.parse("package:" + getPackageName()));
                    si.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(si);
                } catch (Throwable ignored) {}
                MainActivity.inst.evalJs("window.onUpdateResult&&window.onUpdateResult(false," +
                    org.json.JSONObject.quote("请先允许“安装未知应用”，再点一次更新即可直接安装") + ")");
            }
        }
        running = false;
        stopSelf();
    }

    private void copyFile(File f, Uri uri) throws Exception {
        InputStream in = new FileInputStream(f);
        OutputStream os = getContentResolver().openOutputStream(uri);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        os.close();
        in.close();
    }

    private void finishFail(String msg) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            stopForeground(true);
            nm.cancel(NID);
        } catch (Throwable ignored) {}
        if (MainActivity.inst != null && MainActivity.fg) {
            MainActivity.inst.evalJs("window.onUpdateResult&&window.onUpdateResult(false," +
                org.json.JSONObject.quote(msg == null ? "下载失败" : msg) + ")");
        }
        running = false;
        stopSelf();
    }
}
