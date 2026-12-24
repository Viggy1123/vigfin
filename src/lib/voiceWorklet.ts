import { Reserve, Shrink } from './voiceCodec';

// Runs on the browser's sound thread. See voice.ts.

declare const sampleRate: number;
declare function registerProcessor(name: string, p: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

/** The microphone, cut into frames for sending. */
class Take extends AudioWorkletProcessor {
  private shrink = new Shrink(sampleRate, (f) => this.port.postMessage(f, [f.buffer]));
  process([input]: Float32Array[][]) {
    if (input[0]?.length) this.shrink.push(input[0]);
    return true;
  }
}

/** One other person, from the frames that arrived. Ends with the message "stop". */
class Give extends AudioWorkletProcessor {
  private reserve = new Reserve();
  private on = true;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Float32Array | 'stop'>) => {
      if (e.data === 'stop') this.on = false;
      else this.reserve.push(e.data);
    };
  }
  process(_: unknown, [output]: Float32Array[][]) {
    this.reserve.pull(output[0], sampleRate);
    for (let i = 1; i < output.length; i++) output[i].set(output[0]);
    return this.on;
  }
}

registerProcessor('take', Take);
registerProcessor('give', Give);
