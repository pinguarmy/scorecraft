import { t } from '../i18n/catalogs/practice-ui';
import { useLayoutEffect, useRef } from 'react';
import { Icon } from './Icon';

type Props = {
  onClose: () => void;
};

export function ShortcutsDialog({ onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const pressedBackdrop = useRef(false);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    // Native close restores focus to the element that opened this modal.
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="keys-title"
      className="shortcut-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        // Keep the cycle inside the dialog rather than passing focus to the browser chrome.
        if (e.shiftKey && e.target === closeRef.current) {
          e.preventDefault();
          backRef.current?.focus();
        } else if (!e.shiftKey && e.target === backRef.current) {
          e.preventDefault();
          closeRef.current?.focus();
        }
      }}
    >
      <div className="shortcut-dialog-page">
        <div className="section-heading">
          <h2 id="keys-title">{t('Keyboard shortcuts')}</h2>
          <button ref={closeRef} className="icon-button" onClick={onClose} aria-label={t('Close keyboard shortcuts')}>
            <Icon name="close" />
          </button>
        </div>
        <div className="shortcut-dialog-scroll" tabIndex={0}>
          <dl>
            <div>
              <dt>
                <kbd>Space</kbd>
              </dt>
              <dd>{t('Play / pause')}</dd>
            </div>
            <div>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>{t('Previous / next measure')}</dd>
            </div>
            <div>
              <dt>
                <kbd>Home</kbd>
              </dt>
              <dd>{t('Return to the beginning')}</dd>
            </div>
            <div>
              <dt>
                <kbd>M</kbd>
              </dt>
              <dd>{t('Toggle metronome')}</dd>
            </div>
            <div>
              <dt>
                <kbd>L</kbd>
              </dt>
              <dd>{t('Toggle loop')}</dd>
            </div>
            <div>
              <dt>
                <kbd>?</kbd>
              </dt>
              <dd>{t('Show keyboard shortcuts')}</dd>
            </div>
          </dl>
          <p>{t('Shortcuts are off when a text field, menu or button has focus.')}</p>
        </div>
        <button ref={backRef} className="button ink full-width" onClick={onClose}>
          {t('Back to the score')}
        </button>
      </div>
    </dialog>
  );
}
