import { useEffect, useState } from "react";
import type { DadosDaConfiguracao, EsforcoDeRaciocinio, EsforcosHerdados, Motor } from "../../shared/api/tipos";
import { type DescricaoDoMotor, useMotoresDoCatalogo } from "../../shared/catalogoDosMotores";
import {
  aceitaEsforco,
  DICA_DO_ESFORCO_SEM_SUPORTE,
  esforcoQueValeNoMotor,
  esforcosDoMotor,
} from "../../shared/esforcoDosMotores";
import { AVISO_DO_ULTRACODE, ROTULOS_DOS_ESFORCOS } from "../../shared/formatacao";
import {
  avisoDoMotor,
  motivoDoMotorIndisponivel,
  type SituacaoDosMotores,
} from "../../shared/hooks/useDadosDaConfiguracao";
import {
  aceitaModelosClaude,
  comMotorDoPapel,
  comoModeloClaude,
  MODELO_PADRAO_DO_CLI,
  type PapelDoModelo,
  PADRAO_DO_ID_DE_MODELO,
  motorDoOrquestradorDe,
  motorDosSubagentesDe,
  ordemDeReservaDe,
  ROTULO_DO_MODELO_PADRAO_DO_CLI,
  rotuloDoMotor,
} from "../../shared/modelos";
import "../../theme/motores.css";
import { apiDoComputadorDoAgente } from "../../shared/canvas/ponteDoComputador";
import { AvisoDoEsforcoHerdado, Rotulo } from "./LinhasDaConfiguracao";
import { MenuDeModelo } from "./MenuDeModelo";

/*
 * As linhas da configuração que dependem do motor (o Claude Code, os outros CLIs embutidos e os agentes ACP
 * cadastrados): o motor e o modelo de cada papel, a ordem de reserva e o navegador do agente. Usadas pela criação
 * (NoRascunho) e pela ⚙ do terminal (CamposDaConfiguracao), que mostram exatamente as mesmas linhas. Os motores vêm
 * do catálogo da tela (`GET /api/motores`); antes dele, valem os embutidos.
 */

/** A frase de que a reserva assume o pedido (a explicação da ordem de reserva). */
export const EXPLICACAO_DA_RESERVA =
  "Se o motor principal bater o limite de uso ou ficar sobrecarregado, o pedido continua no próximo da lista, sem perder a conversa.";

/** O aviso do navegador do agente: o que ele pode fazer sem pedir aprovação. */
export const AVISO_DO_NAVEGADOR_DO_AGENTE =
  "O agente pode abrir qualquer site, sem pedir aprovação a cada ação, e usar os logins feitos neste navegador. Ligue só em orquestradores em que você confia.";

/**
 * Os motores do catálogo e, no fim, os já escolhidos que ele não tem (um agente removido, ou o nome dele ainda
 * chegando): o que está salvo nunca some da tela.
 */
function comOsEscolhidos(catalogo: readonly DescricaoDoMotor[], escolhidos: readonly Motor[]): Motor[] {
  const motores = catalogo.map((item) => item.motor);
  for (const motor of escolhidos) {
    if (!motores.includes(motor)) {
      motores.push(motor);
    }
  }
  return motores;
}

interface PropsDoMotor {
  id: string;
  rotulo: string;
  motor: Motor;
  aoEscolher: (motor: Motor) => void;
  situacao: SituacaoDosMotores;
  catalogo: readonly DescricaoDoMotor[];
}

function OpcaoDoMotor({ candidato, escolhido, situacao }: { candidato: Motor; escolhido: Motor; situacao: SituacaoDosMotores }) {
  const motivo = motivoDoMotorIndisponivel(situacao, candidato);
  return (
    <option value={candidato} disabled={motivo !== null && candidato !== escolhido} title={motivo ?? undefined}>
      {rotuloDoMotor(candidato)}
      {motivo !== null ? " (não instalado)" : ""}
    </option>
  );
}

/**
 * O motor de um papel. Um motor que o servidor diz não estar instalado aparece desabilitado, com o motivo; o motor
 * já escolhido nunca é desabilitado (ele pode ter sido salvo quando o CLI estava lá). Com agentes ACP cadastrados,
 * a lista se divide em "Embutidos" e "Agentes ACP".
 */
