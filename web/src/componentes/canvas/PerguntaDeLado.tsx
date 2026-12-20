import { type KeyboardEvent, useId, useState } from "react";

import { t } from "../../i18n";
import type { EstadoDaPerguntaDeLado } from "../../shared/api/btw";
import { useRelogio } from "../../shared/hooks/useRelogio";
import { IconeAlerta, IconeBalao, IconeCopiar, IconeDivisa, IconeFechar, IconeLevar, IconeMarcado } from "../Icones";
import { TextoFormatado } from "../TextoFormatado";
import "../../theme/comandos-de-barra.css";

interface Props {
  estado: EstadoDaPerguntaDeLado;
  /** `cartao`: ao lado da janela, no canvas (A). `gaveta`: acima do prompt, em tela cheia (B). */
  forma: "cartao" | "gaveta";
  aoFechar: () => void;
  aoTentarDeNovo: () => void;
  aoLevarParaConversa: () => void;
}

/**
 * A resposta da pergunta de lado, fora da transcrição: no canvas, um cartão ao lado da janela, preso por uma
 * linha pontilhada; em tela cheia, uma gaveta acima do prompt que rola por dentro e recolhe numa linha. Esc (com
 * o foco nela) ou o X fecham. Nada aqui entra na conversa; "Levar para a conversa" manda a pergunta como pedido.
 */
export function PerguntaDeLado({ estado, forma, aoFechar, aoTentarDeNovo, aoLevarParaConversa }: Props) {
  const [recolhida, setRecolhida] = useState(false);
  const [copiada, setCopiada] = useState(false);
  // Um id por cartão: com dois cartões na tela, o `url(#...)` não cai no gradiente do outro.
  const idDaCor = `ligacao-do-lado-cor-${useId().replace(/:/g, "")}`;
  const carregando = estado.situacao === "carregando";
  const agora = useRelogio(carregando);
  const segundos = Math.max(0, Math.round((agora.getTime() - estado.desde) / 1000));
  const gaveta = forma === "gaveta";

  function aoTeclar(evento: KeyboardEvent<HTMLElement>): void {
    if (evento.key === "Escape") {
      evento.preventDefault();
      evento.stopPropagation();
      aoFechar();
    }
  }

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(estado.texto);
      setCopiada(true);
      setTimeout(() => setCopiada(false), 1500);
    } catch {
      // Sem acesso à área de transferência: o texto continua à vista para selecionar.
    }
  }

  const cabecalho = (
    <div className="lado-cabecalho">
      <IconeBalao tamanho={14} className="lado-marca" />
      <strong className="lado-titulo">{t("chatETelas.perguntaDeLado.titulo")}</strong>
      {gaveta && recolhida ? (
        <span className="lado-pergunta-curta mono" title={estado.pergunta}>
          {estado.pergunta}
        </span>
      ) : (
        <span className="lado-nota mono">{t("chatETelas.perguntaDeLado.nota")}</span>
      )}
      {gaveta && recolhida && estado.situacao === "pronta" && (
        <span className="lado-pronta mono">
          <IconeMarcado tamanho={11} /> {t("chatETelas.perguntaDeLado.pronta")}
        </span>
      )}
      {gaveta && (
        <button
          type="button"
          className="botao-icone lado-botao"
          aria-label={recolhida ? t("chatETelas.perguntaDeLado.abrir") : t("chatETelas.perguntaDeLado.recolher")}
          aria-expanded={!recolhida}
          onClick={() => setRecolhida((atual) => !atual)}
        >
          <IconeDivisa tamanho={14} paraCima={recolhida} />
        </button>
      )}
      <button type="button" className="botao-icone lado-botao" aria-label={t("chatETelas.perguntaDeLado.fechar")} onClick={aoFechar}>
        <IconeFechar tamanho={13} />
      </button>
    </div>
  );

  const corpo = (
    <>
      <p className="lado-pergunta mono">
        <span className="sr-only">{t("chatETelas.perguntaDeLado.perguntaSr")}</span>
        {estado.pergunta}
      </p>
      <div className="lado-corpo custom-scrollbar nowheel" aria-busy={carregando} aria-live="polite">
        {estado.situacao === "erro" ? (
          <p className="lado-erro mono">
            <IconeAlerta tamanho={14} className="lado-erro-icone" />
            <span>
              <b>{t("chatETelas.perguntaDeLado.erro")}</b> {estado.motivo ?? t("chatETelas.perguntaDeLado.tenteDeNovo")}
            </span>
          </p>
        ) : (
          <>
            {carregando && (
              <p className="lado-carregando mono">
                <span className="lado-girador" aria-hidden="true" /> {t("chatETelas.perguntaDeLado.pensando", { segundos })}
              </p>
            )}
            {estado.texto === "" ? (
              carregando && (
                <>
                  <span className="lado-esqueleto" aria-hidden="true" />
                  <span className="lado-esqueleto lado-esqueleto-curto" aria-hidden="true" />
                </>
              )
            ) : (
              <TextoFormatado texto={estado.texto} className="markdown-terminal" />
            )}
          </>
        )}
      </div>
      <div className="lado-rodape">
        {estado.situacao === "erro" ? (
          <button type="button" className="btn btn-sm btn-outline" onClick={aoTentarDeNovo}>
            {t("chatETelas.perguntaDeLado.tentarDeNovo")}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={estado.texto === ""}
              onClick={() => void copiar()}
            >
              <IconeCopiar tamanho={13} /> {copiada ? t("chatETelas.perguntaDeLado.copiada") : t("chatETelas.perguntaDeLado.copiar")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              title={t("chatETelas.perguntaDeLado.levarTitle")}
              onClick={aoLevarParaConversa}
            >
              <IconeLevar tamanho={13} /> {t("chatETelas.perguntaDeLado.levar")}
            </button>
          </>
        )}
      </div>
    </>
  );

  if (gaveta) {
    return (
      <section
        className={`gaveta-do-lado nodrag nowheel ${recolhida ? "gaveta-do-lado-recolhida" : ""}`}
        aria-label={t("chatETelas.perguntaDeLado.titulo")}
        onKeyDown={aoTeclar}
      >
        {cabecalho}
        {!recolhida && corpo}
      </section>
    );
  }
  return (
    <>
      <svg className="ligacao-do-lado" aria-hidden="true" width="40" height="4" viewBox="0 0 40 4" preserveAspectRatio="none">
        <defs>
          {/* Em userSpaceOnUse: a linha é reta (altura zero) e o padrão objectBoundingBox anularia o gradiente. */}
          <linearGradient id={idDaCor} gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="40" y2="2">
            {/* A cor pelo style: var() num atributo de apresentação não vale. */}
            <stop offset="0" style={{ stopColor: "var(--lig-a)" }} />
            <stop offset="1" style={{ stopColor: "var(--lig-b)" }} />
          </linearGradient>
        </defs>
        <line x1="0" y1="2" x2="40" y2="2" stroke={`url(#${idDaCor})`} strokeWidth="1.5" strokeDasharray="2 4" strokeLinecap="round" />
      </svg>
      <section className="cartao-do-lado nodrag nowheel" aria-label={t("chatETelas.perguntaDeLado.titulo")} onKeyDown={aoTeclar}>
        {cabecalho}
        {corpo}
      </section>
    </>
  );
}
