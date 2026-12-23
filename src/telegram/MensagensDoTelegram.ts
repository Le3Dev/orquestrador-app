import { TAMANHO_MAXIMO_DA_MENSAGEM } from "./FachadaDaBotApiDoTelegram";

/** No celular, mais que isso vira parede de texto: o resto fica na conversa do app. */
export const PARTES_MAXIMAS_DA_RESPOSTA = 4;
export const AVISO_DE_RESPOSTA_CORTADA = "\n\n… (resposta cortada; o texto inteiro está na conversa do Assistente, no app)";

/**
 * Divide um texto em partes de até `limite` caracteres, cortando de
 * preferência entre parágrafos, depois entre linhas e depois entre palavras.
 * Com mais de `partesMaximas` partes, a última termina com o aviso de corte.
 */
export function dividirMensagem(
  texto: string,
  limite = TAMANHO_MAXIMO_DA_MENSAGEM,
  partesMaximas = PARTES_MAXIMAS_DA_RESPOSTA,
): string[] {
  const partes: string[] = [];
  let resto = texto.trim();
  while (resto.length > 0) {
    if (resto.length <= limite) {
      partes.push(resto);
      break;
    }
    const janela = resto.slice(0, limite);
    const minimo = Math.floor(limite / 2);
    let corte = janela.lastIndexOf("\n\n");
    if (corte < minimo) corte = janela.lastIndexOf("\n");
    if (corte < minimo) corte = janela.lastIndexOf(" ");
    if (corte < minimo) corte = limite;
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  if (partes.length <= partesMaximas) {
    return partes;
  }
  const mantidas = partes.slice(0, partesMaximas);
  const ultima = mantidas[partesMaximas - 1] ?? "";
  mantidas[partesMaximas - 1] = `${ultima.slice(0, limite - AVISO_DE_RESPOSTA_CORTADA.length).trimEnd()}${AVISO_DE_RESPOSTA_CORTADA}`;
  return mantidas;
}

/** Textos que a pessoa recebe no Telegram. */
export const TEXTOS = {
  trabalhando: "Trabalhando…",
  comecando: "Combinado, começando agora…",
  cancelado: "Tudo bem, cancelei esse plano.",
  pronto: "Pronto.",
  planoJaDecidido: "Esse plano já foi decidido.",
  naoAutorizado:
    "Desculpe, este assistente é particular e não atende esta conversa.",
  semPareamento:
    "Olá! Para começar, abra no app o Telegram e toque no link de conexão que aparece lá.",
  conectado:
    "Pronto, conectado! A partir de agora é só me mandar seus pedidos por texto ou por voz.",
  jaConectado: "Já estamos conectados. É só mandar seu pedido.",
  codigoInvalido: "Esse link de conexão não vale. Gere um novo no app e toque nele de novo.",
  codigoExpirado: "Esse link de conexão expirou. Gere um novo no app e toque nele de novo.",
  soTextoEVoz: "Por enquanto eu entendo só mensagens de texto e de voz.",
  audioLongo: "Esse áudio é longo demais para mim. Pode mandar um mais curto ou escrever o pedido?",
  audioIncompreensivel: "Não consegui entender o áudio. Pode mandar o pedido por texto?",
  falhaGeral: "Não consegui cuidar do pedido agora. Tente de novo em instantes.",
  falhaNoArquivo: (nome: string) => `Não consegui mandar o arquivo "${nome}" (ele pode passar de 50 MB). Ele está no computador.`,
  naoTerminou: (motivo: string) => `Não consegui terminar o pedido: ${motivo}`,
  entendi: (texto: string) => `Entendi: "${texto}"`,
  planoProposto: "Este é o plano. Posso fazer?",
} as const;
