import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";
import { extractPdfTextWithLayout } from "./extractPdfText";
import { parseSigeducTeacherReport } from "./parseSigeducReport";

function renderPdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: [1400, 900], margin: 30 });
    const chunks: Buffer[] = [];
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.font("Courier").fontSize(9);
    let y = 30;
    for (const line of lines) {
      if (line === "\f") {
        document.addPage();
        y = 30;
        continue;
      }
      document.text(line, 30, y, { lineBreak: false });
      y += 16;
    }
    document.end();
  });
}

describe("extração de texto do PDF do SIGEduc", () => {
  it("lê um PDF sintético preservando colunas e quebra de página", async () => {
    const pdf = await renderPdf([
      "SIGEduc",
      "Relatório de Professores por Turma/ Ano/Série/Outros",
      "Ano: 2026",
      "Escola: ESCOLA ESTADUAL PROFº JOSÉ FÉLIX DE CARVALHO ALVES",
      "ENSINO MÉDIO - 1ª SÉRIE",
      "Componente Curricular          CH    Matrícula        Professor                 Situação do Componente",
      "                                                                                  Curricular",
      "EMMAT1A  Turno: MATUTINO  Saldo de Vagas: 6",
      "ARTES                    1    9999999 /1       PROFESSOR FICTICIO ALFA       ABERTA",
      "PRÁTICAS DE INTEGRAÇÃO COM O",
      "TERRITÓRIO (PIT)         2    9999999 /1       PROFESSOR FICTICIO BETA       ABERTA",
      "\f",
      "BIOLOGIA                 2    9999999 /1       PROFESSOR FICTICIO ALFA       CONSOLIDADA",
      "LÍNGUA ESTRANGEIRA MODERNA -",
      "                         -    -                Não Informado                 ABERTA",
      "INGLÊS",
      "ARTE                     -    -                Não Informado                 EXCLUÍDA",
    ]);

    const text = await extractPdfTextWithLayout(pdf);
    expect(text).toContain("\f");
    const result = await parseSigeducTeacherReport(pdf, 2026);
    expect(result.format).toBe("pdf");
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => [row.componente, row.professor, row.situacao])).toEqual([
      ["ARTES", "PROFESSOR FICTICIO ALFA", "ABERTA"],
      ["PRÁTICAS DE INTEGRAÇÃO COM O TERRITÓRIO (PIT)", "PROFESSOR FICTICIO BETA", "ABERTA"],
      ["BIOLOGIA", "PROFESSOR FICTICIO ALFA", "CONSOLIDADA"],
      ["LÍNGUA ESTRANGEIRA MODERNA - INGLÊS", null, "ABERTA"],
      ["ARTE", null, "EXCLUÍDA"],
    ]);
    expect(JSON.stringify(result)).not.toContain("9999999");
  });
});