function SeletorDoMotor({ id, rotulo, motor, aoEscolher, situacao, catalogo }: PropsDoMotor) {
  const motores = comOsEscolhidos(catalogo, [motor]);
  const ehAcp = (candidato: Motor) => catalogo.find((item) => item.motor === candidato)?.tipo === "acp";
  const embutidos = motores.filter((candidato) => !ehAcp(candidato));
  const agentes = motores.filter(ehAcp);
  return (
    <select
      id={id}
      className="select select-compacto select-do-motor"
      aria-label={rotulo}
      value={motor}
      onChange={(evento) => aoEscolher(evento.target.value)}
    >
      {agentes.length === 0 ? (
        embutidos.map((candidato) => <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />)
      ) : (
        <>
          <optgroup label="Embutidos">
            {embutidos.map((candidato) => (
              <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />
            ))}
          </optgroup>
          <optgroup label="Agentes ACP">
            {agentes.map((candidato) => (
              <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />
            ))}
          </optgroup>
        </>
      )}
    </select>
  );
}

/** Por que o motor escolhido pode falhar (não instalado, sem login); nada quando está tudo certo. */
function AvisosDoMotorEscolhido({ motor, situacao }: { motor: Motor; situacao: SituacaoDosMotores }) {
  const indisponivel = motivoDoMotorIndisponivel(situacao, motor);
  const aviso = indisponivel ?? avisoDoMotor(situacao, motor);
  return aviso === null ? null : <span className="hint-warning">{aviso}</span>;
}

/**
 * Só quando não deu para verificar os motores. Os não instalados já aparecem como "(não instalado)" no seletor, com o
 * motivo no `title`, e o do motor escolhido no aviso dele: listar todos aqui repetia o escolhido e enchia a linha.
 */
function MotoresNaoVerificados({ situacao }: { situacao: SituacaoDosMotores }) {
  return situacao.naoVerificou ? <span className="hint">Não foi possível verificar quais motores estão instalados.</span> : null;
}

interface PropsDoModelo {
  id: string;
  papel: PapelDoModelo;
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}

/**
 * O modelo de um motor que não fala os modelos do Claude: o padrão do CLI ou o id de um modelo, digitado (o servidor
 * repassa o id ao CLI como veio). O esforço, quando o CLI o aceita, vem ao lado (`EsforcoDoCli`).
 */
function ModeloDoCli({ id, papel, valor, aoMudar }: PropsDoModelo) {
  const dono = papel === "orquestrador" ? "do orquestrador" : "dos subagentes";
  const modelo = papel === "orquestrador" ? valor.modeloDoOrquestrador : valor.modeloDosSubagentes;
  const campo = papel === "orquestrador" ? "modeloDoOrquestrador" : "modeloDosSubagentes";
  const personalizado = modelo !== MODELO_PADRAO_DO_CLI;
  const invalido = personalizado && !PADRAO_DO_ID_DE_MODELO.test(modelo);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <select
        id={id}
        className="select select-compacto select-do-modelo-do-cli"
        aria-label={`Modelo ${dono}`}
        value={personalizado ? "outro" : MODELO_PADRAO_DO_CLI}
        onChange={(evento) => aoMudar({ ...valor, [campo]: evento.target.value === "outro" ? "" : MODELO_PADRAO_DO_CLI })}
      >
        <option value={MODELO_PADRAO_DO_CLI}>{ROTULO_DO_MODELO_PADRAO_DO_CLI}</option>
        <option value="outro">Outro modelo…</option>
      </select>
      {personalizado && (
        <input
          className="input campo-escuro campo-do-id-do-modelo mono"
          aria-label={`Id do modelo ${dono}`}
          aria-invalid={invalido}
          value={modelo}
          maxLength={64}
          placeholder="Ex.: gpt-5"
          spellCheck={false}
          autoComplete="off"
          onChange={(evento) => aoMudar({ ...valor, [campo]: evento.target.value.trim() })}
        />
      )}
    </div>
  );
}

/**
 * O esforço de um papel num CLI que o aceita e não fala os modelos do Claude (Codex, Copilot, Gemini), só com os
 * níveis dele (`esforcosDoMotor`). Mostra o nível que vale no motor: um escolhido que ele não tem (ex.: "Máximo"
 * vindo do Claude Code) aparece como o mais alto dele abaixo, com a explicação.
 */
