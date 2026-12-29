import SwiftUI

enum SummonAppearance: String, CaseIterable, Identifiable, Sendable {
    case system, light, dark
    var id: String { rawValue }

    func localizedLabel(_ i18n: SummonI18n = .active) -> String {
        switch self {
        case .system: i18n.t("settings.display.theme_system")
        case .light: i18n.t("settings.display.theme_light")
        case .dark: i18n.t("settings.display.theme_dark")
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

enum SummonDisplayKey {
    static let zoom = "SummonNative.display.zoom"
    static let font = "SummonNative.display.font"
    static let appearance = "SummonNative.display.appearance"
}

struct SummonDisplayContainer<Content: View>: View {
    @AppStorage(SummonDisplayKey.zoom) private var zoom = 100.0
    @AppStorage(SummonDisplayKey.appearance) private var appearanceRaw = SummonAppearance.system.rawValue
    private let content: Content

    init(@ViewBuilder content: () -> Content) { self.content = content() }

    private var appearance: SummonAppearance {
        SummonAppearance(rawValue: appearanceRaw) ?? .system
    }

    var body: some View {
        let scale = CGFloat(min(160, max(50, zoom)) / 100)
        Group {
            if abs(scale - 1.0) < 0.001 {
                content.summonFont(.body)
            } else {
                GeometryReader { geometry in
                    content
                        .summonFont(.body)
                        .frame(width: geometry.size.width / scale, height: geometry.size.height / scale)
                        .scaleEffect(scale, anchor: .topLeading)
                        .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
                }
            }
        }
        .presentationBackground(SummonTheme.background)
        .preferredColorScheme(appearance.colorScheme)
        .tint(SummonTheme.tint)
    }
}

private struct SummonFontModifier: ViewModifier {
    @AppStorage(SummonDisplayKey.font) private var percentage = 100.0
    @ScaledMetric private var pointSize: CGFloat
    private let weight: Font.Weight

    init(style: Font.TextStyle, weight: Font.Weight?) {
        let size: CGFloat = switch style {
        case .largeTitle: 32
        case .title: 26
        case .title2, .title3: 20
        case .headline, .body: 17
        case .callout: 16
        case .subheadline, .footnote: 14
        case .caption, .caption2: 13
        default: 17
        }
        _pointSize = ScaledMetric(wrappedValue: size, relativeTo: style)
        self.weight = weight ?? (style == .headline ? .semibold : .regular)
    }

    func body(content: Content) -> some View {
        content.font(.system(size: pointSize * CGFloat(min(160, max(90, percentage)) / 100), weight: weight))
    }
}

extension View {
    func summonFont(_ style: Font.TextStyle, weight: Font.Weight? = nil) -> some View {
        modifier(SummonFontModifier(style: style, weight: weight))
    }

    // Each native presentation needs its own layout bounds and the same saved display settings.
    func summonSheet<Sheet: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
                                @ViewBuilder content: @escaping () -> Sheet) -> some View {
        sheet(isPresented: isPresented, onDismiss: onDismiss) { SummonDisplayContainer(content: content) }
    }

    func summonSheet<Item: Identifiable, Sheet: View>(item: Binding<Item?>, onDismiss: (() -> Void)? = nil,
                                                    @ViewBuilder content: @escaping (Item) -> Sheet) -> some View {
        sheet(item: item, onDismiss: onDismiss) { item in SummonDisplayContainer { content(item) } }
    }
}

struct SummonDisplaySettingsView: View {
    var embedded = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.summonI18n) private var i18n
    @AppStorage(SummonDisplayKey.zoom) private var zoom = 100.0
    @AppStorage(SummonDisplayKey.font) private var font = 100.0
    @AppStorage(SummonDisplayKey.appearance) private var appearanceRaw = SummonAppearance.system.rawValue

    var body: some View {
        if embedded {
            displayForm
        } else {
            NavigationStack {
                displayForm
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button(i18n.t("common.done")) { dismiss() } } }
            }
        }
    }

    private var displayForm: some View {
        Form {
            Section {
                SummonLanguageSettingsRow()
            } header: {
                Text("🌐 \(i18n.t("protect.lang.title"))")
            } footer: {
                Text(i18n.t("mobile.lang.current_desc"))
            }
            Section {
                SummonAppearancePicker(selection: $appearanceRaw)
            } header: {
                Text(i18n.t("settings.display.theme"))
            } footer: {
                Text(i18n.t("mobile.display.mode_desc"))
            }
            Section {
                LabeledContent(i18n.t("settings.display.zoom"), value: "\(Int(zoom))%")
                Slider(value: $zoom, in: 50...160, step: 1).accessibilityLabel(i18n.t("settings.display.zoom"))
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 90))]) {
                    Button(i18n.t("mobile.display.zoom_compact")) { zoom = 85 }
                    Button(i18n.t("mobile.display.zoom_default")) { zoom = 100 }
                    Button(i18n.t("mobile.display.zoom_spacious")) { zoom = 115 }
                }.buttonStyle(.bordered)
            } footer: {
                Text(i18n.t("settings.display.zoom_desc"))
            }
            Section {
                LabeledContent(i18n.t("settings.display.font_size"), value: "\(Int(font))%")
                Slider(value: $font, in: 90...160, step: 5).accessibilityLabel(i18n.t("settings.display.font_size"))
            } footer: {
                Text(i18n.t("mobile.display.font_desc_full"))
            }
            Section(i18n.t("mobile.display.preview_section")) {
                HStack(spacing: 12) {
                    MemberAvatar(bot: nil, size: 42)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(i18n.t("mobile.display.preview_title")).summonFont(.body)
                        Text(i18n.t("mobile.display.preview_subtitle")).summonFont(.subheadline).foregroundStyle(.secondary)
                    }
                }.padding(.vertical, 4)
                Text(i18n.t("mobile.display.device_local_note"))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
            Section {
                Button(i18n.t("common.reset_default")) {
                    zoom = 100
                    font = 100
                    appearanceRaw = SummonAppearance.system.rawValue
                }
            }
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(i18n.t("settings.display.title"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct SummonAppearancePicker: View {
    @Environment(\.summonI18n) private var i18n
    @Binding var selection: String

    var body: some View {
        Picker(i18n.t("mobile.display.mode_label"), selection: $selection) {
            ForEach(SummonAppearance.allCases) { item in
                Text(item.localizedLabel(i18n)).tag(item.rawValue)
            }
        }
        .pickerStyle(.segmented)
    }
}
