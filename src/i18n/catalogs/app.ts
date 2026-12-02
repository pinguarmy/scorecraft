import { createTranslator } from '../runtime';

export const t = createTranslator({
  'Audiveris is included with ScoreCraft. Restart ScoreCraft to try scanning PDFs or images again. You can still open MusicXML and MXL files.':
    '桌面版已附带 Audiveris，无需单独安装。PDF / 图片识别暂不可用，请重启谱间后再试；MusicXML / MXL 仍可直接打开。',
  'Audiveris is not ready. {detail} You can still open MusicXML files.':
    '本地 Audiveris 尚未就绪。{detail} MusicXML 文件仍可直接导入。',
  'Run npm run setup:omr in a terminal, then restart the service.':
    '请在终端执行 npm run setup:omr，然后重新启动服务。',
  'Audiveris is ready': 'Audiveris 已就绪',
  'Audiveris{version} reads images and PDFs on this computer. Check the result against the original.':
    '图片与 PDF 在本机识别{version}。识别后仍需人工核对。',
  'Recognition service disconnected': '识谱服务未连接',
  'Restart ScoreCraft to reconnect to its recognition service. You can still open MusicXML and MXL files.':
    '随附的识谱服务暂时未连接，请重启谱间后再试；MusicXML / MXL 仍可直接打开。',
  'Recognition engine unavailable': '识谱引擎暂不可用',
  'Checking the recognition engine': '正在检查识谱引擎',
  'Checking the included copy of Audiveris. You can open MusicXML and MXL files now.':
    '正在检查随附的 Audiveris。MusicXML / MXL 可直接打开。',
  'Recognition service offline': '识别服务未连接',
  'Audiveris is not installed': 'Audiveris 未安装',
  'Checking the recognition service': '正在检查识别服务',
  'You can always open MusicXML files. Scanning requires the local service and Audiveris. A sample score will never replace a scan result.':
    'MusicXML 始终可用。扫描识别需要本地后端与 Audiveris，不会用示例代替结果。',
  'Request failed (HTTP {status}).': '请求失败，HTTP {status}',
  'Invalid scan list.': '扫描列表格式无效。',
  'Could not load archived scans.': '无法获取扫描档案。',
  '{message} Refresh and try again later.': '{message} 请稍后刷新再重试。',
  'Could not delete the scan: {message}': '删除失败：{message}',
  'Enter a whole measure number from 1 to {max}.': '请输入 1 至 {max} 的整数小节号。',
  'Enter a whole number from {min} to {max}. Changed to {value}.': '请输入 {min} 至 {max} 的整数，已改为 {value}。',
  'Enter a whole number from {min} to {max}. Restored to {value}.': '请输入 {min} 至 {max} 的整数，已恢复为 {value}。',
  'Could not play the score: {message}': '无法播放：{message}',
  Saved: '已保存',
  Saving: '保存中',
  'Not saved': '未保存',
  'Recently cached': '最近缓存',
  'Scan complete': '扫描已完成',
  'Untitled score': '未命名乐谱',
  'Archived scan': '历史扫描',
  'Original sample · CC0': '原创示例 · CC0',
  'Repeat study sample · CC0': '反复练习示例 · CC0',
  'Local scan · {name}': '本地识别 · {name}',
  '{name} · Page 1 skipped': '{name} · 已跳过第 1 页',
  'Scanned PDF': '扫描 PDF',
  'Original PDF': '原始 PDF',
  'The browser stopped waiting. A scan you already submitted may still be running locally.':
    '已停止浏览器等待。已提交的本地识别任务可能仍在后台运行。',
  'Could not read the local library. Left the score unopened to protect your saved corrections. Check the local service and try again.':
    '本机谱库读取失败，未打开这份谱，以免覆盖已保存的校正版。请检查本机服务后重新打开。',
  'Opening the sample score…': '正在打开原创示例…',
  'Sample unavailable (HTTP {status}).': '示例暂不可用，HTTP {status}',
  'Could not open the sample.': '示例载入失败',
  'The browser stopped waiting after 10 minutes. Check the local recognition service.':
    '已等待 10 分钟。浏览器停止等待，请检查本地识别服务。',
  'Audiveris could not read this score. Try a clear scan of a flat page.':
    'Audiveris 未能识别这份文件。请尝试清晰、平整的谱页。',
  'Scan queued. Waiting for Audiveris…': '识别任务排队中，请稍候…',
  'Audiveris is reading the score: {message}': 'Audiveris 正在识别：{message}',
  'Audiveris is reading the score. Complex pages can take a few minutes…':
    'Audiveris 正在识别，复杂谱页可能需要几分钟…',
  'Reading {name}…': '正在读取 {name}…',
  'MusicXML files must be 20 MB or smaller. Split the score and try again.':
    'MusicXML 文件上限为 20 MB。请先拆分乐谱。',
  'Choose a MusicXML, MXL, PDF, PNG or JPEG file.': '请选择 MusicXML、MXL、PDF、PNG 或 JPEG 文件。',
  'The file exceeds the service’s {limit} MB upload limit.': '文件超过后端上限 {limit} MB。',
  'Sending the file to Audiveris on this device…': '正在提交本地 Audiveris 识别…',
  'The recognition service did not return a valid job ID.': '识别服务未返回有效任务编号。',
  'Found a matching scan. Restoring the results…': '找到同一份扫描，正在恢复已有结果…',
  'Scan results are ready. In the review panel, compare pitches, rhythms and voices with the original.':
    '识别结果已载入。请在识谱校对中对照原稿检查音高、节奏与声部。',
  'Could not import the file. Try again.': '导入失败，请重试。',
  'Scanning from page 2. The original PDF is unchanged…': '原 PDF 不改，正在识别第 2 页起…',
  'Starting a new scan without the cover page. The original PDF and failed scan are kept. The remaining pages may still fail to scan.':
    '将跳过第 1 页封面，创建新的识别任务。原 PDF 和失败档案均保留，不保证后续页一定识别成功。',
  'The retry did not return a valid job ID.': '重试服务未返回有效任务编号。',
  'Loaded the scan from page 2 onward. The full PDF is available in the review panel.':
    '已载入从第 2 页开始的识别结果。完整原 PDF 保留，请在识谱校对中检查原稿。',
  'Could not retry without the cover: {message}': '跳过封面重试失败：{message}',
  'Scanning the selected PDF pages…': '正在识别所选 PDF 页面…',
  'Loaded the selected PDF pages. The full PDF is available for comparison.':
    '已载入所选 PDF 页面的识别结果，可对照完整原稿校对。',
  'Could not scan the selected PDF pages: {message}': '所选 PDF 页面识别失败：{message}',
  'Opening the saved score…': '正在打开已保存的谱…',
  'This score is no longer in the local library.': '本机谱库中已找不到这份乐谱。',
  'Could not open the saved score.': '已存乐谱打开失败。',
  'Restoring the local score…': '正在恢复本地乐谱…',
  'Could not restore the score: {message}': '无法恢复乐谱：{message}',
  'The score is open, but the original is missing, expired or unreadable. You can still practice and export your saved corrections.':
    '乐谱已打开，但原稿已删除、过期或不可读取。已保存的校正版仍可练习和导出。',
  'The score is open, but the original could not be read: {message}': '乐谱已打开，原稿暂时不可读取：{message}',
  'Opening the archived scan…': '正在打开扫描档案…',
  'Could not open the archived scan: {message}': '扫描档案打开失败：{message}',
  'Your unsaved changes from the last session are still available.': '上次未保存的更改已保留。',
  'Could not check browser drafts. To protect unsaved changes, open a saved copy from My scores or restore browser storage and reload.':
    '无法检查浏览器草稿。为保护未保存的更改，请从「我的乐谱」打开已保存的版本，或恢复浏览器存储后重新加载。',
  'Could not copy recent scores to the local library: {message}': '无法将近期乐谱复制到本机谱库：{message}',
  'Left your open score as it is, because it has changes that are not saved. Download a MusicXML backup, then open the score again. A finished scan stays in the scan archive.':
    '当前乐谱有尚未保存的更改，已保持原样。请先下载 MusicXML 备份，再重新打开那份乐谱；已完成的扫描仍保留在扫描档案中。',
  'Browser storage is full. You can still practice this score. Export it as MusicXML to keep a copy.':
    '浏览器存储空间不足。这份乐谱仍可练习，请导出 MusicXML 保存。',
  'Recent history cleared. Your saved scores and archived scans are unchanged.':
    '已清除最近打开历史。已保存的谱和扫描档案均未删除。',
  'The local library is unavailable.': '本机谱库暂不可用。',
  'Title and composer updated. MusicXML and MIDI exports will use the new title. Your document ID and practice settings are unchanged.':
    '已更新曲名与作者，文档编号和练习设置不变。MusicXML 与 MIDI 导出会使用新曲名。',
  'Could not save changes: {error}': '保存失败：{error}',
  'Choose a valid starting measure, a whole number from 1 to 32 for the top number, and a supported bottom number.':
    '请选择有效起点小节、1 至 32 的整数分子和支持的拍号分母。',
  'Time signature changed to {beats}/{beatType} starting at measure {measure}. Later time signature changes are unchanged. Check note lengths against the original. You can undo this in note corrections.':
    '已从第 {measure} 小节校正拍号为 {beats}/{beatType}，后续原有拍号变化保留。音符时值未自动修复，请对照原稿核对，可在音符校正中撤销。',
  'Could not change the time signature: {error}': '拍号校正失败：{error}',
  'Removed the open octave lines from the browser copy. The pitches and original scan are unchanged. You can undo this in note corrections.':
    '已从浏览器校正版移除未闭合八度线，音高和原始扫描文件未改动。可在音符校正中撤销。',
  'Could not remove the octave lines: {error}': '移除失败：{error}',
  'Source part name saved. All staves from this part now use the new name, including in MusicXML exports. Notes and practice settings are unchanged.':
    '已保存源声部名称，音符和练习设置未改。MusicXML 导出会保留新名称，同一源声部拆出的谱表会一起更新。',
  'Could not rename the part: {error}': '改名失败：{error}',
  'Changed {oldPitch} to {newPitch} in measure {measure}. Playback paused at your practice position.':
    '已将第 {measure} 小节的 {oldPitch} 改为 {newPitch}。播放已暂停，保留练习位置。',
  'Could not correct the note: {error}': '校正失败：{error}',
  'Undid the last score edit.': '已撤销上一次乐谱修改。',
  'Could not undo the edit: {error}': '撤销失败：{error}',
  'Choose valid whole numbers for the first and last measures before exporting.': '请选择有效的整数起止小节后再导出。',
  '{filename}-measures-{start}-{end}': '{filename}-小节-{start}-{end}',
  'Exported the full score as MusicXML, including corrections, transposition and repeat signs. The selected measure range does not apply.':
    '已导出整首 MusicXML，保留校正、移调和反复记号，不按所选小节截取。',
  'Exported the full score as {format} with the current repeat settings, ignoring the practice loop. The file uses your tempo, transposition, parts and instruments, without a count-in or metronome.':
    '已生成 {format} 文件。整首使用当前谱面反复设置，不截取手动循环范围。 使用当前速度、移调、声部与所选音色，不含预备拍或节拍器。',
  'Exported measures {start} to {end} as {format}, played once without repeats. The file uses your tempo, transposition, parts and instruments, without a count-in or metronome.':
    '已生成 {format} 文件。第 {start} 至 {end} 小节演奏一次，不展开谱面反复。 使用当前速度、移调、声部与所选音色，不含预备拍或节拍器。',
  'Export failed: {error}': '导出失败：{error}',
  'Arrangement updated for the full score. Press Play to continue with the same tempo, position, solo, mute and loop settings.':
    '整首配器已更新，按播放继续。速度、播放位置、只听、静音和循环设置保留。',
  'Could not update the arrangement: {error}': '配器更新失败：{error}',
  'Updated the instruments for all parts. Press Play to continue with your other practice settings.':
    '全部声部音色已更新，按播放继续。其他练习设置保留。',
  'Instrument changed. Press Play to continue from the same position. Your score corrections and settings for other parts are unchanged.':
    '音色已更换，按播放继续。播放位置、校正乐谱和其他声部设置保留。',
  'Could not parse the original MusicXML.': '原始 MusicXML 无法解析。',
  'Solo: {part}': '只听 {part}',
  'Muted: {count}': '已静音 {count} 部',
  'All parts': '全部声部',
  'Loop measures {start} to {end}': '循环 {start} 至 {end} 小节',
  'Full score': '整首播放',
  'Transposition (semitones): {amount}': '移调 {amount} 半音',
  'Original key': '原调',
  '{pitch} · {part} · beat {beat}': '{pitch} · {part} · 第 {beat} 拍',
  'Percussion key {key}': '打击乐 MIDI 键 {key}',
  score: '乐谱',
});
