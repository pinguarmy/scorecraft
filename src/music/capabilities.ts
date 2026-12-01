import { t } from '../i18n/catalogs/music';
import { subscribeLocale } from '../i18n/runtime';
import type { Element, Node } from '@xmldom/xmldom';

const capabilitySummary = () => t('Basic pitch and rhythm; some performance markings are not played');
// Keep the existing string export live for callers that import it before a language switch.
export let PLAYBACK_CAPABILITY_SUMMARY = capabilitySummary();
subscribeLocale(() => {
  PLAYBACK_CAPABILITY_SUMMARY = capabilitySummary();
});

/** Disclose unsupported performance details without changing the source notation. */
export function scoreDetailWarnings(root: Element, tempoSeen: boolean): string[] {
  return scoreDetailWarningKeys(root, tempoSeen).map((key) => t(key));
}

export function scoreDetailWarningKeys(root: Element, tempoSeen: boolean): string[] {
  const all = (tag: string) => Array.from(root.getElementsByTagName(tag));
  const warnings: string[] = [];
  if (!tempoSeen)
    warnings.push('No tempo marking found. Playback starts at 100 BPM. You can set the tempo to match the original.');
  if (all('octave-shift').length)
    warnings.push(
      'The score contains octave-shift lines. MusicXML sets their display position; playback uses the written note pitches. Check the lines against the original.',
    );
  if (all('fermata').length) warnings.push('Fermatas are displayed but do not extend playback duration.');
  if (all('slur').length)
    warnings.push(
      'Closed slurs between consecutive notes in one voice slightly extend the piano release without changing note onsets or written durations. Cross-voice and open slurs are ignored. Ties merge consecutive notes of the same pitch.',
    );
  if (
    all('dynamics').some((dynamic) => {
      let direction: Node | null = dynamic.parentNode;
      while (direction && direction.nodeName !== 'direction') direction = direction.parentNode;
      const explicit =
        direction &&
        Array.from((direction as Element).getElementsByTagName('sound')).some(
          (sound) =>
            sound.hasAttribute('dynamics') &&
            sound.getAttribute('dynamics')!.trim() !== '' &&
            Number.isFinite(Number(sound.getAttribute('dynamics'))) &&
            Number(sound.getAttribute('dynamics')) >= 0,
        );
      return (
        !explicit &&
        Array.from(dynamic.childNodes).some(
          (node) => node.nodeType === 1 && !['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'].includes(node.nodeName),
        )
      );
    })
  )
    warnings.push(
      'Some dynamics fall outside the supported ppp to fff range and are ignored. Common markings use fixed approximations; explicit sound dynamics take priority.',
    );
  if (all('ornaments').length)
    warnings.push('Ornaments are displayed but do not generate extra notes during playback.');
  if (
    all('note').some(
      (note) =>
        !note.getElementsByTagName('grace').length &&
        !note.getElementsByTagName('cue').length &&
        !Array.from(note.childNodes).some((child) => child.nodeName === 'duration' && Number(child.textContent) > 0),
    )
  )
    warnings.push(
      'Some notes lack a valid duration and will not play. Playback does not infer durations from dots or tuplets.',
    );
  if (
    all('part').some((part) => {
      const tab =
        Array.from(part.getElementsByTagName('staff-type')).some((type) => type.textContent?.trim() === 'tablature') ||
        Array.from(part.getElementsByTagName('clef')).some((clef) =>
          Array.from(clef.getElementsByTagName('sign')).some((sign) => sign.textContent?.trim() === 'TAB'),
        );
      return Array.from(part.getElementsByTagName('note')).some((note) => {
        if (['pitch', 'unpitched', 'rest', 'grace', 'cue'].some((tag) => note.getElementsByTagName(tag).length))
          return false;
        const duration = Array.from(note.childNodes).find((child) => child.nodeName === 'duration');
        const positionOnly = ['string', 'fret'].some((tag) => note.getElementsByTagName(tag).length);
        return Number(duration?.textContent) > 0 && (tab || positionOnly);
      });
    })
  )
    warnings.push(
      'Some tablature notes specify a string or fret without a pitch. They will not play; playback does not infer pitch from tuning.',
    );
  if (
    all('technical').some((technical) =>
      ['bend', 'slide', 'hammer-on', 'pull-off', 'harmonic'].some((tag) => technical.getElementsByTagName(tag).length),
    ) ||
    all('slide').length
  )
    warnings.push(
      'Bends, slides, hammer-ons, pull-offs and harmonics are displayed but not performed. Notes with explicit pitches still play at those pitches.',
    );
  return warnings;
}
