import { randomUUID } from "node:crypto";
import os from "node:os";

import { toString as qrEmTexto } from "qrcode";

import { ConexaoComAPonte } from "../celular/ConexaoComAPonte";
import { FachadaDaPonte } from "../celular/FachadaDaPonte";
import { CifraDoCofre, RepositorioDoCelularEmArquivo } from "../celular/RepositorioDoCelular";
import { OrquestracaoDoCelular, ServicoDoCelular } from "../celular/ServicoDoCelular";
import { cotasNoCelular } from "../celular/TradutorDaOrquestracao";
import { obterIdiomaDoApp } from "../idioma/IdiomaDoApp";
import { CofreDeTokens } from "../integracoes/cofre";
import { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";

export interface OpcoesDoCelular {
  pastaDeDados: string;
  /** O cofre do app (AES-256-GCM): cifra a chave secreta do computador no disco. */
  cofre: CofreDeTokens;
  /** URL do serviço de licenças (é também a ponte); null = sem serviço. */
  base: string | null;
  licenca: () => string | null;
  orquestracao: OrquestracaoDoCelular;
  janelasDaCota: () => readonly JanelaDaCota[];
  versaoDoApp: string;
}

/** Usa o cofre das integrações para um texto qualquer (a chave secreta vai no campo do token). */
function cifraDoCofre(cofre: CofreDeTokens): CifraDoCofre {
  return {
    cifrar: (texto) => cofre.cifrar({ accessToken: texto, refreshToken: null, expiraEm: null }),
    decifrar: (texto) => cofre.decifrar(texto)?.accessToken ?? null,
  };
}

/** Monta o controle pelo celular (ADR-72): repositório em arquivo, fachada HTTP da ponte, WebSocket e QR em SVG. */
export async function montarCelular(opcoes: OpcoesDoCelular): Promise<ServicoDoCelular> {
  const ponte = new FachadaDaPonte({ base: opcoes.base, licenca: opcoes.licenca });
  return new ServicoDoCelular({
    repositorio: await RepositorioDoCelularEmArquivo.abrir(opcoes.pastaDeDados, cifraDoCofre(opcoes.cofre)),
    ponte,
    criarConexao: (ouvinte) =>
      new ConexaoComAPonte({
        pedirTicket: async () => (await ponte.criarConexao()).ticket,
        urlDaConexao: (ticket) => ponte.urlDaConexao(ticket),
        ouvinte,
      }),
    orquestracao: opcoes.orquestracao,
    cotas: () => cotasNoCelular(opcoes.janelasDaCota()),
    gerarSvgDoQr: (texto) => qrEmTexto(texto, { type: "svg", errorCorrectionLevel: "M", margin: 1 }),
    nomeDoComputador: os.hostname(),
    versaoDoApp: opcoes.versaoDoApp,
    idioma: () => (obterIdiomaDoApp() === "en" ? "en" : "pt"),
    agora: () => new Date(),
    gerarId: randomUUID,
  });
}
