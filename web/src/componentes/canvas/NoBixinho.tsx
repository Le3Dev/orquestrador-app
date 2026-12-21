import { Handle, type NodeProps, NodeToolbar, Position } from "@xyflow/react";
import { type CSSProperties, memo } from "react";

import { aparenciaDoBixinho, digitacaoDaFala, papelQueNomeia } from "../../shared/canvas/bixinhos";
import { type AcoesDoCanvas, useAcoesDoCanvas, useSeletorDoCanvas } from "../../shared/canvas/contexto";
import { iconeDaFerramenta } from "../../shared/canvas/iconesDeFerramenta";
import { type Ancora, type NoBixinho as TipoDoNo, subagentesVisiveis } from "../../shared/canvas/nos";
import { type SubagenteNaTela, subagentePausado } from "../../shared/estado/aplicarEvento";
import { formatarDecorrido, formatarTokens, idCurto } from "../../shared/formatacao";
import { useRelogio } from "../../shared/hooks/useRelogio";
import { Etiqueta } from "../Etiqueta";
import { IconeFechar } from "../Icones";
import { TextoFormatado } from "../TextoFormatado";
import { Bixinho, FaiscasDaEdicao, IconeDaFerramenta, SeloDeConcluido } from "./Bixinho";
import { t } from "../../i18n";

/**
 * A ficha do bixinho selecionado. Com um subagente pronto, o título é o nome
 * dele e o nome do bicho fica só como detalhe; senão, o título é o nome do
 * bicho e o detalhe, o papel (executor nos eventos antigos).
 */
function Ficha({
  subagente,
  nomeDoBicho,
  papelNoTitulo,
  agora,
  pausado,
}: {
  subagente: SubagenteNaTela;
  nomeDoBicho: string;
  papelNoTitulo: string | null;
  agora: Date;
  pausado: boolean;
}) {
  const executando = subagente.situacao === "executando";
  const conteudo = subagente.resultado || subagente.textos.join("\n\n") || subagente.resumo;

  return (
    <div className="ficha-do-bixinho nowheel nodrag">
      <div className="flex items-center justify-between gap-2">
        <span className="font-titulo min-w-0 truncate text-[13px] font-semibold">
          {papelNoTitulo ?? nomeDoBicho}{" "}
          <span className="mono text-muted">
            {papelNoTitulo === null ? (subagente.papel ?? "executor") : nomeDoBicho}#{idCurto(subagente.id)}
          </span>
        </span>
        <Etiqueta situacao={pausado ? "pausado" : subagente.situacao} />
      </div>
      <p className="font-titulo text-[12.5px] font-medium">{subagente.descricao || t("canvasNos.bixinho.subagente")}</p>
      <p className="mono text-muted">
        {formatarDecorrido(subagente.iniciadoEm, subagente.encerradoEm, agora)} · {subagente.ferramentasUsadas}{" "}
        {subagente.ferramentasUsadas === 1 ? t("canvasNos.bixinho.ferramenta") : t("canvasNos.bixinho.ferramentas")} · {formatarTokens(subagente.tokens)} tokens
      </p>
      <div className="flex flex-col gap-1">
        <span className="rotulo-tecnico">{t("canvasNos.bixinho.tarefaRecebida")}</span>
        <p className="custom-scrollbar mono texto-longo max-h-32 overflow-y-auto text-caption">{subagente.tarefa || "—"}</p>
      </div>
      <div className="flex flex-col gap-1">
        <span className="rotulo-tecnico">{executando ? t("canvasNos.bixinho.ateAgora") : t("canvasNos.bixinho.relatorio")}</span>
        <div className="custom-scrollbar max-h-72 overflow-y-auto pr-1">
          <TextoFormatado texto={conteudo || t("canvasNos.bixinho.semResultado")} className="markdown-compacto" />
        </div>
      </div>
    </div>
  );
}

/**
 * Onde a linha do terminal pode chegar: no lado do bixinho voltado para o
 * terminal (`ladoDoBixinho`). Em cima, no topo do desenho, não no balão; dos
 * lados, na borda do desenho, na altura do corpo; embaixo, na base do nó.
 */
const ANCORAS_DO_BIXINHO: readonly { id: Ancora; posicao: Position; classe: string }[] = [
  { id: "cima", posicao: Position.Top, classe: "ancora ancora-bixinho" },
  { id: "baixo", posicao: Position.Bottom, classe: "ancora" },
  { id: "esquerda", posicao: Position.Left, classe: "ancora ancora-bixinho-esquerda" },
  { id: "direita", posicao: Position.Right, classe: "ancora ancora-bixinho-direita" },
];

