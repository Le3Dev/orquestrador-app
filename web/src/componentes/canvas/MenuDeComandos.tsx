import { useEffect, useLayoutEffect, useRef } from "react";

import { t } from "../../i18n";
import type { ComandoDoPrompt } from "../../shared/api/tipos";
import {
  descricaoDoComando,
  formatarDicaDeArgumento,
  idDoItemDeComando,
  motivoDoComando,
  rotuloDoGrupo,
} from "../../shared/comandosDoPrompt";

interface Props {
  id: string;
  /** Já filtrados e ordenados (`filtrarComandos`): o menu mostra nessa ordem, com o rótulo a cada troca de grupo. */
  comandos: readonly ComandoDoPrompt[];
  /** O índice em `comandos` do item em destaque (setas). */
  ativo: number;
  carregando: boolean;
  aoEscolher: (comando: ComandoDoPrompt) => void;
  aoApontar: (indice: number) => void;
}

/**
 * O menu de "/" acima do prompt: os comandos em grupos (Do app, Do motor, Skills e personalizados, Plugins), o
 * indisponível apagado com o motivo. O foco fica no campo (setas, Enter, Tab e Esc são do prompt); o mouse
 * também escolhe. Mesma pele do menu de modelo.
 */
export function MenuDeComandos({ id, comandos, ativo, carregando, aoEscolher, aoApontar }: Props) {
  const lista = useRef<HTMLDivElement>(null);

  // O item em destaque sempre à vista, mesmo com a lista rolando.
  useEffect(() => {
    lista.current?.ownerDocument.getElementById(idDoItemDeComando(id, ativo))?.scrollIntoView?.({ block: "nearest" });
  }, [id, ativo]);

  // A altura cabe no espaço acima do prompt (até o topo da janela ou do primeiro ancestral que corta); rola por dentro.
  useLayoutEffect(() => {
    const menu = lista.current;
    if (menu !== null) {
      menu.style.maxHeight = alturaDisponivel(menu);
    }
  });

  // Os grupos em faixas seguidas: com os que começam pelo texto antes, um grupo pode voltar mais abaixo.
  const grupos: { rotulo: string; itens: { comando: ComandoDoPrompt; indice: number }[] }[] = [];
  comandos.forEach((comando, indice) => {
    const rotulo = rotuloDoGrupo(comando.grupo);
    const ultimo = grupos.at(-1);
    if (ultimo?.rotulo === rotulo) {
      ultimo.itens.push({ comando, indice });
    } else {
      grupos.push({ rotulo, itens: [{ comando, indice }] });
    }
  });

  return (
    <div ref={lista} id={id} role="listbox" aria-label={t("chatETelas.comandosDeBarra.menuAria")} className="menu-de-comandos custom-scrollbar nodrag nowheel">
      {grupos.map((grupo) => (
        <div key={`${grupo.rotulo}-${grupo.itens[0]?.indice}`} role="group" aria-label={grupo.rotulo} className="menu-de-comandos-grupo">
          <span aria-hidden="true" className="menu-de-comandos-rotulo">
            {grupo.rotulo}
          </span>
          {grupo.itens.map(({ comando, indice }) => (
            <div
              key={comando.nome}
              id={idDoItemDeComando(id, indice)}
              role="option"
              aria-selected={indice === ativo}
              aria-disabled={!comando.disponivel || undefined}
              title={comando.disponivel ? `/${comando.nome} · ${descricaoDoComando(comando)}` : motivoDoComando(comando)}
              className="menu-de-comandos-item"
              // O foco não sai do campo: o clique só escolhe.
              onMouseDown={(evento) => evento.preventDefault()}
              onMouseEnter={() => aoApontar(indice)}
              onClick={() => aoEscolher(comando)}
            >
              <span className="menu-de-comandos-nome mono">
                /{comando.nome}
                {comando.dicaDeArgumento !== undefined && (
                  <span className="menu-de-comandos-argumento"> {formatarDicaDeArgumento(comando)}</span>
                )}
              </span>
              <span className="menu-de-comandos-descricao">
                {comando.disponivel ? descricaoDoComando(comando) : motivoDoComando(comando)}
              </span>
            </div>
          ))}
        </div>
      ))}
      {carregando && (
        <p className="menu-de-comandos-rodape mono">
          {t("chatETelas.comandosDeBarra.carregando")}
        </p>
      )}
    </div>
  );
}

const ALTURA_MAXIMA = 280;
const ALTURA_MINIMA = 120;
/** O vão entre o menu e o prompt (bottom: calc(100% + 6px)) mais uma folga até a borda de cima. */
const FOLGA = 14;

/** O `max-height` do menu: o espaço acima da âncora, até o topo da janela ou do ancestral que corta o conteúdo. */
function alturaDisponivel(menu: HTMLElement): string {
  const ancora = menu.parentElement;
  const caixa = ancora?.getBoundingClientRect();
  if (ancora === null || caixa === undefined || caixa.height === 0) {
    return `${ALTURA_MAXIMA}px`;
  }
  // No canvas a janela pode estar com zoom: a medida da tela volta para os pixels do CSS.
  const escala = ancora.offsetHeight > 0 ? caixa.height / ancora.offsetHeight : 1;
  let topo = 0;
  for (let pai = ancora.parentElement; pai !== null; pai = pai.parentElement) {
    if (getComputedStyle(pai).overflowY !== "visible") {
      topo = Math.max(topo, pai.getBoundingClientRect().top);
      break;
    }
  }
  const espaco = (caixa.top - topo) / (escala || 1) - FOLGA;
  return `${Math.round(Math.max(ALTURA_MINIMA, Math.min(ALTURA_MAXIMA, espaco)))}px`;
}
