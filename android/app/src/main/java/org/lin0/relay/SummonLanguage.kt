package org.lin0.relay

import android.content.Context
import android.os.LocaleList
import android.util.AtomicFile
import android.util.JsonReader
import android.util.JsonToken
import androidx.compose.runtime.*
import java.io.File
import java.text.NumberFormat
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.*

internal val LocalSummonLanguage = staticCompositionLocalOf<LanguageController> { error("Language controller missing") }
internal val LocalSummonStrings = compositionLocalOf { activeStrings }
internal var activeStrings by mutableStateOf(SummonStrings("en", emptyMap()))
    private set
internal fun tr(key: String, vararg args: Pair<String, Any?>) = activeStrings.t(key, *args)
internal fun uiNumber(value: Number): String = NumberFormat.getNumberInstance(activeStrings.locale).format(value)

private val argument = Regex("""\{([a-zA-Z0-9_]+)}""")

private fun placeholderCounts(template: String): Map<String, Int> {
    require(argument.replace(template, "").none { it == '{' || it == '}' })
    return argument.findAll(template).groupingBy { it.groupValues[1] }.eachCount()
}

internal class SummonStrings(val tag: String, private val templates: Map<String, String>, protectedKeys: Set<String> = emptySet()) {
    val workbenchStrings = templates.filterKeys { it.startsWith("web.workbench.") && it !in protectedKeys }
        .mapKeys { it.key.removePrefix("web.workbench.") }
    val locale: Locale = Locale.forLanguageTag(tag)
    fun t(key: String, vararg args: Pair<String, Any?>): String {
        val template = templates[key] ?: return key
        if (args.isEmpty()) return template
        val values = args.toMap()
        return argument.replace(template) { match ->
            when (val v = values[match.groupValues[1]]) {
                is Number -> NumberFormat.getNumberInstance(locale).format(v)
                null -> match.value
                else -> v.toString()
            }
        }
    }
}

private fun SummonJson.positive() = int?.takeIf { it > 0 && it.toDouble() == double }
internal data class PackHeader(val version: String, val locale: String, val catalog: Int) {
    companion object {
        fun parse(json: SummonJson): PackHeader? {
            if (json["format"].positive() != 1) return null
            val version = json["version"].string ?: return null
            val tag = json["locale"].string ?: return null
            if (!runCatching { UUID.fromString(version).toString().equals(version, true) }.getOrDefault(false)) return null
            if ('_' in tag || runCatching { Locale.Builder().setLanguageTag(tag).build() }.getOrNull()?.language.isNullOrEmpty()) return null
            return PackHeader(version, tag, json["catalog"].positive() ?: return null)
        }
    }
}

internal data class LanguageOrigin(val accountId: String, val nodeId: String, val roomId: String,
    val messageId: String, val fileId: String, val revision: Int) {
    fun json() = SummonJson.obj(
        "accountId" to SummonJson.Str(accountId), "nodeId" to SummonJson.Str(nodeId),
        "roomId" to SummonJson.Str(roomId), "messageId" to SummonJson.Str(messageId),
        "fileId" to SummonJson.Str(fileId), "revision" to revision.numOrNull(),
    )

    companion object {
        fun parse(record: SummonJson): LanguageOrigin {
            fun id(k: String) = requireNotNull(record[k].string?.takeIf { v -> v.isNotBlank() && v.none { it.isISOControl() } })
            return LanguageOrigin(id("accountId"), record["nodeId"].string.orEmpty(), id("roomId"),
                id("messageId"), id("fileId"), requireNotNull(record["revision"].positive()))
        }
    }
}

// Read object members before converting to maps. JSONObject alone loses duplicate (including escaped) keys.
private fun strictJson(bytes: ByteArray): SummonJson {
    val raw = bytes.decodeToString(throwOnInvalidSequence = true)
    return JsonReader(raw.reader()).use { reader ->
        fun value(depth: Int): SummonJson {
            require(depth < 128)
            return when (reader.peek()) {
                JsonToken.BEGIN_OBJECT -> {
                    reader.beginObject()
                    val fields = linkedMapOf<String, SummonJson>()
                    while (reader.hasNext()) {
                        val key = reader.nextName()
                        require(key !in fields)
                        fields[key] = value(depth + 1)
                    }
                    reader.endObject()
                    SummonJson.Obj(fields)
                }
                JsonToken.BEGIN_ARRAY -> {
                    reader.beginArray()
                    val items = mutableListOf<SummonJson>()
                    while (reader.hasNext()) items.add(value(depth + 1))
                    reader.endArray()
                    SummonJson.Arr(items)
                }
                JsonToken.STRING -> SummonJson.Str(reader.nextString())
                JsonToken.NUMBER -> SummonJson.Num(reader.nextDouble().also { require(it.isFinite()) })
                JsonToken.BOOLEAN -> SummonJson.Bool(reader.nextBoolean())
                JsonToken.NULL -> { reader.nextNull(); SummonJson.Null }
                else -> error("Invalid JSON token")
            }
        }
        value(0).also { require(reader.peek() == JsonToken.END_DOCUMENT) }
    }
}

