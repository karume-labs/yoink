package com.karumelab.yoink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.IBinder
import android.provider.MediaStore
import android.util.Log
import androidx.core.app.NotificationCompat
import java.io.File
import java.net.URLDecoder
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/**
 * Background share target. Picking Yoink from the Android share sheet starts
 * this service instead of launching the app, so the download runs headlessly
 * with only a notification for feedback.
 *
 * TikTok and Instagram are extracted on-device first; everything else (and
 * anything the local extractors can't handle, such as carousels, photos, and
 * audio) falls back to a Cobalt-compatible resolver using the same defaults
 * as the JS app.
 */
class ShareReceiverService : Service() {

  private val executor = Executors.newSingleThreadExecutor()

  private val client = OkHttpClient.Builder()
    .followRedirects(true)
    .followSslRedirects(true)
    .connectTimeout(20, TimeUnit.SECONDS)
    .readTimeout(60, TimeUnit.SECONDS)
    .callTimeout(90, TimeUnit.SECONDS)
    .build()

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startAsForeground()

    val text = intent?.getStringExtra(Intent.EXTRA_TEXT)
    if (text.isNullOrBlank()) {
      notifyFailed("No link was shared with Yoink.")
      stopSelf(startId)
      return START_NOT_STICKY
    }

    val url = extractUrl(text)
    if (url == null) {
      notifyFailed("Yoink couldn't find a link in what was shared.")
      stopSelf(startId)
      return START_NOT_STICKY
    }

    executor.execute {
      try {
        process(url)
      } catch (t: Throwable) {
        Log.e(TAG, "Share download failed", t)
        notifyFailed(t.message ?: "Unknown error")
      } finally {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf(startId)
      }
    }

