import type {ImageSource} from './vision-image.js';

export interface ExtractionOptions {
  signal?:AbortSignal;
  /** Native process deadline, 1–60000 ms. Defaults to 15000. */
  timeoutMs?:number;
}
export interface PDFOptions extends ExtractionOptions {
  /** Read the first 1–32 pages. Defaults to 16. */
  maxPages?:number;
}
/** Host-only text layer extraction for a trusted PDF up to 8 MiB. Requires pdftotext. */
export function extractPDF(bytes:Uint8Array,options?:PDFOptions):Promise<string>;
/** Host-only English OCR via Tesseract on an opaque, re-encoded image. */
export function readImageText(source:ImageSource,options?:ExtractionOptions):Promise<string>;
