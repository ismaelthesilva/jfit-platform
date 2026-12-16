import Foundation
import SwiftUI

/*
 * What the watch app shows, for its complications and the Smart Stack widget (ios/App/Watch/
 * Widgets): written by the app whenever it changes, read by the widget through the App Group.
 * Compiled into both. Plain text and numbers, no media.
 *
 *   rest   the rest running, until restEndsAt
 *   set    the set up next: exercise and weight × reps
 *   today  no workout running, today's planned one ready to start
 *   idle   nothing to show but the app
 */
struct WidgetState: Codable, Equatable {
    var mode: String
    var title: String
    var detail: String
    var restEndsAt: Date?
    /// Work sets done and in all, today's session (the complications' ring).
    var done: Int = 0
    var total: Int = 0
    /// "2/4": the set up next, of its exercise's work sets.
    var setLabel: String = ""
    var updatedAt: Date = .distantPast
    /// The app's language (the phone's), so the complications speak it too.
    var lang: String?
    /// Sets logged on the watch that have not reached the iPhone yet (nil: none).
    var unsent: Int?

    static let idle = WidgetState(mode: "idle", title: "jFit", detail: "", restEndsAt: nil)
    static let groupId = "group.com.jackiesouto.jfit"
    private static let key = "widgetState"

    static func == (a: WidgetState, b: WidgetState) -> Bool {
        a.mode == b.mode && a.title == b.title && a.detail == b.detail && a.restEndsAt == b.restEndsAt
            && a.done == b.done && a.total == b.total && a.setLabel == b.setLabel && a.lang == b.lang && a.unsent == b.unsent
    }

    /// The state as written, unless it is about a session the watch app has not touched for 45
    /// minutes (it was closed, or the workout runs on the phone alone): then nothing to show, and
    /// the iPhone's Live Activity has the Smart Stack to itself instead of two cards saying the same.
    static func read() -> WidgetState {
        guard let d = UserDefaults(suiteName: groupId)?.data(forKey: key),
              let s = try? JSONDecoder().decode(WidgetState.self, from: d) else { return .idle }
        if (s.mode == "set" || s.mode == "rest") && Date().timeIntervalSince(s.updatedAt) > 45 * 60 { return s.quiet }
        return s
    }

    func write() {
        var s = self
        s.updatedAt = Date()
        if let d = try? JSONEncoder().encode(s) { UserDefaults(suiteName: WidgetState.groupId)?.set(d, forKey: WidgetState.key) }
    }
}

extension WidgetState {
    /// Nothing to show but the app, still in the app's language and still saying what waits for the phone.
    var quiet: WidgetState {
        var q = WidgetState.idle
        q.lang = lang
        q.unsent = unsent
        return q
    }

    /// The locale for the widget's words: the app's language where this bundle has it, else English
    /// (a phone in English never gets a German complication from a watch set to German).
    var locale: Locale {
        guard let l = lang else { return .current }
        if l == "en" { return Locale(identifier: "en") }
        let name = ["pt": "pt-PT", "zh": "zh-Hans", "zh-TW": "zh-Hant"][l] ?? l
        return Locale(identifier: Bundle.main.path(forResource: name, ofType: "lproj") != nil ? name : "en")
    }
}

/// jFit's mark (assets/logo/opengym-mark.svg): the JF mark with its arrow, 378 x 264. One shape, so it takes the watch face's tint and stays sharp at every complication size.
struct OpenGymLogo: Shape {
    /// The brand green (#A3E635): the logo's colour wherever it is not tinted by the face.
    static let green = Color(red: 163 / 255, green: 230 / 255, blue: 53 / 255)

    func path(in rect: CGRect) -> Path {
        let shapes: [[(CGFloat, CGFloat)]] = [
            [(440.8, 124.2), (442.5, 124.8), (442.5, 128.2), (437.2, 186.5), (436, 186.8), (421.8, 176.2), (419.5, 176.2), (359.2, 252.8), (357.2, 253), (340.8, 200.8), (321.5, 224.2), (306.2, 224.2), (347.5, 153), (348.5, 152.8), (349.8, 155.8), (363.2, 197.8), (365.8, 201.8), (397.2, 159.8), (396.8, 157.5), (382.5, 148), (381.8, 145.8)],
            [(284.2, 191), (312, 191.2), (312.2, 193), (295, 224), (287.8, 225), (281.5, 261.2), (241.8, 261.8), (253.2, 191.8)],
            [(144, 191.2), (238.8, 191.2), (238.8, 197.5), (227, 262.5), (206.8, 268.2), (193.8, 275.8), (183.8, 284), (193.8, 225.2), (138.2, 224.2), (140.5, 206.2)],
            [(230.2, 271.8), (352.2, 272.2), (345.5, 306), (273.8, 306.2), (259, 383.2), (222, 383.8), (219.8, 382.8), (232.5, 311), (233, 306.5), (232, 306), (225.2, 306), (223.2, 307.5), (210.8, 339.2), (203.5, 351.2), (195, 361.5), (188.2, 367.8), (177.8, 374.8), (168.8, 379), (156.2, 382.5), (144.2, 384), (129.2, 383.8), (116.2, 381.2), (104.8, 377), (94.8, 371.5), (84.5, 363.5), (75.8, 354.5), (68.2, 343.2), (70, 339.8), (95, 318.2), (98.2, 316.8), (108.8, 333.2), (121.2, 343.5), (135.5, 347.5), (145.8, 347), (154, 344.8), (163.8, 339), (170.5, 332), (177.8, 318.8), (184.2, 301.2), (195.5, 287), (211, 277), (221.2, 273.2)],
        ]
        let scale = min(rect.width / 378, rect.height / 264)
        let ox = rect.midX - 189 * scale, oy = rect.midY - 132 * scale
        var p = Path()
        for shape in shapes {
            p.addLines(shape.map { CGPoint(x: ox + ($0.0 - 66) * scale, y: oy + ($0.1 - 123) * scale) })
            p.closeSubpath()
        }
        return p
    }
}

