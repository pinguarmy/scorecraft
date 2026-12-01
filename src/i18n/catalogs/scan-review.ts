import { createTranslator } from '../runtime';

// Comparing the saved score with the archived scan result
export const t = createTranslator({
  'Changes from the scan result': '与扫描结果的差异',
  'Compares the saved MusicXML with the recognition result kept on this computer, not with the original page image. Undo history ends when you reopen a score; these restore buttons stay available.':
    '把已保存的 MusicXML 与本机保留的识别结果逐音比对，不比对原图页面。重新打开乐谱后撤销记录会清空，但下面的恢复按钮仍可使用。',
  'Comparing with the scan result…': '正在与扫描结果比对…',
  'The scan result is no longer available, so changes cannot be compared. You can still practice and export the saved score.':
    '识别结果已不可用，无法比对差异。仍可继续练习并导出已保存的乐谱。',
  'No pitch differences from the scan result ({count} notes compared).':
    '与识别结果相比没有音高差异（已比对 {count} 个音）。',
  '{count} notes were not compared because their position or length differs from the scan result.':
    '有 {count} 个音的位置或时值与识别结果不同，未参与比对。',
  'Pitch differences from the scan result: {count}': '音高与识别结果不同：{count} 处',
  'Measure {measure} · beat {beat} · {part}': '第 {measure} 小节 · 第 {beat} 拍 · {part}',
  'Scan {scan} → saved {saved}': '识别 {scan} → 已存 {saved}',
  'Restore {pitch}': '恢复为 {pitch}',
  'Restore {pitch} in measure {measure}, beat {beat}': '把第 {measure} 小节第 {beat} 拍恢复为 {pitch}',
  '{count} more differences are not listed here.': '另有 {count} 处差异未在此列出。',
  'Current pitch': '当前音高',
  'Scan result pitch': '识别结果音高',
  'Restored the scan pitch {newPitch} (was {oldPitch}) in measure {measure}. You can undo this.':
    '已把第 {measure} 小节的 {oldPitch} 恢复为识别音高 {newPitch}，可撤销。',
});
