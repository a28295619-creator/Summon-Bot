import SwiftUI
import Combine

struct PaperFrame {
    struct Dot {
        let x: Double
        let y: Double
        let radius: Double
        let alpha: Double
        let path: Path?
        let rotation: Double

        func scaledAlpha(_ factor: Double) -> Dot {
            Dot(x: x, y: y, radius: radius, alpha: alpha * factor, path: path, rotation: rotation)
        }
    }
    struct NotificationDot {
        let x: Double
        let y: Double
        let radius: Double
        var alpha: Double = 1
    }

    var body: [Double]
    var eyes: [[Double]]
    var alpha: Double
    var outline: [Double]
    var cachedOutlinePath: Path?
    var arcs: [PaperLibrary.Arc]
    var dots: [Dot]
    var dotsBehind: Bool
    var notification: NotificationDot?

    init(_ value: [String: Any]) {
        body = value["body"] as? [Double] ?? [1, 0, 0, 1, 0, 0]
        eyes = value["eyes"] as? [[Double]] ?? []
        alpha = value["alpha"] as? Double ?? 1
        outline = value["outline"] as? [Double] ?? []
        cachedOutlinePath = Self.buildOutlinePath(outline)
        arcs = (value["arcs"] as? [[String: Any]] ?? []).map {
            PaperLibrary.Arc(
                back: PaperLibrary.path($0["back"] as? [[Any]] ?? []),
                front: PaperLibrary.path($0["front"] as? [[Any]] ?? []),
                width: $0["width"] as? Double ?? 1,
                opacity: $0["opacity"] as? Double ?? 1
            )
        }
        dots = (value["dots"] as? [[String: Any]] ?? []).map { dot in
            let commands = dot["path"] as? [[Any]]
            return Dot(
                x: dot["x"] as? Double ?? 0,
                y: dot["y"] as? Double ?? 0,
                radius: dot["r"] as? Double ?? 0,
                alpha: dot["alpha"] as? Double ?? 1,
                path: commands.map { PaperLibrary.path($0) },
                rotation: dot["rotation"] as? Double ?? 0
            )
        }
        dotsBehind = value["dotsBehind"] as? Bool == true
        if let n = value["notification"] as? [Double], n.count == 3 {
            notification = NotificationDot(x: n[0], y: n[1], radius: n[2])
        } else {
            notification = nil
        }
    }

    private static func buildOutlinePath(_ outline: [Double]) -> Path? {
        guard outline.count >= 2 else { return nil }
        var path = Path()
        path.move(to: CGPoint(x: outline[0], y: outline[1]))
        var i = 2
        while i + 5 < outline.count {
            path.addCurve(
                to: CGPoint(x: outline[i + 4], y: outline[i + 5]),
                control1: CGPoint(x: outline[i], y: outline[i + 1]),
                control2: CGPoint(x: outline[i + 2], y: outline[i + 3])
            )
            i += 6
        }
        path.closeSubpath()
        return path
    }

    mutating func clearSharedOutline() {
        outline = []
        cachedOutlinePath = nil
    }

