package com.czr.replay.codex

import android.content.Context
import android.graphics.Bitmap
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import android.opengl.Matrix
import android.util.Log
import android.view.MotionEvent
import com.czr.replay.render.CameraCfg
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.ShortBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.acos
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * 原生 3D 模型查看器（GLSurfaceView + GLES20，只用 android.*）。
 *
 * 支持：
 *  - 读 assets/3d/data/models/<name>.js 的 REPLAY_MODELS 格式（kind!=0 → 13 float 顶点；
 *    kind==0 → 5 float 顶点；索引 uint32；parts[i] = [顶点b64, 索引b64, [[start,count,贴图id],...]]）；
 *  - 多模型叠加（一个皮肤 = 头发 + 头 + 套装，一起画）；
 *  - 贴图（模型 images 的 dataURL → Bitmap → GL 纹理），没有贴图的部件用纯色；
 *  - 4 骨骼蒙皮 shader（20 根骨骼矩阵 uniform，20 路常量索引选择以兼容 GLSL ES 1.00）；
 *  - 读 assets/3d/data/avatarPose.js 里 window.AVATAR_POSES.clips["St_Idle_1"] 的关键帧
 *    （frames[i] = 根位移 xyz + 20 骨四元数 xyzw，30fps），循环播放 + 帧间 slerp 混合；
 *  - 顶点法线在加载时按三角形现算；
 *  - 自动绕 Y 轴旋转；手指拖动旋转（按住时暂停自动旋转）。
 *  - 相机 fov / 最小距离取自 render.CameraCfg（assets/3d/data/native/camera.json，读不到用同值默认）。
 *
 * TODO（下一轮）：
 *  - 技能动作/移动动作切换（render.AnimController 做状态机，还需按需解析 avatarPose.js 的任意 clip 帧数据，
 *    当前只解析了 St_Idle_1 一段，所以 GL 侧暂未接入状态机）；
 *  - 皮肤模型按骨骼 socket 挂载配件（当前直接把头发/头/套装同坐标系叠加，和 web 一致）；
 *  - 多线程加载中的纹理渐进显示、模型缓存体积上限治理。
 */
class CodexModelView(context: Context) : GLSurfaceView(context) {

    private val renderer = ModelRenderer()

    /** 模型上传到 GL 后回调（true=至少有一个模型，false=加载失败/没有模型） */
    var onModelsReady: ((Boolean) -> Unit)? = null

    private var generation = 0
    private var lastX = 0f
    private var lastY = 0f

    init {
        setEGLContextClientVersion(2)
        setRenderer(renderer)
        renderMode = RENDERMODE_CONTINUOUSLY
        isFocusable = true
        renderer.camCfg = try {
            CameraCfg.load(context.applicationContext ?: context)
        } catch (t: Throwable) {
            CameraCfg.DEFAULT
        }
        renderer.onUpload = { hasModels ->
            post { onModelsReady?.invoke(hasModels) }
        }
    }

    /** 后台线程读取并解析模型，GL 线程上传（同一时间只保留最新一次请求） */
    fun setModels(names: List<String>) {
        generation++
        val gen = generation
        val app = context.applicationContext
        Thread {
            val loaded = try {
                ModelLoader.load(app, names)
            } catch (t: Throwable) {
                Log.w(TAG, "load models failed: " + t.message)
                null
            }
            renderer.offer(gen, loaded)
        }.start()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                lastX = event.x
                lastY = event.y
                renderer.dragging = true
                parent?.requestDisallowInterceptTouchEvent(true)
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = event.x - lastX
                val dy = event.y - lastY
                lastX = event.x
                lastY = event.y
                renderer.yaw += dx * 0.01f
                renderer.pitch = (renderer.pitch + dy * 0.01f).coerceIn(-1.3f, 1.3f)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                renderer.dragging = false
                parent?.requestDisallowInterceptTouchEvent(false)
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }

    companion object {
        private const val TAG = "CodexModelView"
    }
}

// ---------------------------------------------------------------------------
// 数据模型
// ---------------------------------------------------------------------------

/** 一个骨骼动画片段（只用 St_Idle_1 也通用）：frames 展平，每帧 83 float */
class IdleAnim(val frames: FloatArray, val frameCount: Int, val fps: Float = 30f)

class GroupRaw(val start: Int, val count: Int, val texKey: String, val texDataUrl: String)

class PartRaw(
    val positions: FloatArray,   // 3/顶点
    val uvs: FloatArray,         // 2/顶点
    val boneIdx: FloatArray?,    // 4/顶点（kind!=0 才有）
    val boneWt: FloatArray?,     // 4/顶点
    val normals: FloatArray,     // 3/顶点（加载时现算）
    val indices: ShortArray,     // 索引（模型顶点数 < 65536，用 GL_UNSIGNED_SHORT）
    val groups: List<GroupRaw>,
)

class ModelData(val name: String, val skinned: Boolean, val parts: List<PartRaw>, val bounds: FloatArray)

class LoadedModels(val models: List<ModelData>, val bounds: FloatArray, val anim: IdleAnim?) {
    val hasModels: Boolean get() = models.isNotEmpty()
}

