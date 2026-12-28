package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ChatRoomContext.RoomSpeedSheet(onDismiss: () -> Unit) {
    LaunchedEffect(roomID) {
        store.loadRoomSpeed(roomID, silent = true)
    }

    val speed = store.effectiveRoomSpeed(roomID, includeOptimistic = true)
    val ready = speed?.hasTargets == true
    val loading = roomID in store.speedLoadingRooms
    val errorText = store.speedErrors[roomID]
    val chat = speed?.chat
    val engines = speed?.engines.orEmpty()

    val chatSupported = ready && chat?.supported == true
    val chatOn = chatSupported && chat?.enabled == true
    val chatSubtitle = when {
        !ready && loading -> "正在读取…"
        !chatSupported -> chat?.reason?.takeIf { it.isNotBlank() } ?: "当前模型不支持加速"
        !chatOn && chat?.paused == true && !chat.reason.isNullOrBlank() -> chat.reason
        else -> chat?.modelId?.takeIf { it.isNotBlank() }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = palette.surfaceElevated,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    "加速设置",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                )
                IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Filled.Close,
                        contentDescription = "关闭",
                        tint = palette.textSecondary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = palette.surface,
                border = BorderStroke(0.7.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    SpeedSwitchRow(
                        title = "聊天",
                        subtitle = chatSubtitle,
                        paidBadge = chatSupported && chat?.requiresExplicitCostAuth == true,
                        checked = chatOn,
                        enabled = chatSupported,
                        onToggle = { store.toggleRoomSpeedTarget(roomID, targetKind = "chat") },
                    )

                    HorizontalDivider(
                        color = palette.hairline,
                        thickness = 0.7.dp,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 2.dp),
                    )

                    when {
                        !ready && loading -> {
                            SpeedSwitchRow(
                                title = "工作引擎",
                                subtitle = "正在读取…",
                                paidBadge = false,
                                checked = false,
                                enabled = false,
                                onToggle = {},
                            )
                        }
                        engines.isNotEmpty() -> {
                            Text(
                                "工作引擎",
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                                color = palette.textSecondary,
                                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 2.dp),
                            )
                            engines.forEachIndexed { index, eng ->
                                val engSupported = eng.supported
                                val engOn = engSupported && eng.enabled
                                val engSub = when {
                                    !engSupported -> eng.reason?.takeIf { it.isNotBlank() } ?: "当前不支持加速"
                                    !engOn && eng.paused && !eng.reason.isNullOrBlank() -> eng.reason
                                    else -> eng.modelId?.takeIf { it.isNotBlank() }
                                }
                                SpeedSwitchRow(
                                    title = eng.name?.takeIf { it.isNotBlank() } ?: eng.engineId.orEmpty(),
                                    subtitle = engSub,
                                    paidBadge = engSupported && eng.requiresExplicitCostAuth,
                                    checked = engOn,
                                    enabled = engSupported,
                                    onToggle = {
                                        store.toggleRoomSpeedTarget(
                                            roomID,
                                            targetKind = "engine",
                                            engineId = eng.engineId,
                                        )
                                    },
                                )
                                if (index < engines.lastIndex) {
                                    HorizontalDivider(
                                        color = palette.hairline,
                                        thickness = 0.5.dp,
                                        modifier = Modifier.padding(horizontal = 16.dp),
                                    )
                                }
                            }
                        }
                        else -> {
                            SpeedSwitchRow(
                                title = "工作引擎",
                                subtitle = "暂无可设置加速的工作引擎",
                                paidBadge = false,
                                checked = false,
                                enabled = false,
                                onToggle = {},
                            )
                        }
                    }
                }
            }

            if (!errorText.isNullOrBlank()) {
                Text(
                    errorText,
                    color = palette.warn,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
            }

            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
private fun ChatRoomContext.SpeedSwitchRow(
    title: String,
    subtitle: String?,
    paidBadge: Boolean,
    checked: Boolean,
    enabled: Boolean,
    onToggle: () -> Unit,
) {
    val switchColors = SwitchDefaults.colors(
        checkedThumbColor = if (palette.isDark) Color(0xFF191B22) else Color.White,
        checkedTrackColor = palette.warn,
        checkedBorderColor = palette.warn,
        uncheckedThumbColor = Color.White,
        uncheckedTrackColor = palette.quotaTrack,
        uncheckedBorderColor = palette.bubbleStroke,
    )
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .then(
                if (enabled) {
                    Modifier.clickable(role = Role.Switch, onClick = onToggle)
                } else {
                    Modifier
                }
            )
            .alpha(if (enabled) 1f else 0.48f)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    title,
                    style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (paidBadge) {
                    Surface(
                        shape = CircleShape,
                        color = palette.warn.copy(alpha = 0.16f),
                    ) {
                        Text(
                            "另行计费",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                            color = palette.warn,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }
            }
            if (!subtitle.isNullOrBlank()) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = null,
            enabled = enabled,
            colors = switchColors,
        )
    }
}
