package org.lin0.relay

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CreateBotSheet(store: SummonStore, onCreated: (SummonBot) -> Unit = {}, onDismiss: () -> Unit) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var avatar by remember { mutableStateOf(SummonAvatar.creationPreview) }
    var avatarFields by remember { mutableStateOf(emptySet<String>()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = palette.background) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(tr("mobile.bot.create_title"), style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(16.dp))
            GreetingAvatar(avatar)
            val title = name.trim()
            OutlinedTextField(name, { name = it }, placeholder = { Text(tr("mobile.bot.name_placeholder")) },
                modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp))
            if (title.length > 100) Text(tr("mobile.bot.name_too_long"), color = palette.warn)
            AvatarPicker(avatar) { next, fields ->
                avatar = next
                avatarFields += fields
            }
            if (avatarFields.isNotEmpty()) {
                TextButton(enabled = !busy, onClick = {
                    avatar = SummonAvatar.creationPreview
                    avatarFields = emptySet()
                }) { Text(tr("mobile.bot.reset_avatar")) }
            }
            error?.let { Text(it, color = palette.warn) }
            Button(onClick = {
                scope.launch {
                    busy = true; error = null
                    try {
                        val bot = store.createBot(name.trim(), avatar, "", avatarFields = avatarFields)
                        onDismiss(); onCreated(bot)
                    } catch (exception: Exception) { error = exception.message }
                    finally { busy = false }
                }
            }, enabled = !busy && store.protocolReady && title.isNotEmpty() && title.length <= 100,
                modifier = Modifier.fillMaxWidth().padding(top = 18.dp)) {
                Text(tr("common.create"))
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AvatarPicker(
    avatar: SummonAvatar,
    showSummonPreset: Boolean = false,
    onPick: (SummonAvatar, Set<String>) -> Unit,
) {
    val palette = LocalSummonPalette.current
    val context = androidx.compose.ui.platform.LocalContext.current
    val templates = remember { PaperLibrary.data(context).getJSONArray("templates") }
    var custom by remember { mutableStateOf(false) }
    if (showSummonPreset) {
        val isSummon = avatar == SummonAvatar.summon
        Row(
            Modifier.fillMaxWidth().padding(bottom = 12.dp).clip(RoundedCornerShape(12.dp))
                .background(if (isSummon) palette.selectionBg else palette.surface)
                .semantics { selected = isSummon }
                .summonPress { onPick(SummonAvatar.summon, SummonAvatar.allFields) }
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            MemberAvatar(bot = null, size = 34.dp)
            Text(tr("mobile.bot.preset_summon_cloud"), modifier = Modifier.weight(1f))
            if (isSummon) Text("✓", color = palette.ok)
        }
    }
    FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
        SummonAvatar.shapes.forEach { (id,label) ->
            val selected=PaperLibrary.role(avatar.shape)==id
            Column(Modifier.width(68.dp).clip(RoundedCornerShape(10.dp)).background(if(selected) palette.selectionBg else Color.Transparent).border(if(selected) 1.5.dp else 0.dp, if(selected) palette.ok else Color.Transparent, RoundedCornerShape(10.dp)).summonPress { onPick(avatar.copy(shape = id), setOf("shape")) }.padding(5.dp),horizontalAlignment=Alignment.CenterHorizontally) {
                BotAvatar(id,avatar.color,size=43.dp,secondary=avatar.secondary,ink=avatar.ink,paper=avatar.paper,animated=false)
                Text(label,style=MaterialTheme.typography.labelSmall)
            }
        }
    }
    Text(tr("avatar.style.palettes"),modifier=Modifier.padding(top=12.dp,bottom=8.dp))
    FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
        for(i in 0 until templates.length()) {
            val t=templates.getJSONObject(i)
            val selected=avatar.color.equals(t.getString("color"),true) && avatar.secondary.equals(t.getString("secondary"),true)
            Column(Modifier.width(68.dp).clip(RoundedCornerShape(8.dp)).background(if(selected) palette.selectionBg else Color.Transparent).border(if(selected) 1.5.dp else 0.dp, if(selected) palette.ok else Color.Transparent, RoundedCornerShape(8.dp)).summonPress {
                onPick(avatar.copy(color=t.getString("color"),secondary=t.getString("secondary"),ink=t.getString("ink"),paper=t.getString("paper")), SummonAvatar.colorFields)
            }.padding(4.dp)) {
                Row(Modifier.clip(RoundedCornerShape(5.dp))) { Box(Modifier.weight(1f).height(24.dp).background(summonColor(t.getString("color"))));Box(Modifier.weight(1f).height(24.dp).background(summonColor(t.getString("secondary")))) }
                Text(tr("avatar.color." + t.getString("id")),style=MaterialTheme.typography.labelSmall)
            }
        }
    }
    TextButton(onClick={custom=!custom}) { Text(if(custom) tr("avatar.style.custom_colors") + " ▴" else tr("avatar.style.custom_colors") + " ▾") }
    if(custom) {
        PaperColorField(tr("avatar.field.color"),avatar.color) { onPick(avatar.copy(color=it), setOf("color")) }
        PaperColorField(tr("avatar.field.secondary"),avatar.secondary ?: "#E6DDC8") { onPick(avatar.copy(secondary=it), setOf("secondary")) }
        PaperColorField(tr("avatar.field.ink"),avatar.ink ?: "#414A3C") { onPick(avatar.copy(ink=it), setOf("ink")) }
        PaperColorField(tr("avatar.field.paper"),avatar.paper ?: "#FFFBF0") { onPick(avatar.copy(paper=it), setOf("paper")) }
    }
}