    func blended(from: PaperFrame, amount: Double) -> PaperFrame {
        if amount <= 0.001 { return from }
        if amount >= 0.999 { return self }
        var result = self
        func mix(_ a: [Double], _ b: [Double]) -> [Double] {
            guard a.count == b.count else { return b }
            var out = [Double]()
            out.reserveCapacity(b.count)
            for idx in 0..<b.count {
                out.append(a[idx] + (b[idx] - a[idx]) * amount)
            }
            return out
        }
        result.body = mix(from.body, body)
        if !outline.isEmpty && outline.count == from.outline.count {
            result.outline = mix(from.outline, outline)
            result.cachedOutlinePath = Self.buildOutlinePath(result.outline)
        } else if outline.isEmpty && from.outline.isEmpty {
            result.outline = []
            result.cachedOutlinePath = nil
        }

        // Align eye slots by index; fade missing slots in/out via [10] opacity without 5-dot flash.
        let maxEyes = max(from.eyes.count, eyes.count)
        var blendedEyes: [[Double]] = []
        blendedEyes.reserveCapacity(maxEyes)
        for idx in 0..<maxEyes {
            if idx < from.eyes.count && idx < eyes.count {
                blendedEyes.append(mix(from.eyes[idx], eyes[idx]))
            } else if idx < from.eyes.count {
                var faded = from.eyes[idx]
                if faded.count >= 11 { faded[10] *= (1 - amount) }
                if faded.count < 11 || faded[10] > 0.004 { blendedEyes.append(faded) }
            } else if idx < eyes.count {
                var appearing = eyes[idx]
                if appearing.count >= 11 { appearing[10] *= amount }
                if appearing.count < 11 || appearing[10] > 0.004 { blendedEyes.append(appearing) }
            }
        }
        result.eyes = blendedEyes

        // Blend outer dots and arcs independently by source/target weight instead of fading body alpha.
        if !from.dots.isEmpty && from.dots.count == dots.count {
            result.dots = (0..<dots.count).map { i in
                let a = from.dots[i], b = dots[i]
                return Dot(
                    x: a.x + (b.x - a.x) * amount,
                    y: a.y + (b.y - a.y) * amount,
                    radius: a.radius + (b.radius - a.radius) * amount,
                    alpha: a.alpha + (b.alpha - a.alpha) * amount,
                    path: b.path ?? a.path,
                    rotation: a.rotation + (b.rotation - a.rotation) * amount
                )
            }
        } else if !from.dots.isEmpty || !dots.isEmpty {
            let outgoing = from.dots.map { $0.scaledAlpha(1 - amount) }.filter { $0.alpha > 0.008 }
            let incoming = dots.map { $0.scaledAlpha(amount) }.filter { $0.alpha > 0.008 }
            result.dots = outgoing + incoming
            result.dotsBehind = dots.isEmpty ? from.dotsBehind : dotsBehind
        }

        if !from.arcs.isEmpty && from.arcs.count == arcs.count {
            result.arcs = (0..<arcs.count).map { i in
                let a = from.arcs[i], b = arcs[i]
                return PaperLibrary.Arc(
                    back: b.back,
                    front: b.front,
                    width: a.width + (b.width - a.width) * amount,
                    opacity: a.opacity + (b.opacity - a.opacity) * amount
                )
            }
        } else if !from.arcs.isEmpty || !arcs.isEmpty {
            let outgoing = from.arcs.map {
                PaperLibrary.Arc(back: $0.back, front: $0.front, width: $0.width, opacity: $0.opacity * (1 - amount))
            }.filter { $0.opacity > 0.008 }
            let incoming = arcs.map {
                PaperLibrary.Arc(back: $0.back, front: $0.front, width: $0.width, opacity: $0.opacity * amount)
            }.filter { $0.opacity > 0.008 }
            result.arcs = outgoing + incoming
        }

        if let fn = from.notification, let tn = notification {
            result.notification = NotificationDot(
                x: fn.x + (tn.x - fn.x) * amount,
                y: fn.y + (tn.y - fn.y) * amount,
                radius: fn.radius + (tn.radius - fn.radius) * amount,
                alpha: fn.alpha + (tn.alpha - fn.alpha) * amount
            )
        } else if let fn = from.notification {
            result.notification = NotificationDot(x: fn.x, y: fn.y, radius: fn.radius, alpha: fn.alpha * (1 - amount))
        } else if let tn = notification {
            result.notification = NotificationDot(x: tn.x, y: tn.y, radius: tn.radius, alpha: tn.alpha * amount)
        }

        result.alpha = from.alpha + (alpha - from.alpha) * amount
        return result
    }

    var transform: CGAffineTransform {
        CGAffineTransform(a: body[0], b: body[1], c: body[2], d: body[3], tx: body[4], ty: body[5])
    }
    var isIdentityTransform: Bool {
        body.count >= 6
            && abs(body[0] - 1) < 0.0005 && abs(body[1]) < 0.0005
            && abs(body[2]) < 0.0005 && abs(body[3] - 1) < 0.0005
            && abs(body[4]) < 0.0005 && abs(body[5]) < 0.0005
    }
    var outlinePath: Path? { cachedOutlinePath }
}

