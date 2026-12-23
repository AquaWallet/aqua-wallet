package io.aquawallet.backdropblur

import android.content.Context
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import kotlin.math.ceil

private const val MASK_STOPS = 8

class AquaBackdropBlurView(context: Context) : View(context) {
    private val backdrop: Backdrop? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Backdrop() else null
    private var observedTree: ViewTreeObserver? = null

    private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
        backdrop?.capture()
        true
    }

    var blurRadius: Float = 0f
        set(value) {
            field = value
            backdrop?.invalidateEffect()
            invalidate()
        }

    var fadeStart: Float = 0f
        set(value) {
            field = value
            backdrop?.invalidateEffect()
            invalidate()
        }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (backdrop != null) {
            observedTree = viewTreeObserver.also { it.addOnPreDrawListener(preDrawListener) }
        }
    }

    override fun onDetachedFromWindow() {
        observedTree?.takeIf { it.isAlive }?.removeOnPreDrawListener(preDrawListener)
        observedTree = null
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        backdrop?.invalidateEffect()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (canvas.isHardwareAccelerated) {
            backdrop?.draw(canvas)
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private inner class Backdrop {
        private val node = RenderNode("AquaBackdropBlur")
        private val transform = Matrix()
        private var isEffectValid = false
        private var hasContent = false

        fun invalidateEffect() {
            isEffectValid = false
        }

        private val captureScale = resources.displayMetrics.density.coerceAtLeast(1f)

        fun capture() {
            val w = ceil(width / captureScale).toInt()
            val h = ceil(height / captureScale).toInt()
            if (w <= 0 || h <= 0 || blurRadius <= 0f || !isShown) {
                setHasContent(false)
                return
            }
            node.setPosition(0, 0, w, h)
            if (!isEffectValid) {
                node.setRenderEffect(createEffect(scaledHeight = h))
                isEffectValid = true
            }
            // A ScrollView's stretch overscroll sticks to the node being recorded, so use a fresh one each frame.
            val content = RenderNode("AquaBackdropBlurContent").apply { setPosition(0, 0, w, h) }
            val contentCanvas = content.beginRecording(w, h)
            try {
                contentCanvas.scale(1f / captureScale, 1f / captureScale)
                drawViewsBehind(contentCanvas)
            } finally {
                content.endRecording()
            }
            node.beginRecording(w, h).also { it.drawRenderNode(content) }
            node.endRecording()
            setHasContent(true)
        }

        private fun setHasContent(value: Boolean) {
            if (hasContent == value) return
            hasContent = value
            invalidate()
        }

        fun draw(canvas: Canvas) {
            if (hasContent) {
                val saveCount = canvas.save()
                canvas.scale(captureScale, captureScale)
                canvas.drawRenderNode(node)
                canvas.restoreToCount(saveCount)
            }
        }

        private fun createEffect(scaledHeight: Int): RenderEffect {
            // Skia converts RenderEffect's radius to sigma = 0.57735 * radius + 0.5.
            val sigma = blurRadius * resources.displayMetrics.density / captureScale
            val radius = ((sigma - 0.5f) / 0.57735f).coerceAtLeast(0.01f)
            val blur = RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP)
            if (fadeStart >= 1f) return blur
            val maskColors = IntArray(MASK_STOPS + 1) { index ->
                val t = index.toFloat() / MASK_STOPS
                Color.argb(1f - t * t * t, 0f, 0f, 0f)
            }
            val mask = LinearGradient(
                0f,
                fadeStart.coerceIn(0f, 1f) * scaledHeight,
                0f,
                scaledHeight.toFloat(),
                maskColors,
                null,
                Shader.TileMode.CLAMP,
            )
            return RenderEffect.createBlendModeEffect(
                blur,
                RenderEffect.createShaderEffect(mask),
                BlendMode.DST_IN,
            )
        }

        private fun drawViewsBehind(canvas: Canvas) {
            val chain = ArrayList<View>()
            var view: View = this@AquaBackdropBlurView
            chain.add(view)
            while (true) {
                val parent = view.parent as? ViewGroup ?: break
                chain.add(parent)
                view = parent
            }
            chain.reverse()

            transform.reset()
            for (index in 1 until chain.size) {
                val child = chain[index]
                transform.preTranslate(child.left.toFloat(), child.top.toFloat())
                if (!child.matrix.isIdentity) transform.preConcat(child.matrix)
                if (index < chain.size - 1) {
                    transform.preTranslate(-child.scrollX.toFloat(), -child.scrollY.toFloat())
                }
            }
            val inverse = Matrix()
            if (!transform.invert(inverse)) return
            canvas.concat(inverse)

            for (index in 0 until chain.size - 1) {
                val group = chain[index] as ViewGroup
                val next = chain[index + 1]
                // A screen's background often sits on an ancestor; without it the copy is see-through.
                drawBackground(canvas, group, isScrolled = index > 0)
                for (position in 0 until group.childCount) {
                    val child = group.getChildAt(group.getChildDrawingOrder(position))
                    if (child === next) break
                    drawChild(canvas, child)
                }
                if (index < chain.size - 2) {
                    canvas.translate(next.left.toFloat(), next.top.toFloat())
                    if (!next.matrix.isIdentity) canvas.concat(next.matrix)
                    canvas.translate(-next.scrollX.toFloat(), -next.scrollY.toFloat())
                }
            }
        }

        private fun drawBackground(canvas: Canvas, view: View, isScrolled: Boolean) {
            val background = view.background ?: return
            if (!isScrolled) {
                background.draw(canvas)
                return
            }
            val saveCount = canvas.save()
            canvas.translate(view.scrollX.toFloat(), view.scrollY.toFloat())
            background.draw(canvas)
            canvas.restoreToCount(saveCount)
        }

        private fun drawChild(canvas: Canvas, child: View) {
            if (child.visibility != VISIBLE || child.alpha <= 0f) return
            val saveCount = canvas.save()
            canvas.translate(child.left.toFloat(), child.top.toFloat())
            if (!child.matrix.isIdentity) canvas.concat(child.matrix)
            if (child.alpha < 1f) {
                canvas.saveLayerAlpha(
                    0f,
                    0f,
                    child.width.toFloat(),
                    child.height.toFloat(),
                    (child.alpha * 255).toInt(),
                )
            }
            canvas.translate(-child.scrollX.toFloat(), -child.scrollY.toFloat())
            child.draw(canvas)
            canvas.restoreToCount(saveCount)
        }
    }
}
