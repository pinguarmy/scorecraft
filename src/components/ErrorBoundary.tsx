import { t } from '../i18n/catalogs/library-ui';
import React from 'react';

type Props = { children: React.ReactNode };
type State = { error: Error | null };

/** Keeps a render crash from leaving a blank page. Saved scores live in the local
 * library (.data/library); changes not yet written there are backed up in the
 * browser's IndexedDB outbox (see practice/library.ts), so reloading keeps both. */
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };
  private headingRef = React.createRef<HTMLHeadingElement>();

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('ScoreCraft render error:', error, info.componentStack);
  }

  componentDidMount() {
    this.headingRef.current?.focus();
  }

  componentDidUpdate(_: Props, previous: State) {
    if (this.state.error && !previous.error) this.headingRef.current?.focus();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const detail = error.stack?.includes(error.message)
      ? error.stack
      : `${error.name}: ${error.message}\n${error.stack ?? ''}`.trim();
    return (
      <main className="error-boundary">
        <div className="error-boundary-card" role="alert">
          <div className="eyebrow">{t('Something went wrong')}</div>
          <h1 ref={this.headingRef} tabIndex={-1}>
            {t('This page couldn’t open')}
          </h1>
          <p>{t('ScoreCraft couldn’t display this screen.')}</p>
          <p>
            {t(
              'Your saved scores are safe in the local library. This browser backs up pending changes so you can continue after reloading. If the backup hadn’t finished, your last edit may be missing.',
            )}
          </p>
          <div className="error-boundary-actions">
            <button type="button" className="button primary" onClick={() => window.location.reload()}>
              {t('Reload page')}
            </button>
            <button type="button" className="button quiet" onClick={() => this.setState({ error: null })}>
              {t('Try again')}
            </button>
          </div>
          <details className="error-boundary-details">
            <summary>{t('Error details (include these in a bug report)')}</summary>
            <pre>{detail}</pre>
          </details>
        </div>
      </main>
    );
  }
}