@MainActor enum PaperLibrary {
    nonisolated static func path(_ ops: [[Any]]) -> Path {
        var path = Path()
        for op in ops {
            func n(_ i: Int) -> CGFloat { (op[i] as? NSNumber).map { CGFloat($0.doubleValue) } ?? 0 }
            switch op.first as? String {
            case "M": path.move(to: CGPoint(x:n(1), y:n(2)))
            case "L": path.addLine(to: CGPoint(x:n(1), y:n(2)))
            case "Q": path.addQuadCurve(to: CGPoint(x:n(3), y:n(4)), control: CGPoint(x:n(1), y:n(2)))
            case "C": path.addCurve(to: CGPoint(x:n(5), y:n(6)), control1: CGPoint(x:n(1), y:n(2)), control2: CGPoint(x:n(3), y:n(4)))
            case "Z": path.closeSubpath()
            default: break
            }
        }
        return path
    }

    static let ids=["cercle","galet","squircle","capsule","triangle","hexagone","nuage","goutte"]
    static let synthesizedSharedGestures: Set<String> = ["orbit", "thinking", "burst"]

    static func localizedShapeName(_ id: String, i18n: SummonI18n = .active) -> String {
        let canonical = role(id)
        let key = "avatar.shape.\(canonical)"
        let resolved = i18n.t(key)
        if resolved != key { return resolved }
        return canonical
    }

    static func localizedTemplateName(_ template: [String: String], i18n: SummonI18n = .active) -> String {
        if let id = template["id"], !id.isEmpty {
            let key = "avatar.color.\(id)"
            let resolved = i18n.t(key)
            if resolved != key { return resolved }
        }
        return template["name"] ?? ""
    }