object ModelLoader {
    private const val MODELS_DIR = "3d/data/models/"
    private const val STRIDE_SKIN = 13
    private const val STRIDE_STATIC = 5
    private const val ANIM_FLOATS = 83 // 根位移 3 + 20 骨四元数 * 4

    /** 小容量 LRU：切皮肤时不重复解析，最多留 12 个模型 */
    private val cache = object : LinkedHashMap<String, ModelData>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ModelData>?): Boolean = size > 12
    }
    private var idleAnim: IdleAnim? = null
    private var idleTried = false

    fun load(context: Context, names: List<String>): LoadedModels {
        val models = ArrayList<ModelData>()
        val bounds = floatArrayOf(
            Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE,
            -Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE,
        )
        var any = false
        for (n in names.distinct()) {
            if (n.isEmpty()) continue
            val m = loadModel(context, n) ?: continue
            models.add(m)
            for (i in 0..2) {
                bounds[i] = minOf(bounds[i], m.bounds[i])
                bounds[i + 3] = maxOf(bounds[i + 3], m.bounds[i + 3])
            }
            any = true
        }
        if (!any) {
            for (i in 0..2) {
                bounds[i] = 0f
                bounds[i + 3] = 2f
            }
        }
        // 没有模型时不解析 7.8MB 的 avatarPose.js
        val anim = if (any) loadIdle(context) else null
        return LoadedModels(models, bounds, anim)
    }

    @Synchronized
    private fun loadModel(context: Context, name: String): ModelData? {
        cache[name]?.let { return it }
        val parsed = try {
            parseModel(context, name)
        } catch (t: Throwable) {
            Log.w("CodexModelView", "parse model $name failed: " + t.message)
            null
        }
        if (parsed != null) cache[name] = parsed
        return parsed
    }

    private fun parseModel(context: Context, name: String): ModelData? {
        val text = CodexStore.readAsset(context, MODELS_DIR + name + ".js") ?: return null
        val eq = text.indexOf('=')
        if (eq < 0) return null
        var body = text.substring(eq + 1).trim()
        if (body.endsWith(";")) body = body.substring(0, body.length - 1)
        val obj = JSONObject(body)
        val kind = obj.optInt("kind", 0)
        val skinned = kind != 0
        val stride = if (skinned) STRIDE_SKIN else STRIDE_STATIC
        val images = obj.optJSONObject("images")
        var firstImageKey = ""
        if (images != null) {
            val ks = images.keys()
            while (ks.hasNext()) {
                firstImageKey = ks.next()
                break
            }
        }
        val partsArr = obj.optJSONArray("parts") ?: return null
        val parts = ArrayList<PartRaw>(partsArr.length())
        val bounds = floatArrayOf(
            Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE,
            -Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE,
        )
        for (pi in 0 until partsArr.length()) {
            val p = partsArr.optJSONArray(pi) ?: continue
            val vertB64 = p.optString(0, "")
            val idxB64 = p.optString(1, "")
            if (vertB64.isEmpty() || idxB64.isEmpty()) continue

            val vf = decodeFloats(vertB64)
            val idxInt = decodeIndices(idxB64)
            val nv = vf.size / stride
            if (nv <= 0 || idxInt.isEmpty()) continue

            val positions = FloatArray(nv * 3)
            val uvs = FloatArray(nv * 2)
            val boneIdx: FloatArray? = if (skinned) FloatArray(nv * 4) else null
            val boneWt: FloatArray? = if (skinned) FloatArray(nv * 4) else null
            if (skinned) {
                val bi = boneIdx!!
                val bw = boneWt!!
                for (v in 0 until nv) {
                    val o = v * stride
                    positions[v * 3] = vf[o]
                    positions[v * 3 + 1] = vf[o + 1]
                    positions[v * 3 + 2] = vf[o + 2]
                    uvs[v * 2] = vf[o + 3]
                    uvs[v * 2 + 1] = vf[o + 4]
                    bi[v * 4] = vf[o + 5]
                    bi[v * 4 + 1] = vf[o + 6]
                    bi[v * 4 + 2] = vf[o + 7]
                    bi[v * 4 + 3] = vf[o + 8]
                    bw[v * 4] = vf[o + 9]
                    bw[v * 4 + 1] = vf[o + 10]
                    bw[v * 4 + 2] = vf[o + 11]
                    bw[v * 4 + 3] = vf[o + 12]
                    for (k in 0..2) {
                        val c = positions[v * 3 + k]
                        bounds[k] = minOf(bounds[k], c)
                        bounds[k + 3] = maxOf(bounds[k + 3], c)
                    }
                }
            } else {
                for (v in 0 until nv) {
                    val o = v * stride
                    positions[v * 3] = vf[o]
                    positions[v * 3 + 1] = vf[o + 1]
                    positions[v * 3 + 2] = vf[o + 2]
                    uvs[v * 2] = vf[o + 3]
                    uvs[v * 2 + 1] = vf[o + 4]
                    for (k in 0..2) {
                        val c = positions[v * 3 + k]
                        bounds[k] = minOf(bounds[k], c)
                        bounds[k + 3] = maxOf(bounds[k + 3], c)
                    }
                }
            }
            // 索引：只保留 3 的倍数，并转为 uint16（模型单部件顶点数均 < 65536）
            val triCount = idxInt.size / 3
            val indices = ShortArray(triCount * 3)
            val normals = FloatArray(nv * 3)
            var validTris = 0
            for (t in 0 until triCount) {
                val i0 = idxInt[t * 3]
                val i1 = idxInt[t * 3 + 1]
                val i2 = idxInt[t * 3 + 2]
                if (i0 < 0 || i1 < 0 || i2 < 0 || i0 >= nv || i1 >= nv || i2 >= nv) continue
                indices[validTris * 3] = (i0 and 0xFFFF).toShort()
                indices[validTris * 3 + 1] = (i1 and 0xFFFF).toShort()
                indices[validTris * 3 + 2] = (i2 and 0xFFFF).toShort()
                validTris++
                // 面法线累加到三个顶点（与 three.js computeVertexNormals 等价）
                val ax = positions[i1 * 3] - positions[i0 * 3]
                val ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1]
                val az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2]
                val bx = positions[i2 * 3] - positions[i0 * 3]
                val by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1]
                val bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2]
                val nx = ay * bz - az * by
                val ny = az * bx - ax * bz
                val nz = ax * by - ay * bx
                for (vi in intArrayOf(i0, i1, i2)) {
                    normals[vi * 3] += nx
                    normals[vi * 3 + 1] += ny
                    normals[vi * 3 + 2] += nz
                }
            }
            for (v in 0 until nv) {
                val x = normals[v * 3]
                val y = normals[v * 3 + 1]
                val z = normals[v * 3 + 2]
                val len = sqrt(x * x + y * y + z * z)
                if (len > 1e-8f) {
                    normals[v * 3] = x / len
                    normals[v * 3 + 1] = y / len
                    normals[v * 3 + 2] = z / len
                } else {
                    normals[v * 3 + 1] = 1f
                }
            }
            val finalIndices = if (validTris * 3 == indices.size) indices else indices.copyOf(validTris * 3)

            // 材质分组 → 解析贴图 dataURL（空 id 回退到该模型第一张贴图，与 web 一致）
            val groups = ArrayList<GroupRaw>()
            val gArr = p.optJSONArray(2)
            if (gArr != null) {
                for (gi in 0 until gArr.length()) {
                    val g = gArr.optJSONArray(gi) ?: continue
                    val start = g.optInt(0, 0)
                    val count = g.optInt(1, 0)
                    if (count <= 0 || start < 0 || start + count > finalIndices.size) continue
                    val rawId = if (g.isNull(2)) "" else g.optString(2, "")
                    val key = if (rawId.isEmpty()) firstImageKey else rawId
                    val dataUrl = if (images != null && key.isNotEmpty()) images.optString(key, "") else ""
                    groups.add(GroupRaw(start, count, name + "|" + key, dataUrl))
                }
            }
            if (groups.isEmpty()) {
                val dataUrl = if (images != null && firstImageKey.isNotEmpty()) images.optString(firstImageKey, "") else ""
                groups.add(GroupRaw(0, finalIndices.size, name + "|" + firstImageKey, dataUrl))
            }
            parts.add(PartRaw(positions, uvs, boneIdx, boneWt, normals, finalIndices, groups))
        }
        if (parts.isEmpty()) return null
        return ModelData(name, skinned, parts, bounds)
    }

    private fun decodeFloats(b64: String): FloatArray {
        val bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
        val n = bytes.size / 4
        val out = FloatArray(n)
        val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        buf.get(out)
        return out
    }

    private fun decodeIndices(b64: String): IntArray {
        val bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
        val n = bytes.size / 4
        val out = IntArray(n)
        val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer()
        buf.get(out)
        return out
    }

    /** 读 avatarPose.js 的 window.AVATAR_POSES.clips.St_Idle_1（大文件，只切出这一段的数组文本再 JSON 解析） */
    @Synchronized
    private fun loadIdle(context: Context): IdleAnim? {
        if (idleTried) return idleAnim
        idleTried = true
        idleAnim = try {
            parseIdle(context)
        } catch (t: Throwable) {
            Log.w("CodexModelView", "parse St_Idle_1 failed: " + t.message)
            null
        }
        return idleAnim
    }

    private fun parseIdle(context: Context): IdleAnim? {
        val text = CodexStore.readAsset(context, "3d/data/avatarPose.js") ?: return null
        val key = "\"St_Idle_1\""
        val k = text.indexOf(key)
        if (k < 0) return null
        val start = text.indexOf('[', k + key.length)
        if (start < 0) return null
        var depth = 0
        var end = -1
        var i = start
        while (i < text.length) {
            val c = text[i]
            if (c == '[') depth++
            else if (c == ']') {
                depth--
                if (depth == 0) {
                    end = i
                    break
                }
            }
            i++
        }
        if (end < 0) return null
        val arr = JSONArray(text.substring(start, end + 1))
        val n = arr.length()
        if (n < 2) return null
        val frames = FloatArray(n * ANIM_FLOATS)
        var w = 0
        for (fi in 0 until n) {
            val f = arr.optJSONArray(fi) ?: return null
            if (f.length() < ANIM_FLOATS) return null
            for (j in 0 until ANIM_FLOATS) frames[w++] = f.optDouble(j, 0.0).toFloat()
        }
        return IdleAnim(frames, n, 30f)
    }
}

