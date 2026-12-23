import { describe, expect, it } from "vitest";

import { Ata } from "./Ata";
import { ataEmMarkdown, nomeDoArquivoDaAta } from "./ataEmMarkdown";
import { ErroDeReunioes } from "./ErroDeReunioes";
import { Fala } from "./Fala";
import { Reuniao } from "./Reuniao";

const INICIO = new Date(2026, 11, 23, 14, 5);

const ATA = {
  resumo: "Planejamento do lançamento.",
  decisoes: ["Lançar na sexta"],
  tarefas: [{ oque: "Revisar o texto", quem: "Ana", quando: "quinta" }, { oque: "Avisar o time" }],
  emailDeRetorno: { assunto: "Resumo da reunião", corpo: "Olá a todos..." },
};

function nova(): Reuniao {
  return Reuniao.iniciar({ id: "r1", inicio: INICIO });
}

describe("Fala", () => {
  it("apara o texto, arredonda os tempos e é imutável", () => {
    const fala = Fala.criar({ origem: "voce", texto: "  oi  ", inicioMs: 10.4, fimMs: 900.6 });
    expect(fala.paraDados()).toEqual({ origem: "voce", texto: "oi", inicioMs: 10, fimMs: 901 });
    expect(Object.isFrozen(fala)).toBe(true);
  });

  it.each([
    [{ origem: "voce" as const, texto: " ", inicioMs: 0, fimMs: 1 }, /texto/],
    [{ origem: "voce" as const, texto: "a", inicioMs: -1, fimMs: 1 }, /zero/],
    [{ origem: "outras" as const, texto: "a", inicioMs: 10, fimMs: 5 }, /terminar antes/],
  ])("recusa dados inválidos", (dados, mensagem) => {
    expect(() => Fala.criar(dados)).toThrow(mensagem);
  });
});

describe("Reuniao", () => {
  it("começa gravando, com título padrão quando não vem", () => {
    const reuniao = nova();
    expect(reuniao.situacao).toBe("gravando");
    expect(reuniao.titulo).toMatch(/^Reunião de /);
    expect(Reuniao.iniciar({ id: "r2", titulo: "  Daily  ", inicio: INICIO }).titulo).toBe("Daily");
  });

  it("acrescenta falas em ordem e ignora a mesma fala reenviada", () => {
    const reuniao = nova();
    expect(
      reuniao.acrescentarFalas([
        { origem: "outras", texto: "segunda", inicioMs: 2000, fimMs: 3000 },
        { origem: "voce", texto: "primeira", inicioMs: 1000, fimMs: 1500 },
      ]),
    ).toBe(2);
    expect(reuniao.acrescentarFalas([{ origem: "voce", texto: "primeira", inicioMs: 1000, fimMs: 1500 }])).toBe(0);
    expect(reuniao.falas.map((fala) => fala.texto)).toEqual(["primeira", "segunda"]);
    expect(reuniao.transcricao()).toBe("[00:01] Você: primeira\n[00:02] Outras pessoas: segunda");
  });

  it("segue as transições gravando → organizando → pronta, e erro → organizando", () => {
    const reuniao = nova();
    reuniao.acrescentarFalas([{ origem: "voce", texto: "oi", inicioMs: 0, fimMs: 1 }]);
    expect(() => reuniao.registrarAta(Ata.criar(ATA))).toThrow(ErroDeReunioes);
    reuniao.encerrar(new Date(INICIO.getTime() + 60_000));
    expect(reuniao.situacao).toBe("organizando");
    expect(() => reuniao.acrescentarFalas([{ origem: "voce", texto: "x", inicioMs: 5, fimMs: 6 }])).toThrow(/encerrada/);
    expect(() => reuniao.encerrar(new Date())).toThrow(/encerrada/);
    reuniao.registrarFalha("deu ruim");
    expect(reuniao.situacao).toBe("erro");
    expect(reuniao.erro).toBe("deu ruim");
    reuniao.organizarDeNovo();
    expect(reuniao.situacao).toBe("organizando");
    expect(reuniao.erro).toBeNull();
    reuniao.registrarAta(Ata.criar(ATA));
    expect(reuniao.situacao).toBe("pronta");
    expect(() => reuniao.registrarFalha("x")).toThrow(ErroDeReunioes);
  });

  it("vai e volta dos dados sem perder nada", () => {
    const reuniao = nova();
    reuniao.acrescentarFalas([{ origem: "outras", texto: "oi", inicioMs: 0, fimMs: 1 }]);
    reuniao.encerrar(new Date(INICIO.getTime() + 1000));
    reuniao.registrarAta(Ata.criar(ATA));
    const dados = reuniao.paraDados();
    expect(Reuniao.reconstituir(dados).paraDados()).toEqual(dados);
    expect(reuniao.resumo()).toMatchObject({ id: "r1", situacao: "pronta", quantidadeDeFalas: 1, temAta: true });
  });

  it("gera o nome do arquivo e o Markdown da ata", () => {
    const reuniao = Reuniao.iniciar({ id: "r1", titulo: 'Cliente: "X/Y"?', inicio: INICIO });
    reuniao.acrescentarFalas([{ origem: "voce", texto: "oi", inicioMs: 0, fimMs: 1 }]);
    reuniao.encerrar(new Date(INICIO.getTime() + 120_000));
    reuniao.registrarAta(Ata.criar(ATA));
    expect(nomeDoArquivoDaAta(reuniao)).toBe("2026-12-23 14h05 - Cliente X Y.md");
    const md = ataEmMarkdown(reuniao);
    expect(md).toContain("## Decisões\n\n- Lançar na sexta");
    expect(md).toContain("- [ ] Revisar o texto (quem: Ana; até: quinta)");
    expect(md).toContain("- [ ] Avisar o time\n");
    expect(md).toContain("**Assunto:** Resumo da reunião");
    expect(md).toContain("[00:00] Você: oi");
  });
});

describe("Ata", () => {
  it("lê o JSON do modelo com cercas e normaliza nulos", () => {
    const ata = Ata.daRespostaDoModelo(
      '```json\n{"resumo":" R ","decisoes":["", "D"],"tarefas":[{"oque":"T","quem":null,"quando":""}],"emailDeRetorno":{"assunto":"A","corpo":"C"}}\n```',
    );
    expect(ata.paraDados()).toEqual({ resumo: "R", decisoes: ["D"], tarefas: [{ oque: "T" }], emailDeRetorno: { assunto: "A", corpo: "C" } });
    expect(Object.isFrozen(ata)).toBe(true);
    expect(Object.isFrozen(ata.decisoes)).toBe(true);
  });

  it("aceita listas ausentes como vazias", () => {
    const ata = Ata.daRespostaDoModelo('{"resumo":"R","emailDeRetorno":{"assunto":"A","corpo":"C"}}');
    expect(ata.decisoes).toEqual([]);
    expect(ata.tarefas).toEqual([]);
  });

  it.each([
    ["", /vazia/],
    ["sem json", /JSON/],
    ["{ quebrado", /JSON/],
    ['{"resumo": 1}', /fora do formato/],
    ['{"resumo":"","emailDeRetorno":{"assunto":"A","corpo":"C"}}', /fora do formato/],
  ])("recusa resposta inválida: %s", (resposta, mensagem) => {
    expect(() => Ata.daRespostaDoModelo(resposta)).toThrow(mensagem);
  });
});
