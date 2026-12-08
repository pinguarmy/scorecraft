type Locale = 'en' | 'zh-CN';
type Slot = 'number' | 'pages' | 'range' | 'detail' | 'meter';
type Entry = readonly [english: string, chinese: string, slot?: Slot];

// The Chinese templates also identify messages in jobs saved before English became the default.
const catalog = {
  invalidZip: ['invalid zip data', '识别档案不是有效的 ZIP 文件。'],
  invalidArchive: ['The recognition archive is invalid.', '识别档案无效。'],
  missingPageCount: ['The recognition archive has no page count.', '识别档案缺少页数信息。'],
  unsafeXml: ['The recognition archive contains unsafe XML.', '识别档案含不安全 XML。'],
  invalidXml: ['The recognition archive contains invalid XML.', '识别档案 XML 无效。'],
  invalidPageCount: [
    'The recognition archive has an invalid page count or fewer than two pages.',
    '识别档案页数无效或不足两页。',
  ],
  cancelled: [
    'Recognition stopped because the app closed. Your original file is still available.',
    '应用关闭，识别已取消。原始文件仍保留。',
  ],
  timeout: [
    'Audiveris timed out and was stopped. Time limit (seconds): {value}.',
    'Audiveris 超时，已终止进程。限时 {value} 秒。',
    'number',
  ],
  spawn: ['Could not start Audiveris: {value}', '无法启动 Audiveris：{value}', 'detail'],
  tooManyFiles: ['Audiveris produced too many output files.', 'Audiveris 输出文件过多。'],
  noStaffPage: [
    'Audiveris found no regularly spaced staff lines on page {value}. It may be a cover or blank page. Remove the cover or upload only the score pages. No complete result was exported. Your original file is still available.',
    '第 {value} 页未找到规律的五线谱，可能是封面或空白页。请移除封面或仅上传乐谱页。此次没有导出完整识别结果，原始文件仍保留。',
    'number',
  ],
  noStaffPages: [
    'Audiveris found no regularly spaced staff lines on pages {value}. They may be covers or blank pages. Remove the cover or upload only the score pages. No complete result was exported. Your original file is still available.',
    '第 {value} 页未找到规律的五线谱，可能是封面或空白页。请移除封面或仅上传乐谱页。此次没有导出完整识别结果，原始文件仍保留。',
    'pages',
  ],
  noStaff: [
    'Audiveris found no regularly spaced staff lines on some pages. They may be covers or blank pages. Remove the cover or upload only the score pages. No complete result was exported. Your original file is still available.',
    '部分页面未找到规律的五线谱，可能是封面或空白页。请移除封面或仅上传乐谱页。此次没有导出完整识别结果，原始文件仍保留。',
  ],
  memory: [
    'The recognition engine ran out of memory and could not export a complete result. Split long scores into smaller files and try again. Your original file is still available.',
    '本机识谱引擎内存不足，未导出完整结果。请将长谱拆成较小的文件后重试，原始文件仍保留。',
  ],
  ocrFailure: [
    'Text recognition failed. Run npm run doctor -- --ocr-smoke to check the OCR model. No complete result was exported.',
    '文字识别模型未能正常工作。请运行 npm run doctor -- --ocr-smoke 检查；本次未导出完整识别结果。',
  ],
  analysis: [
    'Audiveris could not analyze the layout or rhythm, so it did not export a complete result. Image clarity is not necessarily the cause. Your original file and diagnostic log are still available.',
    'Audiveris 排版或节奏分析失败，未导出完整结果。这不代表图片一定不清晰；原始文件和详细诊断日志仍保留。',
  ],
  analysisPage: [
    'Audiveris could not analyze the layout or rhythm on page {value}, so it did not export a complete result. Image clarity is not necessarily the cause. Your original file and diagnostic log are still available.',
    'Audiveris 第 {value} 页的排版或节奏分析失败，未导出完整结果。这不代表图片一定不清晰；原始文件和详细诊断日志仍保留。',
    'number',
  ],
  recognitionFailed: [
    'Audiveris could not finish recognition (exit code {value}). Your original file and diagnostic log are still available. Check the file format or try again later.',
    'Audiveris 未能完成识别，退出码 {value}。原始文件和详细诊断日志仍保留；请检查文件格式或稍后重试。',
    'number',
  ],
  helpFailed: [
    'Audiveris did not return its batch help (exit code {value}).',
    'batch 帮助未成功返回，退出码 {value}',
    'number',
  ],
  missingModel: [
    'The English OCR model is unavailable. Run npm run setup:omr -- --ocr-only.',
    '缺少可用的英文文字识别模型，请运行 npm run setup:omr -- --ocr-only。',
  ],
  missingVersion: ['The bundled recognition engine did not report its version.', '内置识谱引擎未能返回版本。'],
  bundledReady: [
    'Bundled Audiveris is ready. Files stay on this device during recognition.',
    '内置 Audiveris 可用；识别文件不会上传到外部服务。',
  ],
  localReady: [
    'Local Audiveris batch mode is ready. Files stay on this device during recognition.',
    '本机 Audiveris batch 可用；识别文件不会上传到外部服务。',
  ],
  bundledUnavailable: [
    'The bundled recognition engine could not start. Reinstall ScoreCraft.',
    '内置识谱引擎未能启动。请重新安装 ScoreCraft。',
  ],
  unavailable: [
    'Audiveris is unavailable. Run npm run setup:omr, then npm run doctor, or set AUDIVERIS_BIN to an executable.',
    'Audiveris 不可用。请运行 npm run setup:omr，再运行 npm run doctor；或设置 AUDIVERIS_BIN 为可执行文件。',
  ],
  skipUnsafe: [
    'Could not verify the page count. It is not safe to skip the first page.',
    '无法确认原稿页数，不能安全跳过第一页。',
  ],
  rangeUnsafe: ['The selected PDF page range is invalid.', '所选的 PDF 页码范围无效。'],
  selectedPage: [
    'This scan used only page {value} of the original PDF. The full PDF is still available.',
    '本次仅识别原 PDF 的第 {value} 页。完整 PDF 仍可查看。',
    'number',
  ],
  selectedRange: [
    'This scan used only pages {value} of the original PDF. The full PDF is still available.',
    '本次仅识别原 PDF 的第 {value} 页。完整 PDF 仍可查看。',
    'range',
  ],
  autoSkip: [
    'Automatically skipped page 1 because it contains no detectable staff lines. Only pages 2–{value} were exported. Your original file is intact. Check that page 1 is a cover or blank page.',
    '已自动跳过未检测到五线谱的第 1 页，仅导出已完成识别的第 2–{value} 页。完整原稿保留，请对照原稿确认第一页确为封面或空白页。',
    'number',
  ],
  manualSkip: [
    'Skipped page 1 at your request. Only pages 2–{value} were processed. Your original file is intact. Check that page 1 has no music you want to practice.',
    '已按你的选择跳过原稿第 1 页，仅处理第 2–{value} 页。原稿完整保留；请确认第一页没有需要练习的乐谱。',
    'number',
  ],
  pageLeftOut: [
    'Audiveris could not finish page {value}, so it was left out. The score skips the measures on that page. Check the result against the original.',
    '第 {value} 页未能完成识别，已略过。乐谱缺少该页的小节，请对照原稿检查。',
    'number',
  ],
  pagesLeftOut: [
    'Audiveris could not finish pages {value}, so they were left out. The score skips the measures on those pages. Check the result against the original.',
    '第 {value} 页未能完成识别，已略过。乐谱缺少这些页的小节，请对照原稿检查。',
    'pages',
  ],
  pageReread: [
    'Audiveris stopped partway through page {value}, so it read that page again on its own at another resolution. Check that page closely against the original.',
    '第 {value} 页首次识别中途停止，已单独以其他分辨率重新识别。请对照原稿仔细检查该页。',
    'number',
  ],
  pagesReread: [
    'Audiveris stopped partway through pages {value}, so it read each of them again on its own at another resolution. Check those pages closely against the original.',
    '第 {value} 页首次识别中途停止，已逐页以其他分辨率重新识别。请对照原稿仔细检查这些页。',
    'pages',
  ],
  pageNoStaves: [
    'Page {value} has no staff lines Audiveris could find, so it was skipped. Check that it is a cover, text or blank page.',
    '第 {value} 页未检测到五线谱，已跳过。请确认该页为封面、文字页或空白页。',
    'number',
  ],
  pagesNoStaves: [
    'Pages {value} have no staff lines Audiveris could find, so they were skipped. Check that they are cover, text or blank pages.',
    '第 {value} 页未检测到五线谱，已跳过。请确认这些页为封面、文字页或空白页。',
    'pages',
  ],
  readAgain: [
    'Many measures of the first reading did not add up to their time signature, so ScoreCraft read the scan again at other resolutions and kept, page by page, the reading whose measures add up best. Check the result against the original.',
    '首次识别中许多小节的时值与拍号不符，已改用其他分辨率重新识别，并逐页保留时值最吻合的结果。请对照原稿校对。',
  ],
  partsJoined: [
    'Parts that changed name or layout between systems were joined into {value} parts. Check that each part follows the right staff in the original.',
    '各行谱表之间名称或版式变化的声部已合并为 {value} 个声部。请对照原稿确认每个声部对应正确的谱表。',
    'number',
  ],
  noMeter: [
    'No time signature was recognized. Enter the one from the original under Time signature correction in Review and original.',
    '未识别到拍号。请在“校对与原稿”的“拍号校正”中填写原稿拍号。',
  ],
  meterRepaired: [
    'The notes did not fit the recognized time signature, so ScoreCraft used {value} where they agreed on it. Check it against the original under Time signature correction in Review and original.',
    '识别出的拍号与音符不符，已在音符一致的段落改用 {value}。请在“校对与原稿”的“拍号校正”中对照原稿确认。',
    'meter',
  ],
  meterInferred: [
    'No time signature was recognized, so ScoreCraft used {value}, which the measure lengths agree on. Check it against the original under Time signature correction in Review and original.',
    '未识别到拍号，已按小节长度设为 {value}。请在“校对与原稿”的“拍号校正”中对照原稿确认。',
    'meter',
  ],
  noExport: [
    'Audiveris did not export MusicXML. Use a clear, complete scan of a printed score. Handwritten music and complex layouts may not be recognized.',
    'Audiveris 未导出 MusicXML。请使用清晰、完整的印刷乐谱；手写谱和复杂版面可能无法识别。',
  ],
  proofread: [
    'Music recognition can misread pitches, rhythms, time signatures, and voices. Check the result against the original score before practicing.',
    '光学识谱可能误读音高、节奏、拍号和声部。请对照原谱校对后练习。',
  ],
  ocrWarning: [
    'Text recognition failed. Titles, part names, lyrics, and tempo text may be missing. Run npm run doctor -- --ocr-smoke to check the OCR model.',
    '文字识别模型未能正常工作，曲名、声部名、歌词和速度文字可能缺失。请运行 npm run doctor -- --ocr-smoke 检查。',
  ],
  tempoWarning: [
    'The engine could not export some tempo text or metronome marks. Set the tempo from the original score rather than relying on the recognized value.',
    '引擎未能导出部分速度文字或节拍器记号，不能把识别结果中的速度视为原谱速度，请对照原稿设置。',
  ],
  exportWarning: [
    'The engine reported an internal error during export. Some markings may be missing. Check each page against the original before using the result.',
    '引擎在导出时报告了内部异常，部分谱面记号可能缺失。请逐页对照原稿，不要将此结果视为完整准确转录。',
  ],
} as const satisfies Record<string, Entry>;

