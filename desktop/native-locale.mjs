import { resolveLocale } from '../src/i18n/runtime.ts';

const messages = {
  en: {
    openWorkspace: 'Could not open the sheet music workspace. Please restart ScoreCraft.',
    startWorkspace: 'Could not start ScoreCraft. Check the installation files and the local data folder.',
    openData: 'Could not open the local data folder. Check the folder permissions.',
  },
  'zh-CN': {
    openWorkspace: '无法打开乐谱工作台。请重新启动 ScoreCraft。',
    startWorkspace: '无法启动本地乐谱工作台。请检查安装文件和本机数据目录。',
    openData: '无法打开本机数据目录。请检查目录权限。',
  },
};

export function nativeMessage(key, locale = 'en') {
  return messages[resolveLocale(locale)][key];
}
