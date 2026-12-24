import { memo, type ReactNode } from "react";

import type { FerramentaDeDesenho } from "../../shared/canvas/desenho";
import {
  CORES_DO_DESENHO,
  type CorDoDesenho,
  ESPESSURAS_DO_DESENHO,
  type EspessuraDoDesenho,
} from "../../shared/canvas/layout";
import {
  IconeBorracha,
  IconeCaneta,
  IconeDesfazer,
  IconeFechar,
  IconeLimparDesenho,
  IconeLinha,
  IconeMarcaTexto,
  IconeRetangulo,
  IconeSelecionar,
  IconeSeta,
  IconeTexto,
} from "../Icones";
import { t } from "../../i18n";

/** As ferramentas, na ordem da barra: o nome (leitor de tela), a dica e o ícone. */
const FERRAMENTAS: readonly { ferramenta: FerramentaDeDesenho; nome: string; dica: string; icone: ReactNode }[] = [
  {
    ferramenta: "selecionar",
    nome: t("canvasNos.desenho.selecionar"),
    dica: t("canvasNos.desenho.selecionarDica"),
    icone: <IconeSelecionar />,
  },
  { ferramenta: "caneta", nome: t("canvasNos.desenho.caneta"), dica: t("canvasNos.desenho.canetaDica"), icone: <IconeCaneta /> },
  {
    ferramenta: "marca-texto",
    nome: t("canvasNos.desenho.marcaTexto"),
    dica: t("canvasNos.desenho.marcaTextoDica"),
    icone: <IconeMarcaTexto />,
  },
  { ferramenta: "linha", nome: t("canvasNos.desenho.linha"), dica: t("canvasNos.desenho.linhaDica"), icone: <IconeLinha /> },
  { ferramenta: "seta", nome: t("canvasNos.desenho.seta"), dica: t("canvasNos.desenho.setaDica"), icone: <IconeSeta /> },
  {
    ferramenta: "retangulo",
    nome: t("canvasNos.desenho.retangulo"),
    dica: t("canvasNos.desenho.retanguloDica"),
    icone: <IconeRetangulo />,
  },
  {
    ferramenta: "texto",
    nome: t("canvasNos.desenho.texto"),
    dica: t("canvasNos.desenho.textoDica"),
    icone: <IconeTexto />,
  },
  {
    ferramenta: "borracha",
    nome: t("canvasNos.desenho.borracha"),
    dica: t("canvasNos.desenho.borrachaDica"),
    icone: <IconeBorracha />,
  },
];

/** O nome de cada cor, para a dica e o leitor de tela. */
const NOMES_DAS_CORES: Readonly<Record<CorDoDesenho, string>> = {
  laranja: t("canvasNos.desenho.corLaranja"),
  claro: t("canvasNos.desenho.corBranco"),
  azul: t("canvasNos.desenho.corAzul"),
  verde: t("canvasNos.desenho.corVerde"),
  kraft: t("canvasNos.desenho.corAreia"),
  vermelho: t("canvasNos.desenho.corVermelho"),
};

const NOMES_DAS_ESPESSURAS: Readonly<Record<EspessuraDoDesenho, string>> = {
  2: t("canvasNos.desenho.fina"),
  3: t("canvasNos.desenho.media"),
  6: t("canvasNos.desenho.grossa"),
};

const FECHAR_DO_CANVAS = {
  nome: t("canvasNos.desenho.fechar"),
  dica: t("canvasNos.desenho.fecharDica"),
};

interface Props {
  ferramenta: FerramentaDeDesenho;
  cor: CorDoDesenho;
  espessura: EspessuraDoDesenho;
  podeDesfazer: boolean;
  /** Há traço para limpar. */
  podeLimpar: boolean;
  aoEscolherFerramenta: (ferramenta: FerramentaDeDesenho) => void;
  aoEscolherCor: (cor: CorDoDesenho) => void;
  aoEscolherEspessura: (espessura: EspessuraDoDesenho) => void;
  aoDesfazer: () => void;
  /** Apaga todos os traços num passo só (sem confirmação: o desfazer traz todos de volta). */
  aoLimpar: () => void;
  aoFechar: () => void;
  /** Só estas ferramentas, na ordem da barra (a tela cheia do artefato usa uma barra compacta). Sem isso, todas. */
  ferramentas?: readonly FerramentaDeDesenho[];
  /** Mostra o grupo da espessura (padrão). */
  comEspessura?: boolean;
  /** O nome e a dica do botão de fechar, quando a barra não é a do canvas. */
  fechar?: { nome: string; dica: string };
}