// ---------------------------------------------------------------------------
// GL 渲染
// ---------------------------------------------------------------------------

private class GpuGroup(val start: Int, val count: Int, val texId: Int)

private class GpuPart(
    val pos: FloatBuffer,
    val uv: FloatBuffer,
    val normal: FloatBuffer,
    val indices: ShortArray,
    val idxBuffer: ShortBuffer,
    val boneIdx: FloatBuffer?,
    val boneWt: FloatBuffer?,
    val groups: List<GpuGroup>,
)

class ModelRenderer : GLSurfaceView.Renderer {

    // 与 web/src/model-format.ts 一致的 20 根骨骼 rest（模型空间，单位米）与父索引
    private val rest = arrayOf(
        floatArrayOf(0f, 1.19f, -0.03f), floatArrayOf(0f, 1.23f, -0.04f),
        floatArrayOf(0f, 1.48f, -0.04f), floatArrayOf(0f, 1.69f, -0.04f),
        floatArrayOf(0f, 1.91f, 0f), floatArrayOf(0f, 2.02f, 0f),
        floatArrayOf(-0.12f, 1.19f, -0.03f), floatArrayOf(-0.12f, 0.69f, 0f),
        floatArrayOf(-0.12f, 0.15f, 0.05f), floatArrayOf(-0.04f, 1.86f, 0.01f),
        floatArrayOf(-0.17f, 1.83f, 0.01f), floatArrayOf(-0.47f, 1.65f, 0.01f),
        floatArrayOf(-0.75f, 1.48f, -0.02f),
        floatArrayOf(0.12f, 1.19f, -0.03f), floatArrayOf(0.12f, 0.69f, 0f),
        floatArrayOf(0.12f, 0.15f, 0.05f), floatArrayOf(0.04f, 1.86f, 0.01f),
        floatArrayOf(0.17f, 1.83f, 0.01f), floatArrayOf(0.47f, 1.65f, 0.01f),
        floatArrayOf(0.75f, 1.48f, -0.02f),
    )
    private val parent = intArrayOf(-1, 0, 1, 2, 3, 4, 0, 6, 7, 3, 9, 10, 11, 0, 13, 14, 3, 16, 17, 18)

