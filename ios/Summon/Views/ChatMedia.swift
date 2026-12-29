import SwiftUI
import UIKit
import ImageIO
import Photos
import QuickLook

final class SummonImageCache: @unchecked Sendable {
    static let shared = SummonImageCache()
    private let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.countLimit = 120
        c.totalCostLimit = 48 * 1024 * 1024
        return c
    }()

    func image(for key: String) -> UIImage? {
        cache.object(forKey: key as NSString)
    }

    func store(_ image: UIImage, for key: String) {
        let cost = Int(image.size.width * image.size.height * image.scale * image.scale * 4)
        cache.setObject(image, forKey: key as NSString, cost: max(1, cost))
    }

    nonisolated static func downsample(data: Data, maxPixelSize: Int = 640) -> UIImage? {
        let options = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, options) else {
            return UIImage(data: data)
        }
        let thumbOptions = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
        ] as CFDictionary
        if let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions) {
            return UIImage(cgImage: cgImage)
        }
        return UIImage(data: data)
    }
}

struct ChatMediaItem: Identifiable, Hashable {
    let id: String
    let name: String
    let thumbPath: String
    let fullPath: String
    let downloadPath: String

    static func extract(from message: SummonMessage) -> [ChatMediaItem] {
        var result: [ChatMediaItem] = []
        for att in message.attachments {
            guard att.uiPack == nil, att.isImage, let preview = att.resolvedPreviewPath else { continue }
            let thumb = preview + (preview.contains("?") ? "&" : "?") + "thumb=1"
            result.append(ChatMediaItem(
                id: "att:\(att.id)",
                name: att.name,
                thumbPath: thumb,
                fullPath: preview,
                downloadPath: att.downloadPath
            ))
        }
        for ref in message.references {
            guard ref.kind == "workspace_file",
                  let fp = ref.filePath,
                  SummonAttachment.isImageFileName(fp),
                  let basePath = ref.path else { continue }
            let preview = basePath + (basePath.contains("?") ? "&" : "?") + "preview=1"
            let thumb = preview + "&thumb=1"
            let name = (fp as NSString).lastPathComponent
            result.append(ChatMediaItem(
                id: "ws:\(ref.workspaceId ?? ""):\(fp)",
                name: name.isEmpty ? fp : name,
                thumbPath: thumb,
                fullPath: preview,
                downloadPath: basePath
            ))
        }
        return result
    }
}

struct StagedImageThumbView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let item: SummonAttachment
    let onRemove: () -> Void
    @State private var thumb: UIImage?

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Group {
                if let thumb {
                    Image(uiImage: thumb)
                        .resizable()
                        .scaledToFill()
                } else {
                    ZStack {
                        SummonTheme.surface
                        Image(systemName: "photo")
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .frame(width: 60, height: 60)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay { RoundedRectangle(cornerRadius: 12).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }

            Button(action: onRemove) {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 20, height: 20)
                    .background(Color.black.opacity(0.75), in: Circle())
                    .overlay { Circle().stroke(SummonTheme.background, lineWidth: 1.5) }
            }
            .buttonStyle(.plain)
            .offset(x: 5, y: -5)
            .accessibilityLabel(i18n.t("mobile.chat.remove_item_a11y", ["title": item.name]))
        }
        .padding(.top, 5)
        .padding(.trailing, 5)
        .task(id: item.id) {
            guard let url = store.attachmentStaging.stagedAttachmentURL(item) else { return }
            let key = "staged:\(item.id)"
            if let cached = SummonImageCache.shared.image(for: key) {
                thumb = cached
                return
            }
            let decoded: UIImage? = await Task.detached(priority: .userInitiated) {
                guard let data = try? Data(contentsOf: url) else { return nil }
                return SummonImageCache.downsample(data: data, maxPixelSize: 180)
            }.value
            if let decoded {
                SummonImageCache.shared.store(decoded, for: key)
                thumb = decoded
            }
        }
    }
}

private struct CachedThumbImageView: View {
    @Environment(SummonStore.self) private var store
    let item: ChatMediaItem
    let maxPixelSize: Int
    let loadThumb: Bool
    @State private var image: UIImage?
    @State private var failed = false

