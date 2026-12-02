import { useId } from 'react';
import { libraryItemDetail, type LibraryItem, type ResumeTarget } from '../app/library-items';
import { t } from '../i18n/catalogs/library-discovery';
import '../styles/resume-practice.css';

export function ResumePractice({
  target,
  onOpen,
  disabled,
}: {
  target: ResumeTarget;
  onOpen: (item: LibraryItem) => void;
  disabled: boolean;
}) {
  const id = useId();
  const { item, practice } = target;
  const detail = libraryItemDetail(item);
  return (
    <div className="resume-practice">
      <div className="resume-kicker">{t('Last opened')}</div>
      <h2 id={id} className="resume-title" dir="auto">
        {item.title}
      </h2>
      {detail && (
        <div id={`${id}-detail`} className="resume-detail" dir="auto">
          {detail}
        </div>
      )}
      {practice && (
        <div id={`${id}-practice`} className="resume-detail">
          {practice.loop
            ? t('Saved practice · {tempo} BPM · loop measures {start}–{end}', {
                tempo: practice.tempo,
                ...practice.loop,
              })
            : t('Saved practice · {tempo} BPM', { tempo: practice.tempo })}
        </div>
      )}
      <button
        className="button ink"
        aria-describedby={[id, detail && `${id}-detail`, practice && `${id}-practice`].filter(Boolean).join(' ')}
        disabled={disabled}
        onClick={() => onOpen(item)}
      >
        {t('Resume practice')} <span aria-hidden="true">↗</span>
      </button>
    </div>
  );
}
