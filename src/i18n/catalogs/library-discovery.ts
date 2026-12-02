import { createTranslator } from '../runtime';

// Finding a saved score in a growing library
export const t = createTranslator({
  'Find a score': '查找乐谱',
  'Search by title, composer or file name': '按曲名、作曲者或文件名搜索',
  'Showing {shown} of {total} scores': '显示 {shown} / {total} 份乐谱',
  'No score matches “{query}”.': '没有找到与“{query}”相符的乐谱。',
  'Clear search': '清除搜索',
  'Last opened': '上次打开',
  'Resume practice': '继续练习',
  'Saved practice · {tempo} BPM': '已保存的练习 · {tempo} BPM',
  'Saved practice · {tempo} BPM · loop measures {start}–{end}':
    '已保存的练习 · {tempo} BPM · 循环第 {start}–{end} 小节',
});
