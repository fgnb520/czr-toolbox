package com.czr.replay.render

import android.content.Context
import org.json.JSONObject
import kotlin.math.max

/**
 * 相机 / 动画参数表（assets/3d/data/native/camera.json）的只读视图。
 *
 * 数值与 web/src/scene3d/render.ts 的常量一致：
 *   fov_tp 62 / fov_fp 70 / dist 2.6 / pivot_h 1.55 / shoulder_r 0.35 /
 *   transition_ms 250 / head_bone 4 / anim_fade_ms 120 / move_thresholds 0.6 & 2.4。
 *
 * 读不到文件、字段缺失或数值非法时逐项回退到同值默认（[DEFAULT]）。
 * 纯数据对象：不碰 GL，不依赖 codex 包，可在任何线程/测试里使用。
 */
data class CameraCfg(
    val fovTp: Float = DEFAULT_FOV_TP,
    val fovFp: Float = DEFAULT_FOV_FP,
    val dist: Float = DEFAULT_DIST,
    val pivotH: Float = DEFAULT_PIVOT_H,
    val shoulderR: Float = DEFAULT_SHOULDER_R,
    val transitionMs: Float = DEFAULT_TRANSITION_MS,
    val headBone: Int = DEFAULT_HEAD_BONE,
    val animFadeMs: Float = DEFAULT_ANIM_FADE_MS,
    /** camera.json move_thresholds.walk：速度低于它 = idle，高于它 = walk */
    val walkThreshold: Float = DEFAULT_WALK_THRESHOLD,
    /** camera.json move_thresholds.run：速度高于它 = run */
    val runThreshold: Float = DEFAULT_RUN_THRESHOLD,
) {

    /** 某档视角的 FOV（度）：FP = fov_fp，TP = fov_tp */
    fun fovFor(mode: CameraMode): Float = if (mode == CameraMode.FP) fovFp else fovTp

    /** 字符串入口："fp"/"first"/"first_person"/"firstperson"/"fpv" → 第一人称，其余（"tp"/"free"/...）→ 第三人称 */
    fun fovFor(mode: String): Float = fovFor(CameraMode.parse(mode))

    /**
     * 视角过渡期间的 FOV：from → to 线性插值，t 夹到 0..1。
     * 对应 web render.ts：fov = CAM_FP_FOV + (CAM_TP_FOV - CAM_FP_FOV) * blend。
     */
    fun lerpMode(from: CameraMode, to: CameraMode, t: Float): Float {
        val k = if (t.isNaN()) 0f else t.coerceIn(0f, 1f)
        return fovFor(from) + (fovFor(to) - fovFor(from)) * k
    }

    fun lerpMode(from: String, to: String, t: Float): Float =
        lerpMode(CameraMode.parse(from), CameraMode.parse(to), t)

    /** 某档视角的完整相机参数 */
    fun poseFor(mode: CameraMode): CameraPose = if (mode == CameraMode.FP) {
        // 第一人称：相机贴 head_bone（由 headBone 指定），不再有轨道距离和右肩偏移
        CameraPose(fov = fovFp, dist = 0f, pivotH = pivotH, shoulderR = 0f, headBone = headBone)
    } else {
        CameraPose(fov = fovTp, dist = dist, pivotH = pivotH, shoulderR = shoulderR, headBone = headBone)
    }

    fun poseFor(mode: String): CameraPose = poseFor(CameraMode.parse(mode))

    /** from → to 的完整参数线性插值（过渡时长用 transitionMs） */
    fun lerpPose(from: CameraMode, to: CameraMode, t: Float): CameraPose {
        val k = if (t.isNaN()) 0f else t.coerceIn(0f, 1f)
        val a = poseFor(from)
        val b = poseFor(to)
        return CameraPose(
            fov = a.fov + (b.fov - a.fov) * k,
            dist = a.dist + (b.dist - a.dist) * k,
            pivotH = a.pivotH + (b.pivotH - a.pivotH) * k,
            shoulderR = a.shoulderR + (b.shoulderR - a.shoulderR) * k,
            headBone = if (k < 0.5f) a.headBone else b.headBone,
        )
    }

    companion object {
        const val ASSET = "3d/data/native/camera.json"

        const val DEFAULT_FOV_TP = 62f
        const val DEFAULT_FOV_FP = 70f
        const val DEFAULT_DIST = 2.6f
        const val DEFAULT_PIVOT_H = 1.55f
        const val DEFAULT_SHOULDER_R = 0.35f
        const val DEFAULT_TRANSITION_MS = 250f
        const val DEFAULT_HEAD_BONE = 4
        const val DEFAULT_ANIM_FADE_MS = 120f
        const val DEFAULT_WALK_THRESHOLD = 0.6f
        const val DEFAULT_RUN_THRESHOLD = 2.4f

        /** 与 camera.json 同值的默认配置 */
        val DEFAULT = CameraCfg()

        /** 从 app assets 读 camera.json；读不到/解析失败返回 [DEFAULT] */
        fun load(context: Context): CameraCfg {
            val app = context.applicationContext ?: context
            return fromJson(RenderAssets.read(app, ASSET))
        }

        /** 解析 camera.json 文本；null/空/坏 JSON 返回 [DEFAULT]，单个字段非法只回退该字段 */
        fun fromJson(text: String?): CameraCfg {
            if (text.isNullOrBlank()) return DEFAULT
            return try {
                val o = JSONObject(text)
                val th = o.optJSONObject("move_thresholds")
                CameraCfg(
                    fovTp = num(o, "fov_tp", DEFAULT.fovTp, min = 1f),
                    fovFp = num(o, "fov_fp", DEFAULT.fovFp, min = 1f),
                    dist = num(o, "dist", DEFAULT.dist, min = 0.05f),
                    pivotH = num(o, "pivot_h", DEFAULT.pivotH, min = -10f),
                    shoulderR = num(o, "shoulder_r", DEFAULT.shoulderR, min = -10f),
                    transitionMs = num(o, "transition_ms", DEFAULT.transitionMs, min = 0f, max = 10000f),
                    headBone = int(o, "head_bone", DEFAULT.headBone, min = 0, max = 19),
                    animFadeMs = num(o, "anim_fade_ms", DEFAULT.animFadeMs, min = 0f, max = 10000f),
                    walkThreshold = num(th, "walk", DEFAULT.walkThreshold, min = 0f),
                    runThreshold = num(th, "run", DEFAULT.runThreshold, min = 0f),
                )
            } catch (t: Throwable) {
                DEFAULT
            }
        }

        private fun num(o: JSONObject?, key: String, def: Float, min: Float, max: Float = Float.MAX_VALUE): Float {
            if (o == null) return def
            val d = o.optDouble(key, Double.NaN)
            if (d.isNaN() || d.isInfinite()) return def
            val f = d.toFloat()
            return when {
                f.isNaN() -> def
                f < min -> if (min == 0f && f <= 0f) min else def
                f > max -> def
                else -> f
            }
        }

        private fun int(o: JSONObject?, key: String, def: Int, min: Int, max: Int): Int {
            if (o == null) return def
            val v = o.optInt(key, Int.MIN_VALUE)
            if (v == Int.MIN_VALUE || v < min || v > max) return def
            return v
        }
    }
}

/** 视角档位：TP = 越肩第三人称，FP = 第一人称（head_bone） */
enum class CameraMode {
    TP, FP;

    companion object {
        fun parse(mode: String?): CameraMode = when (mode?.trim()?.lowercase()) {
            "fp", "first", "first_person", "first-person", "firstperson", "fpv" -> FP
            else -> TP
        }
    }
}

/** 一档视角的完整相机参数（FOV 度 / 轨道距离 m / 枢轴高度 m / 右肩偏移 m / 头部骨骼索引） */
data class CameraPose(
    val fov: Float,
    val dist: Float,
    val pivotH: Float,
    val shoulderR: Float,
    val headBone: Int,
)

/** render 包内共用：从 app assets 读文本（失败返回 null，不抛异常） */
internal object RenderAssets {
    fun read(context: Context, path: String): String? = try {
        context.assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }
    } catch (t: Throwable) {
        null
    }
}
