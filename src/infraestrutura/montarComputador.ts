import { PermissaoDoComputador } from "../computador/ComandoDoComputador";
import { Plataforma } from "../orquestracao/InstrucoesDoOrquestrador";
import { ControleDoComputadorPeloElectron } from "./computador/ControleDoComputadorPeloElectron";
import { NOME_DO_GRUPO_DO_COMPUTADOR, criarGrupoDeFerramentasDoComputador } from "./mcp/FerramentasDoComputador";
import { ServidorMcpDoApp } from "./mcp/ServidorMcpDoApp";
import { PortaParaOProcessoPai } from "./navegador/ControleDoNavegadorPeloElectron";

export interface OpcoesDaMontagemDoComputador {
  /** O servidor MCP do app (o mesmo do navegador): recebe o grupo `computador`. */
  servidorMcp: ServidorMcpDoApp;
  /** Escolhe os exemplos de apps e atalhos nas descrições das ferramentas (Windows ou Mac). */
  plataforma: Plataforma;
  portaDoProcessoPai: PortaParaOProcessoPai | null;
  aplicativoPermitido: (orquestradorId: string, aplicativo: string) => boolean;
  /** Ctrl+Alt+Esc (no Mac, Ctrl+Option+Esc) no Electron: cancela o turno em andamento do Orquestrador. */
  aoParar: (orquestradorId: string) => void;
  /** Falta uma permissão do macOS: a conversa do Orquestrador mostra o cartão que leva aos Ajustes. */
  aoFaltarPermissao?: (orquestradorId: string, permissao: PermissaoDoComputador) => void;
}

export interface MontagemDoComputador {
  encerrar(): void;
}

/** Liga o controle do computador pelo Electron ao servidor MCP do app. O turno liga com `ferramentas: { computador: true }`. */
export function montarComputador(opcoes: OpcoesDaMontagemDoComputador): MontagemDoComputador {
  const controle = new ControleDoComputadorPeloElectron({ porta: opcoes.portaDoProcessoPai, aoParar: opcoes.aoParar });
  opcoes.servidorMcp.registrarGrupoDeFerramentas(
    NOME_DO_GRUPO_DO_COMPUTADOR,
    criarGrupoDeFerramentasDoComputador({
      controle,
      aplicativoPermitido: opcoes.aplicativoPermitido,
      plataforma: opcoes.plataforma,
      ...(opcoes.aoFaltarPermissao === undefined ? {} : { aoFaltarPermissao: opcoes.aoFaltarPermissao }),
    }),
  );
  return { encerrar: () => controle.encerrar() };
}
