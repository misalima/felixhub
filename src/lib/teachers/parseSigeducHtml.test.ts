import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyClassCode } from "./names";
import { parseSigeducHtml } from "./parseSigeducHtml";
import { parseSigeducTeacherReport } from "./parseSigeducReport";

function html(body: string, school = "ESCOLA ESTADUAL PROFº JOSÉ FÉLIX DE CARVALHO ALVES", year = "2026") {
  return Buffer.from(`<div id="relatorio">
 <h2> Relat&oacute;rio de Professores por Turma/ Ano/S&eacute;rie/Outros </h2>
 <div id="parametrosRelatorio"><table><tbody>
  <tr><th>Ano:</th><td> ${year}</td></tr>
  <tr><th>Escola:</th><td>${school}</td></tr>
 </tbody></table></div>
 <table class="tabelaRelatorio"><tbody>${body}</tbody></table>
</div>`, "latin1");
}

function component(name: string, ch: string, registration: string, teacher: string, status: string) {
  return `<tr><td width="25%"> ${name} </td><td>${ch}</td><td>${registration}</td><td><span>${teacher} </span></td><td>${status}</td></tr>`;
}

describe("leitura do .xls em HTML do SIGEduc", () => {
  const buffer = html(`
   <tr><td colspan="7"> ENSINO MÉDIO - 1ª SÉRIE</td></tr>
   <tr><td>Componente Curricular</td><td>CH</td><td>Matrícula</td><td>Professor</td><td>Situação do Componente Curricular</td></tr>
   <tr><td colspan="5">EMMAT1A  Turno: MATUTINO  Saldo de Vagas: 7</td></tr>
   ${component("ARTES", "1", "9999999 /1", "PROFESSOR FICTICIO ALFA", "ABERTA")}
   ${component("BIOLOGIA", "2", "9999999 /1", "PROFESSOR FICTICIO BETA (08/08/2026)", "CONSOLIDADA")}
   <tr><td colspan="5">EM1PP2026.1  Turno: MATUTINO  Saldo de Vagas: 50</td></tr>
   ${component("FÍSICA", "-", "-", "Não Informado", "ABERTA")}
   <tr><td colspan="7"> ENSINO MÉDIO - 3ª SÉRIE</td></tr>
   <tr><td colspan="5">EMMAT3A  Turno: MATUTINO  Saldo de Vagas: 6</td></tr>
   ${component("ARTE", "-", "-", "Não Informado", "EXCLUÍDA")}
   <tr><td colspan="7"> EJA - MODULAR - ENSINO MEDIO - EJA ENSINO MÉDIO (1ª A 3ª SÉRIE)</td></tr>
   <tr><td colspan="5">EJAMNOTEJAEA-LING  Turno: NOTURNO  Saldo de Vagas: 45</td></tr>
   ${component("QUÍMICA", "3", "9999999 /1", "PROFESSOR FICTICIO GAMA", "CONSOLIDADA")}
  `);

  it("lê turmas, componentes, situações e data de alocação", async () => {
    const result = parseSigeducHtml(buffer);
    expect(result.issues).toEqual([]);
    expect(result.schoolYear).toBe(2026);
    expect(result.rows.map((row) => [row.turma, row.componente, row.professor, row.situacao, row.alocadoEm])).toEqual([
      ["EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA", "ABERTA", null],
      ["EMMAT1A", "BIOLOGIA", "PROFESSOR FICTICIO BETA", "CONSOLIDADA", "2026-08-08"],
      ["EM1PP2026.1", "FÍSICA", null, "ABERTA", null],
      ["EMMAT3A", "ARTE", null, "EXCLUÍDA", null],
      ["EJAMNOTEJAEA-LING", "QUÍMICA", "PROFESSOR FICTICIO GAMA", "CONSOLIDADA", null],
    ]);
    expect(JSON.stringify(result)).not.toContain("9999999");
  });

  it("detecta o formato pelo conteúdo", async () => {
    const result = await parseSigeducTeacherReport(buffer, 2026);
    expect(result.format).toBe("xls_html");
    expect(result.issues).toEqual([]);
    expect(result.classCodes).toHaveLength(4);
  });

  it("bloqueia relatório de outra escola", async () => {
    const result = await parseSigeducTeacherReport(html(`
      <tr><td colspan="5">EMMAT1A Turno: MATUTINO Saldo de Vagas: 7</td></tr>
      ${component("ARTES", "1", "9999999 /1", "PROFESSOR FICTICIO ALFA", "ABERTA")}
    `, "ESCOLA ESTADUAL OUTRA"), 2026);
    expect(result.issues.some((issue) => issue.code === "SCHOOL_MISMATCH")).toBe(true);
  });

  it("reconhece turma regular pelo padrão do código", () => {
    expect(classifyClassCode("EMMAT2A")).toBe("regular");
    expect(classifyClassCode("EMVES2C")).toBe("regular");
    expect(classifyClassCode("EMMAT1A")).toBe("regular");
    expect(classifyClassCode("EM1PP2026.1")).toBe("partial_progression");
    expect(classifyClassCode("EJAMNOTEJAEA-LING")).toBe("eja");
    expect(classifyClassCode("EMNOT1A")).toBe("unknown_regular");
  });

  it("confere o total do arquivo real, quando disponível localmente", async () => {
    const path = "/Users/misaellima/Downloads/professores-por-turma.xls";
    if (!existsSync(path)) return;
    const result = await parseSigeducTeacherReport(readFileSync(path), 2026);
    expect(result.rows).toHaveLength(399);
    expect(result.classCodes).toHaveLength(32);
    expect(result.issues).toEqual([]);
  });
});
