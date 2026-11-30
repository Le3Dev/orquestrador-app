import { FERRAMENTA_DE_DELEGACAO } from "../../orquestracao/InstrucoesDoOrquestrador";
import { ehFerramentaComONome } from "./AdaptadorDeEventosAcp";
import { CODIGO_DE_AUTENTICACAO_ACP } from "./FachadaAcp";
import { PerfilAcp } from "./PerfilAcp";
import { tituloTrazAFerramenta } from "./PerfilDoGemini";

/** O que o perfil precisa de um agente cadastrado (o `AgenteAcp` serve). */
export interface AgenteParaOPerfil {
  id: string;
  nome: string;
  comando: string;
  argumentos: readonly string[];
  comoInstalar: string | null;
  comoEntrar: string | null;
}

export interface OpcoesDoPerfilAcpGenerico {
  /**
   * Onde está o executável, resolvido a cada turno (quem instala o agente com o
   * app aberto não precisa reiniciá-lo). Padrão: o comando do cadastro como veio.
   */
  executavel?: () => string;
  /** Os nomes das ferramentas do servidor MCP do app, para reconhecer as chamadas dele. Padrão: a delegação. */
  ferramentasDoApp?: readonly string[];
}

/**
 * Um agente ACP cadastrado pelo usuário (Qwen Code, OpenCode, Goose...) como
 * perfil do `MotorAcp`, montado do cadastro:
 *
 * - **comando e argumentos** do cadastro, sem flags de política, de modelo ou de
 *   pastas: o app não conhece as flags de cada agente. O modelo do papel não é
 *   repassado (vale o que o agente tem configurado);
 * - **permissão:** quem decide é sempre a política do app, pelo
 *   `session/request_permission` (o perfil não liga nenhum modo automático). A
 *   segurança depende de o agente pedir permissão pelo ACP antes de agir;
 * - **MCP do app** (a delegação e o navegador): só no `session/new`, e só se o
 *   agente anunciar `mcpCapabilities.http` no `initialize`
 *   (`mcpSoComHttpAnunciado`). Sem isso, o turno segue sem as ferramentas do app,
 *   e as regras dizem que o agente faz as tarefas ele mesmo;
 * - **login:** "não logado" é o erro de autenticação do ACP (`auth_required`,
 *   código -32000) ao abrir a sessão;
 * - **ambiente:** o do usuário, como veio.
 */
export function criarPerfilAcpGenerico(agente: AgenteParaOPerfil, opcoes: OpcoesDoPerfilAcpGenerico = {}): PerfilAcp {
  const ferramentasDoApp = opcoes.ferramentasDoApp ?? [FERRAMENTA_DE_DELEGACAO];
  const argumentos = Object.freeze([...agente.argumentos]);
  return {
    motor: agente.id,
    nomeDoCli: agente.nome,
    // Sem a instrução do cadastro, rodar o próprio agente no terminal é o caminho mais comum para entrar.
    comoEntrar: agente.comoEntrar ?? agente.comando,
    comoInstalar: agente.comoInstalar ?? `confira o comando "${agente.comando}" no cadastro do agente`,
    comando: () => ({
      executavel: opcoes.executavel === undefined ? agente.comando : opcoes.executavel(),
      argumentosIniciais: argumentos,
    }),
    argumentosDoTurno: () => [],
    ambiente: (base) => ({ ...base }),
    ehFerramentaDoApp: (chamada) =>
      chamada.tipo === "other" && (ehFerramentaComONome(chamada, ferramentasDoApp) || tituloTrazAFerramenta(chamada.titulo, ferramentasDoApp)),
    mcpSoComHttpAnunciado: true,
    registrarExecutavel: true,
    ehFaltaDeLogin: (_mensagem, codigo) => codigo === CODIGO_DE_AUTENTICACAO_ACP,
  };
}
