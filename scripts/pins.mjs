// Pinned upstream files for the recognition engine. Change a URL only together with its SHA-256.
export const AUDIVERIS_VERSION = '5.11.0';
export const AUDIVERIS_COMMIT = '9e1e55cd2746037d059345881c53e6a6754bffbd';
export const AUDIVERIS_SOURCE = `https://github.com/Audiveris/audiveris/tree/${AUDIVERIS_COMMIT}`;
export const AUDIVERIS_DOWNLOAD = `https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}`;
export const AUDIVERIS_LICENSE = {
  name: 'Audiveris-AGPL-3.0.txt',
  url: `https://raw.githubusercontent.com/Audiveris/audiveris/${AUDIVERIS_COMMIT}/LICENSE`,
  sha256: '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
};

const tessdata = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata/ced78752cc61322fb554c280d13360b35b8684e4';
/** The legacy-compatible English model, not the LSTM-only tessdata_fast one. */
export const ENGLISH_MODEL = {
  name: 'eng.traineddata',
  url: `${tessdata}/eng.traineddata`,
  sha256: 'daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047',
};
export const ENGLISH_MODEL_LICENSE = {
  name: 'tessdata-LICENSE.txt',
  url: `${tessdata}/LICENSE`,
  sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
export const ENGLISH_MODEL_NOTICE = `Tesseract English legacy + LSTM model, Apache-2.0\n${ENGLISH_MODEL.url}\nSHA256 ${ENGLISH_MODEL.sha256}\n`;
