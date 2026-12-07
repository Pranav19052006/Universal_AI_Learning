import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ContentSourceMethod, ResourceType } from '@prisma/client';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { ocrProvider } from './ocrProvider';

export interface ExtractedPageBlock {
  pageNumber: number;
  chunkIndex: number;
  sourceMethod: ContentSourceMethod;
  contentText: string;
  wordCount: number;
  charCount: number;
}

export interface DocumentExtractionOutcome {
  pages: ExtractedPageBlock[];
  ocrUsed: boolean;
  requiresManualOcrNotice?: string;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function splitLongTextIntoPages(
  text: string,
  sourceMethod: ContentSourceMethod,
  maxCharsPerPage = 2800,
): ExtractedPageBlock[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const blocks: ExtractedPageBlock[] = [];
  let offset = 0;
  let pageNumber = 1;

  while (offset < clean.length) {
    let sliceEnd = Math.min(offset + maxCharsPerPage, clean.length);
    if (sliceEnd < clean.length) {
      const lastBreak = clean.lastIndexOf('\n', sliceEnd);
      if (lastBreak > offset + maxCharsPerPage * 0.5) {
        sliceEnd = lastBreak;
      }
    }
    const piece = clean.slice(offset, sliceEnd).trim();
    if (piece.length > 0) {
      blocks.push({
        pageNumber,
        chunkIndex: 0,
        sourceMethod,
        contentText: piece,
        wordCount: countWords(piece),
        charCount: piece.length,
      });
      pageNumber += 1;
    }
    offset = sliceEnd;
  }

  return blocks;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export async function extractPdfPages(
  buffer: Buffer,
): Promise<DocumentExtractionOutcome> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFontsDir = path.join(
    path.dirname(require.resolve('pdfjs-dist/package.json')),
    'standard_fonts',
  );
  const standardFontDataUrl = pathToFileURL(`${standardFontsDir}${path.sep}`).href;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl,
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0,
  });

  const doc = await loadingTask.promise;
  const pages: ExtractedPageBlock[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (pageText.length > 0) {
        pages.push({
          pageNumber,
          chunkIndex: 0,
          sourceMethod: ContentSourceMethod.PDF_TEXT,
          contentText: pageText,
          wordCount: countWords(pageText),
          charCount: pageText.length,
        });
      }
    }
  } finally {
    await doc.destroy();
  }

  const totalChars = pages.reduce((sum, p) => sum + p.charCount, 0);
  if (pages.length === 0 || totalChars < 25) {
    return {
      pages: [],
      ocrUsed: false,
      requiresManualOcrNotice:
        'Scanned PDF detected (no embedded text layer). Upload scanned page images (PNG/JPEG) for direct Tesseract OCR or enable a PDF-to-image rasterizer.',
    };
  }

  return { pages, ocrUsed: false };
}

export async function extractDocxPages(
  buffer: Buffer,
): Promise<DocumentExtractionOutcome> {
  const result = await mammoth.extractRawText({ buffer });
  const pages = splitLongTextIntoPages(
    result.value ?? '',
    ContentSourceMethod.DOCX_TEXT,
  );
  return { pages, ocrUsed: false };
}

export async function extractPptxSlides(
  buffer: Buffer,
): Promise<DocumentExtractionOutcome> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const numB = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return numA - numB;
    });

  const pages: ExtractedPageBlock[] = [];
  for (let i = 0; i < slideFiles.length; i += 1) {
    const file = zip.file(slideFiles[i]);
    if (!file) continue;
    const xml = await file.async('text');
    const runs = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) =>
      decodeXmlEntities(m[1]),
    );
    const slideText = runs.join(' ').replace(/\s+/g, ' ').trim();
    if (slideText.length > 0) {
      pages.push({
        pageNumber: i + 1,
        chunkIndex: 0,
        sourceMethod: ContentSourceMethod.PPTX_SLIDE,
        contentText: slideText,
        wordCount: countWords(slideText),
        charCount: slideText.length,
      });
    }
  }

  return { pages, ocrUsed: false };
}

export function extractTxtPages(buffer: Buffer): DocumentExtractionOutcome {
  const text = buffer.toString('utf8');
  return {
    pages: splitLongTextIntoPages(text, ContentSourceMethod.TXT),
    ocrUsed: false,
  };
}

export async function extractImageOcrPages(
  buffer: Buffer,
): Promise<DocumentExtractionOutcome> {
  const ocr = await ocrProvider.recognizeImage(buffer);
  if (!ocr.text) {
    return {
      pages: [],
      ocrUsed: true,
      requiresManualOcrNotice:
        'OCR completed but no readable text was detected in the image.',
    };
  }
  return {
    pages: [
      {
        pageNumber: 1,
        chunkIndex: 0,
        sourceMethod: ContentSourceMethod.OCR,
        contentText: ocr.text,
        wordCount: countWords(ocr.text),
        charCount: ocr.text.length,
      },
    ],
    ocrUsed: true,
  };
}

export async function extractDocumentContent(
  resourceType: ResourceType,
  buffer: Buffer,
): Promise<DocumentExtractionOutcome> {
  switch (resourceType) {
    case ResourceType.PDF:
      return extractPdfPages(buffer);
    case ResourceType.DOCX:
      return extractDocxPages(buffer);
    case ResourceType.PPTX:
      return extractPptxSlides(buffer);
    case ResourceType.TXT:
      return extractTxtPages(buffer);
    case ResourceType.IMAGE:
      return extractImageOcrPages(buffer);
    default:
      throw new Error(`Unsupported extraction resource type: ${resourceType}`);
  }
}