@Composable
private fun PaperColorField(label:String,value:String,onChange:(String)->Unit) {
    var text by remember(value) { mutableStateOf(value) }
    val valid=Regex("#[0-9a-fA-F]{6}").matches(text)
    OutlinedTextField(text,{ text=it; if(Regex("#[0-9a-fA-F]{6}").matches(it)) onChange(it.uppercase()) },label={Text(label)},supportingText={Text(tr("mobile.bot.hex_hint"))},isError=!valid,singleLine=true,leadingIcon={Box(Modifier.size(22.dp).background(summonColor(value)))},modifier=Modifier.fillMaxWidth())
    val rgb=value.removePrefix("#").toLongOrNull(16) ?: 0L
    listOf("R","G","B").forEachIndexed { i,name ->
        val shift=(2-i)*8
        Row(verticalAlignment=Alignment.CenterVertically) {
            Text(name,modifier=Modifier.width(20.dp))
            androidx.compose.material3.Slider(value=((rgb shr shift) and 255).toFloat(),onValueChange={ component ->
                val next=(rgb and (255L shl shift).inv()) or (component.toLong() shl shift)
                onChange("#%06X".format(next))
            },valueRange=0f..255f,modifier=Modifier.weight(1f))
        }
    }
}

fun shareText(context: android.content.Context, text: String) {
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
    }
    context.startActivity(Intent.createChooser(intent, tr("mobile.chat.share")))
}

fun shareFile(context: android.content.Context, file: java.io.File, mime: String) {
    val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", file)
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = mime
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    context.startActivity(Intent.createChooser(intent, tr("mobile.chat.share_file")))
}

@Composable
fun rememberPhotoPicker(onPicked: (Uri) -> Unit) = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
    if (uri != null) onPicked(uri)
}

fun photoRequest() = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)

internal suspend fun encodeUserAvatarDataUrl(context: Context, uri: Uri): String = withContext(Dispatchers.IO) {
    val targetSide = 512
    val source: Bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val imageSource = ImageDecoder.createSource(context.contentResolver, uri)
        ImageDecoder.decodeBitmap(imageSource) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width.coerceAtLeast(1)
            val h = info.size.height.coerceAtLeast(1)
            val scale = maxOf(targetSide.toFloat() / w, targetSide.toFloat() / h).coerceAtMost(1f)
            decoder.setTargetSize(
                (w * scale).toInt().coerceAtLeast(1),
                (h * scale).toInt().coerceAtLeast(1),
            )
        }
    } else {
        decodeLegacyAvatar(context, uri, targetSide)
    }
    val outputBitmap = Bitmap.createBitmap(targetSide, targetSide, Bitmap.Config.ARGB_8888)
    try {
        val canvas = Canvas(outputBitmap)
        canvas.drawColor(android.graphics.Color.WHITE)
        val srcW = source.width.toFloat().coerceAtLeast(1f)
        val srcH = source.height.toFloat().coerceAtLeast(1f)
        val scale = maxOf(targetSide / srcW, targetSide / srcH)
        val dx = (targetSide - srcW * scale) / 2f
        val dy = (targetSide - srcH * scale) / 2f
        val matrix = Matrix().apply {
            postScale(scale, scale)
            postTranslate(dx, dy)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, matrix, paint)
        val jpegBytes = ByteArrayOutputStream().use { out ->
            if (!outputBitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)) {
                throw SummonApiException(tr("mobile.error.image_compress_failed"))
            }
            out.toByteArray()
        }
        val encoded = android.util.Base64.encodeToString(jpegBytes, android.util.Base64.NO_WRAP)
        val dataUrl = "data:image/jpeg;base64,$encoded"
        if (jpegBytes.size > 1024 * 1024 || dataUrl.length > 1_500_000) {
            throw SummonApiException(tr("android.home.avatar_large"), 413)
        }
        dataUrl
    } finally {
        if (source !== outputBitmap && !source.isRecycled) source.recycle()
        if (!outputBitmap.isRecycled) outputBitmap.recycle()
    }
}

private fun decodeLegacyAvatar(context: Context, uri: Uri, targetSide: Int): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw SummonApiException(tr("mobile.error.image_unreadable"))
    var sample = 1
    while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= targetSide) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    val decoded = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
        ?: throw SummonApiException(tr("mobile.error.image_unreadable"))
    val orientation = runCatching {
        context.contentResolver.openInputStream(uri)?.use {
            ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        }
    }.getOrNull() ?: ExifInterface.ORIENTATION_NORMAL
    val transform = Matrix().apply {
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                postRotate(90f)
                postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                postRotate(270f)
                postScale(-1f, 1f)
            }
        }
    }
    return if (!transform.isIdentity) {
        val oriented = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, transform, true)
        if (oriented !== decoded) decoded.recycle()
        oriented
    } else {
        decoded
    }
}
