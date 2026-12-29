package org.lin0.relay

import kotlin.math.*
import kotlin.random.Random

internal class PaperMotion(private val model: PaperLibrary.Model, private val identity: String) {
    private data class Gesture(val clip: PaperLibrary.Clip, val started: Double, val endsAt: Double, val name: String = "")
    private data class Completion(val clip: PaperLibrary.Clip, val started: Double, val from: PaperLibrary.Frame)

    companion object {
        private val ambientClips = listOf("expression:curieux", "expression:heureux", "expression:attentif", "expression:timide", "wink")
        private fun identityHash(key: String): UInt =
            key.fold(2_166_136_261u) { acc, char -> (acc xor char.code.toUInt()) * 16_777_619u }
    }

    var frame: PaperLibrary.Frame = PaperLibrary.frame(model, "idle", 0.0)
        private set
    var age = 0.0
        private set
    val isCompleting: Boolean get() = completion != null
    private var lastSampleNow = -1.0
    private var lastSampleState = ""
    private var lastSampleAmbient = false
    private var current = "idle"
    private var previous: PaperLibrary.Frame? = null
    private var enteringFrom: PaperLibrary.Frame? = null
    private var workStarted = 0.0
    private var phase = 0.0
    private var workRound = 0
    private var lastGesture: String? = null
    private var gesture: Gesture? = null
    private var completion: Completion? = null
    private val idlePhase: Double = (identityHash(identity.ifEmpty { "idle" }) % 1280u).toDouble() / 100.0
    private var nextAmbientAt = 0.0
    private var lastAmbient: String? = null
    private var ambientGesture: Gesture? = null

    fun reset(state: String) {
        current = "idle"
        age = 0.0
        lastSampleNow = -1.0
        lastSampleState = ""
        lastSampleAmbient = false
        previous = null
        enteringFrom = null
        gesture = null
        completion = null
        ambientGesture = null
        nextAmbientAt = 0.0
        lastAmbient = null
        frame = PaperLibrary.frame(model, state, 0.0)
    }

    fun sample(state: String, now: Double, ambient: Boolean = false): PaperLibrary.Frame {
        if (lastSampleNow == now && lastSampleState == state && lastSampleAmbient == ambient) {
            return frame
        }
        val dt = if (lastSampleNow < 0.0) 0.0 else (now - lastSampleNow).coerceIn(0.0, 0.08)
        lastSampleNow = now
        lastSampleState = state
        lastSampleAmbient = ambient
        step(state, now, dt, ambient)
        return frame
    }

    private fun morph(start: PaperLibrary.Frame, end: PaperLibrary.Frame, progress: Double): PaperLibrary.Frame {
        val clamped = progress.coerceIn(0.0, 1.0)
        if (clamped <= 0.001) return start
        if (clamped >= 0.999) return end
        val amount = (clamped * clamped * (3 - 2 * clamped)).toFloat()
        return when {
            start.outline == null && end.outline != null -> end.blend(start.copy(outline = model.outline, outlinePath = model.outlinePath), amount)
            start.outline != null && end.outline == null -> end.copy(outline = model.outline, outlinePath = model.outlinePath).blend(start, amount)
            else -> end.blend(start, amount)
        }
    }

    fun step(state: String, now: Double, dt: Double, ambient: Boolean = false) {
        val normalizedState = if (state == "sleep") "asleep" else state
        val work = model.work
        val base = model.workBase
        if (work != null && base != null) {
            if (normalizedState == "work") {
                stepWork(work, base, now)
                return
            }
            if (normalizedState == "idle" && current == "work") {
                model.clips[work.completionClip]?.let { clip ->
                    completion = Completion(clip, now, frame)
                    current = "idle"
                    gesture = null
                    ambientGesture = null
                    nextAmbientAt = 0.0
                }
            }
            val finishing = completion
            if (finishing != null && normalizedState == "idle") {
                val elapsed = now - finishing.started
                if (elapsed < finishing.clip.duration) {
                    val target = finishing.clip.frameAt(elapsed, work.fps, playOnce = true)
                    val blend = min(1.0, elapsed / work.completionMorph)
                    frame = morph(finishing.from, target, blend)
                } else {
                    previous = finishing.clip.frameAt(finishing.clip.duration, work.fps, playOnce = true)
                    frame = requireNotNull(previous)
                    completion = null
                    age = 0.0
                }
                return
            }
        }
        completion = null
        if (current != normalizedState) {
            previous = frame
            current = normalizedState
            age = 0.0
            ambientGesture = null
            nextAmbientAt = 0.0
        }
        age += dt
        if (current == "idle") {
            stepIdle(now, ambient)
            return
        }
        val target = PaperLibrary.frame(model, current, age)
        val from = previous
        frame = if (from != null && age < 0.4) {
            target.blend(from, (1 - (1 - age / 0.4).pow(5)).toFloat())
        } else {
            previous = null
            target
        }
    }