    // 查看器交互状态（UI 线程写，GL 线程读）
    @Volatile var yaw = 0.5f
    @Volatile var pitch = 0.05f
    @Volatile var dragging = false
    var autoRotate = true
    /** 相机参数（camera.json）：fov_tp 用于投影，dist 作为最小取景距离。UI 线程构造时写入，GL 线程读 */
    @Volatile var camCfg: CameraCfg = CameraCfg.DEFAULT

    /** GL 上传完成后回调（GL 线程调用） */
    var onUpload: ((Boolean) -> Unit)? = null

    private val lock = Any()
    private var pendingVersion = 0
    private var pendingModels: LoadedModels? = null
    private var appliedVersion = 0

    private var lastLoaded: LoadedModels? = null
    private var gpuReady = false
    private var parts = ArrayList<GpuPart>()
    private var idleAnim: IdleAnim? = null
    private var bounds = floatArrayOf(0f, 0f, 0f, 1f, 1f, 1f)

    // GL 资源
    private var skinProgram = 0
    private var staticProgram = 0
    private var aPos = 0
    private var aUv = 0
    private var aNormal = 0
    private var aBoneIdx = 0
    private var aBoneWt = 0
    private var uMvp = 0
    private var uModel = 0
    private var uBone = 0
    private var uTex = 0
    private var uHasTex = 0
    // 静态 shader 的 uniform/attribute
    private var sPos = 0
    private var sUv = 0
    private var sNormal = 0
    private var sMvp = 0
    private var sModel = 0
    private var sTex = 0
    private var sHasTex = 0

    private var viewWidth = 1
    private var viewHeight = 1
    private var lastFrameNanos = 0L
    private var animTime = 0f

    // 每帧复用缓冲
    private val boneMatrices = FloatArray(20 * 16)
    private val animQ = FloatArray(20 * 4)
    private val animWorld = FloatArray(20 * 16)
    private val mTmp = FloatArray(16)
    private val mLocal = FloatArray(16)
    private val mNeg = FloatArray(16)
    private val mvp = FloatArray(16)
    private val proj = FloatArray(16)
    private val view = FloatArray(16)
    private val model = FloatArray(16)
    private val vp = FloatArray(16)

    init {
        for (i in 0 until 20) Matrix.setIdentityM(boneMatrices, i * 16)
    }

