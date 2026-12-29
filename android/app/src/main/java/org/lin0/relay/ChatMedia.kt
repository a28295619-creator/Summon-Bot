package org.lin0.relay

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.LruCache
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private object SummonImageCache {
    private val cache = object : LruCache<String, ImageBitmap>(32 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ImageBitmap): Int =
            (value.width * value.height * 4).coerceAtLeast(1)
    }

    fun get(key: String): ImageBitmap? = cache.get(key)
    fun put(key: String, bitmap: ImageBitmap) { cache.put(key, bitmap) }

    fun decodeSampled(bytes: ByteArray, maxDim: Int = 640): ImageBitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while ((bounds.outWidth / sample) > maxDim * 2 || (bounds.outHeight / sample) > maxDim * 2) {
            sample *= 2
        }
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)?.asImageBitmap()
    }
}

internal data class ChatMediaItem(
    val id: String,
    val name: String,
    val thumbPath: String,
    val fullPath: String,
    val downloadPath: String,
)

internal fun extractChatMediaItems(message: SummonMessage): List<ChatMediaItem> {
    val result = mutableListOf<ChatMediaItem>()
    for (att in message.attachments) {
        if (att.uiPack.obj != null || !att.isImage) continue
        val preview = att.resolvedPreviewPath ?: continue
        val thumb = preview + (if (preview.contains("?")) "&" else "?") + "thumb=1"
        result += ChatMediaItem(
            id = "att:${att.id}",
            name = att.name,
            thumbPath = thumb,
            fullPath = preview,
            downloadPath = att.downloadPath,
        )
    }
    for (ref in message.references) {
        if (ref.kind != "workspace_file") continue
        val fp = ref.filePath?.takeIf { SummonAttachment.isImageFileName(it) } ?: continue
        val basePath = ref.path ?: continue
        val preview = basePath + (if (basePath.contains("?")) "&" else "?") + "preview=1"
        val thumb = "$preview&thumb=1"
        val name = fp.substringAfterLast('/').ifBlank { fp }
        result += ChatMediaItem(
            id = "ws:${ref.workspaceId.orEmpty()}:$fp",
            name = name,
            thumbPath = thumb,
            fullPath = preview,
            downloadPath = basePath,
        )
    }
    return result
}

@Composable
internal fun StagedImageThumb(store: SummonStore, item: SummonAttachment, onRemove: () -> Unit) {
    val palette = LocalSummonPalette.current
    var bitmap by remember(item.id) { mutableStateOf(SummonImageCache.get("staged:${item.id}")) }
    LaunchedEffect(item.id) {
        if (bitmap != null) return@LaunchedEffect
        val file = store.stagedAttachmentFile(item) ?: return@LaunchedEffect
        val decoded = withContext(Dispatchers.IO) {
            runCatching { SummonImageCache.decodeSampled(file.readBytes(), 180) }.getOrNull()
        }
        if (decoded != null) {
            SummonImageCache.put("staged:${item.id}", decoded)
            bitmap = decoded
        }
    }
    Box(Modifier.padding(top = 5.dp, end = 5.dp)) {
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = palette.surface,
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.size(60.dp),
        ) {
            val img = bitmap
            if (img != null) {
                Image(img, item.name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            } else {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Image, null, tint = palette.textSecondary, modifier = Modifier.size(22.dp))
                }
            }
        }
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .offset(x = 5.dp, y = (-5).dp)
                .size(20.dp)
                .clip(CircleShape)
                .background(Color.Black.copy(alpha = 0.76f))
                .clickable(onClick = onRemove),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Filled.Close, tr("android.chat.remove_image"), tint = Color.White, modifier = Modifier.size(12.dp))
        }
    }
}

@Composable
private fun CachedMediaImage(
    store: SummonStore,
    item: ChatMediaItem,
    loadThumb: Boolean,
    maxDim: Int,
    modifier: Modifier = Modifier,
) {
    val palette = LocalSummonPalette.current
    val path = if (loadThumb) item.thumbPath else item.fullPath
    val cacheKey = "${store.activeNodeID.orEmpty()}:$path:$maxDim"
    var bitmap by remember(cacheKey) { mutableStateOf(SummonImageCache.get(cacheKey)) }
    var failed by remember(cacheKey) { mutableStateOf(false) }

    LaunchedEffect(cacheKey, store.protocolReady) {
        if (bitmap != null || !store.protocolReady) return@LaunchedEffect
        failed = false
        val decoded = runCatching {
            val bytes = store.imageBytes(path, thumb = loadThumb)
            withContext(Dispatchers.IO) { SummonImageCache.decodeSampled(bytes, maxDim) }
        }.getOrNull()
        if (decoded != null) {
            SummonImageCache.put(cacheKey, decoded)
            bitmap = decoded
        } else {
            failed = true
        }
    }

    Box(modifier, contentAlignment = Alignment.Center) {
        val img = bitmap
        when {
            img != null -> Image(
                bitmap = img,
                contentDescription = item.name,
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxSize(),
            )
            failed -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Icons.Filled.Image, null, tint = palette.textSecondary)
                Text(item.name, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            else -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        }
    }
}