    private var cacheKey: String {
        "\(store.activeNodeID ?? "local"):\(loadThumb ? item.thumbPath : item.fullPath):\(maxPixelSize)"
    }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
            } else if failed {
                VStack(spacing: 6) {
                    Image(systemName: "photo")
                        .font(.title3)
                        .foregroundStyle(.secondary)
                    Text(item.name)
                        .summonFont(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                .padding(12)
            } else {
                ProgressView()
                    .controlSize(.small)
            }
        }
        .task(id: "\(cacheKey):\(store.protocolReady)") {
            if let cached = SummonImageCache.shared.image(for: cacheKey) {
                image = cached
                return
            }
            guard store.protocolReady else { return }
            failed = false
            do {
                let data = try await store.imageData(path: loadThumb ? item.thumbPath : item.fullPath, thumb: loadThumb)
                guard !Task.isCancelled else { return }
                let px = maxPixelSize
                let decoded = await Task.detached(priority: .userInitiated) {
                    SummonImageCache.downsample(data: data, maxPixelSize: px)
                }.value
                guard !Task.isCancelled else { return }
                if let decoded {
                    SummonImageCache.shared.store(decoded, for: cacheKey)
                    image = decoded
                } else {
                    failed = true
                }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }
}

private struct LightboxPresentation: Identifiable {
    let id = UUID()
    let index: Int
}

struct ChatMediaGalleryView: View {
    let items: [ChatMediaItem]
    @State private var currentIndex = 0
    @State private var lightboxPresentation: LightboxPresentation?

    var body: some View {
        Group {
            if items.count == 1, let first = items.first {
                Button { lightboxPresentation = LightboxPresentation(index: 0) } label: {
                    CachedThumbImageView(item: first, maxPixelSize: 640, loadThumb: true)
                        .frame(maxWidth: 268, minHeight: 110, maxHeight: 240)
                        .background(SummonTheme.surface.opacity(0.65))
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                        .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
                }
                .buttonStyle(.plain)
            } else if items.count > 1 {
                ZStack {
                    TabView(selection: $currentIndex) {
                        ForEach(Array(items.enumerated()), id: \.element.id) { idx, item in
                            Button { lightboxPresentation = LightboxPresentation(index: idx) } label: {
                                CachedThumbImageView(item: item, maxPixelSize: 640, loadThumb: true)
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                            }
                            .buttonStyle(.plain)
                            .tag(idx)
                        }
                    }
                    .tabViewStyle(.page(indexDisplayMode: .never))
                    .frame(width: 268, height: 220)
                    .background(SummonTheme.surface.opacity(0.65))
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }

                    VStack {
                        HStack {
                            Spacer()
                            Text("\(currentIndex + 1) / \(items.count)")
                                .font(.system(size: 11, weight: .semibold).monospacedDigit())
                                .foregroundStyle(.white)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color.black.opacity(0.56), in: Capsule())
                        }
                        Spacer()
                        if items.count <= 8 {
                            HStack(spacing: 5) {
                                ForEach(0..<items.count, id: \.self) { idx in
                                    Circle()
                                        .fill(idx == currentIndex ? Color.white : Color.white.opacity(0.45))
                                        .frame(width: idx == currentIndex ? 6 : 5, height: idx == currentIndex ? 6 : 5)
                                }
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.black.opacity(0.4), in: Capsule())
                        }
                    }
                    .padding(8)
                    .frame(width: 268, height: 220)
                    .allowsHitTesting(false)
                }
            }
        }
        .fullScreenCover(item: $lightboxPresentation) { presentation in
            ChatImageLightboxSheet(items: items, initialIndex: presentation.index)
        }
    }
}

private enum PhotoSaveError: LocalizedError, Sendable {
    case permissionDenied
    case unsupportedImage

    var errorDescription: String? {
        let i18n = SummonI18n.active
        return switch self {
        case .permissionDenied:
            i18n.t("mobile.error.photos_permission_denied")
        case .unsupportedImage:
            i18n.t("mobile.error.photos_write_failed")
        }
    }
}

private enum SummonPhotoSaver {
    static func saveImage(at fileURL: URL, name: String) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else {
            throw PhotoSaveError.permissionDenied
        }
        do {
            try await PHPhotoLibrary.shared().performChanges {
                let options = PHAssetResourceCreationOptions()
                options.originalFilename = name
                options.shouldMoveFile = false
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, fileURL: fileURL, options: options)
            }
        } catch {
            let fallbackPayload: (Data, String)? = await Task.detached(priority: .userInitiated) {
                guard let image = UIImage(contentsOfFile: fileURL.path) else { return nil }
                if let png = image.pngData() { return (png, "png") }
                if let jpg = image.jpegData(compressionQuality: 0.95) { return (jpg, "jpg") }
                return nil
            }.value
            guard let (fallbackData, fallbackExt) = fallbackPayload else { throw PhotoSaveError.unsupportedImage }
            let stem = (name as NSString).deletingPathExtension
            let fallbackName = (stem.isEmpty ? "image" : stem) + "." + fallbackExt
            try await PHPhotoLibrary.shared().performChanges {
                let options = PHAssetResourceCreationOptions()
                options.originalFilename = fallbackName
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, data: fallbackData, options: options)
            }
        }
    }
}

