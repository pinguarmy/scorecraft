import { t } from '../i18n/catalogs/app';
import { t as scanT } from '../i18n/catalogs/scan-review';
import { useCallback, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import {
  inspectOpenOctaveShifts,
  readScore,
  removeOpenOctaveShiftsXml,
  updateNoteXml,
  updateTimeSignatureXml,
} from '../music';
import type { Score, ScoreNote } from '../music';
import { updatePartNameXml } from '../music/part-labels';
import { isPercussionNote, writtenNoteName } from './score-helpers';
import { editScoreMetadata, readInitialMeter, sourcePartName } from './score-xml';
import type { ActiveDocument, SetNotice } from './types';

/** App implements activate. Corrections pass preserve=true to keep the document and practice session. */
export type Activate = (next: Score, from: string, id: string, jobId?: string, preserve?: boolean) => void;

type Options = {
  score: Score | null;
  source: string;
  scoreRef: RefObject<Score | null>;
  activeRef: RefObject<ActiveDocument | null>;
  activate: Activate;
  setNotice: SetNotice;
  currentMeasureIndex: number;
};

/** Keep the 12 most recent versions for undo. */
const pushUndo = (items: string[], xml: string) => [...items.slice(-11), xml];

function correctedNoteName(score: Score, previous: ScoreNote, midi: number) {
  const next = score.parts.find((part) => part.id === previous.partId)?.notes.find((note) => note.id === previous.id);
  return writtenNoteName(next ?? { midi });
}

/**
 * Edit the title, composer, part names, open octave lines, time signatures and individual pitches.
 *
 * Build each edit from the MusicXML in scoreRef. Discard the result if another score replaced it during parsing.
 * Pass preserve=true to keep the document ID, practice settings and playback position.
 */
export function useScoreCorrections({
  score,
  source,
  scoreRef,
  activeRef,
  activate,
  setNotice,
  currentMeasureIndex,
}: Options) {
  const [editingMetadata, setEditingMetadata] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [composerDraft, setComposerDraft] = useState('');
  const [renamingPartId, setRenamingPartId] = useState<string | null>(null);
  const [partNameDraft, setPartNameDraft] = useState('');
  const [confirmOctaveRemoval, setConfirmOctaveRemoval] = useState(false);
  const [meterMeasure, setMeterMeasure] = useState(1);
  const [meterBeats, setMeterBeats] = useState(4);
  const [meterBeatType, setMeterBeatType] = useState(4);
  const [confirmMeter, setConfirmMeter] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [editPitch, setEditPitch] = useState(60);
  const [undo, setUndo] = useState<string[]>([]);

  const openOctaveCount = useMemo(() => {
    if (!score) return 0;
    try {
      return inspectOpenOctaveShifts(score.xml);
    } catch {
      return 0;
    }
  }, [score]);
  const allNotes = useMemo(() => score?.parts.flatMap((part) => part.notes) || [], [score]);
  const selectedNote = allNotes.find((n) => n.id === selectedNoteId);
  const visibleNotes = useMemo(
    () => allNotes.filter((n) => n.measure === currentMeasureIndex + 1),
    [allNotes, currentMeasureIndex],
  );

  /** Close editors on every score change. Only a new document resets the meter, undo history and note selection. */
  function resetForScore(next: Score, preserve: boolean) {
    setEditingMetadata(false);
    setRenamingPartId(null);
    setConfirmOctaveRemoval(false);
    setConfirmMeter(false);
    if (!preserve) {
      const meter = readInitialMeter(next.xml);
      setMeterMeasure(1);
      setMeterBeats(meter.beats);
      setMeterBeatType(meter.beatType);
      setUndo([]);
      setSelectedNoteId(null);
    }
  }

  /** Fill the editor with the current title and composer before toggling it. */
  function toggleMetadataEditor() {
    if (!score) return;
    setTitleDraft(score.title);
    setComposerDraft(score.composer);
    setEditingMetadata((v) => !v);
  }

  async function saveMetadata() {
    const current = scoreRef.current;
    const active = activeRef.current;
    if (!current || !active) return;
    try {
      const xml = editScoreMetadata(current.xml, { title: titleDraft, composer: composerDraft });
      const next = await readScore(xml, 'metadata.musicxml');
      if (scoreRef.current !== current) return;
      if (xml !== current.xml) setUndo((items) => pushUndo(items, current.xml));
      activate(next, active.source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: t(
          'Title and composer updated. MusicXML and MIDI exports will use the new title. Your document ID and practice settings are unchanged.',
        ),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not save changes: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  function requestMeterCorrection() {
    if (
      !score ||
      !Number.isInteger(meterMeasure) ||
      meterMeasure < 1 ||
      meterMeasure > score.measures.length ||
      !Number.isInteger(meterBeats) ||
      meterBeats < 1 ||
      meterBeats > 32 ||
      ![1, 2, 4, 8, 16, 32, 64].includes(meterBeatType)
    ) {
      setNotice({
        kind: 'error',
        text: t(
          'Choose a valid starting measure, a whole number from 1 to 32 for the top number, and a supported bottom number.',
        ),
      });
      return;
    }
    setConfirmMeter(true);
  }

  /** Changing any meter field cancels the pending confirmation. */
  function changeMeter(field: 'measure' | 'beats' | 'beatType', value: number) {
    if (field === 'measure') setMeterMeasure(value);
    else if (field === 'beats') setMeterBeats(value);
    else setMeterBeatType(value);
    setConfirmMeter(false);
  }

  async function correctMeter() {
    const current = scoreRef.current;
    const active = activeRef.current;
    if (!current || !active) return;
    try {
      const edited = await readScore(
        updateTimeSignatureXml(current.xml, meterBeats, meterBeatType, { measure: meterMeasure }),
        'meter-corrected.musicxml',
      );
      if (scoreRef.current !== current) return;
      setUndo((items) => pushUndo(items, current.xml));
      activate(edited, active.source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: t(
          'Time signature changed to {beats}/{beatType} starting at measure {measure}. Later time signature changes are unchanged. Check note lengths against the original. You can undo this in note corrections.',
          { measure: meterMeasure, beats: meterBeats, beatType: meterBeatType },
        ),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not change the time signature: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  async function removeOpenOctaves() {
    const current = scoreRef.current;
    const active = activeRef.current;
    if (!current || !active) return;
    try {
      const edited = await readScore(removeOpenOctaveShiftsXml(current.xml), 'corrected.musicxml');
      if (scoreRef.current !== current) return;
      setUndo((items) => pushUndo(items, current.xml));
      activate(edited, active.source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: t(
          'Removed the open octave lines from the browser copy. The pitches and original scan are unchanged. You can undo this in note corrections.',
        ),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not remove the octave lines: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  /** Start with the original source part name. Clicking Rename again on the same part closes the editor. */
  function beginPartRename(partId: string) {
    const current = scoreRef.current;
    const part = current?.parts.find((item) => item.id === partId);
    if (!current || !part?.sourcePartId) return;
    if (renamingPartId === partId) {
      setRenamingPartId(null);
      return;
    }
    setPartNameDraft(sourcePartName(current.xml, part.sourcePartId) ?? part.name);
    setRenamingPartId(partId);
  }

  async function renamePart() {
    const current = scoreRef.current;
    const active = activeRef.current;
    const part = current?.parts.find((item) => item.id === renamingPartId);
    if (!current || !active || !part?.sourcePartId) return;
    try {
      const edited = await readScore(
        updatePartNameXml(current.xml, part.sourcePartId, partNameDraft),
        'renamed.musicxml',
      );
      if (scoreRef.current !== current) return;
      setUndo((items) => pushUndo(items, current.xml));
      activate(edited, active.source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: t(
          'Source part name saved. All staves from this part now use the new name, including in MusicXML exports. Notes and practice settings are unchanged.',
        ),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not rename the part: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  /** The dropdown and scan review share this callback. Start each edit at the note’s written pitch. */
  const selectNote = useCallback((id: string) => {
    setSelectedNoteId(id);
    const n = scoreRef.current?.parts.flatMap((p) => p.notes).find((note) => note.id === id);
    if (n) setEditPitch(n.midi);
  }, []);

  async function correctNote() {
    if (!score || !selectedNote || isPercussionNote(selectedNote)) return;
    if (!Number.isInteger(editPitch) || editPitch < 0 || editPitch > 127) return;
    try {
      const previous = score.xml;
      const corrected = await readScore(updateNoteXml(score.xml, selectedNote.id, editPitch), 'corrected.musicxml');
      if (scoreRef.current !== score) return;
      setUndo((items) => pushUndo(items, previous));
      const active = activeRef.current;
      if (active) activate(corrected, source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: t('Changed {oldPitch} to {newPitch} in measure {measure}. Playback paused at your practice position.', {
          measure: selectedNote.measure,
          oldPitch: writtenNoteName(selectedNote),
          newPitch: correctedNoteName(corrected, selectedNote, editPitch),
        }),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not correct the note: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  /** Put a note back to the pitch in the archived scan result. Undo works as for any pitch correction. */
  async function restoreScanPitch(noteId: string, scanMidi: number) {
    const current = scoreRef.current;
    const active = activeRef.current;
    const note = current?.parts.flatMap((part) => part.notes).find((item) => item.id === noteId);
    if (!current || !active || !note) return;
    try {
      const restored = await readScore(updateNoteXml(current.xml, noteId, scanMidi), 'restored.musicxml');
      if (scoreRef.current !== current) return;
      setUndo((items) => pushUndo(items, current.xml));
      activate(restored, source, active.id, active.jobId, true);
      setNotice({
        kind: 'info',
        text: scanT('Restored the scan pitch {newPitch} (was {oldPitch}) in measure {measure}. You can undo this.', {
          measure: note.measure,
          oldPitch: writtenNoteName(note),
          newPitch: correctedNoteName(restored, note, scanMidi),
        }),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not correct the note: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  async function undoCorrection() {
    const xml = undo[undo.length - 1];
    if (!xml) return;
    const current = scoreRef.current;
    try {
      const restored = await readScore(xml, 'undo.musicxml');
      if (scoreRef.current !== current) return;
      const active = activeRef.current;
      if (active) activate(restored, source, active.id, active.jobId, true);
      setUndo((items) => items.slice(0, -1));
      setSelectedNoteId(null);
      setNotice({ kind: 'info', text: t('Undid the last score edit.') });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not undo the edit: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  return {
    metadata: {
      editing: editingMetadata,
      setEditing: setEditingMetadata,
      titleDraft,
      setTitleDraft,
      composerDraft,
      setComposerDraft,
      toggleEditor: toggleMetadataEditor,
      save: saveMetadata,
    },
    partNames: {
      renamingPartId,
      setRenamingPartId,
      draft: partNameDraft,
      setDraft: setPartNameDraft,
      begin: beginPartRename,
      save: renamePart,
    },
    octaves: {
      openCount: openOctaveCount,
      confirming: confirmOctaveRemoval,
      setConfirming: setConfirmOctaveRemoval,
      remove: removeOpenOctaves,
    },
    meter: {
      measure: meterMeasure,
      beats: meterBeats,
      beatType: meterBeatType,
      confirming: confirmMeter,
      setConfirming: setConfirmMeter,
      change: changeMeter,
      request: requestMeterCorrection,
      apply: correctMeter,
    },
    notes: {
      selectedNoteId,
      selectedNote,
      visibleNotes,
      selectNote,
      editPitch,
      setEditPitch,
      correct: correctNote,
      restoreScanPitch,
    },
    history: {
      undo,
      undoCorrection,
    },
    resetForScore,
  };
}

export type ScoreCorrections = ReturnType<typeof useScoreCorrections>;
