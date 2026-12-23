import { describe, expect, it } from "vitest";

import {
  MensagemDoCelular,
  MensagemDoComputador,
  escreverMensagem,
  lerMensagemDoCelular,
  lerMensagemDoComputador,
} from "./Mensagens";
import { ResumoDoOrquestrador, TurnoNoCelular } from "./TiposDeApoio";

const resumo: ResumoDoOrquestrador = {
  id: "o-1",
  nome: "Site",
  situacao: "precisa-de-voce",
  pendencia: { tipo: "plano", turnoId: "t-1", resumo: "Vou criar a página" },
  subagentesAtivos: 2,
  ultimaAtividadeEm: "2026-12-23T12:00:00.000Z",
  avisarNoCelular: true,
};

const turno: TurnoNoCelular = {
  id: "t-1",
  pedido: "Crie a página",
  iniciadoEm: "2026-12-23T11:00:00.000Z",
  concluidoEm: null,
  situacao: "em-andamento",
  sintese: null,
  plano: { resumo: "Vou criar a página", topicos: ["HTML", "CSS"], temMais: true, pendente: true },
  perguntas: [{ texto: "Qual cor?", opcoes: ["Azul", "Vermelho"], multipla: false }],
};

const doCelular: MensagemDoCelular[] = [
  { tipo: "ola", pedidoId: "p", versaoDoApp: "1.0.0", plataforma: "ios" },
  { tipo: "listar-orquestradores", pedidoId: "p" },
  { tipo: "abrir-conversa", pedidoId: "p", orquestradorId: "o-1" },
  { tipo: "abrir-conversa", pedidoId: "p", orquestradorId: "o-1", limite: 20 },
  { tipo: "ver-sintese-completa", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1" },
  { tipo: "ver-plano-completo", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1" },
  { tipo: "enviar-pedido", pedidoId: "p", orquestradorId: "o-1", texto: "Ajuste: use azul" },
  { tipo: "aprovar-plano", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1" },
  { tipo: "aprovar-plano", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1", observacoes: "ok" },
  { tipo: "descartar-plano", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1" },
  { tipo: "responder-pergunta", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1", resposta: "Azul" },
  { tipo: "cancelar", pedidoId: "p", orquestradorId: "o-1" },
];

const doComputador: MensagemDoComputador[] = [
  { tipo: "ola", nomeDoComputador: "Mesa", versaoDoApp: "1.5.2" },
  { tipo: "resultado", pedidoId: "p", ok: true },
  { tipo: "resultado", pedidoId: "p", ok: false, erro: { codigo: "plano-mudou", mensagem: "O plano mudou." } },
  {
    tipo: "orquestradores",
    lista: [resumo, { ...resumo, id: "o-2", situacao: "livre", pendencia: null, ultimaAtividadeEm: null }],
    cotas: [{ motor: "claude", nome: "5 horas", utilizacao: 0.4, renovaEm: null }],
    atualizadoEm: "2026-12-23T12:00:00.000Z",
  },
  { tipo: "orquestradores", pedidoId: "p", lista: [], cotas: [], atualizadoEm: "2026-12-23T12:00:00.000Z" },
  { tipo: "conversa", pedidoId: "p", orquestradorId: "o-1", turnos: [turno] },
  { tipo: "sintese-completa", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1", markdown: "# Feito" },
  { tipo: "plano-completo", pedidoId: "p", orquestradorId: "o-1", turnoId: "t-1", markdown: "# Plano" },
  { tipo: "orquestrador-mudou", resumo },
  {
    tipo: "turno-atualizado",
    orquestradorId: "o-1",
    turno: { ...turno, situacao: "concluido", sintese: { resumo: "Pronto", topicos: [], temMais: false }, plano: null },
  },
];

describe("mensagens do celular", () => {
  it("todos os tipos vão e voltam", () => {
    for (const m of doCelular) expect(lerMensagemDoCelular(escreverMensagem(m))).toEqual(m);
  });

  it("tolera campos extras", () => {
    expect(lerMensagemDoCelular('{"tipo":"listar-orquestradores","pedidoId":"p","novo":1}')).not.toBeNull();
  });

  it("devolve null para tipo desconhecido ou mensagem malformada, sem lançar", () => {
    const invalidas = [
      "{",
      "null",
      "[]",
      '"ola"',
      '{"tipo":"desconhecido","pedidoId":"p"}',
      '{"tipo":"toString","pedidoId":"p"}',
      '{"tipo":"listar-orquestradores"}',
      '{"tipo":"ola","pedidoId":"p","versaoDoApp":"1","plataforma":"windows"}',
      '{"tipo":"abrir-conversa","pedidoId":"p","orquestradorId":"o","limite":0}',
      '{"tipo":"enviar-pedido","pedidoId":"p","orquestradorId":"o","texto":"  "}',
      '{"tipo":"aprovar-plano","pedidoId":"p","orquestradorId":"o"}',
      '{"tipo":"responder-pergunta","pedidoId":"p","orquestradorId":"o","turnoId":"t"}',
    ];
    for (const texto of invalidas) expect(lerMensagemDoCelular(texto)).toBeNull();
  });
});

describe("mensagens do computador", () => {
  it("todos os tipos vão e voltam", () => {
    for (const m of doComputador) expect(lerMensagemDoComputador(escreverMensagem(m))).toEqual(m);
  });

  it("devolve null para tipo desconhecido ou conteúdo malformado", () => {
    const invalidas: unknown[] = [
      { tipo: "nada" },
      { tipo: "resultado", pedidoId: "p", ok: "sim" },
      { tipo: "resultado", pedidoId: "p", ok: false, erro: { codigo: "x" } },
      { tipo: "orquestradores", lista: [{ ...resumo, situacao: "dormindo" }], cotas: [], atualizadoEm: "x" },
      { tipo: "orquestradores", lista: [], cotas: [{ motor: "c", nome: "n", utilizacao: "1", renovaEm: null }], atualizadoEm: "x" },
      { tipo: "conversa", pedidoId: "p", orquestradorId: "o", turnos: [{ ...turno, perguntas: [{ texto: "?" }] }] },
      { tipo: "turno-atualizado", orquestradorId: "o", turno: { ...turno, plano: { resumo: "", topicos: [], temMais: false } } },
      { tipo: "orquestrador-mudou", resumo: { ...resumo, pendencia: { tipo: "outro", turnoId: "t", resumo: "" } } },
    ];
    for (const x of invalidas) expect(lerMensagemDoComputador(JSON.stringify(x))).toBeNull();
  });
});
