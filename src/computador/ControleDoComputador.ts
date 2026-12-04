import { ComandoDoComputador } from "./ComandoDoComputador";
import { ResultadoDoComputador } from "./ResultadoDoComputador";

/**
 * Porta do controle do computador: executa uma ação (ver a tela, mouse,
 * teclado) no PC do usuário e espera o resultado. A implementação real fala
 * com o aplicativo desktop, que pede a aprovação do usuário; os testes usam
 * um falso.
 *
 * @throws ErroDoComputador `desligado`, `negado_pelo_usuario`, `interrompido`,
 * `indisponivel` ou `falha`.
 */
export interface ControleDoComputador {
  executar(orquestradorId: string, comando: ComandoDoComputador, sinal: AbortSignal): Promise<ResultadoDoComputador>;
}
