package com.karumelab.yoink.muxer

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.ByteBuffer

/**
 * Combines separate video and audio tracks into one MP4 without re-encoding,
 * and rewrites downloaded HLS fragments into a standard MP4/M4A container.
 * Used for YouTube adaptive streams, HLS sources and other split-track media.
 */
class YoinkMuxerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("YoinkMuxer")

    AsyncFunction("mux") { videoPath: String, audioPath: String, outputPath: String ->
      val videoFile = toFile(videoPath)
      val audioFile = toFile(audioPath)
      val outputFile = toFile(outputPath)
      mux(videoFile, audioFile, outputFile)
      outputPath
    }

    AsyncFunction("remux") { inputPath: String, outputPath: String ->
      val inputFile = toFile(inputPath)
      val outputFile = toFile(outputPath)
      remux(inputFile, outputFile)
      outputPath
    }
  }

  private fun toFile(path: String): File {
    if (path.startsWith("file://")) {
      val parsed = Uri.parse(path)
      val filePath = parsed.path
      if (!filePath.isNullOrEmpty()) return File(filePath)
    }
    return File(path)
  }

  private fun findTrack(extractor: MediaExtractor, prefix: String): Int {
    for (index in 0 until extractor.trackCount) {
      val mime = extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME) ?: ""
      if (mime.startsWith(prefix)) return index
    }
    return -1
  }

  private fun mux(videoFile: File, audioFile: File, outputFile: File) {
    if (!videoFile.exists()) {
      throw IllegalStateException("Video track file is missing.")
    }
    if (!audioFile.exists()) {
      throw IllegalStateException("Audio track file is missing.")
    }
    outputFile.parentFile?.mkdirs()
    if (outputFile.exists()) outputFile.delete()

    val videoExtractor = MediaExtractor()
    val audioExtractor = MediaExtractor()
    val muxer = MediaMuxer(
      outputFile.absolutePath,
      MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4,
    )

    try {
      videoExtractor.setDataSource(videoFile.absolutePath)
      audioExtractor.setDataSource(audioFile.absolutePath)

      val videoTrack = findTrack(videoExtractor, "video/")
      if (videoTrack < 0) {
        throw IllegalStateException("The downloaded video file has no video track.")
      }
      val audioTrack = findTrack(audioExtractor, "audio/")
      if (audioTrack < 0) {
        throw IllegalStateException("The downloaded audio file has no audio track.")
      }

      val videoFormat = videoExtractor.getTrackFormat(videoTrack)
      val audioFormat = audioExtractor.getTrackFormat(audioTrack)
      videoExtractor.selectTrack(videoTrack)
      audioExtractor.selectTrack(audioTrack)

      val videoOutTrack = muxer.addTrack(videoFormat)
      val audioOutTrack = muxer.addTrack(audioFormat)

      val videoStartUs = videoExtractor.sampleTime
      val audioStartUs = audioExtractor.sampleTime
      val baseTimeUs = listOf(videoStartUs, audioStartUs)
        .filter { it >= 0 }
        .minOrNull()
        ?: throw IllegalStateException("The downloaded media has no samples to combine.")
      muxer.start()

      fun maxInputSize(format: MediaFormat): Int =
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
          format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE).coerceAtLeast(0)
        } else {
          0
        }
      val bufferSize = maxOf(4 shl 20, maxInputSize(videoFormat), maxInputSize(audioFormat))
      val buffer = ByteBuffer.allocateDirect(bufferSize)
      val info = MediaCodec.BufferInfo()

      var videoDone = videoStartUs < 0
      var audioDone = audioStartUs < 0
      while (!videoDone || !audioDone) {
        if (!videoDone && videoExtractor.sampleTime < 0) videoDone = true
        if (!audioDone && audioExtractor.sampleTime < 0) audioDone = true
        if (videoDone && audioDone) break

        val videoTime = if (videoDone) Long.MAX_VALUE else videoExtractor.sampleTime
        val audioTime = if (audioDone) Long.MAX_VALUE else audioExtractor.sampleTime
        val useVideo = videoTime <= audioTime
        val extractor = if (useVideo) videoExtractor else audioExtractor
        val sampleTimeUs = if (useVideo) videoTime else audioTime

        buffer.clear()
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) {
          if (useVideo) videoDone = true else audioDone = true
          continue
        }
        info.offset = 0
        info.size = size
        info.presentationTimeUs = (sampleTimeUs - baseTimeUs).coerceAtLeast(0L)
        info.flags = extractor.sampleFlags
        muxer.writeSampleData(if (useVideo) videoOutTrack else audioOutTrack, buffer, info)
        extractor.advance()
      }

      muxer.stop()
    } finally {
      runCatching { muxer.release() }
      runCatching { videoExtractor.release() }
      runCatching { audioExtractor.release() }
    }

    if (!outputFile.exists() || outputFile.length() <= 0L) {
      throw IllegalStateException("Couldn't combine the video and audio tracks.")
    }
  }

  /**
   * Copies every video and audio track from one container into a standard MP4
   * (or M4A for audio-only files) without decoding. HLS downloads are
   * concatenated fragmented MP4 files; this rewrites them into a regular file
   * that galleries and players handle reliably.
   */
  private fun remux(inputFile: File, outputFile: File) {
    if (!inputFile.exists()) {
      throw IllegalStateException("Downloaded media file is missing.")
    }
    if (inputFile.length() <= 0L) {
      throw IllegalStateException("Downloaded media file is empty.")
    }
    outputFile.parentFile?.mkdirs()
    if (outputFile.exists()) outputFile.delete()

    val extractor = MediaExtractor()
    val muxer = MediaMuxer(
      outputFile.absolutePath,
      MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4,
    )
    var started = false

    try {
      extractor.setDataSource(inputFile.absolutePath)
      val trackMap = mutableMapOf<Int, Int>()
      var maxInputSize = 0
      for (index in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(index)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
        if (!mime.startsWith("video/") && !mime.startsWith("audio/")) continue
        extractor.selectTrack(index)
        val outputTrack = muxer.addTrack(format)
        trackMap[index] = outputTrack
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
          val size = format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
          if (size > maxInputSize) maxInputSize = size
        }
      }
      if (trackMap.isEmpty()) {
        throw IllegalStateException("The downloaded media has no audio or video track.")
      }

      // HLS fragments often keep the stream's original timeline, so the first
      // sample can sit far from zero (for example ~62s into a Twitch VOD).
      // Rebase everything to the first sample while keeping all tracks
      // together so audio and video stay in sync.
      val baseTimeUs = extractor.sampleTime
      if (baseTimeUs < 0) {
        throw IllegalStateException("The downloaded media has no samples to save.")
      }

      muxer.start()
      started = true
      val bufferSize = maxOf(4 shl 20, maxInputSize + 4096)
      val buffer = ByteBuffer.allocateDirect(bufferSize)
      val info = MediaCodec.BufferInfo()
      var wroteSample = false

      while (extractor.sampleTime >= 0) {
        val inputTrack = extractor.sampleTrackIndex
        val outputTrack = trackMap[inputTrack]
        if (outputTrack == null) {
          if (!extractor.advance()) break
          continue
        }
        val sampleTimeUs = extractor.sampleTime
        buffer.clear()
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) break
        info.offset = 0
        info.size = size
        info.presentationTimeUs = (sampleTimeUs - baseTimeUs).coerceAtLeast(0L)
        info.flags = extractor.sampleFlags
        muxer.writeSampleData(outputTrack, buffer, info)
        wroteSample = true
        if (!extractor.advance()) break
      }

      if (!wroteSample) {
        throw IllegalStateException("The downloaded media has no samples to save.")
      }
    } finally {
      if (started) runCatching { muxer.stop() }
      runCatching { muxer.release() }
      runCatching { extractor.release() }
    }

    if (!outputFile.exists() || outputFile.length() <= 0L) {
      throw IllegalStateException("Couldn't finalize the downloaded media file.")
    }
  }
}
