import { createTranslator } from '../runtime';

// Comparing the saved score with the archived scan result
export const t = createTranslator({
  'Changes from the scan result': '与扫描结果的差异',
  'This comparison checks MIDI note numbers, not how notes are spelled. Check the original page to decide which note is correct.':
    '这里对比的是 MIDI 音符编号，不区分同一音高的不同写法。请对照原稿判断哪个音是对的。',
  'Comparing with the scan result…': '正在与扫描结果比对…',
  'Could not read the scan result. Your edits are unchanged.': '未能读取扫描结果。你对乐谱的修改仍然保留。',
  'Retry comparison': '重新比对',
  'The scan result is no longer available, so changes cannot be compared. You can still practice and export the saved score.':
    '识别结果已不可用，无法比对差异。仍可继续练习并导出已保存的乐谱。',
  'No pitch differences from the scan result ({count} notes compared).':
    '与识别结果相比没有音高差异（已比对 {count} 个音）。',
  '{count} notes were not compared because their position or length differs from the scan result.':
    '有 {count} 个音的位置或时值与识别结果不同，未参与比对。',
  'Pitch differences from the scan result: {count}': '音高与识别结果不同：{count} 处',
  'Measure {measure} · beat {beat} · {part}': '第 {measure} 小节 · 第 {beat} 拍 · {part}',
  'Scan {scan} → current {current}': '识别 {scan} → 当前 {current}',
  Locate: '定位',
  'Locate in measure {measure}: {note}': '定位到第 {measure} 小节：{note}',
  'Restore {pitch}': '恢复为 {pitch}',
  'Restore {pitch} in measure {measure}, beat {beat}': '把第 {measure} 小节第 {beat} 拍恢复为 {pitch}',
  'Pages of differences': '差异分页',
  'Previous differences': '上一组差异',
  'Next differences': '下一组差异',
  'Showing differences {from}–{to} of {total}': '显示第 {from}–{to} 处差异，共 {total} 处',
  'Current pitch': '当前音高',
  'Scan result pitch': '识别结果音高',
  'Restored the scan pitch {newPitch} (was {oldPitch}) in measure {measure}. You can undo this.':
    '已把第 {measure} 小节的 {oldPitch} 恢复为识别音高 {newPitch}，可撤销。',
});
