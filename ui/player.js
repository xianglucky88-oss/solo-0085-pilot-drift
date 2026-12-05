import { writeWave } from '../domain/wave-write.js';

export function audioPlayer(element) {
  let url, rate = 0;
  return {
    async play(samples, sampleRate) {
      element.pause();
      if (url) URL.revokeObjectURL(url);
      rate = sampleRate;
      url = URL.createObjectURL(new Blob([writeWave(sampleRate, [samples])], { type: 'audio/wav' }));
      element.src = url;
      await element.play();
    },
    // 播放器就绪时才能定位；正在听的原声不带校速时基，仍可正常播放。
    seek(seconds) {
      if (!url) return;
      try { element.currentTime = Math.max(0, seconds); } catch { /* 尚未载入 */ }
    },
    position() {
      return (element.currentTime || 0) * rate;
    },
    clear() {
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      rate = 0;
    },
  };
}
