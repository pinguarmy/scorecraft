import type { RequestHandler, Response } from 'express';
import { resolveLocale } from '../src/i18n/runtime.js';
import type { EngineHealth } from './engine.js';

export type Locale = 'en' | 'zh-CN';

// The worker, command line and persisted job records use English. Only the HTTP response chooses a language,
// so one client can poll a job in Chinese while another reads it in English. {value} is a number, page list
// or subprocess detail filled in by the caller.
const catalog = {
  serviceClosing: ['The service is shutting down.', '服务正在关闭。'],
  confirmRetryPages: [
    'Choose to skip page 1 or enter a first and last PDF page as whole numbers, in order, starting at 1.',
    '请选择跳过第 1 页，或按顺序输入 PDF 的起止页码（从 1 开始的整数）。',
  ],
  waitForJob: ['Wait for the original job to finish before retrying.', '请等待原任务结束后再重试。'],
  queueFull: ['The local job queue is full. Try again later.', '本机任务已满，请稍后重试。'],
  queueRetention: [
    'The local job queue is full. Try again later. Jobs are kept for {value} days. To clear .data/jobs manually, stop the service first.',
    '本机任务已满，请稍后重试。任务保存 {value} 天；可在关闭服务后清理 .data/jobs。',
  ],
  missingOriginal: ['Cannot retry because the original scan is missing.', '完整原稿不存在，不能重试。'],
  retryPdf: ['Skipping the cover requires a valid multipage PDF.', '跳过封面重试仅支持有效的多页 PDF。'],
  retryRangePdf: ['Choosing pages requires a retained PDF.', '只能为仍保留原稿的 PDF 选择页码。'],
  retryRangeCountUnknown: [
    'Could not verify the page count of the original PDF. Check that it opens without a password before trying again.',
    '无法确认原 PDF 的总页数。请先确认该文件无需密码即可打开，再重试。',
  ],
  retryRangeBounds: [
    'This PDF has {value} pages. Choose a first and last page between 1 and {value}.',
    '这份 PDF 共 {value} 页。请输入 1 至 {value} 之间的起止页码。',
  ],
  engineUnavailable: ['The local recognition engine is unavailable.', '本机识谱引擎不可用。'],
  desktopIncomplete: [
    'The bundled recognition engine is incomplete. Please reinstall ScoreCraft.',
    '内置识谱组件不完整。请重新安装 ScoreCraft。',
  ],
  retryArchive: [
    'Cannot safely read the page count from the recognition archive. Remove the cover and upload the file again. The original job is still available.',
    '无法安全读取原识别档案的页数。请移除封面后重新上传，原任务仍保留。',
  ],
  deletingRetry: ['This job is being deleted. Try again later.', '任务正在删除，请稍后重试。'],
  noOriginal: [
    'The original scan is missing. You can still open the recognition result.',
    '原始扫描文件不存在，仍可打开已有识别结果。',
  ],
  invalidOriginalSize: ['The original scan has an invalid file size.', '原始扫描文件大小无效。'],
  unsafeOriginal: ['The original scan is missing or its path is unsafe.', '原始扫描文件不存在或路径不安全。'],
  activeJob: [
    'Wait for recognition to finish before deleting this job.',
    '正在排队或识别的任务不能删除，请等待识别结束。',
  ],
  noJob: ['Job not found.', '任务不存在。'],
  busyJob: ['This job is being read or deleted. Try again later.', '任务正在读取或删除，请稍后重试。'],
  deleteFailed: [
    'Could not delete the job. The job record was kept. Check the file permissions and job directory.',
    '删除失败，任务记录已保留。请检查文件权限或任务目录是否被更改。',
  ],
  incomplete: ['Recognition has not finished.', '识别尚未完成。'],
  deleting: ['This job is being deleted.', '任务正在删除。'],
  outputPath: ['Invalid output path.', '输出路径无效。'],
  outputFile: ['Invalid output file.', '输出文件无效。'],
  uploadTypes: ['Only PDF, PNG and JPEG files are supported.', '只支持 PDF、PNG 和 JPEG 文件。'],
  installEngine: ['Run npm run setup:omr to install Audiveris.', '请运行 npm run setup:omr 安装 Audiveris。'],
  selectFile: [
    'Choose a PDF, PNG or JPEG and upload it using the file field.',
    '请选择一个 PDF、PNG 或 JPEG，上传字段名为 file。',
  ],
  invalidFile: [
    'The contents do not match the file format. Upload a valid PDF, PNG or JPEG.',
    '文件内容与格式不符，请上传有效的 PDF、PNG 或 JPEG。',
  ],
  noLicense: ['The local license file is unavailable.', '本地许可证文件尚未提供。'],
  sourceUnavailable: ['The source archive is unavailable.', '源码包暂不可用。'],
  sourceNotBuilt: [
    'The local source archive has not been built. Ask the maintainer of this installation for the complete corresponding source.',
    '本地源码包尚未生成。请向本机安装维护者获取完整对应源码。',
  ],
  invalidMetadata: ['Score information is too long or contains invalid characters.', '曲目信息过长或含无效字符。'],
  fullScore: ['Provide the complete score.', '请提供完整曲目。'],
  mismatchedId: ['The score ID does not match the request.', '曲目编号与请求不一致。'],
  emptyXml: ['Score XML cannot be empty.', '乐谱 XML 不能为空。'],
  xmlSize: ['Score XML exceeds the 8 MiB save limit.', '乐谱 XML 超过 8 MiB 保存上限。'],
  xmlEntities: ['Cannot save XML containing a DTD or entity declaration.', '不能保存含 DTD 或实体声明的 XML。'],
  invalidOpened: ['Invalid last-opened time.', '打开时间无效。'],
  sessionSize: ['Practice settings are too large.', '练习设置过大。'],
  untitled: ['Untitled score', '未命名乐谱'],
  invalidScanId: ['Invalid scan job ID.', '扫描任务编号无效。'],
  localScoreFile: ['Invalid local score file.', '本地曲目文件无效。'],
  localScoreId: ['Invalid local score ID.', '本地曲目编号无效。'],
  localScoreName: ['The local score filename does not match its ID.', '本地曲目文件名不匹配。'],
  localScoreTime: ['Invalid local score timestamp.', '本地曲目时间无效。'],
  invalidScoreId: ['Invalid score ID.', '曲目编号无效。'],
  scoreNotFound: ['Saved score not found.', '已保存曲目不存在。'],
  sessionFields: ['Provide both session and opened.', '请提供 session 和 opened。'],
  notScoreFile: ['The destination is not a score file.', '目标不是曲目文件。'],
  saveFullFirst: ['Saved score not found. Save the complete score first.', '已保存曲目不存在，请先保存完整乐谱。'],
  existingScore: [
    'This score is already saved. Migration will not overwrite the local version.',
    '曲目已经保存，迁移不会覆盖本机版本。',
  ],
  sessionConflict: [
    'Another window updated these practice settings. The newer settings were kept.',
    '练习设置版本冲突：已被其他窗口更新，未覆盖较新内容。',
  ],
  scoreConflict: [
    'Another window updated this score. The newer version was kept.',
    '乐谱版本冲突：已被其他窗口更新，未覆盖较新版本。',
  ],
  saveLimit: [
    'The save request is too large. The limit is 10 MiB for a complete score and 128 KiB for practice settings.',
    '保存请求超过大小上限。完整曲目最多 10 MiB，练习设置最多 128 KiB。',
  ],
  invalidJson: ['The save request is not valid JSON.', '保存请求不是有效 JSON。'],
  libraryFailure: [
    'Cannot read or write the local score library. Check the directory permissions. Your existing scores are kept.',
    '无法读写本机曲目库，请检查目录权限；原曲目不会被清除。',
  ],
  localOnly: ['Only local requests are allowed.', '仅允许本机访问。'],
  otherSite: ['Other websites cannot access the local recognition service.', '拒绝其他网站访问本机识谱服务。'],
  crossSite: ['Cross-site requests are not allowed.', '拒绝跨站请求。'],
  recognitionFailed: ['Recognition failed.', '识别失败。'],
  uploadLimit: ['The file exceeds the {value} MB upload limit.', '文件超过上限 {value} MB。'],
  interrupted: [
    'The service restarted and interrupted recognition. Import the file again.',
    '服务已重启，识别任务中断。请重新导入。',
  ],
  localProject: ['[local project]', '[本机项目]'],
  archivedScan: ['Archived scan', '历史扫描'],
  outsideRoot: ['The local job path is outside the allowed directory.', '本地任务路径越界。'],
  rootChanged: ['The job root directory has changed.', '任务根目录已改变。'],
  symlink: ['Symbolic links are not allowed in job paths.', '拒绝访问符号链接任务路径。'],
  projectRoot: ['The job directory must be inside the project directory.', '任务目录必须位于项目目录内。'],
  notDirectory: ['The job path is not a directory.', '任务路径不是目录。'],
  invalidJobId: ['Invalid job ID.', '无效任务编号。'],
  outsideJob: ['The job path is outside the allowed directory.', '任务路径越界。'],
  invalidJobDir: ['Invalid job directory.', '任务目录无效。'],
  originalPath: ['Invalid original file path.', '原始文件路径无效。'],
  notRegularFile: ['The original file is not a regular file.', '原始文件不是常规文件。'],
  running: [
    'Audiveris is reading the score on this device. Complex scores can take a few minutes.',
    'Audiveris 正在本机识别，复杂乐谱可能需要几分钟。',
  ],
  lostUpload: ['The uploaded file is missing. Import it again.', '上传文件丢失。请重新导入。'],
  invalidOutput: ['The recognition engine produced an invalid output file.', '识别引擎输出无效。'],
  done: ['Recognition complete. Check the result against the original score.', '识别完成，请对照原谱校对。'],
  doneSkip: [
    'Recognition complete. Page 1 was skipped because no staff lines were found. The original is still available for comparison.',
    '识别完成，已自动跳过未检测到五线谱的第 1 页。完整原稿保留，请校对谱页。',
  ],
  persistFailed: [
    'Could not save the job status. Check the available disk space and directory permissions.',
    '无法保存任务状态，请检查本机磁盘空间和目录权限。',
  ],
  fileNotFound: ['File not found.', '文件不存在。'],
  noFrontend: [
    'The web app has not been built. Run npm run build, then npm start.',
    '前端尚未构建。请运行 npm run build，再运行 npm start。',
  ],
  noEndpoint: ['API endpoint not found.', '接口不存在。'],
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
  ],
  spawn: ['Could not start Audiveris: {value}', '无法启动 Audiveris：{value}'],
  tooManyFiles: ['Audiveris produced too many output files.', 'Audiveris 输出文件过多。'],
  noStaffPage: [
    'Audiveris found no regularly spaced staff lines on page {value}. It may be a cover or blank page. Remove the cover or upload only the score pages. No complete result was exported. Your original file is still available.',
    '第 {value} 页未找到规律的五线谱，可能是封面或空白页。请移除封面或仅上传乐谱页。此次没有导出完整识别结果，原始文件仍保留。',
  ],
  noStaffPages: [
    'Audiveris found no regularly spaced staff lines on pages {value}. They may be covers or blank pages. Remove the cover or upload only the score pages. No complete result was exported. Your original file is still available.',
    '第 {value} 页未找到规律的五线谱，可能是封面或空白页。请移除封面或仅上传乐谱页。此次没有导出完整识别结果，原始文件仍保留。',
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
  ],
  engineExit: [
    'Audiveris could not finish recognition (exit code {value}). Your original file and diagnostic log are still available. Check the file format or try again later.',
    'Audiveris 未能完成识别，退出码 {value}。原始文件和详细诊断日志仍保留；请检查文件格式或稍后重试。',
  ],
  helpFailed: ['Audiveris did not return its batch help (exit code {value}).', 'batch 帮助未成功返回，退出码 {value}'],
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
  ],
  selectedRange: [
    'This scan used only pages {value} of the original PDF. The full PDF is still available.',
    '本次仅识别原 PDF 的第 {value} 页。完整 PDF 仍可查看。',
  ],
  autoSkip: [
    'Automatically skipped page 1 because it contains no detectable staff lines. Only pages 2–{value} were exported. Your original file is intact. Check that page 1 is a cover or blank page.',
    '已自动跳过未检测到五线谱的第 1 页，仅导出已完成识别的第 2–{value} 页。完整原稿保留，请对照原稿确认第一页确为封面或空白页。',
  ],
  manualSkip: [
    'Skipped page 1 at your request. Only pages 2–{value} were processed. Your original file is intact. Check that page 1 has no music you want to practice.',
    '已按你的选择跳过原稿第 1 页，仅处理第 2–{value} 页。原稿完整保留；请确认第一页没有需要练习的乐谱。',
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
} as const;

