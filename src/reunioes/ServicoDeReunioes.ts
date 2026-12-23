import type { ControleDeExecucoes } from "../orquestracao/ControleDeExecucoes";
import { Ata } from "./Ata";
import { ataEmMarkdown, nomeDoArquivoDaAta } from "./ataEmMarkdown";
import { ErroDeReunioes } from "./ErroDeReunioes";
import type { DadosDaFala } from "./Fala";
import { INSTRUCOES_DA_ATA } from "./InstrucoesDaAta";
import type { GuardaDeAtas, RedatorDaAta } from "./RedatorDaAta";
import type { RepositorioDeReunioes } from "./RepositorioDeReunioes";
import { Reuniao, ResumoDaReuniao } from "./Reuniao";

/** A ata de uma reunião longa demora; passado disso, a geração é abortada e a reunião fica em erro. */
export const TEMPO_LIMITE_DA_ATA_MS = 5 * 60_000;
/** Cerca de 4 horas de conversa; o que passar é cortado do meio para não estourar o modelo. */
export const LIMITE_DA_TRANSCRICAO = 300_000;
/** Falas aceitas por envio da tela. */
export const MAXIMO_DE_FALAS_POR_ENVIO = 500;

export const MENSAGEM_SEM_FALAS =
  "Nada foi transcrito nesta reunião: confira o microfone e o som do computador e grave de novo.";
export const MENSAGEM_INTERROMPIDA =
  "O app fechou antes de terminar. As falas até ali foram guardadas: clique em organizar de novo para gerar a ata.";

interface Dependencias {
  repositorio: RepositorioDeReunioes;
  redator: RedatorDaAta;
  guarda: GuardaDeAtas;
  /** O mesmo controle dos turnos: ao desligar o servidor, a geração em andamento é cancelada. */
  execucoes: Pick<ControleDeExecucoes, "iniciar" | "cancelar" | "encerrar">;
  gerarId: () => string;
  agora: () => Date;
  /** Padrão: `TEMPO_LIMITE_DA_ATA_MS`. */
  tempoLimiteMs?: number;
}

function cortarDoMeio(texto: string): string {
  if (texto.length <= LIMITE_DA_TRANSCRICAO) return texto;
  const metade = Math.floor(LIMITE_DA_TRANSCRICAO / 2);
  return `${texto.slice(0, metade)}\n[... trecho do meio omitido por tamanho ...]\n${texto.slice(-metade)}`;
}

function idDaExecucao(id: string): string {
  return `reuniao-ata-${id}`;
}

/**
 * Assistente de reuniões e ligações: guarda as falas que a tela transcreve
 * aos poucos e, ao encerrar, pede ao modelo a ata (resumo, decisões, tarefas e
 * e-mail de retorno). Tudo fica no computador. Stateless: o estado é do
 * repositório; só acompanha as gerações em andamento para poder esperá-las.
 */
export class ServicoDeReunioes {
  private readonly organizacoes = new Set<Promise<void>>();

  constructor(private readonly dependencias: Dependencias) {}

  async iniciar(titulo?: string): Promise<Reuniao> {
    const reuniao = Reuniao.iniciar({ id: this.dependencias.gerarId(), titulo, inicio: this.dependencias.agora() });
    await this.dependencias.repositorio.salvar(reuniao);
    return reuniao;
  }

  async acrescentarFalas(id: string, falas: readonly DadosDaFala[]): Promise<Reuniao> {
    if (falas.length > MAXIMO_DE_FALAS_POR_ENVIO) {
      throw new ErroDeReunioes("dados_invalidos", `Envie até ${MAXIMO_DE_FALAS_POR_ENVIO} falas por vez.`);
    }
    const reuniao = this.buscar(id);
    if (reuniao.acrescentarFalas(falas) > 0) {
      await this.dependencias.repositorio.salvar(reuniao);
    }
    return reuniao;
  }

  /** Para a gravação e começa a organizar a ata em segundo plano: a tela acompanha por `buscar`. */
  async encerrar(id: string): Promise<Reuniao> {
    const reuniao = this.buscar(id);
    reuniao.encerrar(this.dependencias.agora());
    if (!reuniao.temFalas()) {
      reuniao.registrarFalha(MENSAGEM_SEM_FALAS);
      await this.dependencias.repositorio.salvar(reuniao);
      return reuniao;
    }
    await this.dependencias.repositorio.salvar(reuniao);
    this.dispararOrganizacao(id);
    return reuniao;
  }