    fun offer(gen: Int, loaded: LoadedModels?) {
        synchronized(lock) {
            if (gen >= pendingVersion) {
                pendingVersion = gen
                pendingModels = loaded
            }
        }
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES20.glClearColor(0.055f, 0.071f, 0.125f, 1f)
        GLES20.glEnable(GLES20.GL_DEPTH_TEST)
        GLES20.glDisable(GLES20.GL_CULL_FACE) // 与 web 的 DoubleSide 一致
        buildPrograms()
        gpuReady = false // EGL 重建后资源已失效，下一帧用 lastLoaded 重新上传
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        viewWidth = max(1, width)
        viewHeight = max(1, height)
        GLES20.glViewport(0, 0, viewWidth, viewHeight)
    }

    override fun onDrawFrame(gl: GL10?) {
        // 1) 取新模型 / EGL 重建后重传
        var toUpload: LoadedModels? = null
        var notify = false
        synchronized(lock) {
            if (pendingVersion != appliedVersion) {
                toUpload = pendingModels
                appliedVersion = pendingVersion
                notify = true
            }
        }
        if (toUpload != null || notify) {
            lastLoaded = toUpload
            upload(toUpload)
            gpuReady = true
            onUpload?.invoke(toUpload?.hasModels == true)
        } else if (!gpuReady && lastLoaded != null) {
            upload(lastLoaded)
            gpuReady = true
        }

        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT or GLES20.GL_DEPTH_BUFFER_BIT)
        if (parts.isEmpty()) return

        // 2) 时间推进：自动旋转 + 待机动画
        val now = System.nanoTime()
        val dt = if (lastFrameNanos == 0L) 0f else ((now - lastFrameNanos) / 1_000_000_000f).coerceIn(0f, 0.1f)
        lastFrameNanos = now
        if (autoRotate && !dragging) yaw += dt * 0.55f
        animTime += dt
        if (animTime > 3600f) animTime -= 3600f
        val anim = idleAnim
        if (anim != null) {
            computeBoneMatrices(anim, animTime, boneMatrices)
        } else {
            for (i in 0 until 20) Matrix.setIdentityM(boneMatrices, i * 16)
        }

        // 3) 相机：包围盒居中 + 按半径拉开距离；fov 与最小距离取自 CameraCfg（camera.json）
        val cx = (bounds[0] + bounds[3]) * 0.5f
        val cy = (bounds[1] + bounds[4]) * 0.5f
        val cz = (bounds[2] + bounds[5]) * 0.5f
        val rx = (bounds[3] - bounds[0]) * 0.5f
        val ry = (bounds[4] - bounds[1]) * 0.5f
        val rz = (bounds[5] - bounds[2]) * 0.5f
        val radius = max(sqrt(rx * rx + ry * ry + rz * rz), 0.6f)
        val cfg = camCfg
        val fov = cfg.fovTp.coerceIn(20f, 100f)
        val tanHalf = tan(Math.toRadians(fov * 0.5)).toFloat().coerceAtLeast(0.05f)
        val fitDist = radius / tanHalf * 1.15f // 按垂直 fov 留 15% 边距，模型完整入画
        val dist = max(fitDist, cfg.dist) // 不小于 camera.json 的 dist（2.6m）
        val aspect = viewWidth.toFloat() / viewHeight.toFloat()
        Matrix.perspectiveM(proj, 0, fov, aspect, 0.05f, dist * 6f + 20f)
        Matrix.setLookAtM(view, 0, 0f, 0f, dist, 0f, 0f, 0f, 0f, 1f, 0f)

        Matrix.setIdentityM(model, 0)
        Matrix.translateM(model, 0, -cx, -cy, -cz)
        Matrix.scaleM(model, 0, 0.759f, 0.759f, 0.759f) // 与 web 的角色 rig 缩放一致
        Matrix.rotateM(model, 0, Math.toDegrees(pitch.toDouble()).toFloat(), 1f, 0f, 0f)
        Matrix.rotateM(model, 0, Math.toDegrees(yaw.toDouble()).toFloat(), 0f, 1f, 0f)
        Matrix.multiplyMM(vp, 0, proj, 0, view, 0)
        Matrix.multiplyMM(mvp, 0, vp, 0, model, 0)

