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
 * Combines a video-only MP4 track and a separate audio MP4/M4A track into a
 * single MP4 without re-encoding. Used for YouTube adaptive streams (and other
 * DASH sources such as Reddit) that no longer expose muxed files.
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
      muxer.start()

      fun maxInputSize(format: MediaFormat): Int =
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
          format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE).coerceAtLeast(0)
        } else {
          0
        }
      val bufferSize = maxOf(1 shl 20, maxInputSize(videoFormat), maxInputSize(audioFormat))
      val buffer = ByteBuffer.allocateDirect(bufferSize)
      val info = MediaCodec.BufferInfo()

      var videoDone = false
      var audioDone = false
      while (!videoDone || !audioDone) {
        if (!videoDone && videoExtractor.sampleTime < 0) videoDone = true
        if (!audioDone && audioExtractor.sampleTime < 0) audioDone = true
        if (videoDone && audioDone) break

        val videoTime = if (videoDone) Long.MAX_VALUE else videoExtractor.sampleTime
        val audioTime = if (audioDone) Long.MAX_VALUE else audioExtractor.sampleTime
        val useVideo = videoTime <= audioTime
        val extractor = if (useVideo) videoExtractor else audioExtractor

        buffer.clear()
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) {
          if (useVideo) videoDone = true else audioDone = true
          continue
        }
        info.offset = 0
        info.size = size
        info.presentationTimeUs = extractor.sampleTime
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
}
