import type { Health } from '../api/scorecraft';

/** 桌面版使用稳定的自定义协议；浏览器开发版和源码运行版仍是 HTTP。 */
export function isDesktopApp(protocol = window.location.protocol) {
  return protocol === 'scorecraft:';
}

export const desktopEngineRecovery =
  '桌面版已附带 Audiveris，无需单独安装。PDF / 图片识别暂不可用，请重启谱间后再试；MusicXML / MXL 仍可直接打开。';

/** 导入扫描文件时的不可用说明；桌面版不展示源码运行版的终端安装步骤。 */
export function recognitionUnavailableMessage(health: Health, desktop: boolean) {
  if (desktop) return desktopEngineRecovery;
  return `本地 Audiveris 尚未就绪。${health.engine.detail || '请在终端执行 npm run setup:omr，然后重新启动服务。'} MusicXML 文件仍可直接导入。`;
}

/** 健康检查后引擎仍可能退出或不可用；把迟到的安装错误换成桌面用户可执行的说明。 */
export function recognitionErrorMessage(message: string, desktop: boolean) {
  return desktop && /(?:npm\s+run\s+setup:omr|AUDIVERIS_BIN)/.test(message) ? desktopEngineRecovery : message;
}

export function enginePanelCopy({
  health,
  healthError,
  desktop,
}: {
  health: Health | null;
  healthError: boolean;
  desktop: boolean;
}) {
  if (health?.engine.available) {
    return {
      title: 'Audiveris 已就绪',
      description: `图片与 PDF 在本机识别${health.engine.version ? ` · ${health.engine.version}` : ''}。识别后仍需人工核对。`,
      showSetup: false,
    };
  }
  if (desktop) {
    if (healthError) {
      return {
        title: '识谱服务未连接',
        description: '随附的识谱服务暂时未连接，请重启谱间后再试；MusicXML / MXL 仍可直接打开。',
        showSetup: false,
      };
    }
    if (health) return { title: '识谱引擎暂不可用', description: desktopEngineRecovery, showSetup: false };
    return {
      title: '正在检查识谱引擎',
      description: '正在检查随附的 Audiveris。MusicXML / MXL 可直接打开。',
      showSetup: false,
    };
  }
  return {
    title: healthError ? '识别服务未连接' : health ? 'Audiveris 未安装' : '正在检查识别服务',
    description: 'MusicXML 始终可用。扫描识别需要本地后端与 Audiveris，不会用示例代替结果。',
    showSetup: !!health,
  };
}