        // 4) 画所有部件
        for (part in parts) {
            val skinned = part.boneIdx != null && part.boneWt != null
            if (skinned) {
                GLES20.glUseProgram(skinProgram)
                GLES20.glUniformMatrix4fv(uMvp, 1, false, mvp, 0)
                GLES20.glUniformMatrix4fv(uModel, 1, false, model, 0)
                if (uBone >= 0) GLES20.glUniformMatrix4fv(uBone, 20, false, boneMatrices, 0)
                bindAttr(aPos, part.pos, 3)
                bindAttr(aUv, part.uv, 2)
                bindAttr(aNormal, part.normal, 3)
                bindAttr(aBoneIdx, part.boneIdx, 4)
                bindAttr(aBoneWt, part.boneWt, 4)
                drawGroups(part, uTex, uHasTex)
                GLES20.glDisableVertexAttribArray(aPos)
                GLES20.glDisableVertexAttribArray(aUv)
                GLES20.glDisableVertexAttribArray(aNormal)
                GLES20.glDisableVertexAttribArray(aBoneIdx)
                GLES20.glDisableVertexAttribArray(aBoneWt)
            } else {
                GLES20.glUseProgram(staticProgram)
                GLES20.glUniformMatrix4fv(sMvp, 1, false, mvp, 0)
                GLES20.glUniformMatrix4fv(sModel, 1, false, model, 0)
                bindAttr(sPos, part.pos, 3)
                bindAttr(sUv, part.uv, 2)
                bindAttr(sNormal, part.normal, 3)
                drawGroups(part, sTex, sHasTex)
                GLES20.glDisableVertexAttribArray(sPos)
                GLES20.glDisableVertexAttribArray(sUv)
                GLES20.glDisableVertexAttribArray(sNormal)
            }
        }
    }

    private fun bindAttr(loc: Int, buffer: FloatBuffer?, size: Int) {
        if (loc < 0 || buffer == null) return
        GLES20.glEnableVertexAttribArray(loc)
        GLES20.glVertexAttribPointer(loc, size, GLES20.GL_FLOAT, false, 0, buffer)
    }

    private fun drawGroups(part: GpuPart, texLoc: Int, hasTexLoc: Int) {
        for (g in part.groups) {
            if (g.texId != 0) {
                GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, g.texId)
                GLES20.glUniform1i(texLoc, 0)
                GLES20.glUniform1f(hasTexLoc, 1f)
            } else {
                GLES20.glUniform1f(hasTexLoc, 0f)
            }
            val sb = part.idxBuffer.duplicate()
            sb.position(g.start)
            GLES20.glDrawElements(GLES20.GL_TRIANGLES, g.count, GLES20.GL_UNSIGNED_SHORT, sb)
        }
    }

    // ---- 资源上传 / 释放 ----

    private fun upload(loaded: LoadedModels?) {
        for (p in parts) for (g in p.groups) if (g.texId != 0) {
            GLES20.glDeleteTextures(1, intArrayOf(g.texId), 0)
        }
        parts = ArrayList()
        idleAnim = null
        if (loaded == null) return
        idleAnim = loaded.anim
        bounds = loaded.bounds.copyOf()
        val texCache = HashMap<String, Int>()
        for (m in loaded.models) {
            for (p in m.parts) {
                val pos = toFloatBuffer(p.positions)
                val uv = toFloatBuffer(p.uvs)
                val nrm = toFloatBuffer(p.normals)
                val idxBuf = ShortBuffer.wrap(p.indices)
                val bi = if (p.boneIdx != null) toFloatBuffer(p.boneIdx) else null
                val bw = if (p.boneWt != null) toFloatBuffer(p.boneWt) else null
                val groups = ArrayList<GpuGroup>(p.groups.size)
                for (g in p.groups) {
                    var texId = 0
                    if (g.texKey.isNotEmpty() && g.texDataUrl.isNotEmpty()) {
                        texId = texCache[g.texKey] ?: createTexture(g.texDataUrl)
                        if (texId != 0) texCache[g.texKey] = texId
                    }
                    groups.add(GpuGroup(g.start, g.count, texId))
                }
                parts.add(GpuPart(pos, uv, nrm, p.indices, idxBuf, bi, bw, groups))
            }
        }
    }

    private fun createTexture(dataUrl: String): Int {
        val bmp: Bitmap = CodexUi.decodeDataUrl(dataUrl) ?: return 0
        val ids = IntArray(1)
        GLES20.glGenTextures(1, ids, 0)
        val id = ids[0]
        if (id == 0) {
            bmp.recycle()
            return 0
        }
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_REPEAT)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_REPEAT)
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0)
        bmp.recycle()
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, 0)
        return id
    }

    private fun toFloatBuffer(arr: FloatArray): FloatBuffer {
        val buf = ByteBuffer.allocateDirect(arr.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
        buf.put(arr)
        buf.position(0)
        return buf
    }

    // ---- 骨骼动画（St_Idle_1，20 骨，四元数 slerp + 层级矩阵） ----

    private fun computeBoneMatrices(anim: IdleAnim, timeSec: Float, out: FloatArray) {
        val frames = anim.frames
        val n = anim.frameCount
        val span = (n - 1).toFloat()
        if (span <= 0f) {
            for (i in 0 until 20) Matrix.setIdentityM(out, i * 16)
            return
        }
        var t = (timeSec * anim.fps) % span
        if (t < 0f) t += span
        val i0 = t.toInt().coerceIn(0, n - 2)
        val frac = t - i0
        val fa = i0 * 83
        val fb = (i0 + 1) * 83

        // 帧间混合：根位移线性插值，20 根骨骼四元数 slerp
        for (b in 0 until 20) {
            slerp(animQ, b * 4, frames, fa + 3 + b * 4, frames, fb + 3 + b * 4, frac)
        }
        val tx = frames[fa] + (frames[fb] - frames[fa]) * frac
        val ty = frames[fa + 1] + (frames[fb + 1] - frames[fa + 1]) * frac
        val tz = frames[fa + 2] + (frames[fb + 2] - frames[fa + 2]) * frac

        // 层级：world[i] = parentWorld * T(rest[i]-rest[parent]) * R(quat[i])；根骨再加根位移
        val world = animWorld
        for (i in 0 until 20) {
            quatToMatrix(mLocal, animQ[i * 4], animQ[i * 4 + 1], animQ[i * 4 + 2], animQ[i * 4 + 3])
            val r = rest[i]
            val p = parent[i]
            if (p < 0) {
                mLocal[12] = r[0] + tx
                mLocal[13] = r[1] + ty
                mLocal[14] = r[2] + tz
                System.arraycopy(mLocal, 0, world, i * 16, 16)
            } else {
                val pr = rest[p]
                mLocal[12] = r[0] - pr[0]
                mLocal[13] = r[1] - pr[1]
                mLocal[14] = r[2] - pr[2]
                Matrix.multiplyMM(mTmp, 0, world, p * 16, mLocal, 0)
                System.arraycopy(mTmp, 0, world, i * 16, 16)
            }
        }
        // 蒙皮矩阵 = world[i] * T(-rest[i])
        for (i in 0 until 20) {
            Matrix.setIdentityM(mNeg, 0)
            mNeg[12] = -rest[i][0]
            mNeg[13] = -rest[i][1]
            mNeg[14] = -rest[i][2]
            Matrix.multiplyMM(mTmp, 0, world, i * 16, mNeg, 0)
            System.arraycopy(mTmp, 0, out, i * 16, 16)
        }
    }

    private fun quatToMatrix(m: FloatArray, x0: Float, y0: Float, z0: Float, w0: Float) {
        var x = x0
        var y = y0
        var z = z0
        var w = w0
        val len = sqrt(x * x + y * y + z * z + w * w)
        if (len < 1e-6f) {
            Matrix.setIdentityM(m, 0)
            return
        }
        x /= len
        y /= len
        z /= len
        w /= len
        m[0] = 1f - 2f * (y * y + z * z)
        m[1] = 2f * (x * y + w * z)
        m[2] = 2f * (x * z - w * y)
        m[3] = 0f
        m[4] = 2f * (x * y - w * z)
        m[5] = 1f - 2f * (x * x + z * z)
        m[6] = 2f * (y * z + w * x)
        m[7] = 0f
        m[8] = 2f * (x * z + w * y)
        m[9] = 2f * (y * z - w * x)
        m[10] = 1f - 2f * (x * x + y * y)
        m[11] = 0f
        m[12] = 0f
        m[13] = 0f
        m[14] = 0f
        m[15] = 1f
    }

    private fun slerp(out: FloatArray, oi: Int, a: FloatArray, ai: Int, b: FloatArray, bi: Int, t: Float) {
        val ax = a[ai]; val ay = a[ai + 1]; val az = a[ai + 2]; val aw = a[ai + 3]
        val bx0 = b[bi]; val by0 = b[bi + 1]; val bz0 = b[bi + 2]; val bw0 = b[bi + 3]
        var dot = ax * bx0 + ay * by0 + az * bz0 + aw * bw0
        var sign = 1f
        if (dot < 0f) {
            dot = -dot
            sign = -1f
        }
        if (dot > 0.9995f) {
            var x = ax + (bx0 * sign - ax) * t
            var y = ay + (by0 * sign - ay) * t
            var z = az + (bz0 * sign - az) * t
            var w = aw + (bw0 * sign - aw) * t
            val len = sqrt(x * x + y * y + z * z + w * w)
            if (len > 1e-6f) {
                x /= len; y /= len; z /= len; w /= len
            } else {
                x = ax; y = ay; z = az; w = aw
            }
            out[oi] = x; out[oi + 1] = y; out[oi + 2] = z; out[oi + 3] = w
            return
        }
        val theta0 = acos(dot.coerceIn(-1f, 1f))
        val sin0 = sin(theta0)
        val s0 = sin((1f - t) * theta0) / sin0
        val s1 = sin(t * theta0) / sin0 * sign
        out[oi] = ax * s0 + bx0 * s1
        out[oi + 1] = ay * s0 + by0 * s1
        out[oi + 2] = az * s0 + bz0 * s1
        out[oi + 3] = aw * s0 + bw0 * s1
    }

    // ---- shader ----

    private fun buildPrograms() {
        skinProgram = linkProgram(SKIN_VS, FS)
        staticProgram = linkProgram(STATIC_VS, FS)
        aPos = GLES20.glGetAttribLocation(skinProgram, "aPos")
        aUv = GLES20.glGetAttribLocation(skinProgram, "aUv")
        aNormal = GLES20.glGetAttribLocation(skinProgram, "aNormal")
        aBoneIdx = GLES20.glGetAttribLocation(skinProgram, "aBoneIdx")
        aBoneWt = GLES20.glGetAttribLocation(skinProgram, "aBoneWt")
        uMvp = GLES20.glGetUniformLocation(skinProgram, "uMVP")
        uModel = GLES20.glGetUniformLocation(skinProgram, "uModel")
        uBone = GLES20.glGetUniformLocation(skinProgram, "uBone[0]")
        if (uBone < 0) uBone = GLES20.glGetUniformLocation(skinProgram, "uBone")
        uTex = GLES20.glGetUniformLocation(skinProgram, "uTex")
        uHasTex = GLES20.glGetUniformLocation(skinProgram, "uHasTex")

        sPos = GLES20.glGetAttribLocation(staticProgram, "aPos")
        sUv = GLES20.glGetAttribLocation(staticProgram, "aUv")
        sNormal = GLES20.glGetAttribLocation(staticProgram, "aNormal")
        sMvp = GLES20.glGetUniformLocation(staticProgram, "uMVP")
        sModel = GLES20.glGetUniformLocation(staticProgram, "uModel")
        sTex = GLES20.glGetUniformLocation(staticProgram, "uTex")
        sHasTex = GLES20.glGetUniformLocation(staticProgram, "uHasTex")
    }

    private fun linkProgram(vs: String, fs: String): Int {
        val v = compileShader(GLES20.GL_VERTEX_SHADER, vs)
        val f = compileShader(GLES20.GL_FRAGMENT_SHADER, fs)
        val p = GLES20.glCreateProgram()
        GLES20.glAttachShader(p, v)
        GLES20.glAttachShader(p, f)
        GLES20.glLinkProgram(p)
        val ok = IntArray(1)
        GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
        if (ok[0] == 0) Log.e("CodexModelView", "link failed: " + GLES20.glGetProgramInfoLog(p))
        GLES20.glDeleteShader(v)
        GLES20.glDeleteShader(f)
        return p
    }

    private fun compileShader(type: Int, src: String): Int {
        val s = GLES20.glCreateShader(type)
        GLES20.glShaderSource(s, src)
        GLES20.glCompileShader(s)
        val ok = IntArray(1)
        GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
        if (ok[0] == 0) Log.e("CodexModelView", "compile failed: " + GLES20.glGetShaderInfoLog(s))
        return s
    }

    companion object {
        // GLSL ES 1.00 不允许非常量下标索引 uniform 数组，这里用 20 路常量索引 if 链选骨骼矩阵
        private const val SKIN_VS = """
            uniform mat4 uMVP;
            uniform mat4 uModel;
            uniform mat4 uBone[20];
            attribute vec3 aPos;
            attribute vec2 aUv;
            attribute vec3 aNormal;
            attribute vec4 aBoneIdx;
            attribute vec4 aBoneWt;
            varying vec2 vUv;
            varying vec3 vNormal;
            mat4 boneAt(float i) {
              if (i < 0.5) return uBone[0];
              if (i < 1.5) return uBone[1];
              if (i < 2.5) return uBone[2];
              if (i < 3.5) return uBone[3];
              if (i < 4.5) return uBone[4];
              if (i < 5.5) return uBone[5];
              if (i < 6.5) return uBone[6];
              if (i < 7.5) return uBone[7];
              if (i < 8.5) return uBone[8];
              if (i < 9.5) return uBone[9];
              if (i < 10.5) return uBone[10];
              if (i < 11.5) return uBone[11];
              if (i < 12.5) return uBone[12];
              if (i < 13.5) return uBone[13];
              if (i < 14.5) return uBone[14];
              if (i < 15.5) return uBone[15];
              if (i < 16.5) return uBone[16];
              if (i < 17.5) return uBone[17];
              if (i < 18.5) return uBone[18];
              return uBone[19];
            }
            void main() {
              mat4 skin = boneAt(aBoneIdx.x) * aBoneWt.x + boneAt(aBoneIdx.y) * aBoneWt.y
                        + boneAt(aBoneIdx.z) * aBoneWt.z + boneAt(aBoneIdx.w) * aBoneWt.w;
              vec4 p = skin * vec4(aPos, 1.0);
              vec3 n = mat3(skin) * aNormal;
              gl_Position = uMVP * p;
              vNormal = mat3(uModel) * n;
              vUv = aUv;
            }
        """

        private const val STATIC_VS = """
            uniform mat4 uMVP;
            uniform mat4 uModel;
            attribute vec3 aPos;
            attribute vec2 aUv;
            attribute vec3 aNormal;
            varying vec2 vUv;
            varying vec3 vNormal;
            void main() {
              gl_Position = uMVP * vec4(aPos, 1.0);
              vNormal = mat3(uModel) * aNormal;
              vUv = aUv;
            }
        """

        private const val FS = """
            precision mediump float;
            uniform sampler2D uTex;
            uniform float uHasTex;
            varying vec2 vUv;
            varying vec3 vNormal;
            void main() {
              vec4 base = vec4(0.42, 0.39, 0.45, 1.0);
              if (uHasTex > 0.5) base = texture2D(uTex, vUv);
              if (base.a < 0.08) discard;
              vec3 n = normalize(vNormal);
              float diff = max(dot(n, normalize(vec3(0.35, 0.75, 0.6))), 0.0);
              float light = 0.62 + 0.48 * diff;
              gl_FragColor = vec4(base.rgb * light, 1.0);
            }
        """
    }
}