    static let data:[String:Any] = {
        guard let url=Bundle.main.url(forResource:"paper-avatars",withExtension:"json"),let bytes=try? Data(contentsOf:url),let value=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any] else { return [:] }
        return value
    }()
    static let models=data["characters"] as? [String:[String:Any]] ?? [:]
    static let templates=data["templates"] as? [[String:String]] ?? []
    static let bodies=models.mapValues { PaperLibrary.path($0["body"] as? [[Any]] ?? []) }
    private static let outlines = models.mapValues { model in
        (model["body"] as? [[Any]] ?? []).flatMap { command in
            command.dropFirst().compactMap { ($0 as? NSNumber)?.doubleValue }
        }
    }
    static let fibers=data["fibers"] as? [[Double]] ?? []
    static let fibersPath: Path = {
        var path = Path()
        for fiber in fibers where fiber.count >= 4 {
            path.move(to: CGPoint(x: fiber[0], y: fiber[1]))
            path.addLine(to: CGPoint(x: fiber[0] + fiber[2], y: fiber[1] + fiber[3]))
        }
        return path
    }()
    struct Clip {
        let duration: Double
        let once: Bool
        let pingpong: Bool
        let rows: [PaperFrame]

        init(_ value: [String: Any]) {
            duration = value["duration"] as? Double ?? 6.4
            once = value["once"] as? Bool ?? false
            pingpong = value["pingpong"] as? Bool ?? false
            rows = (value["rows"] as? [[String: Any]] ?? []).map(PaperFrame.init)
        }

        func frame(at time: Double, fps: Double = 20, once playOnce: Bool = false) -> PaperFrame {
            guard !rows.isEmpty, duration > 0 else { return PaperFrame([:]) }
            let position: Double
            if once || playOnce { position = min(max(0, time), duration) }
            else if pingpong {
                let phase = time.truncatingRemainder(dividingBy: duration * 2)
                position = phase <= duration ? phase : duration * 2 - phase
            } else { position = time.truncatingRemainder(dividingBy: duration) }
            let x = min(max(0, position) * fps, Double(rows.count - 1))
            let lo = Int(x), hi = min(lo + 1, rows.count - 1)
            let frac = x - Double(lo)
            if lo == hi || frac < 0.04 { return rows[lo] }
            if frac > 0.96 { return rows[hi] }
            return rows[hi].blended(from: rows[lo], amount: frac)
        }
    }
    // Character-owned clips win; sharedClips only fill missing keys.
    static let clips:[String:[String:Clip]]=models.mapValues { model in
        ((model["frames"] as? [String:[String:Any]] ?? [:]).merging(data["sharedClips"] as? [String:[String:Any]] ?? [:]) { current, _ in current }).mapValues(Clip.init)
    }
    struct Work {
        let gestureChance: Double
        let morph: Double
        let gestures: [String]
        let completionClip: String
        let completionMorph: Double
        let fps: Double
        let clips: [String: Clip]
    }
    static let work: Work? = {
        guard let url = Bundle.main.url(forResource: "paper-work", withExtension: "json"),
              let bytes = try? Data(contentsOf: url),
              let value = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
              let rollPeriod = value["rollPeriod"] as? Double, rollPeriod > 0,
              let gestureChance = value["gestureChance"] as? Double,
              let morph = value["morph"] as? Double, morph > 0,
              let gestures = value["gestures"] as? [String],
              let completion = value["completion"] as? [String: Any],
              let completionClip = completion["clip"] as? String,
              let completionMorph = completion["morph"] as? Double, completionMorph > 0,
              let fps = value["fps"] as? Double, fps > 0,
              let clips = value["clips"] as? [String: [String: Any]] else { return nil }
        let workClips = clips.mapValues(Clip.init).filter { $0.value.duration == rollPeriod && !$0.value.rows.isEmpty }
        return Work(gestureChance: gestureChance, morph: morph, gestures: gestures,
                    completionClip: completionClip, completionMorph: completionMorph, fps: fps, clips: workClips)
    }()
    static func role(_ shape: String) -> String { ids.contains(shape) ? shape : "cercle" }
    static func completionDuration(for shape: String) -> Double? {
        let role = role(shape)
        guard let work, work.clips[role] != nil else { return nil }
        return clips[role]?[work.completionClip]?.duration
    }
    static func frame(role:String,state:String,time:Double)->PaperFrame {
        let resolvedState = state == "sleep" ? "asleep" : state
        if resolvedState == "work", let work, let clip = work.clips[role] { return clip.frame(at: time, fps: work.fps) }
        return (clips[role]?[resolvedState] ?? clips[role]?["idle"])?.frame(at: time) ?? PaperFrame([:])
    }
    static func morph(role: String, from start: PaperFrame, to end: PaperFrame, progress: Double) -> PaperFrame {
        let clamped = min(1, max(0, progress))
        if clamped <= 0.001 { return start }
        if clamped >= 0.999 { return end }
        var start = start, end = end
        if start.outline.isEmpty != end.outline.isEmpty, let outline = outlines[role] {
            if start.outline.isEmpty { start.outline = outline }
            else { end.outline = outline }
        }
        return end.blended(from: start, amount: clamped * clamped * (3 - 2 * clamped))
    }

    // MARK: - g2 Character-Preserving Shared Gesture Synthesis

    private static func clamp01(_ x: Double) -> Double { min(1, max(0, x)) }
    private static func easeOutCubic(_ t: Double) -> Double { let u = 1 - clamp01(t); return 1 - u * u * u }
    private static func easeInOutCubic(_ t: Double) -> Double {
        let x = clamp01(t)
        return x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2
    }
    private static func easeOutQuint(_ t: Double) -> Double { let u = 1 - clamp01(t); return 1 - pow(u, 5) }

    private static func composeBody(_ base: [Double], rot: Double = 0, sx: Double = 1, sy: Double = 1, dx: Double = 0, dy: Double = 0) -> [Double] {
        guard base.count >= 6 else { return [1, 0, 0, 1, dx, dy] }
        let c = cos(rot), s = sin(rot)
        let m0 = c * sx, m1 = s * sx, m2 = -s * sy, m3 = c * sy
        return [
            base[0] * m0 + base[2] * m1,
            base[1] * m0 + base[3] * m1,
            base[0] * m2 + base[2] * m3,
            base[1] * m2 + base[3] * m3,
            base[4] + dx,
            base[5] + dy
        ]
    }

    private static func thinkingLayout(for role: String) -> (yCenter: Double, splitX: Double, baseR: Double, lift: Double) {
        switch role {
        case "triangle": (22.0, 27.5, 8.0, 10.0)
        case "goutte": (26.0, 22.5, 7.4, 9.5)
        case "nuage": (12.0, 27.5, 8.2, 9.8)
        case "capsule": (4.0, 31.0, 8.2, 8.6)
        default: (4.0, 30.5, 8.6, 11.2)
        }
    }

    private static func exteriorRadius(for role: String, body: [Double], cosA: Double, sinA: Double) -> Double {
        guard let points = outlines[role] else { return 100 }
        let x = body[0] * cosA + body[1] * sinA
        let y = body[2] * cosA + body[3] * sinA
        var extent = 0.0
        for index in stride(from: 0, to: points.count - 1, by: 2) {
            extent = max(extent, x * points[index] + y * points[index + 1])
        }
        return extent
    }

    private static func thinkPulse(_ t: Double, index: Int) -> Double {
        let local = t - 0.12 - Double(index) * 0.20
        guard local >= 0 else { return 0 }
        let p = (local / 1.24).truncatingRemainder(dividingBy: 1.0)
        guard p < 0.54 else { return 0 }
        let s = sin((p / 0.54) * .pi)
        return s * s
    }

    static func synthesizeGestureTarget(
        role: String,
        name: String,
        clip: Clip,
        baseFrame: PaperFrame,
        localTime rawLocalTime: Double,
        fps: Double
    ) -> PaperFrame {
        let localT = min(max(0, rawLocalTime), clip.duration)
        guard synthesizedSharedGestures.contains(name) else {
            return clip.frame(at: localT, fps: fps, once: true)
        }
        let shared = clip.frame(at: localT, fps: fps, once: true)
        var out = baseFrame
        out.clearSharedOutline()
        out.notification = nil

        switch name {
        case "orbit":
            // Follow the leading ring without transplanting the shared character's face.
            let phase = 3.5 - 2 * Double.pi * localT / 2.2
            let weight = easeInOutCubic(localT / 0.35) * easeInOutCubic((clip.duration - localT) / 0.65)
            let dx = cos(phase) * weight * (role == "goutte" || role == "triangle" ? 10 : 15)
            let dy = sin(phase) * weight * (role == "capsule" ? 5 : 8)
            out.eyes = baseFrame.eyes.map { eye in
                guard eye.count >= 11 else { return eye }
                var e = eye
                e[8] += dx
                e[9] += dy
                return e
            }
            out.arcs = shared.arcs
            out.dots = []
            out.dotsBehind = false
            return out

        case "thinking":
            let bodyM = baseFrame.body
            out.arcs = []
            out.dots = []
            out.dotsBehind = false

            let layout = thinkingLayout(for: role)
            let k0 = thinkPulse(localT, index: 0)
            let k1 = thinkPulse(localT, index: 1)
            let k2 = thinkPulse(localT, index: 2)
            let peak = 0.28
            let r0 = layout.baseR * (1 + peak * k0)
            let r1 = layout.baseR * (1 + peak * k1)
            let r2 = layout.baseR * (1 + peak * k2)
            let y0 = layout.yCenter - layout.lift * k0
            let y1 = layout.yCenter - layout.lift * k1
            let y2 = layout.yCenter - layout.lift * k2
            // Center dot lights up only after left/right eyes converge into left/right dots, and fades out before exit morph.
            let midEnv = easeOutCubic(clamp01((localT - 0.08) / 0.20))
                * easeInOutCubic(clamp01((clip.duration - 0.08 - localT) / 0.22))

            func dotEye(lx: Double, ly: Double, r: Double, opacity: Double) -> [Double] {
                let tx = bodyM[0] * lx + bodyM[2] * ly + bodyM[4]
                let ty = bodyM[1] * lx + bodyM[3] * ly + bodyM[5]
                return [-r, -r, r * 2, r * 2, 1, 0, 0, 1, tx, ty, opacity]
            }

            var slots: [[Double]] = [
                dotEye(lx: -layout.splitX, ly: y0, r: r0, opacity: 0.58 + 0.42 * k0),
                dotEye(lx: layout.splitX, ly: y2, r: r2, opacity: 0.58 + 0.42 * k2)
            ]
            if midEnv > 0.005 {
                slots.append(dotEye(lx: 0, ly: y1, r: r1, opacity: midEnv * (0.58 + 0.42 * k1)))
            }
            out.eyes = slots
            return out

        case "burst":
            let gather = easeInOutCubic(clamp01(localT / 0.44)) * (1 - easeOutQuint(clamp01((localT - 0.44) / 0.34)))
            let pop = sin(clamp01((localT - 0.44) / 0.46) * .pi) * (1 - clamp01((localT - 0.90) / 0.40))
            let scale = 1.0 - 0.14 * gather + 0.055 * pop
            out.body = composeBody(baseFrame.body, sx: scale, sy: scale)
            let eyeScaleH = max(0.62, 1.0 - 0.22 * gather + 0.14 * pop)
            out.eyes = baseFrame.eyes.map { eye in
                guard eye.count >= 11 else { return eye }
                var e = eye
                let h = e[3] * eyeScaleH
                e[1] = -h / 2
                e[3] = h
                e[8] = baseFrame.body[4] + (e[8] - baseFrame.body[4]) * scale
                e[9] = baseFrame.body[5] + (e[9] - baseFrame.body[5]) * scale - pop * 4.5
                return e
            }
            out.arcs = shared.arcs
            out.dotsBehind = shared.dotsBehind
            let matrix = out.body
            out.dots = shared.dots.enumerated().map { idx, dot in
                let dist = hypot(dot.x, dot.y)
                let fallbackAngle = Double(idx) * 2.0943951
                let cosA = dist > 0.001 ? dot.x / dist : cos(fallbackAngle)
                let sinA = dist > 0.001 ? dot.y / dist : sin(fallbackAngle)
                let rim = exteriorRadius(for: role, body: matrix, cosA: cosA, sinA: sinA)
                let radial = rim + dot.radius + 4 + min(26, dist * 0.38)
                return PaperFrame.Dot(
                    x: matrix[4] + cosA * radial,
                    y: matrix[5] + sinA * radial,
                    radius: dot.radius,
                    alpha: dot.alpha,
                    path: dot.path,
                    rotation: dot.rotation
                )
            }
            return out

        default:
            return shared
        }
    }

    struct Arc {var back:Path;var front:Path;var width:Double;var opacity:Double}
    static let rings:[[Arc]] = {
        let value=data["rings"] as? [String:Any] ?? [:]
        return (value["rows"] as? [[[String:Any]]] ?? []).map { row in row.map { Arc(back:PaperLibrary.path($0["back"] as? [[Any]] ?? []),front:PaperLibrary.path($0["front"] as? [[Any]] ?? []),width:$0["width"] as? Double ?? 1,opacity:$0["opacity"] as? Double ?? 1) } }
    }()
    static func arcs(time:Double)->[Arc] { guard !rings.isEmpty else {return []};return rings[min(Int(time.truncatingRemainder(dividingBy:4.3)*20),rings.count-1)] }
}

