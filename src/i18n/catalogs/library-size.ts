import { createTranslator } from '../runtime';

// Scores too large for the durable local library: practice-only status and MusicXML backup
export const t = createTranslator({
  'Practice only. Not saved to your library.': '仅限练习，未保存到谱库。',
  'This score is {size} MiB of MusicXML. The library saves up to {limit} MiB, so it cannot be kept there.':
    '这份乐谱的 MusicXML 有 {size} MiB，而谱库最多保存 {limit} MiB，所以无法存入谱库。',
  'You can keep practicing and editing here. Download the MusicXML now to keep this score and your corrections.':
    '你仍可在这里继续练习和修改。想留住这份乐谱和你的修改，请现在下载 MusicXML。',
  'The library still holds an earlier, smaller version of this score. It does not include your latest changes.':
    '谱库里仍是这份乐谱较早、较小的版本，不含你最新的修改。',
  'Download MusicXML backup': '下载 MusicXML 备份',
  'Downloaded {name}. This is a file copy; it does not change the library.':
    '已下载 {name}。这只是一份文件副本，不会改动谱库。',
  'Includes your corrections. Practice transposition is not applied.': '包含你的修改；不含练习时的移调。',
});