    return START_NOT_STICKY
  }

  override fun onDestroy() {
    executor.shutdown()
    super.onDestroy()
  }

  // MARK: - Pipeline

  private data class MediaItem(
    val kind: String,
    val url: String,
    val extension: String? = null,
    val thumb: String? = null,
    val title: String? = null,
  )

  private data class Extracted(
    val platform: String,
    val items: List<MediaItem>,
    val author: String? = null,
    val title: String? = null,
    val coverUrl: String? = null,
    val cookies: String? = null,
  )

  private fun process(sharedUrl: String) {
    var url = sharedUrl
    if (isShortLink(url)) {
      url = resolveShortLink(url)
    }

    val platform = detectPlatform(url)
    val settings = readShareSettings()
    updateForeground("Downloading media", "Preparing…")

    val extracted: Extracted = try {
      when {
        platform == "tiktok" -> extractTikTok(url)
        platform.startsWith("instagram") && platform != "instagram-story" ->
          extractInstagramPublic(url, platform, settings.instagramCookie)
        else -> throw IllegalStateException("Local extraction not available")
      }
    } catch (localError: Throwable) {
      try {
        updateForeground("Downloading media", "Resolving link…")
        resolveWithCobalt(url, platform, settings)
      } catch (resolverError: Throwable) {
        val resolverMessage = resolverError.message
        if (!resolverMessage.isNullOrBlank()) {
          throw IllegalStateException(resolverMessage)
        }
        throw localError
      }
    }

    if (extracted.items.isEmpty()) {
      throw IllegalStateException("No downloadable media was found in that link.")
    }

    val author = extracted.author
    val label = when {
      !author.isNullOrBlank() -> "$author (${extracted.platform})"
      !extracted.title.isNullOrBlank() -> extracted.title ?: "Your media"
      else -> "Your media"
    }
    val safeAuthor = (author ?: "unknown")
      .replace(Regex("[^a-z0-9]", RegexOption.IGNORE_CASE), "_")
      .take(40)
      .ifBlank { "unknown" }

    var firstSavedUri: Uri? = null
    var firstSavedMime: String? = null
    var savedCount = 0

    extracted.items.forEachIndexed { index, item ->
      updateForeground(
        "Downloading media",
        if (extracted.items.size > 1) "Item ${index + 1} of ${extracted.items.size}" else "Downloading…",
      )

      val ext = item.extension
        ?: extensionFromUrl(item.url)
        ?: defaultExtension(item.kind)
      val suffix =
        if (extracted.items.size > 1) "-${(index + 1).toString().padStart(2, '0')}" else ""
      val filename =
        "${extracted.platform}-$safeAuthor-${System.currentTimeMillis()}$suffix.$ext"
      val mimeType = mimeFor(item.kind, ext)

      val file = downloadToFile(
        item.url,
        filename,
        extracted.platform,
        extracted.cookies,
        item.kind,
      )
      val fileSize = file.length()
      val savedUri = saveToYoinkAlbum(file, filename, mimeType, item.kind)
      recordNativeDownload(
        extracted = extracted,
        sourceUrl = url,
        savedUri = savedUri,
        fileSize = fileSize,
        kind = item.kind,
        title = item.title ?: extracted.title,
      )
      if (firstSavedUri == null) {
        firstSavedUri = savedUri
        firstSavedMime = mimeType
      }
      savedCount++
    }

    notifyDone(label, firstSavedUri, firstSavedMime, savedCount, settings.notificationsEnabled)
  }

  // MARK: - Extraction

  private fun isShortLink(url: String): Boolean {
    val lower = url.lowercase()
    val hosts = listOf(
      "vm.tiktok.com",
      "vt.tiktok.com",
      "t.co/",
      "lnkd.in",
      "pin.it",
      "redd.it",
      "fb.watch",
      "fb.me",
      "instagr.am",
    )
    return hosts.any { host ->
      lower.contains("://$host") || lower.contains("://www.$host")
    }
  }

  private fun resolveShortLink(url: String): String {
    val request = Request.Builder().url(url).header("User-Agent", MOBILE_UA).build()
    return runCatching {
      client.newCall(request).execute().use { response ->
        response.request.url.toString()
      }
    }.getOrDefault(url)
  }

  private fun detectPlatform(url: String): String {
    val lower = url.lowercase()
    return when {
      lower.contains("youtube.com") || lower.contains("youtu.be") -> "youtube"
      lower.contains("facebook.com") || lower.contains("fb.watch") ||
        lower.contains("fb.me") -> "facebook"
      lower.contains("linkedin.com") || lower.contains("lnkd.in") -> "linkedin"
      lower.contains("instagram.com/stories/") ||
        lower.contains("instagram.com/story/") -> "instagram-story"
      lower.contains("instagram.com/reel/") ||
        lower.contains("instagram.com/reels/") -> "instagram-reel"
      lower.contains("instagram.com/p/") ||
        lower.contains("instagram.com/tv/") -> "instagram-post"
      lower.contains("instagram.com/") || lower.contains("instagr.am/") -> "instagram"
      lower.contains("tiktok.com") -> "tiktok"
      lower.contains("twitter.com") || lower.contains("x.com") ||
        lower.contains("t.co/") -> "twitter"
      lower.contains("reddit.com") || lower.contains("redd.it") -> "reddit"
      lower.contains("pinterest.") || lower.contains("pin.it") -> "pinterest"
      lower.contains("threads.") -> "threads"
      lower.contains("snapchat.com") -> "snapchat"
      lower.contains("vimeo.com") -> "vimeo"
      lower.contains("twitch.tv") -> "twitch"
      lower.contains("soundcloud.com") -> "soundcloud"
      else -> "generic"
    }
  }

  private fun fetchPage(url: String, cookie: String? = null): Pair<String, String> {
    val builder = Request.Builder()
      .url(url)
      .header("User-Agent", MOBILE_UA)
      .header(
        "Accept",
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      )
      .header("Accept-Language", "en-US,en;q=0.5")
    if (cookie != null) builder.header("Cookie", cookie)

    val response = client.newCall(builder.build()).execute()
    if (!response.isSuccessful) {
      val code = response.code
      response.close()
      throw IllegalStateException("Fetch failed with status $code")
    }
    val cookies = extractSessionCookies(response.headers("Set-Cookie"))
    val body = response.body?.string() ?: ""
    response.close()
    return body to cookies
  }

  private fun extractTikTok(url: String): Extracted {
    val (html, cookies) = fetchPage(url)

    if (html.contains("\"imagePost\"")) {
      // Photo carousels + audio are handled by the resolver fallback.
      throw IllegalStateException("TikTok photo posts need the resolver")
    }

    fun find(regex: Regex): String? {
      val match = regex.find(html)
      return match?.groupValues?.getOrNull(1)
    }

    val videoUrl = find(Regex(""""playAddr":"([^"]+)""""))
      ?: find(Regex(""""downloadAddr":"([^"]+)""""))
      ?: throw IllegalStateException("Could not find the video URL in the page source")

    val author = find(Regex(""""uniqueId":"([^"]+)""""))
    val coverUrl = find(Regex(""""cover":"([^"]+)""""))
    val desc = find(Regex(""""desc":"([^"]*)""""))

    return Extracted(
      platform = "tiktok",
      items = listOf(
        MediaItem(
          kind = "video",
          url = decodeTikTokEscapes(videoUrl),
          extension = "mp4",
          thumb = coverUrl?.let { decodeTikTokEscapes(it) },
          title = desc?.let { decodeTikTokEscapes(it) },
        ),
      ),
      author = author,
      title = desc?.let { decodeTikTokEscapes(it) },
      coverUrl = coverUrl?.let { decodeTikTokEscapes(it) },
      cookies = cookies.takeIf { it.isNotBlank() },
    )
  }

  private fun extractInstagramPublic(
    url: String,
    platform: String,
    rawCookie: String,
  ): Extracted {
    val shortcode = Regex("(?:reel|reels|p|tv)/([A-Za-z0-9_-]+)")
      .find(url)?.groupValues?.getOrNull(1)
      ?: throw IllegalStateException("Could not determine the Instagram post ID from that URL")

    val cookie = cookieHeader(rawCookie)
    val embedUrl = "https://www.instagram.com/p/$shortcode/embed/captioned/"
    val (html, _) = fetchPage(embedUrl, cookie)

    if (
      html.contains("edge_sidecar_to_children") ||
      Regex(""""video_url\\?":""").findAll(html).count() > 1
    ) {
      // Carousels (multiple videos, photos, audio) are handled by the resolver.
      throw IllegalStateException("Instagram carousels need the resolver")
    }

    val videoMatch = Regex(""""video_url\\?":\s*\\?"(https:[^"]+)"""").find(html)
    if (videoMatch == null) {
      throw IllegalStateException("No video URL found - images and carousels need the resolver")
    }
    val videoUrl = unescapeInstagramUrl(videoMatch.groupValues[1])

    val author = Regex(""""username\\?":\s*\\?"([^"\\]+)"""").find(html)
      ?.groupValues?.getOrNull(1)
    val cover = Regex(""""display_url\\?":\s*\\?"(https:[^"]+)"""").find(html)
      ?.groupValues?.getOrNull(1)
      ?.let { unescapeInstagramUrl(it) }

    return Extracted(
      platform = platform,
      items = listOf(
        MediaItem(
          kind = "video",
          url = videoUrl,
          extension = "mp4",
          thumb = cover,
        ),
      ),
      author = author,
      coverUrl = cover,
      cookies = cookie,
    )
  }

  private fun resolveWithCobalt(
    url: String,
    platform: String,
    settings: ShareSettings,
  ): Extracted {
    val endpoint = settings.resolverUrl.trim().ifBlank { DEFAULT_RESOLVER_URL }
    val apiKey = settings.resolverApiKey.trim()
    // Mirror the JS extractor: the official Cobalt API needs an API key, so
    // avoid a pointless round-trip when none is configured.
    if (
      apiKey.isBlank() &&
      Regex(
        "^https?://(?:www\\.)?(?:api\\.)?cobalt\\.tools/?(?:api/json)?/?$",
        RegexOption.IGNORE_CASE,
      ).matches(endpoint)
    ) {
      throw IllegalStateException(
        "The media resolver needs an API key. Add one (or a self-hosted resolver URL) in Settings.",
      )
    }

    val body = JSONObject().apply {
      put("url", url)
      put("videoQuality", "1080")
      put("filenameStyle", "basic")
      put("downloadMode", "auto")
      put("youtubeVideoCodec", "h264")
    }

    val requestBuilder = Request.Builder()
      .url(endpoint)
      .header("Accept", "application/json")
      .header("Content-Type", "application/json")
      .header("User-Agent", "Yoink/1.0")
      .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
    if (apiKey.isNotBlank()) {
      requestBuilder.header("Authorization", "Api-Key $apiKey")
    }
    val request = requestBuilder.build()

    val response = client.newCall(request).execute()
    val code = response.code
    val raw = response.body?.string() ?: ""
    response.close()

    val json = runCatching { JSONObject(raw) }.getOrElse {
      when (code) {
        401, 403 -> throw IllegalStateException(
          "The media resolver rejected the request. Add an API key or resolver URL in Yoink Settings.",
        )
        429 -> throw IllegalStateException(
          "The media resolver is rate-limited. Try again shortly.",
        )
        else -> throw IllegalStateException(
          "The media resolver returned an unexpected response ($code).",
        )
      }
    }

    val status = json.optString("status").lowercase()
    if (status == "error" || (status.isEmpty() && json.has("error"))) {
      val errorValue = json.opt("error")
      val errorObject = errorValue as? JSONObject
      val errorCode = errorObject?.optString("code") ?: errorValue?.toString().orEmpty()
      val errorContext = errorObject?.optString("context").orEmpty()
      throw IllegalStateException(mapResolverError(errorCode, errorContext))
    }

    val items = mutableListOf<MediaItem>()

    if (status == "picker") {
      val picker = json.optJSONArray("picker")
      if (picker != null) {
        for (i in 0 until picker.length()) {
          val entry = picker.optJSONObject(i) ?: continue
          val itemUrl = entry.optString("url")
          if (itemUrl.isBlank()) continue
          val kind = when (entry.optString("type")) {
            "photo" -> "image"
            "audio" -> "audio"
            "video", "gif" -> "video"
            else -> detectKind(itemUrl)
          }
          items.add(
            MediaItem(
              kind = kind,
              url = itemUrl,
              extension = extensionFromUrl(itemUrl),
              thumb = entry.optString("thumb").takeIf { it.isNotBlank() },
            ),
          )
        }
      }
    } else {
      val mediaUrl = json.optString("url")
      if (mediaUrl.isNotBlank()) {
        items.add(
          MediaItem(
            kind = detectKind(mediaUrl),
            url = mediaUrl,
            extension = extensionFromUrl(mediaUrl),
          ),
        )
      }
      val audioUrl = json.optString("audio")
      if (audioUrl.isNotBlank()) {
        items.add(
          MediaItem(
            kind = "audio",
            url = audioUrl,
            extension = extensionFromUrl(audioUrl),
          ),
        )
      }
    }

    if (items.isEmpty()) {
      throw IllegalStateException("The media resolver couldn't extract media from this link.")
    }

    return Extracted(
      platform = platform,
      items = items,
      coverUrl = items.firstOrNull()?.thumb,
    )
  }

  private fun mapResolverError(code: String, context: String): String {
    val normalized = code.lowercase()
    return when {
      normalized.contains("unsupported") ->
        "This link isn't supported yet. Try another link."
      normalized.contains("auth") || normalized.contains("key") ->
        "The media resolver needs an API key. Add one in Yoink Settings."
      normalized.contains("rate") ->
        "The media resolver is rate-limited. Try again shortly."
      normalized.contains("region") ->
        "This media is region-locked and couldn't be fetched."
      normalized.contains("unavailable") || normalized.contains("private") ||
        normalized.contains("not_found") || normalized.contains("not found") ->
        "This post is private, deleted, or unavailable."
      normalized.contains("too_long") || normalized.contains("length") ->
        "This media is too large or too long to download."
      normalized.contains("live") -> "Live streams cannot be downloaded."
      context.isNotBlank() -> runCatching {
        URLDecoder.decode(context, "UTF-8")
      }.getOrDefault(context)
      else -> "The media resolver couldn't extract this link."
    }
  }

  // MARK: - Download & Save

  private fun downloadToFile(
    mediaUrl: String,
    filename: String,
    platform: String,
    cookies: String?,
    kind: String,
  ): File {
    val accept = when (kind) {
      "image" -> "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
      "audio" -> "audio/mpeg,audio/*;q=0.9,*/*;q=0.8"
      else -> "video/mp4,video/*;q=0.9,*/*;q=0.8"
    }
    val builder = Request.Builder()
      .url(mediaUrl)
      .header("User-Agent", MOBILE_UA)
      .header("Referer", refererFor(platform))
      .header("Accept", accept)
    if (cookies != null) builder.header("Cookie", cookies)

    val response = client.newCall(builder.build()).execute()
    if (!response.isSuccessful) {
      val code = response.code
      response.close()
      throw IllegalStateException("Media server refused the download (status $code)")
    }

    val dest = File(cacheDir, filename)
    response.body?.let { body ->
      val input = body.byteStream()
      dest.outputStream().use { output -> input.copyTo(output) }
      response.close()
    }

    val minSize = when (kind) {
      "image" -> 256L
      "audio" -> 1024L
      else -> 2048L
    }
    if (!dest.exists() || dest.length() < minSize) {
      dest.delete()
      throw IllegalStateException("Downloaded file is empty or invalid. The link may have expired.")
    }
    return dest
  }

  private fun saveToYoinkAlbum(
    file: File,
    filename: String,
    mimeType: String,
    kind: String,
  ): Uri? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val collection = when (kind) {
        "image" -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        "audio" -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        else -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
      }
      val relativePath = if (kind == "audio") {
        "${Environment.DIRECTORY_MUSIC}/Yoink"
      } else {
        "${Environment.DIRECTORY_PICTURES}/Yoink"
      }
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, filename)
        put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
        put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val resolver = contentResolver
      val uri = resolver.insert(collection, values)
        ?: throw IllegalStateException("Could not save to the gallery")
      resolver.openOutputStream(uri)?.use { out ->
        file.inputStream().use { input -> input.copyTo(out) }
      } ?: throw IllegalStateException("Could not save to the gallery")
      values.clear()
      values.put(MediaStore.MediaColumns.IS_PENDING, 0)
      resolver.update(uri, values, null, null)
      file.delete()
      return uri
    } else {
      val baseDir = if (kind == "audio") {
        Environment.DIRECTORY_MUSIC
      } else {
        Environment.DIRECTORY_PICTURES
      }
      val dir = File(
        Environment.getExternalStoragePublicDirectory(baseDir),
        "Yoink",
      )
      if (!dir.exists()) dir.mkdirs()
      val dest = File(dir, filename)
      file.inputStream().use { input -> dest.outputStream().use { output -> input.copyTo(output) } }
      MediaScannerConnection.scanFile(this, arrayOf(dest.absolutePath), arrayOf(mimeType), null)
      file.delete()
      return Uri.fromFile(dest)
    }
  }

  // MARK: - Native -> JS record

  private fun recordNativeDownload(
    extracted: Extracted,
    sourceUrl: String,
    savedUri: Uri?,
    fileSize: Long,
    kind: String,
    title: String?,
  ) {
    if (savedUri == null) return
    val recordFile = File(filesDir, NATIVE_DOWNLOADS_FILE)
    val record = JSONObject().apply {
      put("id", UUID.randomUUID().toString())
      put("platform", extracted.platform)
      put("sourceUrl", sourceUrl)
      put("author", extracted.author ?: JSONObject.NULL)
      put("title", title ?: JSONObject.NULL)
      put("localUri", savedUri.toString())
      put("assetId", savedUri.toString())
      put("mediaType", kind)
      put("fileSize", fileSize)
      put("createdAt", System.currentTimeMillis())
    }

    var records = JSONArray()
    try {
      if (recordFile.exists()) {
        records = JSONArray(recordFile.readText())
      }
    } catch (t: Throwable) {
      Log.w(TAG, "Discarding unreadable native downloads file", t)
    }
    records.put(record)

    try {
      recordFile.writeText(records.toString())
    } catch (t: Throwable) {
      Log.w(TAG, "Failed to record native download", t)
    }
  }

  // MARK: - Notifications

  private fun channelId(): String = CHANNEL_ID

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Downloads",
        NotificationManager.IMPORTANCE_DEFAULT,
      )
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }

  private fun startAsForeground() {
    ensureChannel()
    val notification = buildNotification("Downloading", "Preparing…")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun updateForeground(title: String, text: String) {
    val notification = buildNotification(title, text)
    getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification)
  }

  private fun buildNotification(title: String, text: String): Notification {
    return NotificationCompat.Builder(this, channelId())
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(title)
      .setContentText(text)
      .setOnlyAlertOnce(true)
      .setOngoing(true)
      .setContentIntent(openAppIntent())
      .build()
  }

  private fun notifyDone(
    label: String,
    savedUri: Uri?,
    mimeType: String?,
    count: Int,
    enabled: Boolean,
  ) {
    if (!enabled) return
    val intent = if (savedUri != null) {
      val viewIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(savedUri, mimeType ?: "video/mp4")
        flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK
      }
      PendingIntent.getActivity(
        this,
        0,
        viewIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    } else {
      openAppIntent()
    }

    val bodyText = if (count > 1) {
      "$label - $count items yoinked to your phone"
    } else {
      "$label - yoinked to your phone"
    }

    val notification = NotificationCompat.Builder(this, channelId())
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle("Yoinked!")
      .setContentText(bodyText)
      .setAutoCancel(true)
      .setContentIntent(intent)
      .build()
    getSystemService(NotificationManager::class.java).notify(DONE_NOTIFICATION_ID, notification)
  }

  private fun notifyFailed(message: String) {
    if (!readShareSettings().notificationsEnabled) return
    val notification = NotificationCompat.Builder(this, channelId())
      .setSmallIcon(android.R.drawable.stat_sys_warning)
      .setContentTitle("Download failed")
      .setContentText(message)
      .setAutoCancel(true)
      .setContentIntent(openAppIntent())
      .build()
    getSystemService(NotificationManager::class.java).notify(DONE_NOTIFICATION_ID, notification)
  }

  private fun openAppIntent(): PendingIntent {
    val intent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    return PendingIntent.getActivity(
      this,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  // MARK: - Helpers

  private fun extractUrl(text: String): String? {
    val match = Regex("https?://[^\\s]+").find(text) ?: return null
    return match.value.trimEnd(')', ',', '.', '}', ']', '"', '\'', '?', '!')
  }

  private fun refererFor(platform: String): String = when {
    platform == "tiktok" -> "https://www.tiktok.com/"
    platform == "youtube" -> "https://www.youtube.com/"
    platform == "facebook" -> "https://www.facebook.com/"
    platform == "linkedin" -> "https://www.linkedin.com/"
    platform == "twitter" -> "https://x.com/"
    platform == "reddit" -> "https://www.reddit.com/"
    platform.startsWith("instagram") -> "https://www.instagram.com/"
    else -> "https://www.google.com/"
  }

  private fun decodeTikTokEscapes(value: String): String {
    val unicode = Regex("\\\\u([0-9A-Fa-f]{4})").replace(value) { match ->
      match.groupValues[1].toInt(16).toChar().toString()
    }
    var s = unicode
    while (s.endsWith("\\")) s = s.dropLast(1)
    return s
      .replace("\\n", "\n")
      .replace("\\\\/", "/")
      .replace("\\\\", "\\")
      .replace("\\/", "/")
      .replace("\\u0026", "&")
      .replace("&amp;", "&")
      .replace("&quot;", "\"")
      .replace(Regex("&#0*39;|&#x0*27;", RegexOption.IGNORE_CASE), "'")
  }

  private fun unescapeInstagramUrl(value: String): String {
    var s = value
    while (s.endsWith("\\")) s = s.dropLast(1)
    return s
      .replace("\\\\/", "/")
      .replace("\\\\", "\\")
      .replace("\\/", "/")
      .replace("\\u0026", "&")
      .replace("&amp;", "&")
  }

  private data class ShareSettings(
    val resolverUrl: String,
    val resolverApiKey: String,
    val instagramCookie: String,
    val notificationsEnabled: Boolean,
  )

  private fun readShareSettings(): ShareSettings {
    val defaults = ShareSettings(DEFAULT_RESOLVER_URL, "", "", true)
    val file = File(filesDir, NATIVE_SHARE_SETTINGS_FILE)
    if (!file.exists()) return defaults
    return try {
      val json = JSONObject(file.readText())
      ShareSettings(
        resolverUrl = json.optString("resolverUrl").trim().ifBlank { DEFAULT_RESOLVER_URL },
        resolverApiKey = json.optString("resolverApiKey").trim(),
        instagramCookie = json.optString("instagramCookie").trim(),
        notificationsEnabled = json.optBoolean("notificationsEnabled", true),
      )
    } catch (t: Throwable) {
      Log.w(TAG, "Could not read native share settings", t)
      defaults
    }
  }

  private fun cookieHeader(raw: String): String? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return null
    return if (trimmed.contains("=") || trimmed.contains(";")) {
      trimmed
    } else {
      "sessionid=$trimmed"
    }
  }

  private fun extractSessionCookies(setCookies: List<String>): String {
    val names = listOf("tt_chain_token", "ttwid", "msToken", "tt_csrf_token", "s_v_web_id")
    val found = mutableListOf<String>()
    val all = setCookies.joinToString(";")
    for (name in names) {
      val match = Regex("(?:^|[;,])\\s*$name=([^;,]++)").find(all)
      match?.groupValues?.getOrNull(1)?.let { found.add("$name=$it") }
    }
    return found.joinToString("; ")
  }

  private fun extensionFromUrl(url: String): String? {
    val path = runCatching { java.net.URI(url).path }.getOrNull() ?: return null
    val ext = Regex("\\.([a-zA-Z0-9]{2,5})$").find(path)?.groupValues?.getOrNull(1)
      ?.lowercase() ?: return null
    val allowed = setOf(
      "mp4", "webm", "mov", "m4v", "mkv",
      "jpg", "jpeg", "png", "webp", "gif",
      "mp3", "m4a", "aac", "opus", "ogg", "wav",
    )
    return if (ext in allowed) ext else null
  }

  private fun detectKind(url: String): String {
    return when (extensionFromUrl(url)) {
      "jpg", "jpeg", "png", "webp", "gif" -> "image"
      "mp3", "m4a", "aac", "opus", "ogg", "wav" -> "audio"
      else -> "video"
    }
  }

  private fun defaultExtension(kind: String): String = when (kind) {
    "image" -> "jpg"
    "audio" -> "m4a"
    else -> "mp4"
  }

  private fun mimeFor(kind: String, extension: String): String = when (extension) {
    "mp4" -> "video/mp4"
    "webm" -> "video/webm"
    "mov" -> "video/quicktime"
    "jpg", "jpeg" -> "image/jpeg"
    "png" -> "image/png"
    "webp" -> "image/webp"
    "gif" -> "image/gif"
    "mp3" -> "audio/mpeg"
    "m4a", "aac" -> "audio/mp4"
    "opus", "ogg" -> "audio/ogg"
    "wav" -> "audio/wav"
    else -> when (kind) {
      "image" -> "image/jpeg"
      "audio" -> "audio/mpeg"
      else -> "video/mp4"
    }
  }

  private companion object {
    const val TAG = "ShareReceiverService"
    const val CHANNEL_ID = "downloads"
    const val NOTIFICATION_ID = 1001
    const val DONE_NOTIFICATION_ID = 1002
    const val NATIVE_DOWNLOADS_FILE = "native-downloads.json"
    const val NATIVE_SHARE_SETTINGS_FILE = "native-share-settings.json"
    const val DEFAULT_RESOLVER_URL = "https://api.cobalt.tools/"
    const val MOBILE_UA =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  }
}