@Composable
internal fun ChatMediaGallery(store: SummonStore, items: List<ChatMediaItem>) {
    val palette = LocalSummonPalette.current
    var lightboxIndex by remember { mutableStateOf<Int?>(null) }

    if (items.size == 1) {
        val first = items.first()
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = palette.surface.copy(alpha = 0.72f),
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier
                .widthIn(max = 268.dp)
                .height(216.dp)
                .clip(RoundedCornerShape(16.dp))
                .clickable { lightboxIndex = 0 },
        ) {
            CachedMediaImage(store, first, loadThumb = true, maxDim = 640, modifier = Modifier.fillMaxSize())
        }
    } else if (items.size > 1) {
        ChatMediaPager(store, items) { lightboxIndex = it }
    }

    lightboxIndex?.let { startIdx ->
        ChatImageLightboxDialog(store, items, startIdx) { lightboxIndex = null }
    }
}

@Composable
private fun ChatMediaPager(store: SummonStore, items: List<ChatMediaItem>, onOpen: (Int) -> Unit) {
    val palette = LocalSummonPalette.current
    val pagerState = rememberPagerState(pageCount = { items.size })
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = palette.surface.copy(alpha = 0.72f),
        border = BorderStroke(0.7.dp, palette.bubbleStroke),
        modifier = Modifier.width(268.dp).height(216.dp),
    ) {
        Box(Modifier.fillMaxSize()) {
            HorizontalPager(
                state = pagerState,
                beyondViewportPageCount = 1,
                modifier = Modifier.fillMaxSize(),
            ) { page ->
                val item = items[page]
                CachedMediaImage(
                    store = store,
                    item = item,
                    loadThumb = true,
                    maxDim = 640,
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable { onOpen(page) },
                )
            }
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(8.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.56f))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(
                    "${pagerState.currentPage + 1} / ${items.size}",
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            if (items.size <= 8) {
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 8.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.42f))
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    repeat(items.size) { idx ->
                        val active = idx == pagerState.currentPage
                        Box(
                            Modifier
                                .size(if (active) 6.dp else 5.dp)
                                .clip(CircleShape)
                                .background(if (active) Color.White else Color.White.copy(alpha = 0.45f)),
                        )
                    }
                }
            }
        }
    }
}

private data class LightboxNotice(
    val text: String,
    val isError: Boolean,
)

private fun resolveImageMimeAndName(file: File, requestedName: String): Pair<String, String> {
    val cleaned = requestedName
        .replace(Regex("""[/\\]"""), "_")
        .replace(Regex("""[\u0000-\u001F]"""), "")
        .trim()
        .ifEmpty { "image" }
    val ext = cleaned.substringAfterLast('.', "").lowercase()
    val knownExts = setOf("png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif")
    val mime = when (ext) {
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "bmp" -> "image/bmp"
        "heic" -> "image/heic"
        "heif" -> "image/heif"
        else -> {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, opts)
            opts.outMimeType?.takeIf { it.startsWith("image/") } ?: "image/png"
        }
    }
    val finalName = if (ext in knownExts) {
        cleaned
    } else {
        val fallbackExt = when (mime.lowercase()) {
            "image/jpeg" -> "jpg"
            "image/webp" -> "webp"
            "image/gif" -> "gif"
            "image/bmp" -> "bmp"
            "image/heic" -> "heic"
            "image/heif" -> "heif"
            else -> "png"
        }
        "$cleaned.$fallbackExt"
    }
    return mime to finalName
}

