import { describe, expect, it } from "vitest";
import { decodeSagealHtml, parseSagealGradeMap } from "./parseSagealGradeMap";

function encodeLatin1(text: string): Buffer {
  return Buffer.from(text, "latin1");
}

function buildSampleSagealHtml(options?: {
  classCode?: string;
  students?: Array<{
    num: number;
    name: string;
    mat: [string, string, string, string, string, string, string];
    por: [string, string, string, string, string, string, string];
  }>;
}) {
  const classCode = options?.classCode ?? "EMMAT1A";
  const students = options?.students ?? [
    {
      num: 1,
      name: "ANA CLÁUDIA DA CONCEIÇÃO",
      mat: ["7,0", "6,5", "8,0", "7,5", "7,3", "-", "7,3"],
      por: ["5,0", "5,0", "4,0", "6,0", "5,0", "7,5", "6,1"],
    },
    {
      num: 2,
      name: "JOÃO PEDRO MENDONÇA",
      mat: ["4,0", "5,0", "5,0", "6,0", "5,0", "-", "5,0"],
      por: ["8,0", "8,0", "7,0", "7,0", "7,5", "-", "7,5"],
    },
  ];

  const rowsHtml = students
    .map(
      (student) => `
      <tr>
        <td>${student.num}</td>
        <td>${student.name}</td>
        ${student.mat.map((cell) => `<td>${cell}</td>`).join("")}
        ${student.por.map((cell) => `<td>${cell}</td>`).join("")}
      </tr>`,
    )
    .join("\n");

  return `<!DOCTYPE html>
<html>
<head><title>Mapa Geral de Notas</title></head>
<body>
  <table>
    <tr><td><b>GOVERNO DO ESTADO DE ALAGOAS - SAGEAL</b></td></tr>
    <tr><td>Mapa Geral de Notas · Ano Letivo: 2026 · Turma: ${classCode}</td></tr>
    <tr><td>Gerado em: 24/12/2026 09:30</td></tr>
  </table>
  <table border="1">
    <thead>
      <tr>
        <th rowspan="2">Nº</th>
        <th rowspan="2">Estudante</th>
        <th colspan="7">MATEMÁTICA</th>
        <th colspan="7">LÍNGUA PORTUGUESA E SUAS LITERATURAS</th>
      </tr>
      <tr>
        <th>1º</th><th>2º</th><th>3º</th><th>4º</th><th>MA</th><th>EF</th><th>MF</th>
        <th>1º</th><th>2º</th><th>3º</th><th>4º</th><th>MA</th><th>EF</th><th>MF</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
}

describe("parseSagealGradeMap", () => {
  it("decodifica HTML em ISO-8859-1 preservando acentos e extrai turma, componentes e notas", () => {
    const buffer = encodeLatin1(buildSampleSagealHtml());
    const decoded = decodeSagealHtml(buffer);
    expect(decoded).toContain("ANA CLÁUDIA DA CONCEIÇÃO");
    expect(decoded).toContain("MATEMÁTICA");

    const parsed = parseSagealGradeMap(buffer);
    expect(parsed.errors).toEqual([]);
    expect(parsed.classCode).toBe("EMMAT1A");
    expect(parsed.classDisplayName).toBe("1MA");
    expect(parsed.schoolYear).toBe(2026);
    expect(parsed.sourceGeneratedAt).toBe("2026-12-24T09:30:00-03:00");
    expect(parsed.subjects).toHaveLength(2);
    expect(parsed.subjects.map((subject) => subject.name)).toEqual([
      "MATEMÁTICA",
      "LÍNGUA PORTUGUESA E SUAS LITERATURAS",
    ]);
    expect(parsed.students).toHaveLength(2);

    const ana = parsed.students[0];
    expect(ana.rowNumber).toBe(1);
    expect(ana.name).toBe("ANA CLÁUDIA DA CONCEIÇÃO");
    expect(ana.grades[0].ma.value).toBe(7.3);
    expect(ana.grades[0].ef.value).toBeNull();
    expect(ana.grades[0].mf.value).toBe(7.3);
    expect(ana.grades[1].ma.value).toBe(5.0);
    expect(ana.grades[1].ef.value).toBe(7.5);
    expect(ana.grades[1].mf.value).toBe(6.1);

    const joao = parsed.students[1];
    expect(joao.grades[0].mf.value).toBe(5.0);
    expect(joao.grades[0].ef.value).toBeNull();
  });

  it("lê mapa com 39 alunos e ignora linhas de rodapé ou cabeçalho repetido", () => {
    const students = Array.from({ length: 39 }, (_, index) => ({
      num: index + 1,
      name: `ESTUDANTE ${index + 1} DA SILVA`,
      mat: ["6,0", "6,0", "6,0", "6,0", "6,0", "-", "6,0"] as [string, string, string, string, string, string, string],
      por: ["7,0", "7,0", "7,0", "7,0", "7,0", "-", "7,0"] as [string, string, string, string, string, string, string],
    }));

    const html = buildSampleSagealHtml({ students }).replace(
      "</tbody>",
      `<tr><td></td><td>Total de estudantes: 39</td><td colspan="14"></td></tr></tbody>`,
    );

    const parsed = parseSagealGradeMap(encodeLatin1(html));
    expect(parsed.errors).toEqual([]);
    expect(parsed.students).toHaveLength(39);
    expect(parsed.students[38].rowNumber).toBe(39);
  });

  it("rejeita arquivos binários XLS/XLSX com mensagem orientativa", () => {
    const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

    expect(parseSagealGradeMap(ole2).errors[0]).toMatch(/binário/i);
    expect(parseSagealGradeMap(zip).errors[0]).toMatch(/binário/i);
  });

  it("identifica a turma no texto mesmo sem rótulo 'Turma:' e com marcadores S/N", () => {
    const html = `<html><body>
      <div>Escola Estadual Félix Lima - EMMAT2B - Ensino Médio</div>
      <table>
        <tr>
          <td rowspan="2">N°</td>
          <td rowspan="2">Estudante</td>
          <td colspan="7">PROJETO DE VIDA</td>
        </tr>
        <tr>
          <td>1°</td><td>2°</td><td>3°</td><td>4°</td><td>MA</td><td>EF</td><td>MF</td>
        </tr>
        <tr>
          <td>1</td>
          <td>MARIA JOSÉ</td>
          <td>S/N</td><td>S/N</td><td>S/N</td><td>S/N</td><td>-</td><td>-</td><td>S/N</td>
        </tr>
      </table>
    </body></html>`;

    const parsed = parseSagealGradeMap(encodeLatin1(html));
    expect(parsed.errors).toEqual([]);
    expect(parsed.classCode).toBe("EMMAT2B");
    expect(parsed.classDisplayName).toBe("2MB");
    expect(parsed.students[0].grades[0].mf).toEqual({ value: null, raw: "S/N" });
  });

  it("lê a estrutura real do SAGEAL (tabela aninhada, rowspan=1, <div> nos componentes, EF=0,0 e Projeto de Vida em branco)", () => {
    const realStructureHtml = `<h2> Mapa Geral de Notas </h2>
<div style="padding-left: 20 pt;">
  Notas de todos os estudantes, em todas os Componentes Curriculares da turma 
 <strong>EMMAT1A</strong>.
</div>
<table class="tabelaRelatorio" width="100%">
 <caption>Mapa Geral de Notas</caption>
 <thead>
  <tr class="linhaCinza">
   <th>Escola: </th><td>ESCOLA ESTADUAL PROFº JOSÉ FÉLIX DE CARVALHO ALVES</td>
   <th>Oferta de Ensino:</th><td>ENSINO MÉDIO</td>
  </tr>
  <tr class="linhaCinza">
   <th>Ano/Série/Outros: </th><td>1ª SÉRIE</td>
   <th>Turno:</th><td>MATUTINO</td>
  </tr>
 </thead>
 <tbody>
  <tr class="linhaCinza"><th colspan="4"> </th></tr>
  <tr>
   <td colspan="4">
    <table class="tabelaRelatorio" width="100%">
     <thead>
      <tr>
       <th rowspan="1">Nº</th>
       <th rowspan="1">Estudante</th>
       <td colspan="7"><div>ARTES</div></td>
       <td colspan="7"><div>PROJETO DE VIDA</div></td>
       <td colspan="7"><div>SOCIOLOGIA</div></td>
      </tr>
      <tr>
       <th></th><th></th>
       <th>1°</th><th>2°</th><th>3°</th><th>4°</th><th>MA</th><th>EF</th><th>MF</th>
       <th>1°</th><th>2°</th><th>3°</th><th>4°</th><th>MA</th><th>EF</th><th>MF</th>
       <th>1°</th><th>2°</th><th>3°</th><th>4°</th><th>MA</th><th>EF</th><th>MF</th>
      </tr>
     </thead>
     <tbody>
      <tr>
       <td>1</td><td>BEATRIZ GABRIELA DA SILVA</td>
       <td> 8,2 </td><td> 8,4 </td><td> 8,6 </td><td> 9,0 </td><td> 8,6 </td><td> 0,0 </td><td> 8,6 </td>
       <td> </td><td> </td><td> </td><td> </td><td> 0,0 </td><td> 0,0 </td><td> 0,0 </td>
       <td> 8,1 </td><td> 8,1 </td><td> 9,3 </td><td> 8,5 </td><td> 8,5 </td><td> 0,0 </td><td> 8,5 </td>
      </tr>
      <tr>
       <td>43 </td><td>MARIA ELAYNE FARIAS DA SILVA</td>
       <td> 6,0 </td><td> 6,0 </td><td> 6,0 </td><td> 6,0 </td><td> 6,0 </td><td> 0,0 </td><td> 6,0 </td>
       <td> </td><td> </td><td> </td><td> </td><td> 0,0 </td><td> 0,0 </td><td> 0,0 </td>
       <td> 7,7 </td><td> 7,7 </td><td> 0,0 </td><td> 8,0 </td><td> 5,9 </td><td> 0,0 </td><td> 0,0 </td>
      </tr>
     </tbody>
    </table>
   </td>
  </tr>
  <tr><td colspan="10"> MA - Média Anual / EF - Exame Final / MF - Média Final </td></tr>
 </tbody>
</table>`;

    const parsed = parseSagealGradeMap(encodeLatin1(realStructureHtml));
    expect(parsed.errors).toEqual([]);
    expect(parsed.classCode).toBe("EMMAT1A");
    expect(parsed.classDisplayName).toBe("1MA");
    expect(parsed.subjects.map((subject) => subject.name)).toEqual([
      "ARTES",
      "PROJETO DE VIDA",
      "SOCIOLOGIA",
    ]);
    expect(parsed.students).toHaveLength(2);
    expect(parsed.students[0].name).toBe("BEATRIZ GABRIELA DA SILVA");
    expect(parsed.students[0].grades[1].b1.value).toBeNull();
    expect(parsed.students[0].grades[1].mf.value).toBe(0);
    expect(parsed.students[1].rowNumber).toBe(43);
    expect(parsed.students[1].grades[2].ma.value).toBe(5.9);
    expect(parsed.students[1].grades[2].ef.value).toBe(0);
    expect(parsed.students[1].grades[2].mf.value).toBe(0);
  });
});
