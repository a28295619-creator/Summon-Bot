package org.lin0.relay

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

private val parsedDateCache = ConcurrentHashMap<String, Instant>()
private val invalidDateCache = ConcurrentHashMap.newKeySet<String>()

fun parseSummonDate(value: String?): Instant? {
    if (value.isNullOrBlank()) return null
    parsedDateCache[value]?.let { return it }
    if (invalidDateCache.contains(value)) return null
    val parsed = runCatching { java.time.OffsetDateTime.parse(value).toInstant() }
        .recoverCatching { Instant.parse(value) }
        .getOrNull()
    if (parsed != null) {
        if (parsedDateCache.size >= 2048) parsedDateCache.clear()
        parsedDateCache[value] = parsed
    } else {
        if (invalidDateCache.size >= 256) invalidDateCache.clear()
        invalidDateCache.add(value)
    }
    return parsed
}

internal fun displayDateFormat(skeleton: String): DateTimeFormatter {
    val locale = activeStrings.locale
    val pattern = android.text.format.DateFormat.getBestDateTimePattern(locale, skeleton)
    return DateTimeFormatter.ofPattern(pattern, locale)
        .withDecimalStyle(java.time.format.DecimalStyle.of(locale))
}

private val fmtTime get() = displayDateFormat("HHmm")
private val fmtWeekday get() = displayDateFormat("EEEE")
private val fmtMonthDay get() = displayDateFormat("MMMd")
private val fmtFull get() = displayDateFormat("MMMdHHmm")

fun formatSummonTime(value: String?): String {
    val instant = parseSummonDate(value) ?: return ""
    val zoned = instant.atZone(ZoneId.systemDefault())
    val date = zoned.toLocalDate()
    val today = LocalDate.now()
    return when {
        date == today -> fmtTime.format(zoned)
        date == today.minusDays(1) -> tr("time.yesterday")
        date.isAfter(today.minusDays(7)) -> fmtWeekday.format(zoned)
        else -> fmtMonthDay.format(zoned)
    }
}

fun formatSummonDividerTime(value: String?): String {
    val instant = parseSummonDate(value) ?: return ""
    val zoned = instant.atZone(ZoneId.systemDefault())
    val hm = fmtTime.format(zoned)
    val date = zoned.toLocalDate()
    val today = LocalDate.now()
    return when {
        date == today -> hm
        date == today.minusDays(1) -> tr("mobile.time.yesterday_hm", "time" to hm)
        date.isAfter(today.minusDays(7)) -> "${fmtWeekday.format(zoned)} $hm"
        else -> "${fmtMonthDay.format(zoned)} $hm"
    }
}

fun formatSummonDate(value: String?, full: Boolean = false): String {
    val instant = parseSummonDate(value) ?: return value ?: "—"
    val zoned = instant.atZone(ZoneId.systemDefault())
    return if (full) fmtFull.format(zoned) else fmtTime.format(zoned)
}

fun formatBytes(size: Int): String {
    val units = arrayOf("B", "KB", "MB", "GB")
    var value = size.toDouble()
    var index = 0
    while (value >= 1000 && index < units.lastIndex) {
        value /= 1000
        index += 1
    }
    val shown = if (index == 0) uiNumber(size) else if (value >= 10) "%.0f".format(activeStrings.locale, value) else "%.1f".format(activeStrings.locale, value)
    return "$shown ${units[index]}"
}

fun summonStatus(value: String): String = mapOf(
    "queued" to tr("mobile.status.queued"), "pending" to tr("mobile.status.pending"), "submitted" to tr("mobile.status.submitted"), "accepted" to tr("mobile.status.accepted"),
    "received" to tr("mobile.status.received"), "processed" to tr("mobile.status.processed"), "access_revoked" to tr("mobile.status.access_revoked"), "rejected" to tr("mobile.status.rejected"),
    "running" to tr("mobile.status.running"), "waiting" to tr("mobile.status.waiting"), "needs_input" to tr("mobile.status.needs_input"), "completed" to tr("mobile.status.completed"),
    "failed" to tr("mobile.status.failed"), "cancelled" to tr("mobile.status.cancelled"), "active" to tr("mobile.status.active"), "paused" to tr("mobile.status.paused"), "suspended" to tr("mobile.status.suspended"),
    "stopping" to tr("mobile.status.stopping"), "stopped" to tr("mobile.status.stopped"), "idle" to tr("mobile.status.idle"), "unknown" to tr("mobile.status.unknown"), "unsupported" to tr("mobile.status.unsupported"),
)[value] ?: value
