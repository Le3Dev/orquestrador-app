import { ControleDoComputadorPeloElectron } from "./computador/ControleDoComputadorPeloElectron";
import { NOME_DO_GRUPO_DO_COMPUTADOR, criarGrupoDeFerramentasDoComputador } from "./mcp/FerramentasDoComputador";
import { ServidorMcpDoApp } from "./mcp/ServidorMcpDoApp";
import { PortaParaOProcessoPai } from "./navegador/ControleDoNavegadorPeloElectron";

export interface OpcoesDaMontagemDoComputador {
  /** O servidor MCP do app (o mesmo do navegador): recebe o grupo `computador`. */
  servidorMcp: ServidorMcpDoApp;
  portaDoProcessoPai: PortaParaOProcessoPai | null;
  aplicativoPermitido: (orquestradorId: string, aplicativo: string) => boolean;
  /** Ctrl+Alt+Esc no Electron: cancela o turno em andamento do Orquestrador. */
  aoParar: (orquestradorId: string) => void;
}

export interface MontagemDoComputador {
  encerrar(): void;
}

/** Liga o controle do computador pelo Electron ao servidor MCP do app. O turno liga com `ferramentas: { computador: true }`. */
export function montarComputador(opcoes: OpcoesDaMontagemDoComputador): MontagemDoComputador {
  const controle = new ControleDoComputadorPeloElectron({ porta: opcoes.portaDoProcessoPai, aoParar: opcoes.aoParar });
  opcoes.servidorMcp.registrarGrupoDeFerramentas(
    NOME_DO_GRUPO_DO_COMPUTADOR,
    criarGrupoDeFerramentasDoComputador({ controle, aplicativoPermitido: opcoes.aplicativoPermitido }),
  );
  return { encerrar: () => controle.encerrar() };
}