interface PropsDoConteudo {
  subagente: SubagenteNaTela;
  /** O Orquestrador dono do bixinho: vai junto com o id do Subagente ao fechar. */
  orquestradorId: string;
  /** Fecha o bixinho parado (a ação do canvas, estável para o `memo` valer). Só visual: o histórico continua. */
  aoFechar: AcoesDoCanvas["fecharBixinho"];
  selecionado: boolean;
  /** Saindo sozinho do canvas (o Subagente terminou): encolhe e some com fade. */
  saindo?: boolean;
  /** Executava quando o Orquestrador foi pausado (congelado): parado com ele, não cancelado. Padrão: falso. */
  pausado?: boolean;
  /** Lugar na fila de quem nasceu junto (0 = primeiro): cada um entra ~110 ms depois do anterior. Padrão: 0. */
  entrada?: number;
}

/**
 * O que o bixinho mostra. Só re-renderiza quando o próprio Subagente muda (a
 * conversa preserva o objeto dos Subagentes que um evento não tocou) ou
 * quando é selecionado — e não a cada evento de outro Subagente nem a cada
 * quadro em que o terminal é arrastado. O relógio só corre executando.
 */
export const ConteudoDoBixinho = memo(function ConteudoDoBixinho({
  subagente,
  orquestradorId,
  aoFechar,
  selecionado,
  saindo = false,
  pausado = false,
  entrada = 0,
}: PropsDoConteudo) {
  const executando = subagente.situacao === "executando";
  // Pausado, o relógio para onde estava.
  const agora = useRelogio(executando && !pausado);
  const aparencia = aparenciaDoBixinho(subagente.id);
  // Só enquanto trabalha: parado, a última ferramenta não diz nada.
  const icone = executando && !pausado ? iconeDaFerramenta(subagente.ultimaFerramenta) : null;
  const fala = pausado
    ? "pausado"
    : executando
    ? subagente.atividade || t("canvasNos.bixinho.pensando")
    : subagente.situacao === "concluido"
      ? "pronto!"
      : subagente.situacao === "falhou"
        ? t("canvasNos.bixinho.deuRuim")
        : "zzz";
  // Um subagente pronto (ou outro tipo com papel) dá o nome ao bixinho, no
  // lugar do nome do bicho; o desenho continua o mesmo. O workflow segue com o
  // bicho e o papel ao lado; o executor comum, que é a maioria, só no tooltip e
  // na ficha, para não repetir em todo bixinho.
  // Trabalhando sem atividade ainda: pontinhos no lugar de "pensando…". Com atividade, a fala é digitada.
  const trabalhando = executando && !pausado;
  const pensando = trabalhando && !subagente.atividade;
  const digitando = trabalhando && !pensando;
  const { passos, duracaoMs } = digitacaoDaFala(fala);
  const papelQueDaNome = papelQueNomeia(subagente.papel);
  const papelNoRotulo =
    papelQueDaNome === null && subagente.papel !== null && subagente.papel !== "executor" ? subagente.papel : null;
  const dica = t("canvasNos.bixinho.dica");
  const nomeParaFechar = papelQueDaNome ?? aparencia.nome;

  return (
    <>
      {ANCORAS_DO_BIXINHO.map(({ id, posicao, classe }) => (
        <Handle key={id} id={id} type="target" position={posicao} className={classe} isConnectable={false} />
      ))}
      {/* Montada só com o bixinho selecionado: a barra do React Flow acompanha
          cada quadro de pan/zoom e varre todos os nós a cada atualização. */}
      {selecionado && (
        <NodeToolbar isVisible position={Position.Right} offset={14}>
          <Ficha
            subagente={subagente}
            nomeDoBicho={aparencia.nome}
            papelNoTitulo={papelQueDaNome}
            agora={agora}
            pausado={pausado}
          />
        </NodeToolbar>
      )}

      <div
        className={`no-bixinho no-bixinho-${subagente.situacao} ${icone === "lupa" ? "no-bixinho-lendo" : ""} ${selecionado ? "no-bixinho-selecionado" : ""} ${saindo ? "no-bixinho-saindo" : ""}`}
        title={subagente.papel === null ? dica : `${subagente.papel} · ${dica.toLowerCase()}`}
        style={entrada > 0 ? ({ "--i": entrada } as CSSProperties) : undefined}
      >
        {/* `key` na fala: a cada fala nova o balão dá um "pop" e a fala é digitada de novo. */}
        <div className="balao-do-bixinho" key={fala}>
          {pensando ? (
            <span className="pontinhos-do-balao">
              <span className="sr-only">{fala}</span>
              <i />
              <i />
              <i />
            </span>
          ) : (
            <span
              className={`fala-do-balao ${digitando ? "fala-digitada" : ""}`}
              style={digitando ? ({ "--passos": passos, "--duracao": `${duracaoMs}ms` } as CSSProperties) : undefined}
            >
              <span className={executando && !pausado ? "cursor" : ""}>{fala}</span>
            </span>
          )}
        </div>
        {/* Quem ainda executa não fecha. Quem falhou fica até o usuário ver o erro e fechar; o clique não chega
            ao nó (não abre a ficha) e o `nodrag` impede o arraste. */}
        {!executando && (
          <button
            type="button"
            className="fechar-do-bixinho nodrag"
            aria-label={t("canvasNos.bixinho.fecharAria", { nome: nomeParaFechar })}
            title={t("canvasNos.bixinho.fecharTitle")}
            onClick={(evento) => {
              evento.stopPropagation();
              aoFechar(orquestradorId, subagente.id);
            }}
          >
            <IconeFechar tamanho={10} />
          </button>
        )}
        {/* `key`: ao trocar de ferramenta o selo gira para entrar (a animação roda ao montar). */}
        {icone !== null && <IconeDaFerramenta key={icone} icone={icone} />}
        {icone === "lapis" && <FaiscasDaEdicao />}
        {subagente.situacao === "concluido" && <SeloDeConcluido />}
        <Bixinho aparencia={aparencia} situacao={subagente.situacao} />
        {/* Nome longo corta com reticências; o #id fica sempre visível (o nome inteiro, no tooltip). */}
        <span className="font-titulo flex max-w-full items-baseline text-[12px] font-semibold leading-none">
          <span className="min-w-0 truncate">
            {papelQueDaNome ?? aparencia.nome}
            {papelNoRotulo !== null && <span className="font-normal"> · {papelNoRotulo}</span>}
          </span>
          <span className="mono ml-1 shrink-0 font-normal text-muted">#{idCurto(subagente.id)}</span>
        </span>
        <span className="mono text-muted">
          {formatarDecorrido(subagente.iniciadoEm, subagente.encerradoEm, agora)} · {formatarTokens(subagente.tokens)} tok
        </span>
      </div>
    </>
  );
});