function EsforcoDoCli({ id, papel, motor, valor, aoMudar }: PropsDoModelo & { motor: Motor }) {
  const dono = papel === "orquestrador" ? "do orquestrador" : "dos subagentes";
  const campo = papel === "orquestrador" ? "esforcoDoOrquestrador" : "esforcoDosSubagentes";
  const escolhido = papel === "orquestrador" ? valor.esforcoDoOrquestrador : valor.esforcoDosSubagentes;
  const vale = esforcoQueValeNoMotor(motor, escolhido);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <select
        id={`${id}-esforco`}
        className="select select-compacto"
        aria-label={`Esforço ${dono}`}
        value={vale}
        onChange={(evento) => aoMudar({ ...valor, [campo]: evento.target.value as EsforcoDeRaciocinio })}
      >
        {esforcosDoMotor(motor, papel).map((esforco) => (
          <option key={esforco} value={esforco}>
            {esforco === "padrao" ? "Esforço padrão do CLI" : `Esforço ${ROTULOS_DOS_ESFORCOS[esforco].toLowerCase()}`}
          </option>
        ))}
      </select>
      {vale !== escolhido && (
        <span className="hint">
          {`${ROTULOS_DOS_ESFORCOS[escolhido]} não existe no ${rotuloDoMotor(motor)}: vale ${ROTULOS_DOS_ESFORCOS[vale].toLowerCase()}.`}
        </span>
      )}
    </div>
  );
}

/** No lugar do menu do Claude: o modelo do CLI e, se ele aceita, o esforço; senão, a dica de que o esforço não vale. */
function ModeloEEsforcoDoCli({ id, papel, motor, valor, aoMudar }: PropsDoModelo & { motor: Motor }) {
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <ModeloDoCli id={id} papel={papel} valor={valor} aoMudar={aoMudar} />
        {aceitaEsforco(motor) && <EsforcoDoCli id={id} papel={papel} motor={motor} valor={valor} aoMudar={aoMudar} />}
      </div>
      {!aceitaEsforco(motor) && <span className="hint">{DICA_DO_ESFORCO_SEM_SUPORTE}</span>}
    </>
  );
}

interface PropsDosPapeis {
  /** Prefixo dos ids dos campos (um `useId` do formulário). */
  idDoCampo: string;
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
  motores: SituacaoDosMotores;
  /** O esforço que o Claude Code usaria em "padrao" (só vale com o motor Claude Code). */
  herdados: EsforcosHerdados | null;
}

/**
 * Uma linha de configuração com os dois papéis, cada um com o motor e o modelo: o Orquestrador (que conversa com o
 * usuário) e os Subagentes (que trabalham em paralelo). No motor que fala os modelos do Claude (o Claude Code), o
 * modelo vem com o menu de esforço; nos outros, "Padrão do CLI" ou um id e, nos CLIs que o aceitam (Codex, Copilot,
 * Gemini), o seletor de esforço com os níveis deles; num agente cadastrado, uma dica no lugar do esforço.
 */