type Key = keyof typeof catalog;
type DynamicKey = { [K in Key]: (typeof catalog)[K] extends readonly [string, string, Slot] ? K : never }[Key];
export function engineMessage(key: Exclude<Key, DynamicKey>): string;
export function engineMessage(key: DynamicKey, value: number | string): string;
export function engineMessage(key: Key, value?: number | string): string {
  return catalog[key][0].replace('{value}', () => String(value));
}

function renderKnown(message: string, entry: Entry, locale: Locale): string | undefined {
  const target = locale === 'en' ? 0 : 1;
  for (const source of [0, 1] as const) {
    const template = entry[source];
    const slot = entry[2];
    if (!slot) {
      if (message === template) return entry[target];
      continue;
    }
    const [prefix, suffix] = template.split('{value}');
    if (!message.startsWith(prefix) || !message.endsWith(suffix)) continue;
    let value = message.slice(prefix.length, message.length - suffix.length);
    if (slot === 'number' && !/^-?\d+$/.test(value)) continue;
    if (slot === 'range' && !/^\d+–\d+$/.test(value)) continue;
    if (slot === 'meter' && !/^\d+\/\d+$/.test(value)) continue;
    if (slot === 'pages') {
      const separator = source === 0 ? ', ' : '、';
      const pages = value.split(separator);
      if (pages.length < 2 || !pages.every((page) => /^\d+$/.test(page))) continue;
      value = pages.join(target === 0 ? ', ' : '、');
    }
    // A subprocess error can contain a filename. Preserve it as supplied.
    return entry[target].replace('{value}', () => value);
  }
  return undefined;
}

export function isEngineSkipWarning(message: string): boolean {
  return [catalog.manualSkip, catalog.autoSkip].some((entry) => renderKnown(message, entry, 'en') !== undefined);
}

function localizeDetail(message: string, locale: Locale): string {
  for (const entry of Object.values(catalog)) {
    const result = renderKnown(message, entry, locale);
    if (result !== undefined) return result;
  }
  return message;
}

export function localizeEngineMessage(message: string, locale: Locale): string {
  // A source installation appends its failed probe to the setup instructions.
  for (const [prefix, separator] of [
    [catalog.unavailable[0], ' '],
    [catalog.unavailable[1], ''],
  ] as const) {
    if (message.startsWith(prefix + separator) && message.length > prefix.length + separator.length) {
      const detail = message.slice(prefix.length + separator.length);
      return locale === 'en'
        ? `${catalog.unavailable[0]} ${localizeDetail(detail, locale)}`
        : `${catalog.unavailable[1]}${localizeDetail(detail, locale)}`;
    }
  }
  return localizeDetail(message, locale);
}
