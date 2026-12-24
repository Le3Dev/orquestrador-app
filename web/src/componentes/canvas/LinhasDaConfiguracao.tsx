import type { ReactNode } from "react";

import type {
  DadosDoEsforcoHerdado,
  EsforcoDeRaciocinio,
  NivelDePermissao,
  PerfilDeInstrucoes,
} from "../../shared/api/tipos";
import {
  ROTULOS_DOS_ESFORCOS,
} from "../../shared/formatacao";
import { t } from "../../i18n";
import { Dica } from "../Dica";

/*
 * Peças das linhas de configuração (rótulo à esquerda, controle à direita),
 * usadas pela criação (NoRascunho) e pela ⚙ do terminal (CamposDaConfiguracao).
 */

interface PropsDoRotulo {
  titulo: string;
  dica: string;
  explicacao: string;
  /** Liga o rótulo a um campo (`<label>`); sem ele, é texto com `id` para `aria-labelledby`. */
  htmlFor?: string;
  id?: string;
  /** Linhas altas (permissão, instruções): o rótulo fica na altura do primeiro controle. */
  alinharAoTopo?: boolean;
  /** A pasta fica acima das linhas, na largura toda: o rótulo dela é mais apagado. */
  discreto?: boolean;
}

/** Nome do campo na coluna da esquerda, com a Dica ao lado. */
export function Rotulo({ titulo, dica, explicacao, htmlFor, id, alinharAoTopo = false, discreto = false }: PropsDoRotulo) {
  const classe = `rotulo-da-criacao ${discreto ? "rotulo-da-criacao-discreto" : ""}`;
  const texto: ReactNode =
    htmlFor === undefined ? (
      <span id={id} className={classe}>
        {titulo}
      </span>
    ) : (
      <label htmlFor={htmlFor} className={classe}>
        {titulo}
      </label>
    );
  return (
    <div className={`flex items-center gap-1.5 ${alinharAoTopo ? "self-start pt-2" : discreto ? "" : "self-center"}`}>
      {texto}
      <Dica sobre={titulo} titulo={dica}>
        {explicacao}
      </Dica>
    </div>
  );
}

/** Pergunta antes de trocar instruções já escritas pelo texto de um perfil. */
function confirmacaoParaAplicarPerfil(nome: string): string {
  return t("canvasConfiguracoes.linhas.trocarInstrucoes", { nome });
}

/**
 * "Aplicar perfil…": copia o texto de um perfil de instruções para o campo
 * das instruções. Sem vínculo: editar o perfil depois não muda este campo.
 * Com outro texto já escrito, confirma antes. Sem perfis, não aparece.
 */
export function SeletorDePerfil({
  perfis,
  textoAtual,
  aoAplicar,
}: {
  perfis: readonly PerfilDeInstrucoes[];
  textoAtual: string;
  aoAplicar: (texto: string) => void;
}) {
  if (perfis.length === 0) {
    return null;
  }
  return (
    <select
      className="select select-compacto select-do-perfil"
      aria-label={t("canvasConfiguracoes.linhas.aplicarPerfilAria")}
      title={t("canvasConfiguracoes.linhas.aplicarPerfilDica")}
      // Sempre no item "Aplicar perfil…": é uma ação, não uma escolha guardada.
      value=""
      onChange={(evento) => {
        const perfil = perfis[Number(evento.target.value)];
        if (perfil === undefined) {
          return;
        }
        const outroTexto = textoAtual.trim() !== "" && textoAtual.trim() !== perfil.texto.trim();
        if (outroTexto && !window.confirm(confirmacaoParaAplicarPerfil(perfil.nome))) {
          return;
        }
        aoAplicar(perfil.texto);
      }}
    >
      <option value="" disabled>
        {t("canvasConfiguracoes.linhas.aplicarPerfil")}
      </option>
      {perfis.map((perfil, indice) => (
        <option key={perfil.nome} value={indice}>
          {perfil.nome}
        </option>
      ))}
    </select>
  );
}

/** No automático o app não força nada: avisa quando o que o Claude Code herda gasta tokens demais. */
export function AvisoDoEsforcoHerdado({
  esforco,
  herdado,
}: {
  esforco: EsforcoDeRaciocinio;
  herdado: DadosDoEsforcoHerdado | null;
}) {
  if (esforco !== "padrao" || herdado === null || !herdado.deveAvisar) {
    return null;
  }
  return (
    <span className="hint-warning">
      {t("canvasConfiguracoes.linhas.herdado1")} <strong>{ROTULOS_DOS_ESFORCOS[herdado.nivel]}</strong>{" "}
      {t("canvasConfiguracoes.linhas.herdado2")} <span className="mono">{herdado.origem}</span>
      {t("canvasConfiguracoes.linhas.herdado3")}
    </span>
  );
}

/** Olho, lápis e terminal: do mais seguro ao que roda comandos. */
export function IconeDaPermissao({ nivel }: { nivel: NivelDePermissao }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      {nivel === "leitura" ? (
        <>
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : nivel === "edicao" ? (
        <>
          <path d="M4 20h4L19 9l-4-4L4 16z" />
          <path d="m13.5 6.5 4 4" />
        </>
      ) : (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="m7 9 3 3-3 3M13 15h4" />
        </>
      )}
    </svg>
  );
}
