import { EsforcoDeRaciocinio } from "../../orquestracao/EsforcoDeRaciocinio";
import { Motor } from "../../orquestracao/Motor";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { ChamadaDeFerramentaAcp } from "./AdaptadorDeEventosAcp";

/** O que muda de um CLI que fala ACP para outro: como iniciar, que argumentos de política e como reconhecer o que é do app. */
export interface PerfilAcp {
  motor: Motor;
  /** O nome do CLI nas mensagens para o usuário. */
  nomeDoCli: string;
  /** O comando que inicia o servidor ACP e os argumentos fixos dele (`copilot` + `--acp --stdio`). */
  comando(): { executavel: string; argumentosIniciais: readonly string[] };
  /**
   * Argumentos que dependem do turno: pastas liberadas, modelo, esforço (no CLI
   * que o aceita na linha de comando) e as negações que o CLI aplica por conta
   * própria (a segunda barreira, depois da política do app).
   */
  argumentosDoTurno(turno: {
    contexto: ContextoDePermissao;
    /** O modelo do papel: `padrao` ou o id de um modelo. */
    modelo: string;
    /** O esforço do papel que vale neste motor; ausente ou `padrao`: o do próprio CLI. */
    esforco?: EsforcoDeRaciocinio;
  }): string[];
  /** O ambiente do processo: sem o que liberaria tudo por fora do app. */
  ambiente(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  /** Se a chamada de ferramenta é de uma ferramenta do servidor MCP do app. */
  ehFerramentaDoApp(chamada: ChamadaDeFerramentaAcp): boolean;
  /**
   * Opcional: passar o servidor MCP do app por arquivo de configuração do CLI, em
   * vez de pelo `session/new`. O ACP não tem como dar ao servidor MCP um tempo
   * máximo por chamada, e a delegação espera subagentes por minutos; o arquivo
   * do CLI tem. `conteudo` é o JSON do arquivo e `argumentos`, o que o CLI recebe
   * para lê-lo. O arquivo leva o token do turno: é criado só para o dono e apagado no fim.
   */
  mcpPorArquivo?: {
    conteudo(servidor: { nome: string; url: string; token: string }): unknown;
    argumentos(caminhoDoArquivo: string): string[];
  };
  /**
   * Opcional, para o CLI que só lê a configuração (servidor MCP com tempo limite e
   * negações de ferramentas) de um arquivo apontado por variável de ambiente (o app
   * não tem hoje um perfil que o use; fica como ponto de extensão). Vale em toda sessão (a do Orquestrador e a dos Subagentes): o app grava
   * o arquivo só para o dono, aponta o CLI para ele e o apaga no fim. Quando existe, o
   * servidor MCP do app vai só por aqui (`servidor`), e não pelo `session/new`, que
   * sobrescreveria o do arquivo (sem o tempo limite).
   */
  configuracaoPorArquivo?: {
    conteudo(entrada: {
      contexto: ContextoDePermissao;
      servidor: { nome: string; url: string; token: string } | null;
      /** O esforço do papel, para o CLI que o lê da configuração; ausente ou `padrao`: o do próprio CLI. */
      esforco?: EsforcoDeRaciocinio;
    }): unknown;
    ambiente(caminhoDoArquivo: string): Record<string, string>;
  };
  /**
   * Opcional (agentes cadastrados): o servidor MCP do app só vai ao `session/new`
   * (e ao `session/load`) se o agente anunciar `mcpCapabilities.http` no
   * `initialize` — o ACP pede que o cliente não ofereça o transporte que o agente
   * não anunciou. Sem o anúncio, a sessão segue sem as ferramentas do app
   * (delegação e navegador), nenhuma chamada é tratada como do app e as regras
   * ganham o aviso de que o agente faz as tarefas ele mesmo.
   */
  mcpSoComHttpAnunciado?: boolean;
  /**
   * Opcional (agentes cadastrados): guardar o nome do executável no registro de
   * processos, para reconhecer o processo depois de uma queda do servidor
   * quando a linha de comando não tem uma forma conhecida.
   */
  registrarExecutavel?: boolean;
  /** Se a falha do JSON-RPC é "não logado" (o CLI recusa abrir a sessão por falta de login). */
  ehFaltaDeLogin(mensagem: string, codigo: number): boolean;
  /** O que o usuário faz para entrar no CLI. */
  comoEntrar: string;
  /** O comando que instala o CLI, para a mensagem de "não encontrado". */
  comoInstalar: string;
}