export function LinhaDosPapeis({ idDoCampo, valor, aoMudar, motores, herdados }: PropsDosPapeis) {
  const catalogo = useMotoresDoCatalogo();
  const motorDoOrquestrador = motorDoOrquestradorDe(valor);
  const motorDosSubagentes = motorDosSubagentesDe(valor);
  const orquestradorNoClaude = aceitaModelosClaude(motorDoOrquestrador);
  const subagentesNoClaude = aceitaModelosClaude(motorDosSubagentes);

  return (
    <div className="linha-da-criacao">
      <Rotulo
        htmlFor={`${idDoCampo}-orquestrador`}
        titulo="Orquestrador"
        dica="Quem conversa com você."
        explicacao="Ele entende o pedido, divide em tarefas e passa para os subagentes. Escolha o motor (o Claude Code, outro CLI embutido ou um agente ACP cadastrado em Configurações › Agentes de IA) e o modelo. No Claude Code, Fable é para os desafios mais difíceis, Opus é o mais capaz no dia a dia, Sonnet equilibra e Haiku é rápido e gasta menos cota; o esforço é quanto ele pensa antes de responder e, no automático, vale o padrão do Claude Code. Nos outros motores, vale o modelo do próprio CLI ou o id que você digitar; o Codex, o Copilot e o Gemini também recebem o esforço, nos níveis de cada CLI, e os agentes ACP cadastrados usam o deles."
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeletorDoMotor
            id={`${idDoCampo}-motor-do-orquestrador`}
            rotulo="Motor do orquestrador"
            motor={motorDoOrquestrador}
            aoEscolher={(motor) => aoMudar(comMotorDoPapel(valor, "orquestrador", motor))}
            situacao={motores}
            catalogo={catalogo}
          />
          {orquestradorNoClaude && (
            <MenuDeModelo
              id={`${idDoCampo}-orquestrador`}
              rotulo="Modelo do orquestrador"
              modelo={comoModeloClaude(valor.modeloDoOrquestrador, "opus")}
              esforco={valor.esforcoDoOrquestrador}
              comUltracode
              aoEscolherModelo={(modelo) => aoMudar({ ...valor, modeloDoOrquestrador: modelo })}
              aoEscolherEsforco={(esforco) => aoMudar({ ...valor, esforcoDoOrquestrador: esforco })}
            />
          )}
        </div>
        {orquestradorNoClaude ? (
          <>
            <AvisoDoEsforcoHerdado esforco={valor.esforcoDoOrquestrador} herdado={herdados?.orquestrador ?? null} />
            {valor.esforcoDoOrquestrador === "ultracode" && <span className="hint-warning">{AVISO_DO_ULTRACODE}</span>}
          </>
        ) : (
          <ModeloEEsforcoDoCli
            id={`${idDoCampo}-orquestrador`}
            papel="orquestrador"
            motor={motorDoOrquestrador}
            valor={valor}
            aoMudar={aoMudar}
          />
        )}
        <AvisosDoMotorEscolhido motor={motorDoOrquestrador} situacao={motores} />
        <MotoresNaoVerificados situacao={motores} />
      </div>

      <Rotulo
        htmlFor={`${idDoCampo}-subagentes`}
        titulo="Subagentes"
        dica="Ajudantes que trabalham em paralelo."
        explicacao="O orquestrador lança um para cada tarefa, e eles aparecem como bixinhos ligados ao terminal. No padrão, ele decide quantos usar, até 3 ao mesmo tempo. Eles podem rodar num motor diferente do orquestrador. Cada subagente consome a cota da assinatura do motor dele."
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeletorDoMotor
            id={`${idDoCampo}-motor-dos-subagentes`}
            rotulo="Motor dos subagentes"
            motor={motorDosSubagentes}
            aoEscolher={(motor) => aoMudar(comMotorDoPapel(valor, "subagentes", motor))}
            situacao={motores}
            catalogo={catalogo}
          />
          {subagentesNoClaude && (
            <MenuDeModelo
              id={`${idDoCampo}-subagentes`}
              rotulo="Modelo dos subagentes"
              modelo={comoModeloClaude(valor.modeloDosSubagentes, "sonnet")}
              esforco={valor.esforcoDosSubagentes}
              aoEscolherModelo={(modelo) => aoMudar({ ...valor, modeloDosSubagentes: modelo })}
              aoEscolherEsforco={(esforco) => aoMudar({ ...valor, esforcoDosSubagentes: esforco })}
            />
          )}
        </div>
        {subagentesNoClaude ? (
          <AvisoDoEsforcoHerdado esforco={valor.esforcoDosSubagentes} herdado={herdados?.subagentes ?? null} />
        ) : (
          <ModeloEEsforcoDoCli
            id={`${idDoCampo}-subagentes`}
            papel="subagentes"
            motor={motorDosSubagentes}
            valor={valor}
            aoMudar={aoMudar}
          />
        )}
        {motorDosSubagentes !== motorDoOrquestrador && <AvisosDoMotorEscolhido motor={motorDosSubagentes} situacao={motores} />}
      </div>
    </div>
  );
}

/** Os outros motores, na ordem em que a tela mostra: os da reserva (na ordem dela) e depois os demais do catálogo. */
function motoresDaLista(
  catalogo: readonly DescricaoDoMotor[],
  motorDoOrquestrador: Motor,
  reserva: readonly Motor[],
): { motor: Motor; marcado: boolean }[] {
  const marcados = reserva.filter((motor) => motor !== motorDoOrquestrador);
  const demais = catalogo
    .map((item) => item.motor)
    .filter((motor) => motor !== motorDoOrquestrador && !marcados.includes(motor));
  return [
    ...marcados.map((motor) => ({ motor, marcado: true })),
    ...demais.map((motor) => ({ motor, marcado: false })),
  ];
}