type MessageKey = keyof typeof catalog;

/** The English message, as the server stores and logs it. */
export function message(key: MessageKey, value?: number | string): string {
  return catalog[key][0].replaceAll('{value}', () => String(value));
}

export const negotiateLocale: RequestHandler = (req, res, next) => {
  const preferred = req
    .acceptsLanguages()
    .find((tag) => tag === '*' || /^en(?:-|$)/i.test(tag) || resolveLocale(tag) === 'zh-CN');
  res.locals.locale = resolveLocale(preferred);
  if (req.path.startsWith('/api/')) res.vary('Accept-Language');
  next();
};

export function responseLocale(res: Response): Locale {
  return res.locals?.locale === 'zh-CN' ? 'zh-CN' : 'en';
}

/** The message in the language of this response. */
export function reply(res: Response, key: MessageKey, value?: number | string): string {
  return localizeMessage(message(key, value), responseLocale(res));
}

export function localizeHealth(health: EngineHealth, locale: Locale): EngineHealth {
  return health.detail ? { ...health, detail: localizeMessage(health.detail, locale) } : health;
}

const patterns = new Map<MessageKey, RegExp>();

/** The value a templated English message was built with, or undefined if `text` is not that message. */
function templateValue(key: MessageKey, text: string): string | undefined {
  const parts = catalog[key][0].split('{value}');
  if (parts.length === 1) return text === parts[0] ? '' : undefined;
  let pattern = patterns.get(key);
  if (!pattern) {
    pattern = new RegExp(`^${parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`, 's');
    patterns.set(key, pattern);
  }
  const match = pattern.exec(text);
  return match && match.slice(2).every((value) => value === match[1]) ? match[1] : undefined;
}

/** Whether a recognition warning already says that page 1 was skipped. */
export function isSkipWarning(text: string): boolean {
  return templateValue('autoSkip', text) !== undefined || templateValue('manualSkip', text) !== undefined;
}

/** Translate only server messages, never a score title, original filename, XML or other user input. */
export function localizeMessage(text: string, locale: Locale): string {
  if (locale === 'en') return text;
  // A source installation appends its failed probe to the setup instructions.
  const unavailable = catalog.unavailable[0] + ' ';
  if (text.startsWith(unavailable) && text.length > unavailable.length) {
    return catalog.unavailable[1] + localizeMessage(text.slice(unavailable.length), locale);
  }
  for (const key of Object.keys(catalog) as MessageKey[]) {
    const value = templateValue(key, text);
    if (value === undefined) continue;
    // A subprocess error can contain a filename; keep the value as supplied.
    return catalog[key][1].replaceAll('{value}', () => (key === 'noStaffPages' ? value.replaceAll(', ', '、') : value));
  }
  return text;
}
