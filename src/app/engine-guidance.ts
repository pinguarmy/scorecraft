import type { Health } from '../api/scorecraft';
import { t } from '../i18n/catalogs/app';

/** The desktop app uses its own protocol; source builds use HTTP. */
export function isDesktopApp(protocol = window.location.protocol) {
  return protocol === 'scorecraft:';
}

export const desktopEngineRecovery = () =>
  t(
    'Audiveris is included with ScoreCraft. Restart ScoreCraft to try scanning PDFs or images again. You can still open MusicXML and MXL files.',
  );

/** Only source builds need terminal setup instructions. */
export function recognitionUnavailableMessage(health: Health, desktop: boolean) {
  if (desktop) return desktopEngineRecovery();
  return t('Audiveris is not ready. {detail} You can still open MusicXML files.', {
    detail: health.engine.detail || t('Run npm run setup:omr in a terminal, then restart the service.'),
  });
}

/** The engine can stop after a health check. Give desktop users a recovery step they can take. */
export function recognitionErrorMessage(message: string, desktop: boolean) {
  return desktop && /(?:npm\s+run\s+setup:omr|AUDIVERIS_BIN)/.test(message) ? desktopEngineRecovery() : message;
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
      title: t('Audiveris is ready'),
      description: t(
        'Audiveris{version} reads images and PDFs on this computer. Check the result against the original.',
        { version: health.engine.version ? ` · ${health.engine.version}` : '' },
      ),
      showSetup: false,
    };
  }
  if (desktop) {
    if (healthError) {
      return {
        title: t('Recognition service disconnected'),
        description: t(
          'Restart ScoreCraft to reconnect to its recognition service. You can still open MusicXML and MXL files.',
        ),
        showSetup: false,
      };
    }
    if (health)
      return { title: t('Recognition engine unavailable'), description: desktopEngineRecovery(), showSetup: false };
    return {
      title: t('Checking the recognition engine'),
      description: t('Checking the included copy of Audiveris. You can open MusicXML and MXL files now.'),
      showSetup: false,
    };
  }
  return {
    title: healthError
      ? t('Recognition service offline')
      : health
        ? t('Audiveris is not installed')
        : t('Checking the recognition service'),
    description: t(
      'You can always open MusicXML files. Scanning requires the local service and Audiveris. A sample score will never replace a scan result.',
    ),
    showSetup: !!health,
  };
}
