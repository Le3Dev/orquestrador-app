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