@MainActor final class PaperMotion: ObservableObject {
    private static let ambientClips = ["expression:curieux", "expression:heureux", "expression:attentif", "expression:timide", "wink"]
    private(set) var frame: PaperFrame?
    private(set) var age = 0.0
    private(set) var isCompleting = false
    private var lastSampleNow: Double?
    private var lastSampleRole = ""
    private var lastSampleState = ""
    private var lastSampleAmbient = false
    private var current = "idle", currentRole = "", previous: PaperFrame?
    private var workStarted = 0.0
    private var workEntryFrom: PaperFrame?
    private var workEntryStarted = 0.0
    private var phase = 0.0
    private var workRound = 0
    private var lastGesture: String?
    private var gesture: (name: String, clip: PaperLibrary.Clip, started: Double, endsAt: Double)?
    private var completion: (clip: PaperLibrary.Clip, started: Double, from: PaperFrame)?
    private var idleSeedKey = ""
    private var idlePhase = 0.0
    private var nextAmbientAt = 0.0
    private var lastAmbient: String?
    private var ambientGesture: (clip: PaperLibrary.Clip, started: Double, endsAt: Double)?

    private static func identityHash(_ key: String) -> UInt32 {
        key.utf16.reduce(UInt32(2_166_136_261)) { ($0 ^ UInt32($1)) &* 16_777_619 }
    }

