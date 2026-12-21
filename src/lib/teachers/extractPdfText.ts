type TextItem = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
};

type PositionedItem = { text: string; x: number; y: number; width: number; height: number };

function isTextItem(item: unknown): item is TextItem {
  return Boolean(item && typeof item === "object" && "str" in item && "transform" in item);
}

function renderLine(items: PositionedItem[]): string {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let output = "";
  let cursor: number | null = null;
  for (const item of sorted) {
    if (!item.text) continue;
    const charWidth = item.text.trim().length > 0 && item.width > 0
      ? item.width / Math.max(item.text.length, 1)
      : Math.max(item.height * 0.5, 3);
    if (cursor !== null) {
      const gap = item.x - cursor;
      if (gap > charWidth * 0.3) {
        const spaces = Math.max(1, Math.min(80, Math.round(gap / Math.max(charWidth, 1))));
        if (!output.endsWith(" ") && !item.text.startsWith(" ")) output += " ".repeat(spaces);
        else if (spaces > 1) output += " ".repeat(spaces - 1);
      } else if (gap > 0 && !output.endsWith(" ") && !item.text.startsWith(" ") && output.length > 0) {
        // Itens adjacentes do mesmo trecho permanecem unidos.
      }
    }
    output += item.text;
    cursor = item.x + item.width;
  }
  return output.replace(/\s+$/, "");
}

/**
 * Extrai o texto do PDF preservando a posição horizontal, de forma equivalente ao `pdftotext -layout`.
 * As páginas são separadas por quebra de página (\f).
 */
export async function extractPdfTextWithLayout(buffer: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const document = await loadingTask.promise;
  const pages: string[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines: Array<{ y: number; items: PositionedItem[] }> = [];
      for (const raw of content.items) {
        if (!isTextItem(raw) || !raw.str) continue;
        const item: PositionedItem = {
          text: raw.str,
          x: raw.transform[4],
          y: raw.transform[5],
          width: raw.width,
          height: raw.height || Math.abs(raw.transform[3]) || 10,
        };
        const tolerance = Math.max(2, item.height * 0.4);
        const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
        if (line) line.items.push(item);
        else lines.push({ y: item.y, items: [item] });
      }
      lines.sort((a, b) => b.y - a.y);
      pages.push(lines.map((line) => renderLine(line.items)).filter((line) => line.trim()).join("\n"));
      page.cleanup();
    }
  } finally {
    await document.destroy();
  }
  return pages.map((page, index) => (index === 0 ? page : `\f${page}`)).join("\n");
}
