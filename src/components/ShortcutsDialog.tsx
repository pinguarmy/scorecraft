import { t } from '../i18n/catalogs/practice-ui';
import type { RefObject } from 'react';
import { Icon } from './Icon';

type Props = {
  dialogRef: RefObject<HTMLElement | null>;
  onClose: () => void;
};

/** The dialog hook handles focus and Escape; clicking the backdrop also closes the dialog. */
export function ShortcutsDialog({ dialogRef, onClose }: Props) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keys-title"
        className="shortcut-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-heading">
          <h2 id="keys-title">{t('Keyboard shortcuts')}</h2>
          <button autoFocus className="icon-button" onClick={onClose} aria-label={t('Close keyboard shortcuts')}>
            <Icon name="close" />
          </button>
        </div>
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
        <button className="button ink full-width" onClick={onClose}>
          {t('Back to the score')}
        </button>
      </section>
    </div>
  );
}
