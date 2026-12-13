import { AudioPlayer, type AudioPlayerStatus } from "app-l3uikit";

export type { AudioPlayerStatus };

export function createAudioPlayer(): AudioPlayer {
  return new AudioPlayer();
}
