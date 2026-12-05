/**
 * Getting audio in: recording from the microphone, and opening audio files.
 * Everything ends up as mono samples at 16 kHz, which is plenty for a voice
 * and keeps pitch tracking fast.
 */
import { audioContext } from './player';

export const ANALYSIS_RATE = 16000;

export interface Recording {
  samples: Float32Array;
  sampleRate: number;
}

export interface ActiveRecording {
  /**
   * Audio context time (in seconds) of the first recorded sample, once known.
   * Compare it with the time of the count-in clicks to line the two up.
   */
  startTime(): number | null;
  /** Stops recording and returns the audio. */
  stop(): Promise<Recording>;
  /** Stops recording and throws the audio away. */
  cancel(): void;
}

export class MicrophoneError extends Error {}

/** Starts recording from the microphone. The browser asks the user for permission first. */
export async function startRecording(): Promise<ActiveRecording> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError('This browser cannot record from a microphone here.');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // Speech clean-up features change the pitch and loudness of a sung
      // note, so they are turned off where the browser allows it.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    throw new MicrophoneError(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone access was not allowed. Allow it in the browser (the icon in the address bar), or open a recording file instead.'
        : name === 'NotFoundError'
          ? 'No microphone was found.'
          : 'The microphone could not be started.',
    );
  }

  const ctx = await audioContext();
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessorNode is old but works in every browser without loading
  // extra code files, which matters for the single-file version of the app.
  const bufferSize = 2048;
  const node = ctx.createScriptProcessor(bufferSize, 1, 1);
  const chunks: Float32Array[] = [];
  let first: number | null = null;
  node.onaudioprocess = (e) => {
    // This block of samples ended just now, so it started one block ago.
    if (first === null) first = ctx.currentTime - bufferSize / ctx.sampleRate;
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  };
  source.connect(node);
  // The node only runs while connected to the output; it outputs silence.
  node.connect(ctx.destination);

  const release = () => {
    node.onaudioprocess = null;
    source.disconnect();
    node.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };

  return {
    startTime: () => first,
    cancel: release,
    async stop() {
      release();
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const samples = new Float32Array(total);
      let pos = 0;
      for (const c of chunks) {
        samples.set(c, pos);
        pos += c.length;
      }
      return resample({ samples, sampleRate: ctx.sampleRate }, ANALYSIS_RATE);
    },
  };
}

/** Converts audio to another sample rate, using the browser's own (filtered) resampler. */
export async function resample(rec: Recording, rate: number): Promise<Recording> {
  if (rec.sampleRate === rate || rec.samples.length === 0) return rec;
  const ctx = await audioContext();
  const buffer = ctx.createBuffer(1, rec.samples.length, rec.sampleRate);
  buffer.copyToChannel(rec.samples as Float32Array<ArrayBuffer>, 0);
  return render(buffer, rate);
}

async function render(buffer: AudioBuffer, rate: number): Promise<Recording> {
  const length = Math.max(1, Math.ceil(buffer.duration * rate));
  const offline = new OfflineAudioContext(1, length, rate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  // A one-channel destination mixes stereo files down to mono.
  src.connect(offline.destination);
  src.start();
  const out = await offline.startRendering();
  return { samples: out.getChannelData(0), sampleRate: rate };
}

/** Reads an audio file (such as a voice memo: .m4a, .mp3, .wav, .webm) into mono 16 kHz samples. */
export async function decodeAudioFile(file: Blob): Promise<Recording> {
  // An offline context reads the file without starting the sound output, so
  // this also works with no speakers, in a hidden window (Truly's voice memos).
  const ctx = new OfflineAudioContext(1, 1, 44100);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new MicrophoneError('This file could not be read as audio. Try a .wav, .mp3 or .m4a file.');
  }
  return render(buffer, ANALYSIS_RATE);
}

let playing: AudioBufferSourceNode | null = null;

/** Plays a recording, from `from` seconds, at `speed` (0.5 is half speed, lower in pitch too). */
export async function playRecording(
  rec: Recording,
  from = 0,
  speed = 1,
  onEnd?: () => void,
  /** Repeat this stretch, in seconds of the recording, until stopped. */
  loop?: { start: number; end: number },
  /** Audio context time to start at, to line up with notes or clicks started at the same time. */
  at?: number,
): Promise<void> {
  stopRecordingPlayback();
  const ctx = await audioContext();
  const buffer = ctx.createBuffer(1, rec.samples.length, rec.sampleRate);
  buffer.copyToChannel(rec.samples as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = speed;
  if (loop) {
    src.loop = true;
    src.loopStart = Math.max(0, loop.start);
    src.loopEnd = loop.end;
  }
  src.connect(ctx.destination);
  src.onended = () => {
    if (playing === src) playing = null;
    onEnd?.();
  };
  src.start(at ?? ctx.currentTime + 0.02, Math.max(0, from));
  playing = src;
}

export function stopRecordingPlayback(): void {
  const p = playing;
  playing = null;
  if (p) {
    p.onended = null;
    p.stop();
  }
}

/** Time in seconds of the first sound louder than `threshold`, for clips with silence at the start. */
export function firstSound(rec: Recording, threshold = 0.02): number {
  const block = Math.round(rec.sampleRate * 0.01);
  for (let start = 0; start + block <= rec.samples.length; start += block) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += rec.samples[i] * rec.samples[i];
    if (Math.sqrt(sum / block) > threshold) return start / rec.sampleRate;
  }
  return 0;
}