/**
 * Um Subagente no canvas. Fica preso ao terminal do Orquestrador (move junto
 * com ele), mas pode ser arrastado; clicando, abre a ficha com a tarefa e o
 * relatório. Quando o Subagente conclui ou é cancelado, sai sozinho depois de
 * alguns segundos (`useSaidaDosBixinhos`), com a classe `no-bixinho-saindo`.
 *
 * Esta é só a casca: acha o próprio Subagente no canvas (o mesmo objeto
 * enquanto ele não muda, então eventos de outros não a re-renderizam). O
 * desenho fica no `ConteudoDoBixinho`.
 */
export function NoBixinho({ id, data, selected }: NodeProps<TipoDoNo>) {
  const subagente = useSeletorDoCanvas((canvas) =>
    subagentesVisiveis(canvas.conversas.get(data.orquestradorId)).find(
      (candidato) => candidato.id === data.subagenteId,
    ),
  );
  const saindo = useSeletorDoCanvas((canvas) => canvas.bixinhosSaindo?.has(id) === true);
  // Só o sim ou não da pausa: outros eventos da conversa não re-renderizam o bixinho.
  const pausado = useSeletorDoCanvas(
    (canvas) => subagente !== undefined && subagentePausado(canvas.conversas.get(data.orquestradorId), subagente),
  );
  const acoes = useAcoesDoCanvas();

  if (subagente === undefined) {
    return null;
  }

  return (
    <ConteudoDoBixinho
      subagente={subagente}
      orquestradorId={data.orquestradorId}
      aoFechar={acoes.fecharBixinho}
      selecionado={selected}
      saindo={saindo}
      pausado={pausado}
      entrada={data.entrada}
    />
  );
}
