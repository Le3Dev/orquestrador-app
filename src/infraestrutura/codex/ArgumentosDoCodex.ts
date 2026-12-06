import { EsforcoDeRaciocinio } from "../../orquestracao/EsforcoDeRaciocinio";
import { NOME_DO_SERVIDOR_MCP } from "../mcp/ServidorMcpDoApp";
import { ContextoDePermissao, nivelEfetivo } from "../motores/PoliticaDePermissao";

/** O app decide cada comando e cada alteração: o Codex pergunta sobre tudo o que não é leitura conhecida. */
export const POLITICA_DE_APROVACAO_DO_CODEX = "untrusted";

/** A variável do processo com o token do servidor MCP do app (o Codex a lê em `bearer_token_env_var`). */
export const VARIAVEL_DO_TOKEN_MCP = "ORQUESTRADOR_MCP_TOKEN_DO_TURNO";

export type ModoDoSandboxDoCodex = "read-only" | "workspace-write";

/**
 * O sandbox do Codex, a segunda barreira depois da política do app (que
 * responde a cada pedido de aprovação):
 * - leitura e planejamento: `read-only`;
 * - edição e edição com comandos: `workspace-write` (a pasta de trabalho e a de
 *   artefatos gravam; o `.git` fica protegido pelo próprio Codex).
 */
export function modoDoSandbox(contexto: Pick<ContextoDePermissao, "nivel" | "modo">): ModoDoSandboxDoCodex {
  return nivelEfetivo(contexto) === "leitura" ? "read-only" : "workspace-write";
}

/**
 * O `sandboxPolicy` de um turno. No `workspace-write` a rede só vale com
 * terminal liberado (instalar dependências, baixar pacotes), e a pasta de
 * artefatos entra como pasta gravável.
 */
export function politicaDeSandboxDoTurno(contexto: ContextoDePermissao): Record<string, unknown> {
  if (modoDoSandbox(contexto) === "read-only") {
    return { type: "readOnly" };
  }
  return {
    type: "workspaceWrite",
    writableRoots: [contexto.pastaDeArtefatos],
    networkAccess: nivelEfetivo(contexto) === "edicao_e_comandos",
  };
}

/**
 * Quanto uma chamada de ferramenta do app pode levar (em segundos). O padrão do
 * Codex é 60 s, e `delegar_subtarefas` espera subagentes que levam minutos.
 */
export const TEMPO_MAXIMO_DA_FERRAMENTA_DO_APP_S = 3_600;

/** Os níveis de raciocínio do Codex que o app usa (`model_reasoning_effort`). */
export type NivelDeEsforcoDoCodex = "low" | "medium" | "high" | "xhigh";

/**
 * Adaptador do Esforço de Raciocínio para o nível do Codex
 * (`model_reasoning_effort`: https://developers.openai.com/codex/config-sample,
 * e `effort` do `turn/start`: https://developers.openai.com/codex/app-server).
 * `padrao` não vira nível: vale o `config.toml` do usuário ou o padrão do
 * modelo. O Codex não tem acima de `xhigh`: `maximo` e `ultracode` (cujos
 * workflows são só do Claude Code) rodam em `xhigh`. Os níveis aceitos variam
 * por modelo (o `model/list` informa); o app não valida por modelo.
 */
const NIVEL_DE_ESFORCO_DO_CODEX: Readonly<Record<EsforcoDeRaciocinio, NivelDeEsforcoDoCodex | null>> = {
  padrao: null,
  baixo: "low",
  medio: "medium",
  alto: "high",
  extra_alto: "xhigh",
  maximo: "xhigh",
  ultracode: "xhigh",
};

export function nivelDeEsforcoDoCodex(esforco: EsforcoDeRaciocinio): NivelDeEsforcoDoCodex | null {
  return NIVEL_DE_ESFORCO_DO_CODEX[esforco];
}

/**
 * O `config` de uma thread (as sobreposições de configuração do Codex, como o
 * `-c` da linha de comando):
 * - o servidor MCP do app (HTTP, com o token numa variável de ambiente, para
 *   ele não aparecer na linha de comando), com as ferramentas já aprovadas — o
 *   app não precisa perguntar a si mesmo — e com tempo de sobra para a delegação;
 * - o esforço do papel em `model_reasoning_effort`, fora do `padrao`. Vai na
 *   thread (a cada abertura e retomada) porque é o que a fachada do Codex repassa.
 */
export function configuracaoDaThread(
  servidorMcp: { url: string } | null,
  esforco: EsforcoDeRaciocinio = "padrao",
): Record<string, unknown> {
  const nivel = nivelDeEsforcoDoCodex(esforco);
  return {
    ...(nivel === null ? {} : { model_reasoning_effort: nivel }),
    ...(servidorMcp === null
      ? {}
      : {
          mcp_servers: {
            [NOME_DO_SERVIDOR_MCP]: {
              url: servidorMcp.url,
              bearer_token_env_var: VARIAVEL_DO_TOKEN_MCP,
              default_tools_approval_mode: "approve",
              tool_timeout_sec: TEMPO_MAXIMO_DA_FERRAMENTA_DO_APP_S,
            },
          },
        }),
  };
}
