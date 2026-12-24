import { EsforcoDeRaciocinio, ehEsforcoDeRaciocinio } from "../orquestracao/EsforcoDeRaciocinio";
import { ehModeloClaude, ModeloClaude } from "../orquestracao/ModeloClaude";
import { ehModeloDoMotor, MODELO_PADRAO_DO_CLI, ModeloDoMotor } from "../orquestracao/ModeloDoMotor";
import { ehMotor, Motor, MOTOR_PADRAO, motorGravado, rotuloDoMotor } from "../orquestracao/Motor";
import { ErroDoChat } from "./ErroDoChat";

export interface DadosDasPreferenciasDoChat {
  /** O motor que responde no chat; nulo é o Automático (o motor padrão efetivo, ver ADR-55 e ADR-56). */
  motor: Motor | null;
  /**
   * No Claude Code e no Automático, um apelido do Claude (fable, opus, sonnet,
   * haiku): no Automático ele vale quando o motor efetivo é o Claude Code, e os
   * outros motores usam o modelo do próprio CLI. Nos outros motores, `padrao`
   * ou o id de um modelo.
   */
  modelo: ModeloDoMotor;
  esforco: EsforcoDeRaciocinio;
  /** Se o chat pode publicar artefatos online no claude.ai. Desligada por padrão. */
  permitirArtefatosOnline: boolean;
}

export type AlteracoesDasPreferenciasDoChat = Partial<DadosDasPreferenciasDoChat>;

/** O modelo do Claude de quem não escolheu nenhum (e de quem troca para o Claude Code sem dizer qual). */
const MODELO_CLAUDE_PADRAO: ModeloClaude = "sonnet";

const PADRAO: DadosDasPreferenciasDoChat = {
  motor: null,
  modelo: MODELO_CLAUDE_PADRAO,
  esforco: "medio",
  permitirArtefatosOnline: false,
};

/** Se o motor fala os modelos do Claude: o Claude Code e o Automático (que guarda o modelo do Claude). */
function falaModelosClaude(motor: Motor | null): boolean {
  return motor === null || motor === MOTOR_PADRAO;
}

function conferirModelo(motor: Motor | null, modelo: unknown): ModeloDoMotor {
  if (falaModelosClaude(motor)) {
    if (!ehModeloClaude(modelo)) {
      throw new ErroDoChat("dados_invalidos", "Modelo inválido. Use fable, opus, sonnet ou haiku.");
    }
    return modelo;
  }
  const outroMotor = motor ?? MOTOR_PADRAO;
  if (ehModeloClaude(modelo) || !ehModeloDoMotor(outroMotor, modelo)) {
    throw new ErroDoChat(
      "dados_invalidos",
      `Modelo inválido para o ${rotuloDoMotor(outroMotor)}. Use "${MODELO_PADRAO_DO_CLI}" (o modelo do próprio CLI) ou o id de ` +
        "um modelo dele (letras, números, ponto, hífen, sublinhado e dois-pontos, até 64 caracteres); os modelos do " +
        "Claude (fable, opus, sonnet, haiku) só servem ao Claude Code.",
    );
  }
  return modelo;
}

/**
 * Motor, modelo e esforço com que o chat responde. Objeto de valor: para
 * alterar, cria-se outro (`com`).
 *
 * Fica fora da conversa: limpar a conversa ("/clear") não volta ao padrão —
 * a última escolha do usuário vale até ele trocar de novo.
 *
 * O motor nulo é o Automático: cada pergunta vai ao motor padrão efetivo
 * (`ServicoDoMotorPadrao`). Preferências gravadas antes do motor não o têm e
 * valem o Automático, com o modelo delas no Claude. O esforço e os artefatos
 * online só valem no Claude Code, como nos Orquestradores (ADR-48).
 */
export class PreferenciasDoChat {
  private constructor(
    public readonly motor: Motor | null,
    public readonly modelo: ModeloDoMotor,
    public readonly esforco: EsforcoDeRaciocinio,
    public readonly permitirArtefatosOnline: boolean,
  ) {
    Object.freeze(this);
  }

  static padrao(): PreferenciasDoChat {
    return new PreferenciasDoChat(PADRAO.motor, PADRAO.modelo, PADRAO.esforco, PADRAO.permitirArtefatosOnline);
  }

  /**
   * `motor` ausente (preferências gravadas antes dele) vale o Automático;
   * `permitirArtefatosOnline` ausente (gravadas antes da opção) vale `false`.
   */
  static de(dados: {
    motor?: unknown;
    modelo: unknown;
    esforco: unknown;
    permitirArtefatosOnline?: unknown;
  }): PreferenciasDoChat {
    const motor = motorGravado(dados.motor ?? null);
    if (motor !== null && !ehMotor(motor)) {
      throw new ErroDoChat("dados_invalidos", "Motor inválido.");
    }
    const modelo = conferirModelo(motor, dados.modelo);
    if (!ehEsforcoDeRaciocinio(dados.esforco)) {
      throw new ErroDoChat("dados_invalidos", "Esforço inválido.");
    }
    const permitirArtefatosOnline = dados.permitirArtefatosOnline ?? false;
    if (typeof permitirArtefatosOnline !== "boolean") {
      throw new ErroDoChat("dados_invalidos", "A opção de artefatos online deve ser verdadeira ou falsa.");
    }
    return new PreferenciasDoChat(motor, modelo, dados.esforco, permitirArtefatosOnline);
  }

  /**
   * Trocar o motor sem escolher o modelo leva o modelo atual para o motor novo
   * (`modeloPara`): o do Claude fica no Claude Code e no Automático; nos outros
   * motores, vale o do próprio CLI.
   */
  com(alteracoes: AlteracoesDasPreferenciasDoChat): PreferenciasDoChat {
    const motor = alteracoes.motor === undefined ? this.motor : alteracoes.motor;
    const trocouOMotor = motor !== this.motor;
    const modelo =
      alteracoes.modelo ?? (trocouOMotor ? (falaModelosClaude(motor) ? this.modeloPara(MOTOR_PADRAO) : MODELO_PADRAO_DO_CLI) : this.modelo);
    return PreferenciasDoChat.de({
      motor,
      modelo,
      esforco: alteracoes.esforco ?? this.esforco,
      permitirArtefatosOnline: alteracoes.permitirArtefatosOnline ?? this.permitirArtefatosOnline,
    });
  }

  /**
   * O modelo com que o motor dado responde: no Claude Code, o apelido do
   * Claude escolhido (ou o Sonnet, se o escolhido não for do Claude); nos
   * outros, o escolhido só quando o motor é o das preferências, senão o do
   * próprio CLI (o Automático guarda só o modelo do Claude).
   */
  modeloPara(motor: Motor): ModeloDoMotor {
    if (motor === MOTOR_PADRAO) {
      return ehModeloClaude(this.modelo) ? this.modelo : MODELO_CLAUDE_PADRAO;
    }
    return this.motor === motor && ehModeloDoMotor(motor, this.modelo) ? this.modelo : MODELO_PADRAO_DO_CLI;
  }

  paraDados(): DadosDasPreferenciasDoChat {
    return {
      motor: this.motor,
      modelo: this.modelo,
      esforco: this.esforco,
      permitirArtefatosOnline: this.permitirArtefatosOnline,
    };
  }
}
