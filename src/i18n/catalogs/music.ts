import { createTranslator } from '../runtime';

export const t = createTranslator({
  'Untitled score': '未命名乐谱',
  'Unknown composer': '未知作曲者',
  'Part {number}': '声部{number}',
  'Staff {number}': '谱表 {number}',
  'Right hand': '右手',
  'Left hand': '左手',
  Soprano: '女高音',
  Alto: '女低音',
  Tenor: '男高音',
  Baritone: '男中音',
  Bass: '男低音',
  '{voice}{number} ({source})': '{voice}{number}（{source}）',
  'Bright piano (sampled with EQ)': '明亮钢琴（录音+均衡）',
  'Warm piano (original samples)': '温暖钢琴（原录音）',
  'Acoustic guitar': '原声吉他',
  'Electric guitar': '电吉他',
  'Electric bass': '电贝斯',
  'Strings (violin)': '弦乐·小提琴',
  'Synth pad': '合成铺底',
  'Electronic drums': '电子鼓',
  'Bright piano': '明亮钢琴',
  'Warm piano': '温暖钢琴',
  'Acoustic ensemble': '原声组合',
  'String ensemble': '弦乐组合',
  'Electronic ensemble': '电子组合',
  'This score has no parts to arrange.': '乐谱没有声部，无法应用音色组合。',
  'Cannot apply an arrangement with missing or duplicate part IDs.': '声部编号为空或重复，无法应用音色组合。',
  'Unknown arrangement. Choose another.': '未知音色组合，请重新选择。',
  'Unknown instrument. Choose another.': '未知音色，请重新选择。',
  'Cannot assign drums to melodic parts. Drums require parts with percussion note numbers.':
    '不能将旋律声部统一设为鼓组；鼓组仅适用于已有打击乐编号的声部。',
  'Note timing or pitch is invalid.': '音符时间或音高无效。',
  'The instrument sample bank is invalid. No other sound will be substituted.': '音色采样库无效，不能替换为其他声音。',
  'In {part}, {count} notes have no supported GM percussion number and will be skipped. The drum kit plays percussion parts; it does not turn melodies into drum patterns.':
    '{part}有 {count} 个音符缺少支持的 GM 打击乐编号，已跳过；鼓组用于已识别的打击乐声部，不会自动把旋律编成鼓点。',
  'Invalid sample file size': '采样文件大小无效',
  'Could not decode the sample': '采样解码失败',
  'Could not load samples for {instrument}. Try again. {detail}': '{instrument}采样加载失败，请重试。{detail}',
  'Could not decode a valid piano sample': '无法解码有效钢琴采样',
  'Could not load piano sample {key}. Check the sample files and try playing again. {detail}':
    '本机钢琴采样加载失败（{key}）。请检查采样资源后重新播放。{detail}',
  'The piano sample bank is empty. Playback cannot start.': '钢琴采样库为空，无法播放。',
  'Invalid piano note timing.': '钢琴音符时间无效。',
  'This browser does not support Web Audio. Download a MIDI or WAV file instead.':
    '此浏览器不支持 Web Audio，请下载 MIDI 或 WAV。',
  'Loading local instruments…': '正在加载本机音色…',
  'Selected instruments are ready.': '所选本机音色已就绪。',
  'Could not load local instruments. Try again.': '本机音色加载失败，请重试。',
  'Instrument playback requires recorded piano samples.': '乐器播放必须使用真实钢琴采样。',
  'The selected instrument is not ready. Try playing again.': '所选本机音色尚未就绪，请重新播放。',
  'Instrument loading was canceled. Press play to try again.': '音色加载已取消，可重新播放。',
  'Basic pitch and rhythm; some performance markings are not played': '基础音高与节奏；部分演奏记号尚未还原',
  'No tempo marking found. Playback starts at 100 BPM. You can set the tempo to match the original.':
    '未识别到速度标记，当前使用 100 BPM，可按原谱手动设置。',
  'The score contains octave-shift lines. MusicXML sets their display position; playback uses the written note pitches. Check the lines against the original.':
    '乐谱含八度移位线，显示位置由原始 MusicXML 决定，播放使用音符中记录的音高；识别出的移位线须对照原稿核对。',
  'Fermatas are displayed but do not extend playback duration.': '延长记号目前仅显示，播放不会自动延长时值。',
  'Closed slurs between consecutive notes in one voice slightly extend the piano release without changing note onsets or written durations. Cross-voice and open slurs are ignored. Ties merge consecutive notes of the same pitch.':
    '闭合且同声部连续的连奏线可轻度延长钢琴释放，不改变起音与谱面时值；跨声部或未闭合线不推测，延音线按连续同音合并。',
  'Some dynamics fall outside the supported ppp to fff range and are ignored. Common markings use fixed approximations; explicit sound dynamics take priority.':
    '部分力度符号不在当前支持的常见 ppp 至 fff 范围内，未推测其力度；常见符号使用固定近似值，sound dynamics 优先。',
  'Ornaments are displayed but do not generate extra notes during playback.':
    '装饰记号目前仅显示，未展开为额外演奏音符。',
  'Some notes lack a valid duration and will not play. Playback does not infer durations from dots or tuplets.':
    '部分普通音符缺少有效 duration，未从附点或连音外观猜测时值，相关音符未播放。',
  'Some tablature notes specify a string or fret without a pitch. They will not play; playback does not infer pitch from tuning.':
    '部分六线谱音符只有弦号或品位，未提供明确音高，当前不会根据调弦推测，相关音符未播放。',
  'Bends, slides, hammer-ons, pull-offs and harmonics are displayed but not performed. Notes with explicit pitches still play at those pitches.':
    '推弦、滑音、击勾弦或泛音等吉他技巧目前仅保留记号，播放未还原这些技巧，已有明确音高的音符仍按该音高播放。',
  'Some measures exceed the time signature. All notes are kept and aligned to the longest part. Check the rhythm against the original.':
    '部分小节的音符时值超过拍号，已保留全部音符并按最长声部对齐，请对照原稿核对节奏。',
  'Measure lengths differ between parts. Aligning to the longest part may lengthen a measure. Check against the original.':
    '识别小节时值不齐，已按各小节最长声部对齐，可能拉长原小节，请对照原稿核对。',
  'The time signature changes. Measure boundaries are preserved; the metronome counts quarter notes.':
    '乐谱包含拍号变化；小节范围已保留，节拍器按四分音符计拍。',
  'Some parts use unsupported instrument transposition. Those parts play and export at written pitch.':
    '部分声部使用暂不支持的乐器移调方式。这些声部的播放和音频、MIDI 导出仍使用谱面音高。',
  'Some tempo markings cannot be aligned to shared measure starts. The whole score uses the first tempo marking.':
    '部分速度标记无法对齐到各声部共同的小节起点。全曲采用第一个速度标记。',
  'The first tempo marking is outside the supported range ({min}–{max} BPM). Using {tempo} BPM.':
    '第一个速度标记超出支持范围（{min}–{max} BPM），改用 {tempo} BPM。',
  'Some later tempo markings are outside the supported range ({min}–{max} BPM). Playback and export limit them to that range.':
    '后续有速度标记超出支持范围（{min}–{max} BPM）。播放和导出会将这些速度限制在此范围内。',
  'Crescendos and diminuendos are not played.': '渐强和渐弱暂未应用到播放。',
  'Grace notes are not played.': '装饰音暂未播放。',
  'Cue notes are not played.': '提示音符暂未播放。',
  'Some unpitched notes have no explicit midi-unpitched drum number and will not play.':
    '部分无固定音高音符缺少明确 midi-unpitched 鼓号，未猜测鼓件，相关音符未播放。',
  'Microtones play at the nearest semitone.': '微分音播放已近似到最近的半音。',
  'An unmatched tie plays as a separate note.': '发现未配对的延音线，已按独立音符播放。',
  'Playback only partially supports ornaments, articulations and pedal effects.':
    '装饰、奏法和踏板效果未完整应用到合成播放。',
  'A tie has no end. Check the original score.': '发现未闭合的延音线，请检查原谱。',
  'Some slurs are open or have no clear voice; playback ignores them.':
    '部分连奏线未闭合或声部归属不明确，未推测连奏效果。',
  'Playback does not apply sustain pedal markings.': '延音踏板暂未应用到合成播放。',
  'Part timelines differ. Playback follows the written order without repeats.':
    '声部时间线不一致，无法安全展开反复，已按源谱顺序直奏。',
  '{reason}. Playback follows the written order without repeats.': '{reason}，已按源谱顺序直奏，未展开反复。',
  'Alternate endings are not supported': '暂不支持一房二房等 ending 结构',
  'D.C., D.S., segno and coda jumps are not supported': '暂不支持 D.C.、D.S.、segno 或 coda 跳转',
  'Invalid repeat direction': '反复记号 direction 无效',
  'Unsupported repeat barline position: start repeats must be on the left and end repeats on the right':
    '暂不支持该反复线位置，仅支持小节左侧起点和右侧终点',
  'A measure has duplicate or ambiguous repeat signs': '同一小节有重复或歧义的反复记号',
  'Repeat count must be an integer from 2 to 8': '反复次数必须为 2 到 8 的整数',
  'A repeat sign is outside a valid barline': '反复记号不在有效的小节线内',
  'Parts have different measure counts, so the repeat range is unclear': '声部小节数量不一致，反复范围不明确',
  'Repeat signs differ between parts': '各声部的反复记号不一致',
  'Nested or overlapping repeats are not supported': '暂不支持嵌套或重叠的反复',
  'A later repeat has no clear starting point': '后续反复缺少明确起点，范围有歧义',
  'Repeat ranges overlap or are out of order': '反复范围重叠或顺序无效',
  'A start repeat has no matching end repeat': '反复起点没有配对的终点',
  'The source measures have gaps or invalid durations': '源谱小节时间线不连续或时长无效',
  'The total duration does not match the source measures': '源谱总时长与小节范围不一致',
  'Expanding repeats exceeds the safety limit of 10000 segments': '反复展开超过 10000 个片段的安全上限',
  'The score is empty or exceeds the 20 MB limit.': '乐谱为空或超过 20 MB 限制。',
  'XML with custom entities is not supported.': '不支持带自定义实体的 XML。',
  'Invalid MusicXML. Check that the file is complete.': 'MusicXML 格式无效，请检查文件是否完整。',
  'Only complete, valid score-partwise MusicXML is supported.': '仅支持完整有效的 score-partwise MusicXML。',
  'External XML namespaces are not supported.': '不支持外部 XML 命名空间。',
  'Invalid time signature. Use a numerator from 1 to 32 and a denominator of 1, 2, 4, 8, 16, 32 or 64.':
    '拍号无效，分子须为 1 至 32 的整数，分母须为 1、2、4、8、16、32 或 64。',
  'Choose a source measure number starting at 1.': '请选择从 1 开始的源小节序号。',
  'Invalid or duplicate source part ID.': '源声部编号无效或重复。',
  'The source part ID is missing or duplicated.': '源声部编号不存在或重复。',
  'The score has no source parts to correct.': '乐谱没有可校正的源声部。',
  'The selected measure is outside the source part.': '所选小节超出源声部范围。',
  'This measure has a composite or staff-specific time signature and cannot be corrected directly.':
    '该小节包含复合或分谱表拍号，暂不支持直接校正。',
  'Mid-measure time signatures cannot be corrected directly.': '暂不支持小节中途的拍号校正。',
  'Part index must be a nonnegative integer.': '声部序号必须是从 0 开始的整数。',
  'Part names cannot contain control characters.': '声部名称不能包含控制字符。',
  'Part names must contain 1 to 80 characters.': '声部名称须为 1 至 80 个字符。',
  'Invalid source part ID.': '源声部编号无效。',
  'MusicXML must contain exactly one part-list.': 'MusicXML 须包含唯一的 part-list。',
  'Cannot rename a part with a duplicate source ID.': '源声部编号重复，无法安全改名。',
  'Source part ID not found.': '未找到对应的源声部编号。',
  'Cannot rename a source part with multiple part-name elements.': '源声部名称重复，无法安全改名。',
  'The file exceeds the 20 MB limit.': '文件超过 20 MB 限制。',
  'The uncompressed MXL exceeds the 20 MB limit.': 'MXL 解压后超过 20 MB 限制。',
  'The XML encoding is unsupported or the file does not match it. Re-export the score as UTF-8 MusicXML and try again.':
    '不支持此 XML 编码，或文件内容与声明的编码不符。请重新导出为 UTF-8 MusicXML，再试一次。',
  'No MusicXML score found in the MXL file.': 'MXL 内没有找到 MusicXML 乐谱。',
  'The MXL does not identify a primary score that is in the file. Re-export it as MusicXML.':
    'MXL 目录没有指向包内的主谱。请从制谱软件重新导出 MusicXML 文件。',
  'This MXL contains several XML files but does not identify the main score. Import the MusicXML file you want to practice.':
    '这个 MXL 里有多份 XML 文件，但没有指定主谱。请直接导入你要练习的那份 MusicXML 文件。',
  'The score contains an invalid pitch.': '乐谱包含无效音高。',
  'Only score-partwise MusicXML is supported. Convert the score first.':
    '仅支持 score-partwise MusicXML，请先转换此乐谱。',
  'The MusicXML has no readable parts or measures.': 'MusicXML 没有可读取的声部或小节。',
  'Transposition must be a whole number of semitones from -48 to 48.': '移调须为 -48 到 48 之间的整数半音。',
  'Pitch must be a MIDI integer from 0 to 127.': '音高须为 0 到 127 之间的 MIDI 整数。',
  'Note not found. Reload the score and try again.': '找不到要修改的音符，请重新载入乐谱。',
  'Invalid measure range. Choose whole measure numbers within the score, with the start no later than the end.':
    '导出小节范围无效，请选择乐谱内起止小节，起止值须为整数且起点不大于终点。',
  'Cannot export this excerpt: the selected measures have gaps or invalid durations.':
    '所选小节时间线无效或不连续，无法安全导出片段。',
  'A MIDI event interval exceeds the format limit. Shorten the score.': 'MIDI 事件间隔超出格式限制，请缩短乐谱。',
  'Cannot export MIDI: a part has an unknown instrument.': '未知声部音色，无法导出 MIDI。',
  'Cannot export MIDI: melodic parts exceed the 15-channel limit.': '旋律声部数量超过 15 个通道上限，无法导出 MIDI。',
  'Audio export exceeds the 20-minute limit. Shorten the score or export it in sections.':
    '乐谱音频导出时长超过 20 分钟上限，请缩短乐谱或拆分导出。',
  'Piano WAV export would exceed the 256 MiB memory limit. Shorten the score or choose a measure range.':
    '钢琴 WAV 导出预计超过 256 MiB 内存限制，请缩短乐谱或选择小节片段。',
  'Offline audio rendering is unavailable. Use a browser with Web Audio support to export a piano WAV.':
    '此环境不支持离线音频解码与渲染，请使用支持 Web Audio 的浏览器导出钢琴 WAV。',
  'Could not allocate memory for offline piano audio. Shorten the score or choose a measure range.':
    '无法分配离线钢琴音频内存，请缩短乐谱或选择小节片段。',
  'This browser lacks an audio decoder and cannot export a sampled piano WAV.':
    '此浏览器缺少音频解码器，无法导出钢琴采样 WAV。',
  'Piano WAV rendering failed: {detail}': '钢琴 WAV 渲染失败：{detail}',
  'Invalid offline audio output. Expected stereo at 44100 Hz.': '离线音频输出格式无效，预期双声道 44100 Hz。',
  'Offline audio contains an invalid sample value.': '离线音频包含无效采样值。',
  'Invalid score ID.': '乐谱编号无效。',
  'Another window updated this score. The newer version was not overwritten.':
    '乐谱版本冲突：已被其他窗口更新，未覆盖较新版本。',
  'Local library request failed (HTTP {status}).': '本机谱库请求失败（HTTP {status}）。',
  'The score is empty or exceeds the local library limit of 8 MiB.': '乐谱内容为空或超过本机谱库 8 MiB 上限。',
  'IndexedDB is unavailable outside the browser': 'IndexedDB 在非浏览器环境中未提供',
  'IndexedDB is disabled or unsupported in this browser': '浏览器未启用或不支持 IndexedDB',
  'Could not open offline storage': '打开本地离线存储失败',
  'Could not write the offline snapshot': '写入本地离线快照失败',
  'Writing the offline snapshot was interrupted': '写入本地离线快照被中止',
  'Could not read the local snapshot': '读取本地快照失败',
  'Could not remove the local snapshot': '清理本地快照失败',
  'Removing the local snapshot was interrupted': '清理本地快照被中止',
  'Could not list local snapshots': '列出本地快照失败',
  'Invalid local library list.': '本机谱库列表格式无效。',
  'Invalid local library entry.': '本机谱库条目格式无效。',
  'Invalid saved score.': '已保存乐谱格式无效。',
  'Offline backup failed ({detail}). Export a MusicXML copy now.':
    '本地离线备份失败（{detail}），请及时导出 MusicXML。',
  'Could not save to the local library.': '保存到本机谱库失败。',
});
