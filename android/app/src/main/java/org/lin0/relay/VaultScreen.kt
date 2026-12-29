package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val VAULT_CATEGORIES get() = listOf(
    "account" to tr("mobile.vault.cat_account"),
    "ssh" to tr("mobile.vault.cat_server"),
    "api" to "API / Token",
    "url" to tr("mobile.vault.cat_url"),
    "env" to tr("mobile.vault.cat_env"),
    "custom" to tr("mobile.vault.cat_general"),
)

private data class VaultFieldDraft(
    val key: String = "",
    val originalKey: String = "",
    val label: String = "",
    val value: String = "",
    val hasExisting: Boolean = false,
    val secret: Boolean = true,
    val envName: String = "",
)

@Composable
fun VaultScreen(
    store: SummonStore,
    embedded: Boolean = false,
    onBack: () -> Unit,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current

    var items by remember { mutableStateOf<List<SummonVaultItem>>(emptyList()) }
    var protectionLabel by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var revealedKeys by remember { mutableStateOf<Set<String>>(emptySet()) }
    var revealedValues by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var notice by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var editingItem by remember { mutableStateOf<SummonVaultItem?>(null) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<SummonVaultItem?>(null) }

    DisposableEffect(Unit) {
        onDispose {
            revealedKeys = emptySet()
            revealedValues = emptyMap()
        }
    }

    suspend fun reload() {
        if (!store.protocolReady) return
        loading = true
        error = null
        try {
            val (label, loaded) = store.fetchVault()
            protectionLabel = label
            items = loaded
            revealedKeys = emptySet()
            revealedValues = emptyMap()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            error = e.localizedMessage?.takeIf { it.isNotBlank() } ?: tr("android.vault.load")
        } finally {
            loading = false
        }
    }

    LaunchedEffect(store.activeNodeID, store.protocolReady) {
        if (store.protocolReady) reload()
    }

    val filtered = remember(items, query) {
        val needle = query.trim().lowercase()
        if (needle.isEmpty()) items
        else items.filter { item ->
            item.name.lowercase().contains(needle)
                || item.id.lowercase().contains(needle)
                || item.displayCategory.lowercase().contains(needle)
                || item.note.orEmpty().lowercase().contains(needle)
                || item.allowedHosts.any { it.lowercase().contains(needle) }
                || item.fields.any { f ->
                    f.key.lowercase().contains(needle)
                        || f.displayLabel.lowercase().contains(needle)
                        || f.envName.orEmpty().lowercase().contains(needle)
                }
        }
    }

    val bodyContent: @Composable (Modifier) -> Unit = { contentModifier ->
        Column(
            contentModifier
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.surface,
                border = BorderStroke(0.6.dp, palette.hairline),
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    Icon(Icons.Filled.Lock, null, tint = palette.ok, modifier = Modifier.padding(top = 2.dp).size(18.dp))
                    Text(
                        tr("android.vault.explanation", "protection" to (protectionLabel ?: tr("mobile.vault.local_encrypted")), "placeholder" to "{{vault:id.key}}"),
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.textSecondary,
                    )
                }
            }

            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text(tr("android.vault.search")) },
                leadingIcon = { Icon(Icons.Filled.Search, null, modifier = Modifier.size(18.dp)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            notice?.let { Text(it, color = palette.ok, style = MaterialTheme.typography.bodySmall) }
            error?.let { Text(it, color = palette.warn, style = MaterialTheme.typography.bodySmall) }

            if (loading && items.isEmpty()) {
                Box(Modifier.fillMaxWidth().padding(vertical = 32.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                }
            } else if (filtered.isEmpty()) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = palette.surface,
                    border = BorderStroke(0.6.dp, palette.hairline),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        Modifier.fillMaxWidth().padding(20.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            if (items.isEmpty()) tr("mobile.vault.empty") else tr("mobile.vault.no_match"),
                            style = MaterialTheme.typography.titleSmall,
                        )
                        Text(
                            if (items.isEmpty()) tr("android.vault.empty") else tr("android.vault.try_search"),
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.textSecondary,
                        )
                    }
                }
            } else {
                filtered.forEach { item ->
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = palette.surface,
                        border = BorderStroke(0.6.dp, palette.hairline),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(item.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${item.displayCategory} · ${item.id}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = palette.textSecondary,
                                    )
                                }
                                IconButton(onClick = { editingItem = item }, modifier = Modifier.size(32.dp)) {
                                    Icon(Icons.Filled.Edit, tr("common.edit"), tint = palette.textSecondary, modifier = Modifier.size(17.dp))
                                }
                                IconButton(onClick = { pendingDelete = item }, modifier = Modifier.size(32.dp)) {
                                    Icon(Icons.Filled.Delete, tr("protect.vault.delete.trigger"), tint = palette.warn, modifier = Modifier.size(17.dp))
                                }
                            }
                            if (!item.note.isNullOrBlank()) {
                                Text(item.note, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                            }
                            if (item.allowedHosts.isNotEmpty()) {
                                Text(
                                    tr("mobile.vault.allowed_hosts", "hosts" to (item.allowedHosts.joinToString(", "))),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontFamily = FontFamily.Monospace,
                                    color = palette.textSecondary,
                                )
                            }
                            item.fields.forEach { field ->
                                HorizontalDivider(color = palette.hairline)
                                val revealKey = "${item.id}.${field.key}"
                                val isRevealed = !field.secret || (revealKey in revealedKeys && revealKey in revealedValues)
                                val isMasked = field.secret && !isRevealed
                                val displayValue = if (field.secret) revealedValues[revealKey].orEmpty() else field.value.orEmpty()
                                val placeholder = field.placeholder?.takeIf { it.isNotBlank() } ?: "{{vault:${item.id}.${field.key}}}"
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text(
                                            field.displayLabel,
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.Medium,
                                            modifier = Modifier.weight(1f),
                                        )
                                        if (!field.envName.isNullOrBlank()) {
                                            Text(
                                                "env: ${field.envName}",
                                                style = MaterialTheme.typography.labelSmall,
                                                fontFamily = FontFamily.Monospace,
                                                color = palette.textSecondary,
                                            )
                                        }
                                        if (field.secret) {
                                            IconButton(
                                                onClick = {
                                                    if (revealKey in revealedKeys) {
                                                        revealedKeys = revealedKeys - revealKey
                                                        revealedValues = revealedValues - revealKey
                                                    } else {
                                                        scope.launch {
                                                            error = null
                                                            try {
                                                                val value = store.revealVaultField(item.id, field.key)
                                                                revealedValues = revealedValues + (revealKey to value)
                                                                revealedKeys = revealedKeys + revealKey
                                                            } catch (e: Exception) {
                                                                if (e is CancellationException) throw e
                                                                error = e.localizedMessage?.takeIf { it.isNotBlank() } ?: tr("android.vault.read")
                                                            }
                                                        }
                                                    }
                                                },
                                                modifier = Modifier.size(28.dp),
                                            ) {
                                                Icon(
                                                    if (isMasked) Icons.Filled.Visibility else Icons.Filled.VisibilityOff,
                                                    if (isMasked) tr("mobile.vault.reveal_a11y") else tr("mobile.vault.hide_a11y"),
                                                    tint = palette.textSecondary,
                                                    modifier = Modifier.size(16.dp),
                                                )
                                            }
                                        }
                                        IconButton(
                                            onClick = {
                                                scope.launch {
                                                    error = null
                                                    try {
                                                        val value = when {
                                                            !field.secret -> field.value.orEmpty()
                                                            revealKey in revealedValues -> revealedValues[revealKey].orEmpty()
                                                            else -> store.revealVaultField(item.id, field.key)
                                                        }
                                                        clipboard.setText(AnnotatedString(value))
                                                        notice = tr("mobile.vault.copied_field", "name" to field.displayLabel)
                                                    } catch (e: Exception) {
                                                        if (e is CancellationException) throw e
                                                        error = e.localizedMessage?.takeIf { it.isNotBlank() } ?: tr("android.vault.read")
                                                    }
                                                }
                                            },
                                            modifier = Modifier.size(28.dp),
                                        ) {
                                            Icon(Icons.Filled.ContentCopy, tr("mobile.vault.copy_value_a11y"), tint = palette.textSecondary, modifier = Modifier.size(15.dp))
                                        }
                                    }
                                    Text(
                                        text = if (isMasked) "••••••••••••" else displayValue.ifEmpty { tr("mobile.vault.empty_value") },
                                        style = MaterialTheme.typography.bodySmall,
                                        fontFamily = FontFamily.Monospace,
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                    Text(
                                        text = tr("mobile.vault.placeholder_tap_copy", "placeholder" to placeholder),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontFamily = FontFamily.Monospace,
                                        color = palette.ok,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .clickable {
                                                clipboard.setText(AnnotatedString(placeholder))
                                                notice = tr("mobile.vault.copied_placeholder", "placeholder" to placeholder)
                                            }
                                            .padding(vertical = 2.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }

    if (embedded) {
        Column(Modifier.fillMaxWidth().imePadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack) { Text(tr("common.back")) }
                Text(tr("connection.vault"), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                TextButton(enabled = store.protocolReady, onClick = { showCreateDialog = true }) { Text(tr("android.vault.add")) }
            }
            bodyContent(Modifier.fillMaxWidth())
        }
    } else {
        Scaffold(
            containerColor = palette.background,
            topBar = {
                Row(
                    Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onBack) { Text(tr("common.back")) }
                    Text(tr("connection.vault"), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    TextButton(enabled = store.protocolReady, onClick = { showCreateDialog = true }) { Text(tr("android.vault.add")) }
                }
            },
        ) { padding ->
            bodyContent(Modifier.fillMaxSize().padding(padding))
        }
    }

    if (showCreateDialog || editingItem != null) {
        VaultEditorDialog(
            initial = editingItem,
            onDismiss = {
                showCreateDialog = false
                editingItem = null
            },
            onSave = { id, name, category, note, allowedHosts, fields ->
                val prevBaseUrl = editingItem?.baseUrl
                scope.launch {
                    try {
                        store.saveVaultItem(id, name, category, note, fields, allowedHosts, prevBaseUrl)
                        showCreateDialog = false
                        editingItem = null
                        notice = tr("mobile.vault.saved_entry", "name" to name)
                        reload()
                    } catch (e: Exception) {
                        error = e.localizedMessage?.takeIf { it.isNotBlank() } ?: tr("android.vault.save")
                    }
                }
            },
        )
    }

    pendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            title = { Text(tr("protect.vault.delete.title")) },
            text = { Text(tr("mobile.protect.vault.placeholder", "name" to target.name)) },
            confirmButton = {
                TextButton(onClick = {
                    val item = target
                    pendingDelete = null
                    scope.launch {
                        try {
                            store.deleteVaultItem(item.id)
                            notice = tr("mobile.vault.deleted_entry", "name" to item.name)
                            reload()
                        } catch (e: Exception) {
                            error = e.localizedMessage?.takeIf { it.isNotBlank() } ?: tr("android.vault.delete")
                        }
                    }
                }) { Text(tr("protect.vault.delete.confirm"), color = palette.warn) }
            },
            dismissButton = { TextButton(onClick = { pendingDelete = null }) { Text(tr("protect.vault.delete.cancel")) } },
        )
    }
}

