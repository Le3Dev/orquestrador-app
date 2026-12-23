import { useCallback, useEffect, useState } from "react";

import type { ResumoDoOrquestrador } from "../../shared/api/tipos";
import { type EstadoDoTelegram, obterEstadoDoTelegram } from "../../shared/api/telegram";
import { AjustesDoModoSimples } from "./AjustesDoModoSimples";
import { Automacoes } from "./Automacoes";
import { InicioDoModoSimples } from "./InicioDoModoSimples";
import { NavegacaoDoModoSimples } from "./NavegacaoDoModoSimples";
import type { AbaDoModoSimples, NavegacaoDoModoSimples as Navegacao } from "./navegacao";
import { PainelDoModoSimples } from "./PainelDoModoSimples";
import { Reunioes } from "./Reunioes";
import { Telegram } from "./Telegram";
import { ts } from "./textos";

interface Props {
  navegacao: Navegacao;
  /** Há conversas abertas no canvas: o Início abre como painel (senão ele mora no canvas vazio). */
  temJanelas: boolean;
  temVaga: () => boolean;
  aoComecar: (assistente: ResumoDoOrquestrador) => void | Promise<void>;
  aoAbrirConexoes: () => void;
}

/**
 * O Modo Simples por cima do canvas: as abas do topo e o painel da aba aberta
 * (Início com conversas abertas, Automações, Reuniões, Telegram e Ajustes).
 */
export function ModoSimplesNoCanvas({ navegacao, temJanelas, temVaga, aoComecar, aoAbrirConexoes }: Props) {
  const { aba, abrir, fechar } = navegacao;
  const [telegram, setTelegram] = useState<EstadoDoTelegram | null>(null);

  // O estado do Telegram vale para as Reuniões ("Mandar no meu Telegram"); relido ao trocar de aba.
  useEffect(() => {
    if (aba === null || aba === "inicio") return;
    let ativo = true;
    obterEstadoDoTelegram()
      .then((estado) => {
        if (ativo) setTelegram(estado);
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [aba]);

  const escolher = useCallback(
    (nova: AbaDoModoSimples) => {
      // Sem conversas abertas, o Início é o próprio canvas: a aba só fecha o painel.
      if (nova === "inicio" && !temJanelas) {
        fechar();
        return;
      }
      abrir(nova);
    },
    [abrir, fechar, temJanelas],
  );

  const irParaTelegram = useCallback(() => abrir("telegram"), [abrir]);
  const abrirConexoes = useCallback(() => {
    fechar();
    aoAbrirConexoes();
  }, [fechar, aoAbrirConexoes]);
  const comecar = useCallback(
    async (assistente: ResumoDoOrquestrador) => {
      fechar();
      await aoComecar(assistente);
    },
    [fechar, aoComecar],
  );

  let painel = null;
  if (aba === "inicio" && temJanelas) {
    painel = (
      <PainelDoModoSimples titulo={ts("navegacao.inicio")} aoFechar={fechar}>
        <InicioDoModoSimples aoComecar={comecar} temVaga={temVaga} />
      </PainelDoModoSimples>
    );
  } else if (aba === "automacoes") {
    painel = (
      <PainelDoModoSimples titulo={ts("automacoes.titulo")} subtitulo={ts("automacoes.subtitulo")} aoFechar={fechar}>
        <Automacoes aoAbrirConexoes={abrirConexoes} aoAbrirTelegram={irParaTelegram} />
      </PainelDoModoSimples>
    );
  } else if (aba === "reunioes") {
    painel = (
      <PainelDoModoSimples titulo={ts("reunioes.titulo")} subtitulo={ts("reunioes.subtitulo")} aoFechar={fechar}>
        <Reunioes telegramConectado={telegram?.situacao === "conectado"} aoAbrirTelegram={irParaTelegram} />
      </PainelDoModoSimples>
    );
  } else if (aba === "telegram") {
    painel = (
      <PainelDoModoSimples titulo={ts("telegram.titulo")} subtitulo={ts("telegram.subtitulo")} aoFechar={fechar}>
        <Telegram aoMudarEstado={setTelegram} />
      </PainelDoModoSimples>
    );
  } else if (aba === "ajustes") {
    painel = (
      <PainelDoModoSimples titulo={ts("navegacao.ajustes")} aoFechar={fechar}>
        <AjustesDoModoSimples aoAbrirTelegram={irParaTelegram} aoAbrirConexoes={abrirConexoes} />
      </PainelDoModoSimples>
    );
  }

  return (
    <>
      <NavegacaoDoModoSimples aba={aba === "inicio" && !temJanelas ? null : aba} aoEscolher={escolher} />
      {painel !== null && <div className="ms-camada-do-painel">{painel}</div>}
    </>
  );
}

/** O Início no lugar do canvas vazio (Modo Simples). */
export function InicioNoCanvasVazio({ temVaga, aoComecar }: Pick<Props, "temVaga" | "aoComecar">) {
  return (
    <div className="ms-camada-do-inicio pointer-events-none absolute inset-0 z-[4]">
      <div className="ms-inicio-no-canvas pointer-events-auto custom-scrollbar no-drag nodrag nopan nowheel">
        <InicioDoModoSimples aoComecar={aoComecar} temVaga={temVaga} />
      </div>
    </div>
  );
}
