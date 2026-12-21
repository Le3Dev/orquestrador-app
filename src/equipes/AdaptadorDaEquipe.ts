import {
  Assento,
  ConsumoDaEquipe,
  ConsumoDaPessoa,
  ConsumoDoDia,
  ConsumoDoMes,
  Equipe,
  ErroDaEquipe,
  Fatura,
  MinhaEquipe,
  SituacaoDaFatura,
  SituacaoNaEquipe,
} from "./Equipe";

/**
 * Converte o JSON do serviço de licenças (e o payload do token da licença)
 * para os objetos do app, validando cada campo. Resposta fora do contrato vira
 * erro 502 `resposta-invalida`.
 */

type Bruto = Record<string, unknown>;

function objeto(valor: unknown): Bruto | null {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Bruto) : null;
}

function invalida(campo: string): ErroDaEquipe {
  return new ErroDaEquipe(502, "resposta-invalida", `Resposta inesperada do servidor de licenças (campo "${campo}").`);
}

function texto(bruto: Bruto, campo: string): string {
  const valor = bruto[campo];
  if (typeof valor === "string") return valor;
  if (typeof valor === "number" && Number.isFinite(valor)) return String(valor);
  throw invalida(campo);
}

function textoOuNulo(bruto: Bruto, campo: string): string | null {
  return bruto[campo] === null || bruto[campo] === undefined ? null : texto(bruto, campo);
}

function numero(bruto: Bruto, campo: string): number {
  const valor = bruto[campo];
  if (typeof valor !== "number" || !Number.isFinite(valor)) throw invalida(campo);
  return valor;
}

function inteiroNaoNegativo(bruto: Bruto, campo: string): number {
  const valor = numero(bruto, campo);
  if (!Number.isInteger(valor) || valor < 0) throw invalida(campo);
  return valor;
}

function numeroOuNulo(bruto: Bruto, campo: string): number | null {
  return bruto[campo] === null || bruto[campo] === undefined ? null : numero(bruto, campo);
}

function consumoDe(valor: unknown): ConsumoDoMes | null {
  if (valor === null || valor === undefined) return null;
  const bruto = objeto(valor);
  if (bruto === null) throw invalida("consumoDoMes");
  return { pedidos: numero(bruto, "pedidos"), subagentes: numero(bruto, "subagentes"), tokens: numero(bruto, "tokens") };
}

export function equipeDe(valor: unknown): Equipe {
  const bruto = objeto(valor);
  if (bruto === null) throw invalida("equipe");
  const plano = bruto.plano;
  if (plano !== "mensal" && plano !== "anual") throw invalida("plano");
  return {
    id: texto(bruto, "id"),
    razaoSocial: texto(bruto, "razaoSocial"),
    cnpj: texto(bruto, "cnpj"),
    assentosContratados: numero(bruto, "assentosContratados"),
    assentosOcupados: numero(bruto, "assentosOcupados"),
    plano,
    situacao: texto(bruto, "situacao"),
    pagaAte: numeroOuNulo(bruto, "pagaAte"),
    assentosExcedentes: inteiroNaoNegativo(bruto, "assentosExcedentes"),
  };
}

export function assentoDe(valor: unknown): Assento {
  const bruto = objeto(valor);
  if (bruto === null) throw invalida("assento");
  return {
    id: texto(bruto, "id"),
    email: textoOuNulo(bruto, "email"),
    gestor: bruto.gestor === true,
    codigoDeAtivacao: textoOuNulo(bruto, "codigoDeAtivacao"),
    vinculadoEm: numeroOuNulo(bruto, "vinculadoEm"),
    ultimoUsoEm: numeroOuNulo(bruto, "ultimoUsoEm"),
    consumoDoMes: consumoDe(bruto.consumoDoMes),
  };
}

export function minhaEquipeDe(valor: unknown): MinhaEquipe {
  const bruto = objeto(valor);
  if (bruto === null || !Array.isArray(bruto.assentos)) throw invalida("assentos");
  return { equipe: equipeDe(bruto.equipe), assentos: bruto.assentos.map(assentoDe) };
}

