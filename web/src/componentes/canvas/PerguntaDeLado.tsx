import { type KeyboardEvent, useState } from "react";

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
      <strong className="lado-titulo">Pergunta de lado</strong>
      {gaveta && recolhida ? (
        <span className="lado-pergunta-curta mono" title={estado.pergunta}>
          {estado.pergunta}
        </span>
      ) : (
        <span className="lado-nota mono">não entra na conversa</span>
      )}
      {gaveta && recolhida && estado.situacao === "pronta" && (
        <span className="lado-pronta mono">
          <IconeMarcado tamanho={11} /> pronta
        </span>
      )}
      {gaveta && (
        <button
          type="button"
          className="botao-icone lado-botao"
          aria-label={recolhida ? "Abrir pergunta de lado" : "Recolher pergunta de lado"}
          aria-expanded={!recolhida}
          onClick={() => setRecolhida((atual) => !atual)}
        >
          <IconeDivisa tamanho={14} paraCima={recolhida} />
        </button>
      )}
      <button type="button" className="botao-icone lado-botao" aria-label="Fechar pergunta de lado" onClick={aoFechar}>
        <IconeFechar tamanho={13} />
      </button>
    </div>
  );

  const corpo = (
    <>
      <p className="lado-pergunta mono">
        <span className="sr-only">Pergunta: </span>
        {estado.pergunta}
      </p>
      <div className="lado-corpo custom-scrollbar nowheel" aria-busy={carregando} aria-live="polite">
        {estado.situacao === "erro" ? (
          <p className="lado-erro mono">
            <IconeAlerta tamanho={14} className="lado-erro-icone" />
            <span>
              <b>Não deu para responder.</b> {estado.motivo ?? "Tente de novo."}
            </span>
          </p>
        ) : (
          <>
            {carregando && (
              <p className="lado-carregando mono">
                <span className="lado-girador" aria-hidden="true" /> pensando · {segundos}s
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
            Tentar de novo
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={estado.texto === ""}
              onClick={() => void copiar()}
            >
              <IconeCopiar tamanho={13} /> {copiada ? "Copiada" : "Copiar"}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              title="Envia a pergunta como um pedido comum: aí ela entra na conversa"
              onClick={aoLevarParaConversa}
            >
              <IconeLevar tamanho={13} /> Levar para a conversa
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
        aria-label="Pergunta de lado"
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
          <linearGradient id="ligacao-do-lado-cor" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--lig-a)" />
            <stop offset="1" stopColor="var(--lig-b)" />
          </linearGradient>
        </defs>
        <line x1="0" y1="2" x2="40" y2="2" stroke="url(#ligacao-do-lado-cor)" strokeWidth="1.5" strokeDasharray="2 4" strokeLinecap="round" />
      </svg>
      <section className="cartao-do-lado nodrag nowheel" aria-label="Pergunta de lado" onKeyDown={aoTeclar}>
        {cabecalho}
        {corpo}
      </section>
    </>
  );
}