/**
 * A ordem de reserva: os outros motores, com uma caixa para marcar quem pode assumir o pedido e setas para mudar a
 * ordem dos marcados. O primeiro marcado é o primeiro a assumir.
 */
export function LinhaDaReserva({
  valor,
  aoMudar,
  motores,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
  motores: SituacaoDosMotores;
}) {
  const catalogo = useMotoresDoCatalogo();
  const motorDoOrquestrador = motorDoOrquestradorDe(valor);
  const reserva = ordemDeReservaDe(valor).filter((motor) => motor !== motorDoOrquestrador);
  const itens = motoresDaLista(catalogo, motorDoOrquestrador, reserva);

  function definir(nova: readonly Motor[]): void {
    aoMudar({ ...valor, ordemDeReserva: [...nova] });
  }

  function alternar(motor: Motor, marcado: boolean): void {
    definir(marcado ? [...reserva, motor] : reserva.filter((existente) => existente !== motor));
  }

  function mover(motor: Motor, passo: -1 | 1): void {
    const indice = reserva.indexOf(motor);
    const destino = indice + passo;
    if (indice < 0 || destino < 0 || destino >= reserva.length) {
      return;
    }
    const nova = [...reserva];
    nova.splice(indice, 1);
    nova.splice(destino, 0, motor);
    definir(nova);
  }

  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo="Reserva"
        dica="Se o motor principal falhar."
        explicacao={`${EXPLICACAO_DA_RESERVA} Marque os motores que podem assumir e use as setas para escolher quem vem primeiro. Cada um precisa estar instalado e com login feito neste computador. O motor do orquestrador não entra na lista.`}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div role="group" aria-label="Ordem de reserva" className="lista-da-reserva">
          {itens.map(({ motor, marcado }) => {
            const posicao = reserva.indexOf(motor);
            const motivo = motivoDoMotorIndisponivel(motores, motor);
            return (
              <div key={motor} className="item-da-reserva">
                <label className="flex min-w-0 items-center gap-1.5 text-[12.5px]" title={motivo ?? undefined}>
                  <input
                    type="checkbox"
                    checked={marcado}
                    disabled={motivo !== null && !marcado}
                    onChange={(evento) => alternar(motor, evento.target.checked)}
                  />
                  <span className="truncate">{rotuloDoMotor(motor)}</span>
                  {motivo !== null && <span className="text-muted">(não instalado)</span>}
                </label>
                {marcado && (
                  <>
                    <span className="mono ordem-da-reserva" aria-hidden="true">
                      {posicao + 1}º
                    </span>
                    <button
                      type="button"
                      className="botao-icone botao-da-reserva"
                      title={`Passar ${rotuloDoMotor(motor)} para antes`}
                      aria-label={`Subir ${rotuloDoMotor(motor)} na reserva`}
                      disabled={posicao === 0}
                      onClick={() => mover(motor, -1)}
                    >
                      <span aria-hidden="true">↑</span>
                    </button>
                    <button
                      type="button"
                      className="botao-icone botao-da-reserva"
                      title={`Passar ${rotuloDoMotor(motor)} para depois`}
                      aria-label={`Descer ${rotuloDoMotor(motor)} na reserva`}
                      disabled={posicao === reserva.length - 1}
                      onClick={() => mover(motor, 1)}
                    >
                      <span aria-hidden="true">↓</span>
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <span className="hint">{EXPLICACAO_DA_RESERVA}</span>
      </div>
    </div>
  );
}

export const DICA_DA_COMPACTACAO =
  "Resume o histórico ao passar de ~400 mil tokens; gasta menos cota em conversas longas, mas o agente perde detalhes antigos.";

/** O liga e desliga de "Compactar conversas longas" (ADR-47): só o turno do Orquestrador no Claude Code. */
export function LinhaDaCompactacao({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.compactarConversasLongas === true;
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo="Contexto"
        dica="Quando resumir conversas longas."
        explicacao={`${DICA_DA_COMPACTACAO} Desligada, o Claude Code usa a janela inteira de 1 milhão de tokens.`}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <button
          type="button"
          role="switch"
          className="interruptor self-start"
          title={DICA_DA_COMPACTACAO}
          aria-checked={ligado}
          onClick={() => aoMudar({ ...valor, compactarConversasLongas: !ligado })}
        >
          <span className="interruptor-trilho" aria-hidden="true" />
          Compactar conversas longas
        </button>
        <span className="hint">{DICA_DA_COMPACTACAO}</span>
      </div>
    </div>
  );
}

/**
 * O liga e desliga do navegador do agente: um navegador próprio do orquestrador, que o agente controla sem pedir
 * aprovação a cada ação e que guarda os logins feitos nele. O aviso fica sempre à vista.
 */
export function LinhaDoNavegador({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.navegadorDoAgente === true;
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo="Navegador"
        dica="Um navegador que o agente controla."
        explicacao={`Liga um navegador próprio deste orquestrador (um bloco no canvas, ao lado do terminal) que os agentes controlam para abrir sites, clicar, preencher e ler páginas. Você pode pausar e assumir o controle a qualquer momento. ${AVISO_DO_NAVEGADOR_DO_AGENTE} Só vale no nível "Editar e rodar comandos" e fora do Plan Mode, e só funciona no app desktop.`}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            className="interruptor"
            aria-checked={ligado}
            onClick={() => aoMudar({ ...valor, navegadorDoAgente: !ligado })}
          >
            <span className="interruptor-trilho" aria-hidden="true" />
            Navegador do agente
          </button>
        </div>
        <span className="hint-warning">{AVISO_DO_NAVEGADOR_DO_AGENTE}</span>
      </div>
    </div>
  );
}

export const DICA_DO_CONTROLE_DO_COMPUTADOR =
  "O agente vê a tela e usa mouse e teclado. Digitar, atalhos e cliques fora de apps liberados pedem a sua aprovação; Ctrl+Alt+Esc interrompe tudo. Só funciona no app desktop.";

/** Os apps liberados ("Sempre neste app"), com o botão de remover; só no app desktop. Nunca lança. */
function AppsLiberadosDoComputador() {
  const [apps, setApps] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const api = apiDoComputadorDoAgente();
    if (api === null) {
      return;
    }
    let ativo = true;
    api
      .appsLiberados()
      .then((lista) => {
        if (ativo) setApps(lista);
      })
      .catch(() => {
        if (ativo) setErro("Não foi possível carregar os apps liberados.");
      });
    return () => {
      ativo = false;
    };
  }, []);

  const remover = (app: string) => {
    const api = apiDoComputadorDoAgente();
    if (api === null) {
      return;
    }
    setErro(null);
    api
      .removerApp(app)
      .then(setApps)
      .catch(() => setErro(`Não foi possível remover ${app} da lista.`));
  };

  if (apps.length === 0 && erro === null) {
    return null;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="hint">Apps liberados (o agente não pede aprovação neles):</span>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {apps.map((app) => (
          <li key={app} className="flex items-center gap-1">
            <span>{app}</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              aria-label={`Remover ${app} dos apps liberados`}
              onClick={() => remover(app)}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>
      {erro !== null && (
        <span className="hint-warning" role="alert">
          {erro}
        </span>
      )}
    </div>
  );
}

/**
 * O liga e desliga de "Permitir controle do computador": o agente vê a tela e usa mouse e teclado (só no app
 * desktop). Mostra a lista de apps liberados quando o app desktop a expõe.
 */
export function LinhaDoComputador({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.controleDoComputador === true;
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo="Computador"
        dica="Deixa o agente controlar o PC."
        explicacao={`${DICA_DO_CONTROLE_DO_COMPUTADOR} Só vale no nível "Editar e rodar comandos" e fora do Plan Mode.`}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-2">
        <button
          type="button"
          role="switch"
          className="interruptor self-start"
          title={DICA_DO_CONTROLE_DO_COMPUTADOR}
          aria-checked={ligado}
          onClick={() => aoMudar({ ...valor, controleDoComputador: !ligado })}
        >
          <span className="interruptor-trilho" aria-hidden="true" />
          Permitir controle do computador
        </button>
        <span className="hint">{DICA_DO_CONTROLE_DO_COMPUTADOR}</span>
        <AppsLiberadosDoComputador />
      </div>
    </div>
  );
}