private struct ShareFilePayload: Identifiable {
    let id = UUID()
    let url: URL
}

private struct ActivityShareSheet: UIViewControllerRepresentable {
    let activityItems: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: activityItems, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

private struct ZoomableImageView: UIViewRepresentable {
    let image: UIImage
    let isActive: Bool

    func makeUIView(context: Context) -> ZoomableImageScrollView {
        ZoomableImageScrollView()
    }

    func updateUIView(_ uiView: ZoomableImageScrollView, context: Context) {
        uiView.setImage(image)
        if !isActive {
            uiView.resetZoomIfNeeded()
        }
    }
}

@MainActor
private final class ZoomableImageScrollView: UIScrollView, UIScrollViewDelegate {
    private let imageView = UIImageView()
    private var currentImage: UIImage?
    private var lastLayoutSize: CGSize = .zero

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        minimumZoomScale = 1.0
        maximumZoomScale = 5.0
        showsHorizontalScrollIndicator = false
        showsVerticalScrollIndicator = false
        bouncesZoom = true
        alwaysBounceHorizontal = false
        alwaysBounceVertical = false
        contentInsetAdjustmentBehavior = .never
        backgroundColor = .clear

        imageView.contentMode = .scaleAspectFit
        imageView.isUserInteractionEnabled = true
        addSubview(imageView)

        let doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
        doubleTap.numberOfTapsRequired = 2
        addGestureRecognizer(doubleTap)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func setImage(_ image: UIImage) {
        guard currentImage !== image else { return }
        let previous = currentImage
        currentImage = image
        imageView.image = image
        if let previous,
           previous.size.height > 0,
           image.size.height > 0,
           abs((previous.size.width / previous.size.height) - (image.size.width / image.size.height)) < 0.02,
           lastLayoutSize == bounds.size,
           bounds.size.width > 0,
           bounds.size.height > 0 {
            return
        }
        lastLayoutSize = .zero
        setNeedsLayout()
    }

    func resetZoomIfNeeded() {
        if zoomScale > minimumZoomScale + 0.01 {
            setZoomScale(minimumZoomScale, animated: false)
            centerContent()
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let size = bounds.size
        guard size.width > 0, size.height > 0 else { return }
        if size != lastLayoutSize {
            lastLayoutSize = size
            configureImageLayout(for: size)
        } else {
            centerContent()
        }
    }

    private func configureImageLayout(for containerSize: CGSize) {
        guard let image = currentImage, image.size.width > 0, image.size.height > 0 else { return }
        zoomScale = minimumZoomScale
        imageView.transform = .identity
        let fitScale = min(containerSize.width / image.size.width, containerSize.height / image.size.height)
        let fittedSize = CGSize(
            width: max(1, floor(image.size.width * fitScale)),
            height: max(1, floor(image.size.height * fitScale))
        )
        let fillRatio = max(containerSize.width / fittedSize.width, containerSize.height / fittedSize.height)
        maximumZoomScale = max(5.0, min(12.0, fillRatio * 3.0))
        imageView.frame = CGRect(origin: .zero, size: fittedSize)
        contentSize = fittedSize
        contentOffset = .zero
        centerContent()
    }

    private func centerContent() {
        let boundsSize = bounds.size
        var frameToCenter = imageView.frame
        frameToCenter.origin.x = frameToCenter.size.width < boundsSize.width
            ? (boundsSize.width - frameToCenter.size.width) / 2
            : 0
        frameToCenter.origin.y = frameToCenter.size.height < boundsSize.height
            ? (boundsSize.height - frameToCenter.size.height) / 2
            : 0
        if imageView.frame != frameToCenter {
            imageView.frame = frameToCenter
        }
    }

    @objc private func handleDoubleTap(_ recognizer: UITapGestureRecognizer) {
        if zoomScale > minimumZoomScale + 0.05 {
            setZoomScale(minimumZoomScale, animated: true)
            return
        }
        guard imageView.bounds.width > 0, imageView.bounds.height > 0 else { return }
        let rawPoint = recognizer.location(in: imageView)
        let point = CGPoint(
            x: min(max(rawPoint.x, 0), imageView.bounds.width),
            y: min(max(rawPoint.y, 0), imageView.bounds.height)
        )
        let fillRatio = max(bounds.width / imageView.bounds.width, bounds.height / imageView.bounds.height)
        let targetScale = min(maximumZoomScale, max(2.5, min(fillRatio, 4.0)))
        let width = bounds.width / targetScale
        let height = bounds.height / targetScale
        let rect = CGRect(x: point.x - width / 2, y: point.y - height / 2, width: width, height: height)
        zoom(to: rect, animated: true)
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        imageView
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        centerContent()
    }
}

private struct LightboxZoomablePageView: View {
    @Environment(SummonStore.self) private var store
    let item: ChatMediaItem
    let isActive: Bool
    @State private var fullImage: UIImage?
    @State private var previewImage: UIImage?
    @State private var failed = false

