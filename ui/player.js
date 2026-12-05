import { writeWave } from '../domain/wave-write.js';

export function audioPlayer(element) {
  let url;
  function show(samples, rate) {
    element.pause();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([writeWave(rate, [samples])], { type: 'audio/wav' }));
    element.src = url;
  }
  return {
    async play(samples, rate) {
      show(samples, rate);
      await element.play();
    },
    // 只复听指定样帧区间；subarray 与交付共用同一份节目样本，不重新生成数据。
    async playRange(samples, rate, startFrame, endFrame) {
      const start = Math.max(0, Math.floor(startFrame));
      const end = Math.min(samples.length, Math.floor(endFrame));
      if (end <= start) throw new Error('该区间没有可复听的节目样帧。');
      show(samples.subarray(start, end), rate);
      await element.play();
    },
    clear() {
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    },
  };
}