private suspend fun saveImageToGallery(context: Context, source: File, requestedName: String): String =
    withContext(Dispatchers.IO) {
        val (mimeType, finalName) = resolveImageMimeAndName(source, requestedName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val relativePath = "${Environment.DIRECTORY_PICTURES}/Summon Bot"
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, finalName)
                put(MediaStore.Images.Media.MIME_TYPE, mimeType)
                put(MediaStore.Images.Media.RELATIVE_PATH, relativePath)
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException(tr("android.chat.gallery_record"))
            try {
                resolver.openOutputStream(uri)?.use { output ->
                    source.inputStream().use { input -> input.copyTo(output) }
                } ?: throw IllegalStateException(tr("mobile.error.photos_write_failed"))
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            } catch (error: Exception) {
                runCatching { resolver.delete(uri, null, null) }
                throw error
            }
        } else {
            saveImageToLegacyPictures(context, source, finalName, mimeType)
        }
        tr("android.chat.saved_picture")
    }

@Suppress("DEPRECATION")
private fun saveImageToLegacyPictures(context: Context, source: File, finalName: String, mimeType: String) {
    val picturesDir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Summon Bot")
    if (!picturesDir.exists() && !picturesDir.mkdirs()) {
        throw IllegalStateException(tr("android.chat.album_directory"))
    }
    val stem = finalName.substringBeforeLast('.', finalName)
    val ext = finalName.substringAfterLast('.', "")
    var target = File(picturesDir, finalName)
    var suffix = 1
    while (target.exists()) {
        val candidate = if (ext.isNotEmpty()) "${stem}_$suffix.$ext" else "${stem}_$suffix"
        target = File(picturesDir, candidate)
        suffix++
    }
    source.inputStream().use { input -> target.outputStream().use { output -> input.copyTo(output) } }
    MediaScannerConnection.scanFile(context, arrayOf(target.absolutePath), arrayOf(mimeType), null)
}

private fun fittedImageMetrics(bitmap: ImageBitmap, containerSize: IntSize): Triple<Float, Float, Float> {
    if (containerSize.width <= 0 || containerSize.height <= 0 || bitmap.width <= 0 || bitmap.height <= 0) {
        return Triple(0f, 0f, 5f)
    }
    val fitScale = minOf(
        containerSize.width.toFloat() / bitmap.width.toFloat(),
        containerSize.height.toFloat() / bitmap.height.toFloat(),
    )
    val fittedW = (bitmap.width * fitScale).coerceAtLeast(1f)
    val fittedH = (bitmap.height * fitScale).coerceAtLeast(1f)
    val fillRatio = maxOf(containerSize.width / fittedW, containerSize.height / fittedH)
    val maxScale = maxOf(5f, minOf(12f, fillRatio * 3f))
    return Triple(fittedW, fittedH, maxScale)
}

private fun clampZoomOffset(raw: Offset, targetScale: Float, bitmap: ImageBitmap, containerSize: IntSize): Offset {
    if (targetScale <= 1.001f || containerSize.width <= 0 || containerSize.height <= 0) return Offset.Zero
    val (fittedW, fittedH, _) = fittedImageMetrics(bitmap, containerSize)
    val maxX = ((fittedW * targetScale - containerSize.width) / 2f).coerceAtLeast(0f)
    val maxY = ((fittedH * targetScale - containerSize.height) / 2f).coerceAtLeast(0f)
    return Offset(
        x = raw.x.coerceIn(-maxX, maxX),
        y = raw.y.coerceIn(-maxY, maxY),
    )
}

@Composable
private fun LightboxZoomablePage(
    store: SummonStore,
    item: ChatMediaItem,
    isActive: Boolean,
    onZoomChanged: (Boolean) -> Unit,
) {
    val nodePrefix = store.activeNodeID.orEmpty()
    val fullCacheKey = "$nodePrefix:${item.fullPath}:4096"
    val thumbCacheKey = "$nodePrefix:${item.thumbPath}:640"
    var fullBitmap by remember(fullCacheKey) { mutableStateOf(SummonImageCache.get(fullCacheKey)) }
    val thumbBitmap = remember(thumbCacheKey) { SummonImageCache.get(thumbCacheKey) }
    var failed by remember(fullCacheKey) { mutableStateOf(false) }

    LaunchedEffect(fullCacheKey, store.protocolReady) {
        if (fullBitmap != null || !store.protocolReady) return@LaunchedEffect
        failed = false
        val decoded = runCatching {
            val bytes = store.imageBytes(item.fullPath, thumb = false)
            withContext(Dispatchers.IO) { SummonImageCache.decodeSampled(bytes, 4096) }
        }.getOrNull()
        if (decoded != null) {
            SummonImageCache.put(fullCacheKey, decoded)
            fullBitmap = decoded
        } else {
            failed = true
        }
    }

    val displayBitmap = fullBitmap ?: thumbBitmap
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        when {
            displayBitmap != null -> {
                ZoomableImageCanvas(
                    itemId = item.id,
                    name = item.name,
                    bitmap = displayBitmap,
                    isActive = isActive,
                    onZoomChanged = onZoomChanged,
                )
                if (fullBitmap == null && !failed) {
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.45f))
                            .padding(10.dp),
                    ) {
                        CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                    }
                }
            }
            failed -> Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(20.dp),
            ) {
                Icon(Icons.Filled.Image, null, tint = Color.White.copy(alpha = 0.75f))
                Text(
                    item.name,
                    style = MaterialTheme.typography.labelMedium,
                    color = Color.White.copy(alpha = 0.75f),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            else -> CircularProgressIndicator(Modifier.size(24.dp), color = Color.White, strokeWidth = 2.dp)
        }
    }
}