@Composable
private fun VaultEditorDialog(
    initial: SummonVaultItem?,
    onDismiss: () -> Unit,
    onSave: (id: String?, name: String, category: String, note: String, allowedHosts: List<String>, fields: List<SummonVaultField>) -> Unit,
) {
    val palette = LocalSummonPalette.current
    var name by remember(initial) { mutableStateOf(initial?.name.orEmpty()) }
    var category by remember(initial) { mutableStateOf(initial?.category ?: "account") }
    var note by remember(initial) { mutableStateOf(initial?.note.orEmpty()) }
    var allowedHostsText by remember(initial) { mutableStateOf(initial?.allowedHosts.orEmpty().joinToString(", ")) }
    var fields by remember(initial) {
        mutableStateOf(
            if (initial != null && initial.fields.isNotEmpty()) {
                initial.fields.map {
                    VaultFieldDraft(
                        key = it.key,
                        originalKey = it.key,
                        label = it.displayLabel,
                        value = if (it.secret) "" else it.value.orEmpty(),
                        hasExisting = it.hasValue,
                        secret = it.secret,
                        envName = it.envName.orEmpty(),
                    )
                }
            } else {
                listOf(
                    VaultFieldDraft(key = "host", label = tr("mobile.vault.field_host_default"), value = "", secret = false),
                    VaultFieldDraft(key = "secret", label = tr("mobile.vault.field_secret_default"), value = "", secret = true),
                )
            }
        )
    }
    var validationError by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial == null) tr("mobile.vault.new_entry") else tr("mobile.vault.edit_entry")) },
        text = {
            Column(
                Modifier.fillMaxWidth().heightIn(max = 440.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text(tr("common.name")) },
                    placeholder = { Text(tr("android.vault.name")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    VAULT_CATEGORIES.forEach { (key, label) ->
                        FilterChip(
                            selected = category == key,
                            onClick = { category = key },
                            label = { Text(label, fontSize = 12.sp) },
                        )
                    }
                }
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text(tr("mobile.vault.note_placeholder")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = allowedHostsText,
                    onValueChange = { allowedHostsText = it },
                    label = { Text(tr("mobile.vault.allowed_hosts_placeholder")) },
                    placeholder = { Text(tr("android.vault.hosts")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                HorizontalDivider(color = palette.hairline)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("android.vault.fields"), style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        fields = fields + VaultFieldDraft(key = "field_${fields.size + 1}", label = "", value = "", secret = true)
                    }) {
                        Icon(Icons.Filled.Add, null, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(tr("mobile.vault.add_field"))
                    }
                }
                fields.forEachIndexed { idx, draft ->
                    val keepBlank = draft.hasExisting && draft.secret
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = palette.surfaceElevated,
                        border = BorderStroke(0.6.dp, palette.hairline),
                    ) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = draft.key,
                                    onValueChange = { next -> fields = fields.toMutableList().also { it[idx] = draft.copy(key = next) } },
                                    label = { Text(tr("android.vault.key")) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                OutlinedTextField(
                                    value = draft.label,
                                    onValueChange = { next -> fields = fields.toMutableList().also { it[idx] = draft.copy(label = next) } },
                                    label = { Text(tr("android.vault.display")) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            OutlinedTextField(
                                value = draft.value,
                                onValueChange = { next -> fields = fields.toMutableList().also { it[idx] = draft.copy(value = next) } },
                                label = { Text(if (keepBlank) tr("mobile.vault.field_value_keep") else tr("android.vault.field")) },
                                singleLine = true,
                                visualTransformation = if (draft.secret) PasswordVisualTransformation() else VisualTransformation.None,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = draft.envName,
                                onValueChange = { next -> fields = fields.toMutableList().also { it[idx] = draft.copy(envName = next) } },
                                label = { Text(tr("mobile.vault.field_env_placeholder")) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(
                                    checked = draft.secret,
                                    onCheckedChange = { checked -> fields = fields.toMutableList().also { it[idx] = draft.copy(secret = checked) } },
                                )
                                Text(tr("mobile.vault.field_secret_mask"), style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                                if (fields.size > 1) {
                                    TextButton(onClick = { fields = fields.filterIndexed { i, _ -> i != idx } }) {
                                        Text(tr("mobile.vault.remove_field"), color = palette.warn, fontSize = 12.sp)
                                    }
                                }
                            }
                        }
                    }
                }
                validationError?.let { Text(it, color = palette.warn, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            Button(onClick = {
                val trimmedName = name.trim()
                if (trimmedName.isEmpty()) {
                    validationError = tr("mobile.vault.err_name_required")
                    return@Button
                }
                val parsed = fields.mapNotNull { f ->
                    val k = f.key.trim()
                    val keepExisting = f.hasExisting && f.value.isEmpty()
                    if (k.isEmpty() && f.value.isEmpty() && !keepExisting) null
                    else if (f.value.isEmpty() && !keepExisting) null
                    else SummonVaultField(
                        key = k.ifEmpty { "value" },
                        label = f.label.trim().ifEmpty { k.ifEmpty { "value" } },
                        value = if (keepExisting) null else f.value,
                        secret = f.secret,
                        envName = f.envName.trim().ifEmpty { null },
                        keepExisting = keepExisting,
                        originalKey = f.originalKey.ifBlank { null },
                    )
                }
                if (parsed.isEmpty()) {
                    validationError = tr("mobile.vault.err_field_required")
                    return@Button
                }
                val allowedHosts = allowedHostsText
                    .split(Regex("""[,，;\s]+"""))
                    .map { it.trim() }
                    .filter { it.isNotEmpty() }
                onSave(initial?.id, trimmedName, category, note, allowedHosts, parsed)
            }) { Text(tr("mobile.protect.secret.save")) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(tr("mobile.protect.secret.cancel")) } },
    )
}
