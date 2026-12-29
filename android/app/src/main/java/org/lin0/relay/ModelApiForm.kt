package org.lin0.relay

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

@Composable
internal fun ModelThinkingField(
    label: String,
    defaultLabel: String,
    value: String,
    suggestions: List<SummonJson>?,
    enabled: Boolean = true,
    onChange: (String) -> Unit,
) {
    val levels = suggestions?.mapNotNull { it.string } ?: listOf("minimal", "low", "medium", "high", "xhigh", "max")
    val choices = listOf("" to defaultLabel) + (listOf("off") + levels).filter { it.isNotEmpty() }.distinct()
        .map { it to if (it == "off") tr("mobile.models.thinking_off") else it }
    OutlinedTextField(value = value, onValueChange = onChange, label = { Text(label) }, placeholder = { Text(defaultLabel) },
        singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
    ModelChoice(tr("android.models.tier"), value, choices, enabled = enabled, onSelect = onChange)
}

private class ApiFields(entry: SummonJson) {
    var fields by mutableStateOf(entry.obj.orEmpty().toMutableMap().apply {
        if (!containsKey("provider")) put("provider", SummonJson.Str("openai-compatible"))
        if (!containsKey("api")) put("api", SummonJson.Str("openai-completions"))
        put("apiKey", SummonJson.Str(""))
    }.toMap())
    var advancedOpen by mutableStateOf(false)
    var choices by mutableStateOf<List<SummonJson>>(emptyList())
    var localError by mutableStateOf<String?>(null)

    fun set(key: String, value: SummonJson) { fields = fields + (key to value) }
}

@Composable internal fun ModelApiCompactForm(
    entry: SummonJson,
    selected: SummonJson,
    presets: List<SummonJson>,
    busy: Boolean,
    onSave: (SummonJson) -> Unit,
    onTest: () -> Unit,
    onSetDefault: (SummonJson) -> Unit,
    onRemove: () -> Unit,
    onDiscover: suspend () -> List<SummonJson>,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val form = remember { ApiFields(entry) }
    with(form) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Basics(presets, selected, busy)
            Advanced(presets, selected, busy, scope, onDiscover)
            localError?.let { Text(it, color = palette.warn) }
            Button(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                val payload = (fields - listOf("usage", "identity", "configured", "active", "effectiveBudget", "thinkingLevels", "effectivePurposes", "availableModels", "vision")).toMutableMap()
                payload["kind"] = SummonJson.Str("api")
                for (key in listOf("contextWindow", "maxTokens")) payload[key] = fields[key] ?: SummonJson.Null
                payload["thinkingLevel"] = fields["thinkingLevel"]?.stringValue?.trim()?.takeIf { it.isNotEmpty() }
                    ?.let { SummonJson.Str(it) } ?: SummonJson.Null
                onSave(SummonJson.Obj(payload))
            }) { Text(if (busy) tr("common.saving") else if (selected is SummonJson.Obj) tr("common.save") else tr("mobile.models.save_api")) }

            val id = selected["id"].string
            if (id != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (selected["configured"].bool == true) {
                        OutlinedButton(enabled = !busy, onClick = onTest) { Text(tr("models.test_connection")) }
                    }
                    val isDefault = selected["active"].bool == true
                    OutlinedButton(enabled = !busy, onClick = { onSetDefault(if (isDefault) SummonJson.Null else SummonJson.Str(id)) }) {
                        Text(if (isDefault) tr("mobile.models.unset_default") else tr("mobile.models.set_default"))
                    }
                    if (!isDefault) {
                        TextButton(enabled = !busy, onClick = onRemove) { Text(tr("protect.models.remove.trigger"), color = palette.warn) }
                    }
                }
            }
        }
    }
}

@Composable
private fun ApiFields.Field(title: String, key: String, busy: Boolean, secret: Boolean = false) {
    OutlinedTextField(
        value = fields[key]?.stringValue.orEmpty(),
        onValueChange = { set(key, SummonJson.Str(it)) },
        label = { Text(title) },
        singleLine = true,
        enabled = !busy,
        modifier = Modifier.fillMaxWidth(),
        visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
    )
}