/**
 * A barra de desenho, no alto do canvas: as ferramentas, a cor, a espessura,
 * o desfazer, o limpar tudo e o fechar. Só mostra e avisa; o estado é da `CamadaDeDesenho`.
 * Memorizada: o rascunho em curso renderiza a camada a cada movimento, e a
 * barra só precisa mudar quando as props dela mudam.
 */
export const BarraDeDesenho = memo(function BarraDeDesenho({
  ferramenta,
  cor,
  espessura,
  podeDesfazer,
  podeLimpar,
  aoEscolherFerramenta,
  aoEscolherCor,
  aoEscolherEspessura,
  aoDesfazer,
  aoLimpar,
  aoFechar,
  ferramentas,
  comEspessura = true,
  fechar = FECHAR_DO_CANVAS,
}: Props) {
  const itens = ferramentas === undefined ? FERRAMENTAS : FERRAMENTAS.filter((item) => ferramentas.includes(item.ferramenta));
  return (
    <div className="barra-de-desenho painel-flutuante" role="toolbar" aria-label={t("canvasNos.desenho.barraAria")}>
      <div className="grupo-da-barra-de-desenho" role="group" aria-label={t("canvasNos.desenho.ferramentaAria")}>
        {itens.map((item) => (
          <button
            key={item.ferramenta}
            type="button"
            className="botao-icone"
            aria-label={item.nome}
            aria-pressed={ferramenta === item.ferramenta}
            title={item.dica}
            onClick={() => aoEscolherFerramenta(item.ferramenta)}
          >
            {item.icone}
          </button>
        ))}
      </div>
      <span className="separador-da-barra" aria-hidden="true" />
      <div className="grupo-da-barra-de-desenho" role="group" aria-label={t("canvasNos.desenho.corAria")}>
        {CORES_DO_DESENHO.map((opcao) => (
          <button
            key={opcao}
            type="button"
            className="botao-icone botao-de-cor"
            aria-label={t("canvasNos.desenho.corAriaNome", { nome: NOMES_DAS_CORES[opcao].toLowerCase() })}
            aria-pressed={cor === opcao}
            title={NOMES_DAS_CORES[opcao]}
            onClick={() => aoEscolherCor(opcao)}
          >
            <span className={`amostra-de-cor traco-cor-${opcao}`} aria-hidden="true" />
          </button>
        ))}
      </div>
      {comEspessura && (
        <>
          <span className="separador-da-barra" aria-hidden="true" />
          <div className="grupo-da-barra-de-desenho" role="group" aria-label={t("canvasNos.desenho.espessuraAria")}>
            {ESPESSURAS_DO_DESENHO.map((opcao) => (
              <button
                key={opcao}
                type="button"
                className="botao-icone"
                aria-label={t("canvasNos.desenho.espessuraAriaNome", { nome: NOMES_DAS_ESPESSURAS[opcao].toLowerCase(), pt: opcao })}
                aria-pressed={espessura === opcao}
                title={`${NOMES_DAS_ESPESSURAS[opcao]} (${opcao} pt)`}
                onClick={() => aoEscolherEspessura(opcao)}
              >
                <span className="amostra-de-espessura" style={{ height: opcao }} aria-hidden="true" />
              </button>
            ))}
          </div>
        </>
      )}
      <span className="separador-da-barra" aria-hidden="true" />
      <button
        type="button"
        className="botao-icone"
        aria-label={t("canvasNos.desenho.desfazer")}
        aria-keyshortcuts="Control+Z Meta+Z"
        title={t("canvasNos.desenho.desfazerTitle")}
        disabled={!podeDesfazer}
        onClick={aoDesfazer}
      >
        <IconeDesfazer />
      </button>
      <button
        type="button"
        className="botao-icone"
        aria-label={t("canvasNos.desenho.limparAria")}
        title={t("canvasNos.desenho.limparTitle")}
        disabled={!podeLimpar}
        onClick={aoLimpar}
      >
        <IconeLimparDesenho />
      </button>
      <button
        type="button"
        className="botao-icone"
        aria-label={fechar.nome}
        title={fechar.dica}
        onClick={aoFechar}
      >
        <IconeFechar tamanho={14} />
      </button>
    </div>
  );
});