private class LanguageCatalog(app: Context) {
    private val root = app.assets.open("ui-languages.json").bufferedReader().use { SummonJson.parse(it.readText()) }
    private val meta = root["meta"]
    private val entries = requireNotNull(root["entries"].obj)
    val names = meta["locales"].array.orEmpty().associate { it["id"].stringValue to it["nativeName"].stringValue }
    private val groups = mutableMapOf<String, MutableSet<String>>()
    private val protected = mutableSetOf<String>()

    init {
        meta["protectedGroups"].obj.orEmpty().forEach { (id, group) ->
            groups[id] = group["keys"].array.orEmpty().mapNotNull { it.string }.toMutableSet()
        }
        entries.forEach { (key, def) ->
            def["protected"].string?.trim()?.takeIf { it.isNotEmpty() }?.let {
                groups.getOrPut(it) { mutableSetOf() }.add(key)
            }
        }
        groups.values.forEach { protected.addAll(it) }
    }

    private fun match(lang: Locale): String? {
        val matching = meta["matching"]
        if (lang.language != "zh") return matching["languageMatches"][lang.language].string
        val chinese = matching["chinese"]
        return if (lang.script.isNotEmpty()) chinese["scriptMatches"][lang.script].string
            else chinese["regionMatchesWithoutScript"][lang.country].string
    }

    fun system(list: LocaleList): String =
        (0 until list.size()).firstNotNullOfOrNull { match(list[it]) } ?: "en"

    fun strings(tag: String, personal: Map<String, String>? = null): SummonStrings {
        val builtin = match(Locale.forLanguageTag(tag)) ?: "en"
        val english = groups.values.filter { group ->
            group.any { entries[it]?.get(builtin)?.string.isNullOrBlank() }
        }.flatten().toSet()
        return SummonStrings(tag, entries.mapValues { (key, item) ->
            when {
                key in english -> item["en"].stringValue
                key !in protected && personal != null -> personal[key] ?: item["en"].stringValue
                else -> item[builtin].string ?: item["en"].stringValue
            }
        }, protected)
    }

    fun resolve(source: LanguageOrigin, data: SummonJson, header: PackHeader): FrozenLanguage {
        require(PackHeader.parse(data) == header)
        val translations = requireNotNull(data["entries"].obj)
        val accepted = mutableMapOf<String, String>()
        var missed = 0
        entries.forEach { (key, def) ->
            if (key in protected) return@forEach
            val entry = translations[key]
            if (entry == null || entry["rev"].positive() != def["rev"].positive()) {
                missed++
                return@forEach
            }
            val template = requireNotNull(entry["text"].string)
            require(template.isNotBlank() && template.none { it.isISOControl() && it !in "\n\t\r" })
            // args lists distinct names. The English template supplies their multiplicities.
            require(placeholderCounts(template) == placeholderCounts(requireNotNull(def["en"].string)))
            accepted[key] = template
        }
        if (accepted.isEmpty()) throw NoApplicableEntries()
        return FrozenLanguage(source, data, strings(header.locale, accepted), accepted.size, missed)
    }
}

private class NoApplicableEntries : Exception()
internal data class FrozenLanguage(val source: LanguageOrigin, val data: SummonJson, val strings: SummonStrings,
    val count: Int, val fallbackCount: Int)
internal data class PackPreview(val ticket: Long, val source: LanguageOrigin, val generation: Int,
    val frozen: FrozenLanguage? = null, val error: String? = null)

private val SummonStore.languageAccount: String
    get() {
        val account = settings.hubUsername?.trim().orEmpty()
        if (settings.baseURL.isBlank() || account.isEmpty()) return ""
        val endpoint = settings.storageKey
        return "${endpoint.length}:$endpoint|${account.length}:$account"
    }

// Selection and all account-specific snapshots live outside conversation and download caches.
// Mutations and the final atomic replacement are serialized on the UI thread.
internal class LanguageController(private val store: SummonStore, private val scope: CoroutineScope) {
    private val catalog = LanguageCatalog(store.app)
    val names get() = catalog.names
    private val file = AtomicFile(File(store.app.filesDir, "ui-language.json"))
    private var saved = runCatching { strictJson(file.readFully()) }.getOrElse { SummonJson.obj() }
    private var account = store.languageAccount
    private var node = store.activeNodeID
    private var generation = store.nodeGeneration
    private var ticket = 0L
    private var loading: Job? = null
    var matched by mutableStateOf(catalog.system(store.app.resources.configuration.locales))
        private set
    var mode by mutableStateOf("system")
        private set
    var preview by mutableStateOf<PackPreview?>(null)
        private set
    var saveFailed by mutableStateOf(false)
        private set

    init {
        restore()
        store.languageContextChanged = { refresh(store.app.resources.configuration.locales) }
    }