const SITUACOES_DA_FATURA: readonly SituacaoDaFatura[] = ["paga", "aberta", "falhou", "cancelada", "rascunho"];

function consumoDoDiaDe(valor: unknown): ConsumoDoDia {
  const bruto = objeto(valor);
  if (bruto === null) throw invalida("dias");
  const dia = texto(bruto, "dia");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw invalida("dia");
  return {
    dia,
    pedidos: inteiroNaoNegativo(bruto, "pedidos"),
    subagentes: inteiroNaoNegativo(bruto, "subagentes"),
    tokensDeEntrada: inteiroNaoNegativo(bruto, "tokensDeEntrada"),
    tokensDeSaida: inteiroNaoNegativo(bruto, "tokensDeSaida"),
  };
}

function consumoDaPessoaDe(valor: unknown): ConsumoDaPessoa {
  const bruto = objeto(valor);
  if (bruto === null || !Array.isArray(bruto.dias)) throw invalida("pessoas");
  return { email: texto(bruto, "email"), assentoId: textoOuNulo(bruto, "assentoId"), dias: bruto.dias.map(consumoDoDiaDe) };
}

export function consumoDaEquipeDe(valor: unknown): ConsumoDaEquipe {
  const bruto = objeto(valor);
  if (bruto === null || !Array.isArray(bruto.pessoas)) throw invalida("pessoas");
  return { mes: texto(bruto, "mes"), pessoas: bruto.pessoas.map(consumoDaPessoaDe) };
}

export function faturaDe(valor: unknown): Fatura {
  const bruto = objeto(valor);
  if (bruto === null) throw invalida("fatura");
  const situacao = SITUACOES_DA_FATURA.find((s) => s === bruto.situacao);
  if (situacao === undefined) throw invalida("situacao");
  return {
    id: texto(bruto, "id"),
    numero: textoOuNulo(bruto, "numero"),
    criadaEm: numero(bruto, "criadaEm"),
    pagaEm: numeroOuNulo(bruto, "pagaEm"),
    valor: inteiroNaoNegativo(bruto, "valor"),
    moeda: texto(bruto, "moeda"),
    situacao,
    urlDoPdf: textoOuNulo(bruto, "urlDoPdf"),
    urlDaFatura: textoOuNulo(bruto, "urlDaFatura"),
  };
}

export function faturasDe(valor: unknown): Fatura[] {
  const faturas = campoDe(valor, "faturas");
  if (!Array.isArray(faturas)) throw invalida("faturas");
  return faturas.map(faturaDe);
}

/** Lê o campo `campo` de um corpo `{ campo: ... }` do servidor. */
export function campoDe(valor: unknown, campo: string): unknown {
  const bruto = objeto(valor);
  if (bruto === null) throw invalida(campo);
  return bruto[campo];
}

/**
 * Situação do usuário na equipe, lida do payload do token (JWS) sem verificar a
 * assinatura: serve só para a tela decidir o que mostrar; quem autoriza é o servidor.
 */
export function situacaoDoToken(token: string | null): SituacaoNaEquipe {
  const nenhuma: SituacaoNaEquipe = { ehGestor: false, equipe: null };
  if (token === null) return nenhuma;
  const partes = token.split(".");
  const meio = partes[1];
  if (partes.length !== 3 || meio === undefined || meio === "") return nenhuma;
  try {
    const payload = objeto(JSON.parse(Buffer.from(meio, "base64url").toString("utf8")));
    if (payload === null) return nenhuma;
    const id = payload.equipe;
    if ((typeof id !== "string" || id === "") && typeof id !== "number") return nenhuma;
    const nome = typeof payload.nomeDaEquipe === "string" ? payload.nomeDaEquipe : "";
    return { ehGestor: payload.gestor === true, equipe: { id: String(id), nome } };
  } catch {
    return nenhuma;
  }
}
