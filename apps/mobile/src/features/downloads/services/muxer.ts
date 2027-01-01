import { requireOptionalNativeModule } from "expo";

interface YoinkMuxerNativeModule {
  mux(
    videoPath: string,
    audioPath: string,
    outputPath: string,
  ): Promise<string>;
  remux(inputPath: string, outputPath: string): Promise<string>;
}

const nativeMuxer =
  requireOptionalNativeModule<YoinkMuxerNativeModule>("YoinkMuxer");

export async function muxVideoAudio(
  videoPath: string,
  audioPath: string,
  outputPath: string,
): Promise<void> {
  if (!nativeMuxer) {
    throw new Error(
      "Combining separate video and audio tracks is not supported on this device.",
    );
  }
  await nativeMuxer.mux(videoPath, audioPath, outputPath);
}

export async function remuxMedia(
  inputPath: string,
  outputPath: string,
): Promise<void> {
  if (!nativeMuxer) {
    throw new Error(
      "Converting downloaded streams is not supported on this device.",
    );
  }
  await nativeMuxer.remux(inputPath, outputPath);
}