    private fun restore() {
        val record = saved["packs"][account]
        if (record.obj != null && account.isNotBlank()) {
            val frozen = runCatching {
                val source = LanguageOrigin.parse(record["source"])
                require(source.accountId == account && source.nodeId.isNotBlank())
                catalog.resolve(source, record["data"], requireNotNull(PackHeader.parse(record["data"])))
            }.getOrNull()
            mode = if (frozen == null) "system" else "personal"
            activeStrings = frozen?.strings ?: catalog.strings(matched)
        } else {
            val builtin = saved["locale"].string?.takeIf { it in names && saved["mode"].string == "builtin" }
            mode = if (builtin == null) "system" else "builtin"
            activeStrings = catalog.strings(builtin ?: matched)
        }
    }

    fun refresh(locales: LocaleList) {
        val next = catalog.system(locales)
        val accountChanged = store.languageAccount != account
        if (accountChanged || node != store.activeNodeID || generation != store.nodeGeneration) {
            cancel()
            account = store.languageAccount
            node = store.activeNodeID
            generation = store.nodeGeneration
        }
        val changed = next != matched
        matched = next
        if (accountChanged) restore()
        else if (changed && mode == "system") activeStrings = catalog.strings(matched)
    }

    fun cancel() {
        ticket++
        loading?.cancel()
        loading = null
        preview = null
        saveFailed = false
    }

    private fun current(p: PackPreview) = p.ticket == ticket && p.source.accountId == account &&
        account == store.languageAccount && p.source.nodeId == store.activeNodeID && p.generation == store.nodeGeneration

    fun open(message: SummonMessage, attachment: SummonAttachment, originAccount: String, originNode: String?) {
        cancel()
        if (originAccount != store.languageAccount || originAccount != account || originNode != store.activeNodeID) return
        val source = LanguageOrigin(account, originNode.orEmpty(), message.roomId, message.id, attachment.id, attachment.revision ?: 0)
        val start = PackPreview(ticket, source, store.nodeGeneration)
        val header = PackHeader.parse(attachment.uiPack)
        val client = store.client
        if (source.revision < 1 || source.nodeId.isBlank() || source.accountId.isBlank() || source.roomId.isBlank() ||
            source.messageId.isBlank() || source.fileId.isBlank() || header == null || attachment.unavailable || attachment.staged || client == null) {
            preview = start.copy(error = "mobile.lang.error_invalid_source")
            return
        }
        preview = start
        val api = client.forNode(source.nodeId)
        loading = scope.launch {
            val next = try {
                val frozen = withContext(Dispatchers.IO) {
                    val path = "/api/files/${SummonApiClient.component(source.fileId)}/download?revision=${source.revision}" +
                        "&ui_pack_room_id=${android.net.Uri.encode(source.roomId)}" +
                        "&ui_pack_message_id=${android.net.Uri.encode(source.messageId)}"
                    val response = api.rawBytes(path)
                    require(response.revision == null || response.revision == source.revision.toLong())
                    catalog.resolve(source, strictJson(response.bytes), header)
                }
                start.copy(frozen = frozen)
            } catch (e: CancellationException) {
                throw e
            } catch (_: NoApplicableEntries) {
                start.copy(error = "mobile.protect.error.pack_empty")
            } catch (_: SummonApiException) {
                start.copy(error = "mobile.protect.error.pack_revision_missing")
            } catch (_: Exception) {
                start.copy(error = "mobile.protect.error.pack_invalid")
            }
            if (current(start)) preview = next
        }
    }

    fun originAccount() = store.languageAccount
    fun choose(builtin: String? = null) {
        cancel()
        if (account == store.languageAccount && (builtin == null || builtin in names)) save(builtin, null)
    }

    fun use(p: PackPreview) {
        val frozen = p.frozen ?: return
        if (preview === p && current(p)) save(null, frozen)
    }

    private fun save(builtin: String?, frozen: FrozenLanguage?) {
        val packs = saved["packs"].obj.orEmpty().toMutableMap()
        if (frozen == null) packs.remove(account)
        else packs[account] = SummonJson.obj("source" to frozen.source.json(), "data" to frozen.data)
        val transaction = UUID.randomUUID().toString()
        val next = SummonJson.obj(
            "transaction" to SummonJson.Str(transaction),
            "mode" to (if (frozen != null) saved["mode"] else SummonJson.Str(if (builtin == null) "system" else "builtin")),
            "locale" to (if (frozen != null) saved["locale"] else builtin.strOrNull()),
            "packs" to SummonJson.Obj(packs),
        )
        try {
            val bytes = next.bytes()
            val out = file.startWrite()
            try {
                out.write(bytes)
                out.fd.sync()
                file.finishWrite(out)
            } catch (e: Exception) {
                file.failWrite(out)
                throw e
            }
            // AtomicFile.finishWrite may log a failed rename without throwing on Android.
            // Only publish the selection if the committed record belongs to this write.
            check(SummonJson.parse(file.readFully().decodeToString())["transaction"].string == transaction)
        } catch (_: Exception) {
            saveFailed = true
            return
        }
        saved = next
        if (frozen == null) restore() else {
            mode = "personal"
            activeStrings = frozen.strings
        }
        cancel()
    }
}
