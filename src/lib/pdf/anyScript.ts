import type { jsPDF } from 'jspdf';

/**
 * Text in any script for PDF files.
 *
 * The fonts built into PDF readers cover Latin letters only, and jsPDF cannot
 * join or reorder letters the way Hindi, Bengali or Arabic need, whatever font
 * it is given. The browser can, so it draws such text as a small picture, with
 * the fonts of the device it was typed on. Latin text stays text, so it can be
 * searched and copied.
 */

/** True when the built-in fonts lack a character of the text. */
export const needsPicture = (text: string): boolean => /[^\n\x20-\x7e\xa0-\xff]/.test(text);

/** Text for the built-in fonts, with "?" for anything they lack. */
export const latinOnly = (text: string): string => text.replace(/[^\n\x20-\x7e\xa0-\xff]/g, '?');

export interface TextStyle {
  /** In points, like all sizes here. */
  size: number;
  bold?: boolean;
  color?: string;
}

export interface TextPicture {
  dataUrl: string;
  width: number;
  height: number;
}

/** Draws text within a width, or returns null where nothing can be drawn (outside a browser). */
export type DrawText = (text: string, maxWidth: number, style: TextStyle) => TextPicture | null;

const LINE_HEIGHT = 1.35;
/** Pixels per point: about 290 dots per inch, sharp in print. */
const SCALE = 4;

/** Pieces a line may be broken between. Chinese has no spaces, so ask the browser where words end. */
const piecesOf = (text: string, by: 'word' | 'grapheme'): string[] => {
  if (typeof Intl.Segmenter !== 'function') return by === 'word' ? text.split(/(?<=\s)/) : [...text];
  return [...new Intl.Segmenter(undefined, { granularity: by }).segment(text)].map((piece) => piece.segment);
};

/** Break text into lines no wider than `maxWidth`. A word that does not fit on a line of its own is cut. */
export function wrapText(text: string, maxWidth: number, widthOf: (text: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    const add = (piece: string, pieces: 'word' | 'grapheme') => {
      if (widthOf((line + piece).trimEnd()) <= maxWidth) {
        line += piece;
      } else if (pieces === 'word' && widthOf(piece.trimEnd()) > maxWidth) {
        for (const part of piecesOf(piece, 'grapheme')) add(part, 'grapheme');
      } else {
        if (line.trim()) lines.push(line.trimEnd());
        line = piece.trimStart();
      }
    };
    for (const piece of piecesOf(paragraph, 'word')) add(piece, 'word');
    return [...lines, line.trimEnd()];
  });
}

/** The first letter with a direction decides, as in the browser's dir="auto". */
const isRightToLeft = (text: string) => /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);

/** Draws with a canvas. The same text is drawn once: names repeat on every line of a log. */
export function canvasDrawer(): DrawText {
  const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const drawn = new Map<string, TextPicture>();
  if (!context) return () => null;

  return (text, maxWidth, { size, bold = false, color = '#1e1e1e' }) => {
    const key = JSON.stringify([text, maxWidth, size, bold, color]);
    const known = drawn.get(key);
    if (known) return known;

    const font = `${bold ? '700' : '400'} ${size}px system-ui, "Noto Sans", sans-serif`;
    context.font = font;
    const widthOf = (part: string) => context.measureText(part).width;
    const lines = wrapText(text, maxWidth, widthOf);
    // Marks above and below the letters reach outside the measured width a little.
    const width = Math.min(maxWidth, Math.ceil(Math.max(...lines.map(widthOf))) + 2);
    const height = lines.length * size * LINE_HEIGHT;

    const { canvas } = context;
    canvas.width = Math.ceil(width * SCALE);
    canvas.height = Math.ceil(height * SCALE);
    // Setting the size clears everything set before.
    context.scale(SCALE, SCALE);
    context.font = font;
    context.fillStyle = color;
    context.textBaseline = 'middle';
    const rtl = isRightToLeft(text);
    context.direction = rtl ? 'rtl' : 'ltr';
    context.textAlign = 'start';
    lines.forEach((line, i) => context.fillText(line, rtl ? width : 0, (i + 0.5) * size * LINE_HEIGHT));

    const picture = { dataUrl: canvas.toDataURL('image/png'), width, height };
    drawn.set(key, picture);
    return picture;
  };
}

/** Put a picture made by DrawText on the page. Repeated pictures are stored in the file once. */
export function placePicture(doc: jsPDF, picture: TextPicture, x: number, y: number): void {
  doc.addImage(picture.dataUrl, 'PNG', x, y, picture.width, picture.height, undefined, 'FAST');
}
