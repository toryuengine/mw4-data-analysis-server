// 総当たりを画面とは別のスレッドで動かす（計算中も画面が固まらない）
import { rankCustoms } from "./core.js";

self.onmessage = ({ data: { data, weapon, options, labels } }) => {
  try {
    const result = rankCustoms(data, weapon, {
      ...options,
      label: (key) => labels[key] || key,
      onProgress: (pass, done, total) => self.postMessage({ progress: { pass, done, total } }),
    });
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