    private fun stepWork(work: PaperLibrary.Work, base: PaperLibrary.Clip, now: Double) {
        ambientGesture = null
        nextAmbientAt = 0.0
        if (current != "work") {
            enteringFrom = frame
            current = "work"
            previous = null
            completion = null
            val hash = identityHash(identity.ifEmpty { "work" })
            phase = (hash % (base.duration * 100).roundToInt().coerceAtLeast(1).toUInt()).toDouble() / 100
            workStarted = now
            workRound = 0
            lastGesture = null
            gesture = null
        }
        val elapsed = now - workStarted + phase
        val round = (elapsed / base.duration).toInt()
        if (round > workRound) {
            workRound = round
            if (Random.nextDouble() < work.gestureChance) {
                val name = work.gestures.filter { it != lastGesture }.randomOrNull()
                val clip = name?.let(model.clips::get)
                if (clip != null && name != null) {
                    lastGesture = name
                    gesture = Gesture(clip, now, now + clip.duration + 2 * work.morph, name)
                }
            }
        }
        val baseFrame = base.frameAt(elapsed, work.fps)
        val playing = gesture
        val composed = if (playing != null && now < playing.endsAt) {
            val t = now - playing.started
            val local = (t - work.morph).coerceIn(0.0, playing.clip.duration)
            val clipFrame = playing.clip.frameAt(local, work.fps, playOnce = true)
            val target = composeGesture(playing.name, baseFrame, clipFrame, local, playing.clip.duration)
            val blend = minOf(1.0, t / work.morph, (playing.endsAt - now) / work.morph)
            morph(baseFrame, target, blend)
        } else {
            gesture = null
            baseFrame
        }
        val from = enteringFrom
        frame = if (from != null && now - workStarted < work.morph) {
            morph(from, composed, (now - workStarted) / work.morph)
        } else {
            enteringFrom = null
            composed
        }
    }