  /** Refaz a ata de uma reunião em erro (ou já pronta), com as mesmas falas. */
  async organizarDeNovo(id: string): Promise<Reuniao> {
    const reuniao = this.buscar(id);
    if (!reuniao.temFalas()) {
      throw new ErroDeReunioes("situacao_invalida", MENSAGEM_SEM_FALAS);
    }
    reuniao.organizarDeNovo();
    await this.dependencias.repositorio.salvar(reuniao);
    this.dispararOrganizacao(id);
    return reuniao;
  }

  listar(): ResumoDaReuniao[] {
    return this.dependencias.repositorio.todas().map((reuniao) => reuniao.resumo());
  }

  buscar(id: string): Reuniao {
    const reuniao = this.dependencias.repositorio.buscar(id);
    if (reuniao === null) {
      throw new ErroDeReunioes("nao_encontrada", "Reunião não encontrada. Ela pode ter sido apagada.");
    }
    return reuniao;
  }

  async apagar(id: string): Promise<void> {
    this.buscar(id);
    this.dependencias.execucoes.cancelar(idDaExecucao(id));
    await this.dependencias.repositorio.remover(id);
  }

  /** Grava a ata legível (Markdown) na pasta Documentos/Reuniões e devolve o caminho. */
  async salvarAtaEmDocumentos(id: string): Promise<{ caminho: string }> {
    const reuniao = this.buscar(id);
    if (reuniao.ata === null) {
      throw new ErroDeReunioes("situacao_invalida", "A ata desta reunião ainda não está pronta.");
    }
    try {
      const caminho = await this.dependencias.guarda.salvar(nomeDoArquivoDaAta(reuniao), ataEmMarkdown(reuniao));
      return { caminho };
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      throw new Error(`Não foi possível salvar a ata na pasta Documentos: ${detalhe}`);
    }
  }

  /**
   * Ao abrir o app: o que ficou gravando ou organizando quando ele fechou vira
   * erro (com as falas guardadas), para a pessoa organizar de novo.
   */
  async recuperarInterrompidas(): Promise<number> {
    let recuperadas = 0;
    for (const reuniao of this.dependencias.repositorio.todas()) {
      if (reuniao.situacao !== "gravando" && reuniao.situacao !== "organizando") continue;
      reuniao.registrarFalha(reuniao.temFalas() ? MENSAGEM_INTERROMPIDA : MENSAGEM_SEM_FALAS);
      await this.dependencias.repositorio.salvar(reuniao);
      recuperadas++;
    }
    return recuperadas;
  }

  /** Espera as gerações de ata em andamento (testes e desligamento). */
  async aguardarOrganizacoes(): Promise<void> {
    await Promise.all([...this.organizacoes]);
  }

  private dispararOrganizacao(id: string): void {
    const organizacao = this.organizar(id).catch((erro: unknown) => {
      console.error(`[reunioes] Falha ao organizar a reunião "${id}":`, erro);
    });
    this.organizacoes.add(organizacao);
    void organizacao.finally(() => this.organizacoes.delete(organizacao));
  }

  private async organizar(id: string): Promise<void> {
    const { repositorio, redator, execucoes } = this.dependencias;
    const reuniao = repositorio.buscar(id);
    if (reuniao === null) return;
    const execucaoId = idDaExecucao(id);
    const sinal = execucoes.iniciar(execucaoId);
    const tempo = { estourou: false };
    const limite = this.dependencias.tempoLimiteMs ?? TEMPO_LIMITE_DA_ATA_MS;
    const relogio = setTimeout(() => {
      tempo.estourou = true;
      execucoes.cancelar(execucaoId);
    }, limite);

    let ata: Ata | null = null;
    let falha: string | null = null;
    try {
      const resultado = await redator.redigir({ transcricao: cortarDoMeio(reuniao.transcricao()), instrucoes: INSTRUCOES_DA_ATA }, sinal);
      if (tempo.estourou) {
        falha = `A ata demorou demais (mais de ${Math.round(limite / 60_000)} min). Clique em organizar de novo.`;
      } else if (sinal.aborted) {
        falha = "A geração da ata foi cancelada. Clique em organizar de novo.";
      } else if (!resultado.sucesso) {
        falha = resultado.motivo;
      } else {
        ata = Ata.daRespostaDoModelo(resultado.texto);
      }
    } catch (erro) {
      falha = erro instanceof Error ? erro.message : String(erro);
    } finally {
      clearTimeout(relogio);
      execucoes.encerrar(execucaoId);
    }

    // Relê: a reunião pode ter sido apagada enquanto o modelo trabalhava.
    const atual = repositorio.buscar(id);
    if (atual === null || atual.situacao !== "organizando") return;
    if (ata !== null) {
      atual.registrarAta(ata);
    } else {
      atual.registrarFalha(falha ?? "Não foi possível organizar a reunião.");
    }
    await repositorio.salvar(atual);
  }
}
