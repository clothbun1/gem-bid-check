import { PDFDocument } from 'pdf-lib';

export interface TrimGemPdfResult {
  file: File;
  wasTrimmed: boolean;
  originalPageCount: number;
  uploadedPageCount: number;
}

const TRIM_THRESHOLD_PAGES = 40;
const FIRST_PAGES_COUNT = 10;
const LAST_PAGES_COUNT = 15;

export async function trimGemPdf(file: File): Promise<TrimGemPdfResult> {
  const arrayBuffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();

  if (totalPages < TRIM_THRESHOLD_PAGES) {
    return {
      file,
      wasTrimmed: false,
      originalPageCount: totalPages,
      uploadedPageCount: totalPages,
    };
  }

  const indexSet = new Set<number>();
  for (let i = 0; i < Math.min(FIRST_PAGES_COUNT, totalPages); i++) {
    indexSet.add(i);
  }
  for (let i = Math.max(0, totalPages - LAST_PAGES_COUNT); i < totalPages; i++) {
    indexSet.add(i);
  }

  const pageIndices = Array.from(indexSet).sort((a, b) => a - b);

  const trimmedDoc = await PDFDocument.create();
  const copiedPages = await trimmedDoc.copyPages(srcDoc, pageIndices);
  for (const page of copiedPages) {
    trimmedDoc.addPage(page);
  }

  const trimmedBytes = await trimmedDoc.save();
  const trimmedFile = new File([new Uint8Array(trimmedBytes)], file.name, {
    type: 'application/pdf',
    lastModified: file.lastModified,
  });

  return {
    file: trimmedFile,
    wasTrimmed: true,
    originalPageCount: totalPages,
    uploadedPageCount: pageIndices.length,
  };
}
