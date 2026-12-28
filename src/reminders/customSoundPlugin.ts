import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface CustomSoundPluginInterface {
  ensureSilentChannel(): Promise<{ ok: boolean }>;
  startRecording(): Promise<{ started: boolean }>;
  cancelRecording(): Promise<{ canceled: boolean }>;
  stopRecording(options: {
    soundId: string;
    name: string;
  }): Promise<{
    channelId: string;
    contentUri: string;
    durationSec: number;
  }>;
  registerCustomSound(options: {
    soundId: string;
    name: string;
    mimeType: string;
    base64Data: string;
  }): Promise<{
    channelId: string;
    contentUri: string;
  }>;
  removeCustomSound(options: {
    channelId?: string;
    contentUri?: string;
  }): Promise<{ removed: boolean }>;
  playUri(options: { contentUri: string }): Promise<{ playing: boolean }>;
  stopAudio(): Promise<{ stopped: boolean }>;
  addListener(
    eventName: 'audioEnded',
    listenerFunc: (event: { contentUri: string }) => void
  ): Promise<PluginListenerHandle>;
}

export const CustomSound = registerPlugin<CustomSoundPluginInterface>('CustomSound');