@Composable
private fun ApiFields.Basics(presets: List<SummonJson>, selected: SummonJson, busy: Boolean) {
    if (presets.isNotEmpty()) {
        ModelChoice(tr("mobile.models.provider_preset"), fields["provider"]?.stringValue.orEmpty(), presets.map { it["id"].stringValue to if (it["id"].stringValue == "openai-compatible") tr("common.custom") else it["name"].stringValue }, enabled = !busy) { id ->
            val preset = presets.first { it["id"].stringValue == id }
            val next = fields.toMutableMap()
            next["provider"] = preset["id"]
            next["api"] = preset["api"]
            next["baseUrl"] = preset["baseUrl"]
            if (id != "openai-compatible") next["name"] = preset["name"]
            preset["models"].array.orEmpty().firstOrNull()?.get("id")?.let { next["model"] = it }
            fields = next
            choices = emptyList()
        }
    }
    Field(tr("common.name"), "name", busy)
    ModelChoice(tr("mobile.models.api_format"), fields["api"]?.stringValue.orEmpty(), listOf(
        "openai-completions" to "OpenAI Chat Completions",
        "openai-responses" to "OpenAI Responses",
        "anthropic-messages" to "Anthropic Messages",
    ), enabled = !busy) { set("api", SummonJson.Str(it)) }
    Field(tr("mobile.models.api_base_url"), "baseUrl", busy)
    Field(if (selected["configured"].bool == true) tr("mobile.models.api_key_keep") else "API Key", "apiKey", busy, true)
}

@Composable
private fun ApiFields.Advanced(
    presets: List<SummonJson>, selected: SummonJson, busy: Boolean, scope: CoroutineScope,
    onDiscover: suspend () -> List<SummonJson>,
) {
    TextButton(onClick = { advancedOpen = !advancedOpen }) {
        Text(if (advancedOpen) tr("mobile.models.hide_more_settings") else tr("android.models.more"))
    }
    if (advancedOpen) {
        Field(tr("mobile.models.default_model_auto"), "model", busy)
        if (selected is SummonJson.Obj) {
            TextButton(enabled = !busy, onClick = { scope.launch { try { choices = onDiscover() } catch (e: Exception) { localError = e.localizedMessage } } }) {
                Text(tr("mobile.models.fetch_catalog"))
            }
        }
        val preset = presets.firstOrNull { it["id"].string == fields["provider"]?.string }
        val modelChoices = (choices + preset?.get("models")?.array.orEmpty()).distinctBy { it["id"].stringValue }
        val model = fields["model"]?.stringValue.orEmpty()
        if (modelChoices.isNotEmpty()) {
            ModelChoice(tr("mobile.models.choose_model"), model, modelChoices.map { it["id"].stringValue to it["name"].stringValue.ifBlank { it["id"].stringValue } }, enabled = !busy) { set("model", SummonJson.Str(it)) }
        }
        val levels = modelChoices.firstOrNull { it["id"].stringValue == model }?.get("thinkingLevels")?.array
            ?: selected["thinkingLevels"].array.takeIf { selected["model"].stringValue == model }
        ModelThinkingField(tr("android.models.default_thinking"), tr("common.default"), fields["thinkingLevel"]?.stringValue.orEmpty(), levels, !busy) {
            set("thinkingLevel", SummonJson.Str(it))
        }
        Field(tr("mobile.models.provider_id"), "provider", busy)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = fields["allowNoKey"]?.bool == true, onCheckedChange = { set("allowNoKey", SummonJson.Bool(it)) })
            Text(tr("mobile.models.allow_no_key"))
        }
        Field(tr("android.models.context_limit"), "contextWindow", busy)
        Field(tr("android.models.output_limit"), "maxTokens", busy)
        Field(tr("mobile.models.balance_path"), "balancePath", busy)
        Field(tr("mobile.models.balance_field"), "balanceField", busy)
        Field(tr("mobile.models.balance_currency"), "balanceCurrency", busy)
    }
}

@Composable
private fun ModelChoice(
    title: String,
    current: String,
    choices: List<Pair<String, String>>,
    enabled: Boolean = true,
    onSelect: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
            Text("$title：${choices.firstOrNull { it.first == current }?.second ?: current}")
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.heightIn(max = 300.dp)) {
            choices.forEach { (id, name) ->
                DropdownMenuItem(text = { Text(name) }, onClick = { open = false; onSelect(id) })
            }
        }
    }
}