    // The three shared clips carry a different character's outline. Keep this role's
    // transform, eye slots and material and borrow only the timed effects.
    private fun composeGesture(name: String, base: PaperLibrary.Frame, shared: PaperLibrary.Frame,
        time: Double, duration: Double): PaperLibrary.Frame {
        fun ramp(v: Double): Float {
            val x = v.coerceIn(0.0, 1.0)
            return (x * x * (3 - 2 * x)).toFloat()
        }
        val body = base.body
        val face = base.copy(outline = null, outlinePath = null, notification = null, notificationAlpha = 0f,
            dots = emptyList(), arcs = emptyList(), dotsBehind = false)
        return when (name) {
            "orbit" -> {
                // The leading arc traverses its front and back layers in 2.2 seconds.
                val phase = 3.5 - 2 * PI * time / 2.2
                val weight = ramp(time / .35) * ramp((duration - time) / .65)
                val dx = cos(phase).toFloat() * weight * (if (model.role in listOf("goutte", "triangle")) 10f else 15f)
                val dy = sin(phase).toFloat() * weight * (if (model.role == "capsule") 5f else 8f)
                face.copy(arcs = shared.arcs, eyes = base.eyes.map { eye ->
                    eye.copyOf().apply { this[8] += dx; this[9] += dy }
                })
            }
            "thinking" -> {
                val (y, gap, radius, lift) = when (model.role) {
                    "triangle" -> floatArrayOf(22f, 27.5f, 8f, 10f)
                    "goutte" -> floatArrayOf(26f, 22.5f, 7.4f, 9.5f)
                    "nuage" -> floatArrayOf(12f, 27.5f, 8.2f, 9.8f)
                    "capsule" -> floatArrayOf(4f, 31f, 8.2f, 8.6f)
                    else -> floatArrayOf(4f, 30.5f, 8.6f, 11.2f)
                }
                fun point(index: Int, opacity: Float = 1f): FloatArray {
                    val phase = (time - .12 - index * .20) % 1.24
                    val pulse = if (phase in 0.0..0.67) sin(PI * phase / .67).pow(2).toFloat() else 0f
                    val x = (index - 1) * gap
                    val h = y - lift * pulse
                    val r = radius * (1 + .28f * pulse)
                    return floatArrayOf(-r, -r, 2*r, 2*r, 1f, 0f, 0f, 1f,
                        body[0]*x + body[2]*h + body[4], body[1]*x + body[3]*h + body[5],
                        opacity * (.58f + .42f * pulse))
                }
                val middle = ramp((time - .08) / .20) * ramp((duration - .08 - time) / .22)
                face.copy(eyes = listOf(point(0), point(2), point(1, middle)))
            }
            "burst" -> {
                val gather = ramp(time / .44) * (1 - ramp((time - .44) / .34))
                val pop = sin(PI * ((time - .44) / .46).coerceIn(0.0, 1.0)).toFloat()
                val scale = 1f - .14f * gather + .055f * pop
                val matrix = body.copyOf().apply { for (j in 0..3) this[j] *= scale }
                val eyes = base.eyes.map { eye ->
                    eye.copyOf().apply {
                        this[8] = body[4] + (this[8] - body[4]) * scale
                        this[9] = body[5] + (this[9] - body[5]) * scale - 4.5f * pop
                        this[3] *= 1f - .22f * gather + .14f * pop
                        this[1] = -this[3] / 2
                    }
                }
                val dots = shared.dots.mapIndexed { index, particle ->
                    val dist = hypot(particle.x, particle.y)
                    val angle = if (dist > .001f) atan2(particle.y, particle.x) else index * 2.094395f
                    val x = cos(angle)
                    val y = sin(angle)
                    // Support of the original Bézier control hull along the particle ray.
                    var rim = 0f
                    val points = model.outline
                    for (j in 0 until points.lastIndex step 2) {
                        rim = max(rim, (matrix[0]*x + matrix[1]*y)*points[j] + (matrix[2]*x + matrix[3]*y)*points[j+1])
                    }
                    val radial = rim + particle.radius + 4f + min(26f, dist * .38f)
                    particle.copy(x = body[4] + x * radial, y = body[5] + y * radial)
                }
                face.copy(body = matrix, eyes = eyes, arcs = shared.arcs, dotsBehind = shared.dotsBehind, dots = dots)
            }
            else -> shared
        }
    }

    private fun stepIdle(now: Double, ambient: Boolean) {
        val baseFrame = PaperLibrary.frame(model, "idle", age + idlePhase)
        if (ambient) {
            if (nextAmbientAt == 0.0) {
                val hash = identityHash("$identity|amb")
                nextAmbientAt = now + 2.5 + (hash % 700u).toDouble() / 100.0
            }
            if (ambientGesture == null && now >= nextAmbientAt) {
                val candidates = ambientClips.filter { it != lastAmbient && model.clips.containsKey(it) }
                val name = candidates.randomOrNull()
                val clip = name?.let(model.clips::get)
                if (clip != null) {
                    lastAmbient = name
                    val hold = min(2.0, clip.duration)
                    val morphDur = 0.34
                    ambientGesture = Gesture(clip, now, now + hold + 2 * morphDur)
                    nextAmbientAt = now + hold + 2 * morphDur + 5.5 + Random.nextDouble() * 5.5
                } else {
                    nextAmbientAt = now + 6.0 + Random.nextDouble() * 4.0
                }
            }
            val activeAmb = ambientGesture
            if (activeAmb != null && now < activeAmb.endsAt) {
                val morphDur = 0.34
                val t = now - activeAmb.started
                val target = activeAmb.clip.frameAt((t - morphDur).coerceAtLeast(0.0), 20.0, playOnce = true)
                val blend = minOf(1.0, t / morphDur, (activeAmb.endsAt - now) / morphDur).coerceAtLeast(0.0)
                val composed = morph(baseFrame, target, blend)
                val from = previous
                frame = if (from != null && age < 0.4) {
                    composed.blend(from, (1 - (1 - age / 0.4).pow(5)).toFloat())
                } else {
                    previous = null
                    composed
                }
                return
            } else {
                ambientGesture = null
            }
        }
        val from = previous
        frame = if (from != null && age < 0.4) {
            baseFrame.blend(from, (1 - (1 - age / 0.4).pow(5)).toFloat())
        } else {
            previous = null
            baseFrame
        }
    }
}
