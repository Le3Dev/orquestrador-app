/** O respiro em volta do painel da tela cheia (o `p-4` do fundo). */
export const MARGEM_DA_TELA_CHEIA = 16;

/**
 * O recuo do topo do painel em tela cheia (artefato, prévia, navegador do agente e
 * terminal): o fim da faixa de arraste do app desktop (36 px transparentes no topo,
 * onde o Mac põe as bolinhas da janela) mais a margem, para nada do painel ficar sob
 * as bolinhas. No navegador não há faixa, e sobra só a margem. O fundo escurecido não
 * usa este recuo: cobre a janela inteira, ilhas incluídas, como um modal.
 */
export function recuoDoTopoDaTelaCheia(): number {
  const faixa = document.querySelector(".faixa-de-arrasto")?.getBoundingClientRect().bottom ?? 0;
  return faixa + MARGEM_DA_TELA_CHEIA;
}
