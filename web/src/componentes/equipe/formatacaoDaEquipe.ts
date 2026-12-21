/** Menor quantidade de assentos que uma equipe pode contratar. */
export const MINIMO_DE_ASSENTOS = 2;

/** Validação simples de e-mail; a de verdade é do servidor (400 `email-invalido`). */
export const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 14 dígitos viram 00.000.000/0000-00; o que não tiver 14 dígitos fica como veio. */
export function formatarCnpj(cnpj: string): string {
  const digitos = cnpj.replace(/\D/g, "");
  if (digitos.length !== 14) return cnpj;
  return digitos.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

const inteiro = new Intl.NumberFormat("pt-BR");
const umaCasa = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** Tokens abreviados: 950, "12,5 mil", "1,2 mi". */
export function formatarTokens(tokens: number): string {
  if (tokens < 1000) return inteiro.format(tokens);
  if (tokens < 1_000_000) return `${umaCasa.format(tokens / 1000)} mil`;
  return `${umaCasa.format(tokens / 1_000_000)} mi`;
}

/** "42 pedidos · 1,2 mi tokens". */
export function formatarConsumoDoMes(consumo: { pedidos: number; tokens: number }): string {
  const pedidos = `${inteiro.format(consumo.pedidos)} ${consumo.pedidos === 1 ? "pedido" : "pedidos"}`;
  return `${pedidos} · ${formatarTokens(consumo.tokens)} tokens`;
}

/** Mês local no formato AAAA-MM. */
export function mesDe(momento: Date): string {
  return `${momento.getFullYear()}-${String(momento.getMonth() + 1).padStart(2, "0")}`;
}

/** O mês atual e os `quantos` anteriores, do mais recente ao mais antigo (AAAA-MM). */
export function mesesRecentes(agora: Date = new Date(), quantos = 12): string[] {
  return Array.from({ length: quantos + 1 }, (_, i) => mesDe(new Date(agora.getFullYear(), agora.getMonth() - i, 1)));
}

const nomeDoMesFormatado = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });

function anoEMes(mes: string): { ano: number; numero: number } {
  const [ano = 1970, numero = 1] = mes.split("-").map(Number);
  return { ano, numero };
}

/** "2026-12" vira "dezembro de 2026". */
export function nomeDoMes(mes: string): string {
  const { ano, numero } = anoEMes(mes);
  return nomeDoMesFormatado.format(new Date(ano, numero - 1, 1));
}

/** Quantos dias tem o mês AAAA-MM. */
export function diasNoMes(mes: string): number {
  const { ano, numero } = anoEMes(mes);
  return new Date(ano, numero, 0).getDate();
}

/** Centavos viram moeda no padrão pt-BR, ex.: 12345 e "brl" viram "R$ 123,45". */
export function formatarValor(centavos: number, moeda: string): string {
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda.toUpperCase() }).format(centavos / 100);
  } catch {
    return `${moeda.toUpperCase()} ${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2 }).format(centavos / 100)}`;
  }
}

/** Último uso relativo ("há 5 min", "há 3 dias"); nulo é "Nunca usou". */
export function descreverUltimoUso(momento: number | null, agora: number = Date.now()): string {
  if (momento === null) return "Nunca usou";
  const minutos = Math.floor(Math.max(0, agora - momento) / 60_000);
  if (minutos < 1) return "agora há pouco";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}
