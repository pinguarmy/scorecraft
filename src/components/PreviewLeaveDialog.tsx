import { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/catalogs/library-ui';
import { t as sizeText } from '../i18n/catalogs/library-size';
import type { Score } from '../music';
import { downloadScoreBackup } from '../app/useScoreExport';

type Props = {
  score: Score;
  onBackedUp: (xml: string) => void;
  onStay: () => void;
  onLeave: () => void;
};

/** Shown before edits to a saved-copy-only preview would be dropped. Escape and the backdrop stay put. */
export function PreviewLeaveDialog({ score, onBackedUp, onStay, onLeave }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [downloaded, setDownloaded] = useState('');
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="shortcut-dialog preview-leave-dialog"
      aria-labelledby="preview-leave-title"
      aria-describedby="preview-leave-text"
      onCancel={(e) => {
        e.preventDefault();
        onStay();
      }}
    >
      <div className="shortcut-dialog-page">
        <h2 id="preview-leave-title">{t('Leave without keeping your changes?')}</h2>
        <p id="preview-leave-text">
          {t(
            'This is a saved copy, and your changes to it exist only here. They cannot be saved to the library, so leaving drops them.',
          )}
        </p>
        <button className="button ink full-width" autoFocus onClick={onStay}>
          {t('Back to the score')}
        </button>
        <button
          className="button quiet full-width"
          onClick={() => {
            setDownloaded(downloadScoreBackup(score));
            onBackedUp(score.xml);
          }}
        >
          {sizeText('Download MusicXML backup')}
        </button>
        {downloaded && (
          <p role="status">
            {sizeText('Downloaded {name}. This is a file copy; it does not change the library.', { name: downloaded })}
          </p>
        )}
        <button className="button quiet full-width" onClick={onLeave}>
          {t('Discard changes and continue')}
        </button>
      </div>
    </dialog>
  );
}