    private var nodePrefix: String { store.activeNodeID ?? "local" }
    private var fullCacheKey: String { "\(nodePrefix):\(item.fullPath):4096" }
    private var thumbCacheKey: String { "\(nodePrefix):\(item.thumbPath):640" }

    var body: some View {
        ZStack {
            if let displayImage = fullImage ?? previewImage {
                ZoomableImageView(image: displayImage, isActive: isActive)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                if fullImage == nil && !failed {
                    ProgressView()
                        .tint(.white)
                        .padding(10)
                        .background(Color.black.opacity(0.45), in: Circle())
                }
            } else if failed {
                VStack(spacing: 8) {
                    Image(systemName: "photo")
                        .font(.title2)
                        .foregroundStyle(.white.opacity(0.75))
                    Text(item.name)
                        .summonFont(.caption)
                        .foregroundStyle(.white.opacity(0.75))
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                }
                .padding(20)
            } else {
                ProgressView()
                    .tint(.white)
            }
        }
        .task(id: "\(fullCacheKey):\(store.protocolReady)") {
            if previewImage == nil {
                previewImage = SummonImageCache.shared.image(for: thumbCacheKey)
            }
            if let cached = SummonImageCache.shared.image(for: fullCacheKey) {
                fullImage = cached
                return
            }
            guard store.protocolReady else { return }
            failed = false
            do {
                let data = try await store.imageData(path: item.fullPath, thumb: false)
                guard !Task.isCancelled else { return }
                let decoded = await Task.detached(priority: .userInitiated) {
                    SummonImageCache.downsample(data: data, maxPixelSize: 4096)
                }.value
                guard !Task.isCancelled else { return }
                if let decoded {
                    SummonImageCache.shared.store(decoded, for: fullCacheKey)
                    fullImage = decoded
                } else {
                    failed = true
                }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }
}

private struct LightboxStatusBanner: Equatable {
    let text: String
    let isError: Bool
    let showSettingsButton: Bool
}

private struct ChatImageLightboxSheet: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let items: [ChatMediaItem]
    @State private var index: Int
    @State private var downloadedURLs: [String: URL] = [:]
    @State private var savedIDs: Set<String> = []
    @State private var savingToPhotos = false
    @State private var preparingShare = false
    @State private var statusBanner: LightboxStatusBanner?
    @State private var bannerDismissTask: Task<Void, Never>?
    @State private var sharePayload: ShareFilePayload?

    init(items: [ChatMediaItem], initialIndex: Int) {
        self.items = items
        _index = State(initialValue: max(0, min(items.count - 1, initialIndex)))
    }

    private var current: ChatMediaItem {
        items[max(0, min(items.count - 1, index))]
    }

    private var busy: Bool { savingToPhotos || preparingShare }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            lightboxPager
            VStack(spacing: 0) {
                topBar
                Spacer()
                if let statusBanner {
                    feedbackBanner(statusBanner)
                        .padding(.horizontal, 16)
                        .padding(.bottom, 12)
                        .transition(.opacity.combined(with: .move(edge: .bottom)))
                }
                bottomBar
            }
        }
        .preferredColorScheme(.dark)
        .onChange(of: index) { _, _ in
            bannerDismissTask?.cancel()
            statusBanner = nil
        }
        .onDisappear {
            bannerDismissTask?.cancel()
        }
        .sheet(item: $sharePayload) { payload in
            ActivityShareSheet(activityItems: [payload.url])
        }
    }

