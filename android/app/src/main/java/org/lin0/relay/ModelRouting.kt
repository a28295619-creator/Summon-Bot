package org.lin0.relay

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

@Composable
internal fun ModelEditor.Routing() {
    with(form) {
        val configuredConnections = data["connections"].array.orEmpty().filter { it["configured"].bool == true }
        val enabledEngines = data["enabledEngines"].array.orEmpty()
        if (configuredConnections.isNotEmpty() || enabledEngines.isNotEmpty()) {
            val routing = data["roleRouting"]
            Surface(shape = RoundedCornerShape(18.dp), color = palette.surface) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(tr("mobile.models.routing_section"), style = MaterialTheme.typography.titleMedium)
                        TextButton(enabled = !busy, onClick = {
                            perform {
                                val res = store.request("/api/model-settings/auto-recommend", "POST", SummonJson.obj("apply" to SummonJson.Bool(true)))
                                data = res
                                notice = res["autoRecommendation"]["rationale"].string ?: tr("mobile.models.ai_autofilled")
                                store.refreshModelUsage(false)
                            }
                        }) { Text(tr("mobile.models.ai_autofill")) }
                    }
                    if (configuredConnections.isNotEmpty()) {
                        WorkStyle()
                        DeepDiscuss(configuredConnections, enabledEngines)
                        Roles(routing, configuredConnections)
                    }
                    if (enabledEngines.isNotEmpty()) EngineTiers(enabledEngines)
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.WorkStyle() {
    with(form) {
        val workStyles = listOf(
            Triple("balanced", tr("mobile.models.style_balanced"), tr("mobile.models.style_balanced_desc")),
            Triple("economy", tr("mobile.models.style_economy"), tr("mobile.models.style_economy_desc")),
            Triple("deep", tr("mobile.models.style_deep"), tr("mobile.models.style_deep_desc")),
        )
        val currentWorkStyle = data["workStyle"].string.orEmpty().ifBlank { "balanced" }
        val currentStyleTitle = workStyles.firstOrNull { it.first == currentWorkStyle }?.second ?: tr("mobile.models.style_balanced")
        var workStyleMenuOpen by remember { mutableStateOf(false) }
        Text(tr("android.models.work_style"), color = palette.textSecondary, style = MaterialTheme.typography.labelMedium)
        Box {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.surfaceElevated)
                    .clickable(enabled = !busy) { workStyleMenuOpen = true }.padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(tr("mobile.models.work_style"), style = MaterialTheme.typography.bodyMedium)
                Text(currentStyleTitle, color = palette.textSecondary, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            DropdownMenu(expanded = workStyleMenuOpen, onDismissRequest = { workStyleMenuOpen = false }, modifier = Modifier.heightIn(max = 300.dp)) {
                workStyles.forEach { (styleKey, styleTitle, styleDesc) ->
                    DropdownMenuItem(text = { Text("$styleTitle · $styleDesc") }, onClick = {
                        workStyleMenuOpen = false
                        perform {
                            data = store.request(
                                "/api/model-settings/routing",
                                "POST",
                                SummonJson.obj("workStyle" to SummonJson.Str(styleKey), "merge" to SummonJson.Bool(true)),
                            )
                        }
                    })
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.DeepDiscuss(configuredConnections: List<SummonJson>, enabledEngines: List<SummonJson>) {
    with(form) {
        val deepLabel = data["effectiveDeepTrack"]["label"].string.orEmpty().ifBlank { tr("mobile.models.deep_auto_short") }
        var menuOpen by remember { mutableStateOf(false) }
        Box {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.surfaceElevated)
                    .clickable(enabled = !busy) { menuOpen = true }.padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(tr("mobile.models.deep_track"), style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.width(12.dp))
                Text(deepLabel, color = palette.textSecondary, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }, modifier = Modifier.heightIn(max = 320.dp)) {
                DropdownMenuItem(text = { Text(tr("mobile.models.deep_auto_full")) }, onClick = {
                    menuOpen = false
                    perform {
                        data = store.request(
                            "/api/model-settings/routing",
                            "POST",
                            SummonJson.obj("deepDiscuss" to SummonJson.obj("mode" to SummonJson.Str("auto")), "merge" to SummonJson.Bool(true)),
                        )
                    }
                })
                DropdownMenuItem(text = { Text(tr("mobile.models.deep_off_full")) }, onClick = {
                    menuOpen = false
                    perform {
                        data = store.request(
                            "/api/model-settings/routing",
                            "POST",
                            SummonJson.obj("deepDiscuss" to SummonJson.obj("mode" to SummonJson.Str("off")), "merge" to SummonJson.Bool(true)),
                        )
                    }
                })
                configuredConnections.filter { !isVisionUnsupported(it) }.forEach { conn ->
                    val cid = conn["id"].stringValue
                    val cname = conn["name"].stringValue
                    val cmodel = conn["model"].stringValue
                    DropdownMenuItem(text = { Text(tr("mobile.models.deep_chat_option", "conn" to cname, "model" to cmodel)) }, onClick = {
                        menuOpen = false
                        perform {
                            data = store.request(
                                "/api/model-settings/routing",
                                "POST",
                                SummonJson.obj(
                                    "deepDiscuss" to SummonJson.obj(
                                        "mode" to SummonJson.Str("chat"),
                                        "connection_id" to SummonJson.Str(cid),
                                        "model" to SummonJson.Str(cmodel),
                                        "thinking_level" to SummonJson.Null,
                                    ),
                                    "merge" to SummonJson.Bool(true),
                                ),
                            )
                        }
                    })
                }
                enabledEngines.forEach { eng ->
                    val eid = eng["id"].stringValue
                    val ename = eng["name"].stringValue
                    DropdownMenuItem(text = { Text(tr("mobile.models.deep_engine_option", "engine" to ename)) }, onClick = {
                        menuOpen = false
                        perform {
                            data = store.request(
                                "/api/model-settings/routing",
                                "POST",
                                SummonJson.obj(
                                    "deepDiscuss" to SummonJson.obj(
                                        "mode" to SummonJson.Str("engine"),
                                        "engine_id" to SummonJson.Str(eid),
                                    ),
                                    "merge" to SummonJson.Bool(true),
                                ),
                            )
                        }
                    })
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.Roles(routing: SummonJson, configuredConnections: List<SummonJson>) {
    with(form) {
        Text(tr("android.models.chat_roles"), color = palette.textSecondary, style = MaterialTheme.typography.labelMedium)
        val resolvedThinkingMap = data["resolvedRoleThinking"]
        listOf(
            Triple("fast_read", tr("mobile.models.role_fast_read"), false),
            Triple("task_observer", tr("mobile.models.role_task_observer"), true),
            Triple("room_dream", tr("mobile.models.role_room_dream"), true),
            Triple("conversation", tr("mobile.models.role_conversation"), false),
            Triple("pi_session", tr("mobile.models.role_pi_session"), false),
        ).forEach { (roleKey, roleTitle, optionalFollowFast) ->
            val slot = routing[roleKey]
            val currentConnId = slot["connection_id"].string.orEmpty()
            val currentModel = slot["model"].string.orEmpty()
            val resolvedThinking = resolvedThinkingMap[roleKey].string.orEmpty()
            val isManagedRole = roleKey == "task_observer"
            val thinkingSuffix = if (resolvedThinking.isBlank()) "" else if (isManagedRole) tr("android.models.managed", "level" to resolvedThinking) else " · $resolvedThinking"
            val choices = buildList {
                if (optionalFollowFast) add("__follow_fast__" to tr("mobile.models.follow_fast_default"))
                configuredConnections.forEach { conn ->
                    val cid = conn["id"].stringValue
                    val cname = conn["name"].stringValue
                    val cmodel = conn["model"].stringValue
                    val visionTag = if ((roleKey == "conversation" || roleKey == "pi_session") && isVisionUnsupported(conn)) tr("mobile.models.no_vision_tag") else ""
                    add("$cid||$cmodel" to (if (cmodel.isNotBlank()) "$cname · $cmodel" else cname) + visionTag)
                }
            }
            val currentKey = if (currentConnId.isEmpty() && optionalFollowFast) "__follow_fast__" else "$currentConnId||$currentModel"
            val baseLabel = choices.firstOrNull { it.first == currentKey }?.second
                ?: if (currentConnId.isEmpty() && optionalFollowFast) tr("mobile.models.follow_fast_default")
                else {
                    val cname = configuredConnections.firstOrNull { it["id"].string == currentConnId }?.get("name")?.string ?: currentConnId
                    if (currentModel.isNotBlank()) "$cname · $currentModel" else cname.ifBlank { tr("common.default") }
                }
            val currentLabel = baseLabel + thinkingSuffix
            var menuOpen by remember(roleKey) { mutableStateOf(false) }
            Box {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.surfaceElevated)
                        .clickable(enabled = !busy) { menuOpen = true }.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(roleTitle, style = MaterialTheme.typography.bodyMedium)
                    Text(currentLabel, color = palette.textSecondary, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }, modifier = Modifier.heightIn(max = 300.dp)) {
                    choices.forEach { (choiceKey, label) ->
                        DropdownMenuItem(text = { Text(label) }, onClick = {
                            menuOpen = false
                            perform {
                                val next = routing.obj.orEmpty().toMutableMap()
                                if (choiceKey == "__follow_fast__") {
                                    next[roleKey] = SummonJson.Null
                                } else {
                                    val parts = choiceKey.split("||", limit = 2)
                                    next[roleKey] = SummonJson.obj(
                                        "connection_id" to SummonJson.Str(parts.getOrElse(0) { "" }),
                                        "model" to SummonJson.Str(parts.getOrElse(1) { "" }),
                                        "thinking_level" to SummonJson.Null,
                                    )
                                }
                                data = store.request("/api/model-settings/routing", "POST", SummonJson.obj("roleRouting" to SummonJson.Obj(next), "merge" to SummonJson.Bool(true)))
                            }
                        })
                    }
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.EngineTiers(enabledEngines: List<SummonJson>) {
    with(form) {
        Text(tr("android.models.engine_tiers"), color = palette.textSecondary, style = MaterialTheme.typography.labelMedium)
        enabledEngines.forEach { eng ->
            val engId = eng["id"].stringValue
            val engName = eng["name"].stringValue
            val engModels = eng["models"].array.orEmpty()
            val tiers = eng["tiers"]
            listOf(Triple("standard", tr("mobile.models.tier_standard"), true), Triple("deep", tr("mobile.models.tier_deep"), false), Triple("fast", tr("mobile.models.tier_fast"), false)).forEach { (tierKey, tierTitle, required) ->
                val curModel = tiers[tierKey]["model"].stringValue
                val curEffort = tiers[tierKey]["effort"].stringValue
                val label = if (curModel.isBlank()) tr("mobile.models.not_enabled_tier") else if (curEffort.isBlank()) curModel else "$curModel ($curEffort)"
                var open by remember(engId, tierKey) { mutableStateOf(false) }
                Box {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.surfaceElevated)
                            .clickable(enabled = !busy && engModels.isNotEmpty()) { open = true }.padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("$engName · $tierTitle", style = MaterialTheme.typography.bodyMedium)
                        Text(label, color = palette.textSecondary, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.heightIn(max = 300.dp)) {
                        if (!required) {
                            DropdownMenuItem(text = { Text(tr("mobile.models.not_enabled_tier")) }, onClick = {
                                open = false
                                perform {
                                    data = store.request("/api/model-settings/routing", "POST", SummonJson.obj(
                                        "engineRouting" to SummonJson.obj(engId to SummonJson.obj(tierKey to SummonJson.Null)),
                                        "merge" to SummonJson.Bool(true),
                                    ))
                                }
                            })
                        }
                        engModels.forEach { m ->
                            val mid = m["id"].stringValue
                            val mname = m["name"].stringValue.ifBlank { mid }
                            DropdownMenuItem(text = { Text(mname) }, onClick = {
                                open = false
                                perform {
                                    val effort = curEffort.ifBlank { when (tierKey) { "deep" -> "xhigh"; "fast" -> "low"; else -> "high" } }
                                    data = store.request("/api/model-settings/routing", "POST", SummonJson.obj(
                                        "engineRouting" to SummonJson.obj(
                                            engId to SummonJson.obj(
                                                tierKey to SummonJson.obj("model" to SummonJson.Str(mid), "effort" to SummonJson.Str(effort))
                                            )
                                        ),
                                        "merge" to SummonJson.Bool(true),
                                    ))
                                }
                            })
                        }
                    }
                }
            }
        }
    }
}