@Composable
private fun ZoomableImageCanvas(
    itemId: String,
    name: String,
    bitmap: ImageBitmap,
    isActive: Boolean,
    onZoomChanged: (Boolean) -> Unit,
) {
    var scale by remember(itemId) { mutableFloatStateOf(1f) }
    var offset by remember(itemId) { mutableStateOf(Offset.Zero) }
    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    val currentBitmap by rememberUpdatedState(bitmap)
    val currentIsActive by rememberUpdatedState(isActive)
    val currentOnZoomChanged by rememberUpdatedState(onZoomChanged)

    LaunchedEffect(isActive) {
        if (!isActive && (scale != 1f || offset != Offset.Zero)) {
            scale = 1f
            offset = Offset.Zero
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .clipToBounds()
            .onSizeChanged { newSize ->
                containerSize = newSize
                offset = clampZoomOffset(offset, scale, currentBitmap, newSize)
            }
            .pointerInput(itemId) {
                detectTapGestures(
                    onDoubleTap = { tapOffset ->
                        if (scale > 1.05f) {
                            scale = 1f
                            offset = Offset.Zero
                            if (currentIsActive) currentOnZoomChanged(false)
                        } else if (containerSize.width > 0 && containerSize.height > 0) {
                            val (fittedW, fittedH, maxScale) = fittedImageMetrics(currentBitmap, containerSize)
                            val fillRatio = maxOf(
                                containerSize.width / fittedW.coerceAtLeast(1f),
                                containerSize.height / fittedH.coerceAtLeast(1f),
                            )
                            val targetScale = minOf(maxScale, maxOf(2.5f, minOf(fillRatio, 4f)))
                            val center = Offset(containerSize.width / 2f, containerSize.height / 2f)
                            val rawOffset = (tapOffset - center) * (1f - targetScale)
                            scale = targetScale
                            offset = clampZoomOffset(rawOffset, targetScale, currentBitmap, containerSize)
                            if (currentIsActive) currentOnZoomChanged(true)
                        }
                    },
                )
            }
            .pointerInput(itemId) {
                val touchSlop = viewConfiguration.touchSlop
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    var pinchEngaged = false
                    var panEngaged = false
                    var panDistance = 0f
                    do {
                        val event = awaitPointerEvent()
                        val pressedCount = event.changes.count { it.pressed }
                        if (pressedCount >= 2) {
                            val zoomChange = event.calculateZoom()
                            val panChange = event.calculatePan()
                            val centroid = event.calculateCentroid(useCurrent = true)
                            if (zoomChange != 1f || panChange != Offset.Zero) {
                                val (_, _, maxScale) = fittedImageMetrics(currentBitmap, containerSize)
                                val oldScale = scale
                                val newScale = (oldScale * zoomChange).coerceIn(1f, maxScale)
                                val zoomFactor = if (oldScale > 0f) newScale / oldScale else 1f
                                val center = Offset(containerSize.width / 2f, containerSize.height / 2f)
                                val rawOffset = if (centroid != Offset.Unspecified) {
                                    offset * zoomFactor + (centroid - center) * (1f - zoomFactor) + panChange
                                } else {
                                    offset * zoomFactor + panChange
                                }
                                scale = newScale
                                offset = clampZoomOffset(rawOffset, newScale, currentBitmap, containerSize)
                                pinchEngaged = true
                                if (currentIsActive) currentOnZoomChanged(newScale > 1.02f)
                            }
                            event.changes.forEach { if (it.positionChanged()) it.consume() }
                        } else if (pressedCount == 1) {
                            if (event.changes.any { it.isConsumed }) continue
                            if (scale > 1.02f) {
                                val panChange = event.calculatePan()
                                if (!panEngaged) {
                                    panDistance += panChange.getDistance()
                                    if (panDistance > touchSlop) panEngaged = true
                                }
                                if (panEngaged && panChange != Offset.Zero) {
                                    offset = clampZoomOffset(offset + panChange, scale, currentBitmap, containerSize)
                                    event.changes.forEach { if (it.positionChanged()) it.consume() }
                                }
                            } else if (pinchEngaged) {
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            }
                        }
                    } while (event.changes.any { it.pressed })
                    if (scale <= 1.02f) {
                        scale = 1f
                        offset = Offset.Zero
                        if (currentIsActive) currentOnZoomChanged(false)
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            bitmap = bitmap,
            contentDescription = name,
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationX = offset.x
                    translationY = offset.y
                },
        )
    }
}

private suspend fun ensureMediaDownloaded(
    store: SummonStore,
    cache: MutableMap<String, File>,
    item: ChatMediaItem,
): File {
    cache[item.id]?.takeIf(File::isFile)?.let { return it }
    val file = store.downloadMedia(item.downloadPath, item.name)
    cache[item.id] = file
    return file
}

@Composable
private fun ChatImageLightboxDialog(
    store: SummonStore,
    items: List<ChatMediaItem>,
    initialIndex: Int,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val pagerState = rememberPagerState(initialPage = initialIndex.coerceIn(0, items.lastIndex), pageCount = { items.size })
    val downloadedFiles = remember { mutableStateMapOf<String, File>() }
    val savedIds = remember { mutableStateMapOf<String, Boolean>() }
    var currentPageZoomed by remember { mutableStateOf(false) }
    var savingToGallery by remember { mutableStateOf(false) }
    var preparingShare by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<LightboxNotice?>(null) }
    var pendingSaveItem by remember { mutableStateOf<ChatMediaItem?>(null) }

    LaunchedEffect(pagerState.currentPage) {
        currentPageZoomed = false
        notice = null
    }

    LaunchedEffect(notice) {
        val currentNotice = notice ?: return@LaunchedEffect
        if (!currentNotice.isError) {
            delay(2800)
            if (notice == currentNotice) notice = null
        }
    }

    val performSave: (ChatMediaItem) -> Unit = { item ->
        scope.launch {
            savingToGallery = true
            notice = null
            try {
                val file = ensureMediaDownloaded(store, downloadedFiles, item)
                val message = saveImageToGallery(context, file, item.name)
                savedIds[item.id] = true
                notice = LightboxNotice(message, isError = false)
            } catch (e: Exception) {
                notice = LightboxNotice(e.localizedMessage ?: tr("android.chat.gallery_save"), isError = true)
            } finally {
                savingToGallery = false
            }
        }
    }

    val storagePermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val item = pendingSaveItem
        pendingSaveItem = null
        if (granted && item != null) {
            performSave(item)
        } else {
            notice = LightboxNotice(tr("android.chat.storage_permission"), isError = true)
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        val current = items[pagerState.currentPage.coerceIn(0, items.lastIndex)]
        val busy = savingToGallery || preparingShare
        val alreadySaved = savedIds[current.id] == true

        Box(Modifier.fillMaxSize().background(Color.Black)) {
            LightboxPages(
                pagerState = pagerState,
                store = store,
                items = items,
                userScrollEnabled = !currentPageZoomed,
                onZoomChanged = { zoomed -> currentPageZoomed = zoomed },
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color.Black.copy(alpha = 0.74f), Color.Transparent),
                        ),
                    )
                    .statusBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Filled.Close, tr("common.close"), tint = Color.White)
                }
                Column(Modifier.weight(1f).padding(horizontal = 6.dp)) {
                    Text(
                        text = current.name,
                        color = Color.White,
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (items.size > 1) {
                        Text(
                            text = "${pagerState.currentPage + 1} / ${items.size}",
                            color = Color.White.copy(alpha = 0.72f),
                            style = MaterialTheme.typography.labelSmall,
                        )
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color.Transparent, Color.Black.copy(alpha = 0.78f)),
                        ),
                    )
                    .navigationBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                notice?.let { banner ->
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (banner.isError) Color(0xE0DC2626) else Color(0xCC111827))
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            if (banner.isError) Icons.Filled.ErrorOutline else Icons.Filled.CheckCircle,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(16.dp),
                        )
                        Text(
                            banner.text,
                            color = Color.White,
                            style = MaterialTheme.typography.labelMedium,
                        )
                    }
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        shape = CircleShape,
                        color = if (alreadySaved) Color(0x5216A34A) else Color.White.copy(alpha = 0.18f),
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable(enabled = !busy && store.protocolReady) {
                                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                                    ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                                        != PackageManager.PERMISSION_GRANTED
                                ) {
                                    pendingSaveItem = current
                                    storagePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                                } else {
                                    performSave(current)
                                }
                            },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            if (savingToGallery) {
                                CircularProgressIndicator(Modifier.size(16.dp), color = Color.White, strokeWidth = 2.dp)
                            } else {
                                Icon(
                                    if (alreadySaved) Icons.Filled.CheckCircle else Icons.Filled.Download,
                                    contentDescription = tr("mobile.chat.save_to_photos"),
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                            Text(
                                text = when {
                                    savingToGallery -> tr("mobile.chat.saving_to_photos")
                                    alreadySaved -> tr("mobile.chat.saved_to_photos")
                                    else -> tr("mobile.chat.save_to_photos")
                                },
                                color = Color.White,
                                style = MaterialTheme.typography.labelLarge,
                            )
                        }
                    }

                    Surface(
                        shape = CircleShape,
                        color = Color.White.copy(alpha = 0.18f),
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable(enabled = !busy && store.protocolReady) {
                                scope.launch {
                                    preparingShare = true
                                    notice = null
                                    try {
                                        val file = ensureMediaDownloaded(store, downloadedFiles, current)
                                        val (mimeType, _) = withContext(Dispatchers.IO) {
                                            resolveImageMimeAndName(file, current.name)
                                        }
                                        shareFile(context, file, mimeType)
                                    } catch (e: Exception) {
                                        notice = LightboxNotice(e.localizedMessage ?: tr("android.chat.share_failed"), isError = true)
                                    } finally {
                                        preparingShare = false
                                    }
                                }
                            },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            if (preparingShare) {
                                CircularProgressIndicator(Modifier.size(16.dp), color = Color.White, strokeWidth = 2.dp)
                            } else {
                                Icon(
                                    Icons.Filled.Share,
                                    contentDescription = tr("mobile.chat.share_image"),
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                            Text(
                                text = if (preparingShare) tr("mobile.chat.preparing_share") else tr("mobile.chat.share"),
                                color = Color.White,
                                style = MaterialTheme.typography.labelLarge,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LightboxPages(
    pagerState: PagerState,
    store: SummonStore,
    items: List<ChatMediaItem>,
    userScrollEnabled: Boolean,
    onZoomChanged: (Boolean) -> Unit,
) {
    HorizontalPager(
        state = pagerState,
        beyondViewportPageCount = 1,
        userScrollEnabled = userScrollEnabled,
        modifier = Modifier.fillMaxSize(),
    ) { page ->
        LightboxZoomablePage(
            store = store,
            item = items[page],
            isActive = page == pagerState.currentPage,
            onZoomChanged = onZoomChanged,
        )
    }
}

@Composable
internal fun AttachmentRow(store: SummonStore, attachment: SummonAttachment) {
    val palette = LocalSummonPalette.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var downloading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var file by remember { mutableStateOf<java.io.File?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = palette.surface,
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                .clickable(enabled = !downloading && !attachment.staged && !attachment.unavailable && store.protocolReady) {
                    scope.launch {
                        downloading = true
                        try {
                            val saved = store.attachmentFile(attachment)
                            file = saved
                            shareFile(context, saved, attachment.mimeType)
                        } catch (exception: Exception) { error = exception.message }
                        finally { downloading = false }
                    }
                },
        ) {
            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (downloading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Icon(
                    if (attachment.mimeType.startsWith("image/")) Icons.Filled.Image else Icons.Filled.Description,
                    null,
                    tint = palette.textSecondary,
                )
                Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                    Text(attachment.name.ifBlank { tr("mobile.chat.attachment_default_name") }, maxLines = 2)
                    Text(
                        if (attachment.unavailable) tr("chat.attachment_unavailable") else formatBytes(attachment.size),
                        color = palette.textSecondary,
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
                Icon(Icons.Filled.Download, null, tint = palette.textSecondary)
            }
        }
        file?.let { saved ->
            TextButton(onClick = { shareFile(context, saved, attachment.mimeType) }) {
                Icon(Icons.Filled.Share, null); Spacer(Modifier.width(6.dp)); Text(tr("mobile.chat.share_file"))
            }
        }
        error?.let { Text(it, color = palette.warn, style = MaterialTheme.typography.bodySmall) }
    }
}
