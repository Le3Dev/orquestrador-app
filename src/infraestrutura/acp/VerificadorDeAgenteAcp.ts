import { tmpdir } from "node:os";

import { ambienteSemSessaoPai } from "../claudecode/ArgumentosDoClaudeCode";
import { ErroJsonRpc } from "../motores/ProcessoJsonRpc";
import { FachadaAcp } from "./FachadaAcp";
import { AgenteParaOPerfil, criarPerfilAcpGenerico } from "./PerfilAcpGenerico";

const LIMITE_DA_VERIFICACAO_MS = 20_000;

/** O que a conversa curta com o agente revelou. */
export interface VerificacaoDoAgenteAcp {
  /** A versão que o agente informou no `initialize` (`agentInfo.version`), se informou. */
  versao: string | null;
  /** Verdadeiro: abriu a sessão. Falso: o agente pediu login. Nulo: não deu para saber. */
  logado: boolean | null;
  /** O que deu errado ao conversar com o agente, quando não é falta de login. */
  erro: string | null;
}

export type VerificadorDeAgenteAcp = (executavel: string, agente: AgenteParaOPerfil) => Promise<VerificacaoDoAgenteAcp>;

function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * Confere um agente cadastrado sem gastar cota: inicia o processo com o comando
 * do cadastro, faz o `initialize` (a versão vem do `agentInfo`) e abre uma
 * sessão (`session/new`, numa pasta temporária, sem servidores MCP) sem enviar
 * prompt, fechando-a em seguida. O erro de autenticação do ACP (-32000) vira
 * "não logado". `NO_BROWSER` e o limite de tempo evitam que um agente que
 * esperaria o login no navegador ou no terminal prenda a verificação.
 */
export const verificarAgenteAcp: VerificadorDeAgenteAcp = async (executavel, agente) => {
  const perfil = criarPerfilAcpGenerico(agente, { executavel: () => executavel });
  const comando = perfil.comando();
  const fachada = new FachadaAcp(
    {
      executavel: comando.executavel,
      argumentos: comando.argumentosIniciais,
      pasta: tmpdir(),
      ambiente: { ...perfil.ambiente(ambienteSemSessaoPai(process.env)), NO_BROWSER: "true" },
      dono: { orquestradorId: "catalogo-de-motores", sessaoId: "catalogo-de-motores" },
      nomeDoCli: perfil.nomeDoCli,
      informacoesDoCliente: { nome: "orquestrador-de-agentes", versao: "1.0.0" },
    },
    { aoAtualizar: () => undefined, aoPedirPermissao: async () => null },
  );
  const limite = setTimeout(() => fachada.derrubar(), LIMITE_DA_VERIFICACAO_MS);
  let versao: string | null = null;
  try {
    const capacidades = await fachada.inicializar();
    versao = capacidades.agente?.versao || null;
    const sessao = await fachada.novaSessao(tmpdir(), []);
    await fachada.fecharSessao(sessao.sessaoId);
    return { versao, logado: true, erro: null };
  } catch (erro) {
    if (erro instanceof ErroJsonRpc && perfil.ehFaltaDeLogin(erro.message, erro.codigo)) {
      return { versao, logado: false, erro: null };
    }
    if (fachada.foiDerrubada) {
      return { versao, logado: null, erro: `o ${agente.nome} não respondeu em ${LIMITE_DA_VERIFICACAO_MS / 1000} s` };
    }
    const detalhe = fachada.erroPadrao.trim().slice(0, 300);
    return { versao, logado: null, erro: detalhe === "" ? mensagemDe(erro) : `${mensagemDe(erro)} (${detalhe})` };
  } finally {
    clearTimeout(limite);
    await fachada.encerrarComCalma();
  }
};