    func reset(role: String, state: String) {
        currentRole = ""
        current = "idle"
        age = 0
        lastSampleNow = nil
        lastSampleRole = ""
        lastSampleState = ""
        lastSampleAmbient = false
        previous = nil
        workEntryFrom = nil
        gesture = nil
        completion = nil
        ambientGesture = nil
        nextAmbientAt = 0
        lastAmbient = nil
        isCompleting = false
        frame = PaperLibrary.frame(role: role, state: state, time: 0)
    }

    func sample(role: String, identity: String, state: String, now: Double, ambient: Bool = false) -> PaperFrame {
        if lastSampleNow == now, lastSampleRole == role, lastSampleState == state, lastSampleAmbient == ambient, let frame {
            return frame
        }
        let dt: Double
        if let last = lastSampleNow {
            dt = max(0, min(now - last, 0.08))
        } else {
            dt = 0
        }
        lastSampleNow = now
        lastSampleRole = role
        lastSampleState = state
        lastSampleAmbient = ambient
        step(role: role, identity: identity, state: state, now: now, dt: dt, ambient: ambient)
        return frame ?? PaperLibrary.frame(role: role, state: state, time: 0)
    }

    func step(role: String, identity: String, state: String, now: Double, dt: Double, ambient: Bool = false) {
        let normalizedState = state == "sleep" ? "asleep" : state
        if let work = PaperLibrary.work, let base = work.clips[role] {
            if normalizedState == "work" {
                ambientGesture = nil
                nextAmbientAt = 0
                if current != "work" || currentRole != role {
                    workEntryFrom = (currentRole == role) ? frame : nil
                    workEntryStarted = now
                    current = "work"
                    currentRole = role
                    previous = nil
                    completion = nil
                    isCompleting = false
                    let hash = Self.identityHash(identity.isEmpty ? role : identity)
                    phase = Double(hash % UInt32(max(1, (base.duration * 100).rounded()))) / 100
                    workStarted = now
                    workRound = 0
                    lastGesture = nil
                    gesture = nil
                }
                let elapsed = now - workStarted + phase
                let round = Int(elapsed / base.duration)
                if round > workRound {
                    workRound = round
                    if Double.random(in: 0..<1) < work.gestureChance,
                       let name = work.gestures.filter({ $0 != lastGesture }).randomElement(),
                       let clip = PaperLibrary.clips[role]?[name] {
                        lastGesture = name
                        gesture = (name, clip, now, now + clip.duration + 2 * work.morph)
                    }
                }
                let baseFrame = base.frame(at: elapsed, fps: work.fps)
                let composed: PaperFrame
                if let gesture, now < gesture.endsAt {
                    let t = now - gesture.started
                    let target = PaperLibrary.synthesizeGestureTarget(
                        role: role,
                        name: gesture.name,
                        clip: gesture.clip,
                        baseFrame: baseFrame,
                        localTime: t - work.morph,
                        fps: work.fps
                    )
                    let blend = min(1, t / work.morph, (gesture.endsAt - now) / work.morph)
                    composed = PaperLibrary.morph(role: role, from: baseFrame, to: target, progress: blend)
                } else {
                    gesture = nil
                    composed = baseFrame
                }
                if let entryFrom = workEntryFrom {
                    let entryElapsed = now - workEntryStarted
                    if entryElapsed < work.morph {
                        frame = PaperLibrary.morph(role: role, from: entryFrom, to: composed, progress: entryElapsed / work.morph)
                    } else {
                        workEntryFrom = nil
                        frame = composed
                    }
                } else {
                    frame = composed
                }
                return
            }
            if normalizedState == "idle", current == "work", currentRole == role,
               let clip = PaperLibrary.clips[role]?[work.completionClip], let frame {
                completion = (clip, now, frame)
                isCompleting = true
                current = "idle"
                workEntryFrom = nil
                gesture = nil
                ambientGesture = nil
                nextAmbientAt = 0
            }
            if let completion, normalizedState == "idle", currentRole == role {
                let elapsed = now - completion.started
                if elapsed < completion.clip.duration {
                    let target = completion.clip.frame(at: elapsed, fps: work.fps, once: true)
                    let blend = min(1, elapsed / work.completionMorph)
                    frame = PaperLibrary.morph(role: role, from: completion.from, to: target, progress: blend)
                } else {
                    let finishedWink = completion.clip.frame(at: completion.clip.duration, fps: work.fps, once: true)
                    self.completion = nil
                    isCompleting = false
                    frame = finishedWink
                    previous = finishedWink
                    age = 0
                }
                return
            }
        }
        completion = nil
        isCompleting = false
        workEntryFrom = nil
        if role != currentRole { currentRole = role; previous = frame; age = 0; ambientGesture = nil; nextAmbientAt = 0 }
        if normalizedState != current { previous = frame; current = normalizedState; age = 0; ambientGesture = nil; nextAmbientAt = 0 }
        age += dt
        if current == "idle" {
            let seedKey = "\(role)|\(identity)"
            if idleSeedKey != seedKey {
                idleSeedKey = seedKey
                let hash = Self.identityHash(seedKey)
                idlePhase = Double(hash % 1280) / 100.0
            }
            let baseFrame = PaperLibrary.frame(role: role, state: "idle", time: age + idlePhase)
            if ambient {
                if nextAmbientAt == 0 {
                    let hash = Self.identityHash("\(role)|\(identity)|amb")
                    nextAmbientAt = now + 2.5 + Double(hash % 700) / 100.0
                }
                if ambientGesture == nil, now >= nextAmbientAt {
                    let candidates = Self.ambientClips.filter { $0 != lastAmbient && PaperLibrary.clips[role]?[$0] != nil }
                    if let name = candidates.randomElement(), let clip = PaperLibrary.clips[role]?[name] {
                        lastAmbient = name
                        let hold = min(2.0, clip.duration)
                        let morph = 0.34
                        ambientGesture = (clip, now, now + hold + 2 * morph)
                        nextAmbientAt = now + hold + 2 * morph + Double.random(in: 5.5...11.0)
                    } else {
                        nextAmbientAt = now + Double.random(in: 6.0...10.0)
                    }
                }
                if let amb = ambientGesture, now < amb.endsAt {
                    let morph = 0.34
                    let t = now - amb.started
                    let target = amb.clip.frame(at: max(0, t - morph), fps: 20, once: true)
                    let blend = min(1, t / morph, (amb.endsAt - now) / morph)
                    let composed = PaperLibrary.morph(role: role, from: baseFrame, to: target, progress: blend)
                    if let previous, age < 0.4 { frame = composed.blended(from: previous, amount: 1 - pow(1 - age / 0.4, 5)) }
                    else { previous = nil; frame = composed }
                    return
                } else {
                    ambientGesture = nil
                }
            }
            if let previous, age < 0.4 { frame = baseFrame.blended(from: previous, amount: 1 - pow(1 - age / 0.4, 5)) }
            else { previous = nil; frame = baseFrame }
            return
        }
        let target = PaperLibrary.frame(role: role, state: current, time: age)
        if let previous, age < 0.4 { frame = target.blended(from: previous, amount: 1 - pow(1 - age / 0.4, 5)) }
        else { previous = nil; frame = target }
    }
}