    @ViewBuilder
    private var lightboxPager: some View {
        TabView(selection: $index) {
            ForEach(Array(items.enumerated()), id: \.element.id) { idx, item in
                LightboxZoomablePageView(item: item, isActive: idx == index)
                    .ignoresSafeArea()
                    .tag(idx)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .ignoresSafeArea()
    }

    @ViewBuilder
    private var topBar: some View {
        HStack(spacing: 12) {
            Button { dismiss() } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 36, height: 36)
                    .background(Color.white.opacity(0.16), in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(i18n.t("common.close"))

            VStack(alignment: .leading, spacing: 2) {
                Text(current.name)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                if items.count > 1 {
                    Text("\(index + 1) / \(items.count)")
                        .font(.system(size: 11, weight: .medium).monospacedDigit())
                        .foregroundStyle(.white.opacity(0.72))
                }
            }
            Spacer(minLength: 8)
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 14)
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0.72), Color.black.opacity(0)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .top)
        )
    }

    @ViewBuilder
    private var bottomBar: some View {
        let alreadySaved = savedIDs.contains(current.id)
        HStack(spacing: 12) {
            Button { saveCurrentToPhotos() } label: {
                HStack(spacing: 6) {
                    if savingToPhotos {
                        ProgressView()
                            .controlSize(.small)
                            .tint(.white)
                    } else {
                        Image(systemName: alreadySaved ? "checkmark.circle.fill" : "arrow.down.to.line")
                            .font(.system(size: 15, weight: .semibold))
                    }
                    Text(savingToPhotos ? i18n.t("mobile.chat.saving_to_photos") : (alreadySaved ? i18n.t("mobile.chat.saved_to_photos") : i18n.t("mobile.chat.save_to_photos")))
                        .font(.system(size: 14, weight: .semibold))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(
                    (alreadySaved ? Color.green.opacity(0.32) : Color.white.opacity(0.18)),
                    in: Capsule()
                )
            }
            .buttonStyle(.plain)
            .disabled(busy || !store.protocolReady)

            Button { shareCurrentImage() } label: {
                HStack(spacing: 6) {
                    if preparingShare {
                        ProgressView()
                            .controlSize(.small)
                            .tint(.white)
                    } else {
                        Image(systemName: "square.and.arrow.up")
                            .font(.system(size: 15, weight: .semibold))
                    }
                    Text(preparingShare ? i18n.t("mobile.chat.preparing_share") : i18n.t("mobile.chat.share"))
                        .font(.system(size: 14, weight: .semibold))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(Color.white.opacity(0.18), in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(busy || !store.protocolReady)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 12)
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black.opacity(0.76)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .bottom)
        )
    }

    @ViewBuilder
    private func feedbackBanner(_ banner: LightboxStatusBanner) -> some View {
        HStack(spacing: 8) {
            Image(systemName: banner.isError ? "exclamationmark.circle.fill" : "checkmark.circle.fill")
                .font(.system(size: 14, weight: .semibold))
            Text(banner.text)
                .font(.system(size: 13, weight: .medium))
                .multilineTextAlignment(.leading)
            if banner.showSettingsButton {
                Button(i18n.t("mobile.chat.open_settings")) {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        openURL(url)
                    }
                }
                .font(.system(size: 13, weight: .semibold))
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color.white.opacity(0.22), in: Capsule())
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
        .background((banner.isError ? Color.red.opacity(0.88) : Color.black.opacity(0.78)), in: Capsule())
        .overlay {
            Capsule().stroke(Color.white.opacity(0.18), lineWidth: 0.7)
        }
    }

    private func ensureDownloaded(for item: ChatMediaItem) async throws -> URL {
        if let existing = downloadedURLs[item.id], FileManager.default.fileExists(atPath: existing.path) {
            return existing
        }
        let downloaded = try await store.downloadMedia(path: item.downloadPath, name: item.name)
        downloadedURLs[item.id] = downloaded
        return downloaded
    }

    private func showBanner(_ banner: LightboxStatusBanner, autoDismiss: Bool) {
        bannerDismissTask?.cancel()
        withAnimation(.easeInOut(duration: 0.2)) {
            statusBanner = banner
        }
        guard autoDismiss else { return }
        bannerDismissTask = Task {
            try? await Task.sleep(nanoseconds: 2_800_000_000)
            guard !Task.isCancelled else { return }
            withAnimation(.easeInOut(duration: 0.2)) {
                statusBanner = nil
            }
        }
    }

    private func saveCurrentToPhotos() {
        let item = current
        Task {
            savingToPhotos = true
            defer { savingToPhotos = false }
            do {
                let url = try await ensureDownloaded(for: item)
                try await SummonPhotoSaver.saveImage(at: url, name: item.name)
                savedIDs.insert(item.id)
                showBanner(
                    LightboxStatusBanner(text: i18n.t("mobile.chat.saved_to_photos"), isError: false, showSettingsButton: false),
                    autoDismiss: true
                )
            } catch let photoError as PhotoSaveError {
                showBanner(
                    LightboxStatusBanner(
                        text: photoError.localizedDescription,
                        isError: true,
                        showSettingsButton: photoError == .permissionDenied
                    ),
                    autoDismiss: false
                )
            } catch {
                showBanner(
                    LightboxStatusBanner(text: error.localizedDescription, isError: true, showSettingsButton: false),
                    autoDismiss: false
                )
            }
        }
    }

    private func shareCurrentImage() {
        let item = current
        Task {
            preparingShare = true
            defer { preparingShare = false }
            do {
                let url = try await ensureDownloaded(for: item)
                sharePayload = ShareFilePayload(url: url)
            } catch {
                showBanner(
                    LightboxStatusBanner(text: error.localizedDescription, isError: true, showSettingsButton: false),
                    autoDismiss: false
                )
            }
        }
    }
}

struct AttachmentRow: View {
    @Environment(SummonStore.self) private var store
    @Environment(SummonLanguageController.self) private var language
    @Environment(\.summonI18n) private var i18n
    let attachment: SummonAttachment
    var message: SummonMessage? = nil
    @State private var fileURL: URL?
    @State private var previewURL: URL?
    @State private var errorMessage: String?
    @State private var downloading = false

    private var canInteract: Bool {
        !downloading && attachment.staged != true && attachment.unavailable != true && store.protocolReady
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let uiPack = attachment.uiPack, let message {
                let originAccount = store.languageScope
                let originNode = store.activeNodeID
                let localeName = SummonLanguageMatcher.platformDisplayName(for: uiPack.locale, in: i18n.locale)
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 10) {
                        Text("🌐")
                            .font(.system(size: 22))
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(i18n.t("protect.lang.personal_badge"))
                                    .summonFont(.caption2, weight: .semibold)
                                    .foregroundStyle(SummonTheme.ok)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                                Text(localeName)
                                    .summonFont(.caption, weight: .semibold)
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                            }
                            Text(attachment.name)
                                .summonFont(.subheadline)
                                .lineLimit(1)
                            Text(attachment.formattedSize)
                                .summonFont(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 4)
                        Button {
                            downloadToLocalPreview()
                        } label: {
                            if downloading {
                                ProgressView()
                            } else {
                                Image(systemName: "arrow.down.circle")
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(!canInteract)
                        .accessibilityLabel(i18n.t("chat.download_file"))
                    }

                    Button {
                        language.loadPersonalPackForPreview(
                            from: store,
                            message: message,
                            attachment: attachment,
                            originAccount: originAccount,
                            originNodeID: originNode
                        )
                    } label: {
                        Text(i18n.t("protect.preview.open_action"))
                            .summonFont(.footnote, weight: .semibold)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 4)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(attachment.staged == true || attachment.unavailable == true || !store.protocolReady)
                }
                .padding(12)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            } else {
                Button {
                    downloadToLocalPreview()
                } label: {
                    HStack(spacing: 10) {
                        if downloading { ProgressView() }
                        else { Image(systemName: attachment.mimeType?.hasPrefix("image/") == true ? "photo" : "doc") }
                        VStack(alignment: .leading, spacing: 3) {
                            Text(attachment.name).summonFont(.subheadline).lineLimit(2)
                            Text(attachment.formattedSize).summonFont(.caption2).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 4)
                        Image(systemName: "arrow.down.circle").foregroundStyle(.secondary)
                    }.padding(12).background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                }
                .buttonStyle(.plain)
                .disabled(!canInteract)
            }
            if attachment.unavailable == true {
                Text(i18n.t("chat.attachment_unavailable")).summonFont(.caption2)
            }
            if let fileURL {
                ShareLink(item: fileURL) {
                    Label(i18n.t("mobile.chat.share_file"), systemImage: "square.and.arrow.up")
                }
                .summonFont(.caption)
            }
            if let errorMessage { InlineError(message: errorMessage) }
        }
        .quickLookPreview($previewURL)
    }

    private func downloadToLocalPreview() {
        Task {
            downloading = true
            defer { downloading = false }
            do {
                let url = try await store.attachmentFileURL(attachment)
                fileURL = url
                previewURL = url
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
