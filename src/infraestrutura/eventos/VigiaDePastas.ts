import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { EventoExterno } from "../../rotinas/EventoExterno";
import { extensaoDoArquivo } from "../../rotinas/Gatilho";
import { ServicoDeRotinas } from "../../rotinas/ServicoDeRotinas";
import { Temporizador } from "../../rotinas/Temporizador";

/** De quanto em quanto tempo a vigia olha as pastas. Um arquivo novo dispara depois de 2 olhadas iguais (~6 s). */
export const INTERVALO_DA_VIGIA_DE_PASTAS_EM_MS = 3_000;

/**
 * Arquivos em gravação ou download (Chrome, Firefox, Edge, Safari), temporários
 * do Office (~$...), ocultos (.DS_Store...) e os do sistema: nunca disparam.
 */
const ARQUIVOS_IGNORADOS = /^(~\$|\.)|^(desktop\.ini|thumbs\.db)$|\.(crdownload|part|partial|tmp|download|opdownload|downloading)$/i;

export function arquivoIgnorado(nome: string): boolean {
  return ARQUIVOS_IGNORADOS.test(nome);
}

/** Um arquivo da pasta, como a vigia o vê. */
export interface ArquivoDaPasta {
  nome: string;
  tamanho: number;
  modificadoEmMs: number;
}

/** Porta para o disco: os testes trocam por uma pasta em memória. */
export interface LeitorDePastas {
  /** Só os arquivos (não as subpastas) direto na pasta. Lança se a pasta não existe ou não abre. */
  arquivos(pasta: string): Promise<readonly ArquivoDaPasta[]>;
}

export const LEITOR_DE_PASTAS_DO_SISTEMA: LeitorDePastas = {
  async arquivos(pasta) {
    const entradas = await readdir(pasta, { withFileTypes: true });
    const arquivos: ArquivoDaPasta[] = [];
    for (const entrada of entradas) {
      if (!entrada.isFile() || arquivoIgnorado(entrada.name)) {
        continue;
      }
      try {
        const dados = await stat(path.join(pasta, entrada.name));
        arquivos.push({ nome: entrada.name, tamanho: dados.size, modificadoEmMs: dados.mtimeMs });
      } catch {
        // Sumiu entre a listagem e a leitura (foi renomeado ou apagado): a próxima olhada resolve.
      }
    }
    return arquivos;
  },
};

export interface DependenciasDaVigiaDePastas {
  servico: Pick<ServicoDeRotinas, "listar" | "receberEvento" | "execucaoAtivaDaRotina">;
  temporizador: Temporizador;
  /** Padrão: o disco de verdade. */
  leitor?: LeitorDePastas | undefined;
  /** Padrão: 3 segundos. */
  intervaloEmMs?: number | undefined;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
}

interface PastaVigiada {
  /** O gatilho da rotina quando a vigia começou: mudou, a vigia recomeça do zero. */
  chave: string;
  pasta: string;
  extensoes: readonly string[] | undefined;
  /** Os arquivos que já estavam lá ou já dispararam; `null` até a primeira olhada. */
  conhecidos: Set<string> | null;
  /** Arquivos novos esperando parar de crescer: nome → "tamanho|modificação" da última olhada. */
  candidatos: Map<string, string>;
  ultimoErro: string | null;
}

function assinaturaDe(arquivo: ArquivoDaPasta): string {
  return `${arquivo.tamanho}|${arquivo.modificadoEmMs}`;
}

function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A vigia local do gatilho "aparecer um arquivo numa pasta" (ADR: varredura
 * periódica, e não `fs.watch`, que no Windows e no Mac perde e repete avisos
 * e não segue pastas de rede).
 *
 * - Os arquivos que já estavam na pasta quando a vigia começou (ou quando a
 *   rotina foi ligada ou mudou) não disparam.
 * - Um arquivo novo só dispara quando parou de mudar (mesmo tamanho e data em
 *   duas olhadas seguidas): downloads e cópias em andamento esperam.
 * - Uma execução por arquivo: enquanto a execução anterior da rotina não
 *   termina, os arquivos seguintes esperam a vez (não se perdem).
 */
export class VigiaDePastas {
  private readonly leitor: LeitorDePastas;
  private readonly intervaloEmMs: number;
  private readonly agora: () => Date;
  private readonly pastas = new Map<string, PastaVigiada>();
  private cancelarProxima: (() => void) | null = null;
  private olhadaEmCurso: Promise<void> = Promise.resolve();
  private rodando = false;

  constructor(private readonly dependencias: DependenciasDaVigiaDePastas) {
    this.leitor = dependencias.leitor ?? LEITOR_DE_PASTAS_DO_SISTEMA;
    this.intervaloEmMs = dependencias.intervaloEmMs ?? INTERVALO_DA_VIGIA_DE_PASTAS_EM_MS;
    this.agora = dependencias.agora ?? (() => new Date());
  }

  async iniciar(): Promise<void> {
    if (this.rodando) {
      return;
    }
    this.rodando = true;
    // A primeira olhada só tira a foto do que já existe.
    await this.olhar();
    if (this.rodando) {
      this.agendar();
    }
  }

  async encerrar(): Promise<void> {
    this.rodando = false;
    this.cancelarProxima?.();
    this.cancelarProxima = null;
    await this.olhadaEmCurso;
  }

  /** Uma olhada em todas as pastas vigiadas. Nunca lança. */
  async olhar(): Promise<void> {
    try {
      this.sincronizarRotinas();
      for (const [rotinaId, vigiada] of this.pastas) {
        await this.olharPasta(rotinaId, vigiada);
      }
    } catch (erro) {
      console.error("[rotinas] Falha ao olhar as pastas vigiadas:", erro instanceof Error ? erro.message : String(erro));
    }
  }

  private agendar(): void {
    this.cancelarProxima = this.dependencias.temporizador.agendar(() => {
      this.cancelarProxima = null;
      this.olhadaEmCurso = this.olhar().then(() => {
        if (this.rodando) {
          this.agendar();
        }
      });
    }, this.intervaloEmMs);
  }

  /** As rotinas ativas com gatilho de pasta: as novas entram, as removidas ou mudadas saem (ou recomeçam). */
  private sincronizarRotinas(): void {
    const vistas = new Set<string>();
    for (const rotina of this.dependencias.servico.listar()) {
      const gatilho = rotina.gatilho.dadosDoEvento();
      if (!rotina.vigiaEventos || gatilho === null || gatilho.fonte !== "pasta" || gatilho.filtro.pasta === undefined) {
        continue;
      }
      vistas.add(rotina.id);
      const chave = JSON.stringify(gatilho);
      if (this.pastas.get(rotina.id)?.chave === chave) {
        continue;
      }
      this.pastas.set(rotina.id, {
        chave,
        pasta: gatilho.filtro.pasta,
        extensoes: gatilho.filtro.extensoes,
        conhecidos: null,
        candidatos: new Map(),
        ultimoErro: null,
      });
    }
    for (const rotinaId of [...this.pastas.keys()]) {
      if (!vistas.has(rotinaId)) {
        this.pastas.delete(rotinaId);
      }
    }
  }

  private async olharPasta(rotinaId: string, vigiada: PastaVigiada): Promise<void> {
    let arquivos: readonly ArquivoDaPasta[];
    try {
      arquivos = (await this.leitor.arquivos(vigiada.pasta)).filter((arquivo) => !arquivoIgnorado(arquivo.nome));
      vigiada.ultimoErro = null;
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      if (vigiada.ultimoErro !== detalhe) {
        vigiada.ultimoErro = detalhe;
        console.warn(`[rotinas] Não foi possível olhar a pasta "${vigiada.pasta}" da rotina "${rotinaId}":`, detalhe);
      }
      return;
    }

    const presentes = new Set(arquivos.map((arquivo) => arquivo.nome));
    if (vigiada.conhecidos === null) {
      vigiada.conhecidos = presentes;
      return;
    }
    // Apagado e criado de novo com o mesmo nome conta como novo.
    for (const nome of [...vigiada.conhecidos]) {
      if (!presentes.has(nome)) vigiada.conhecidos.delete(nome);
    }
    for (const nome of [...vigiada.candidatos.keys()]) {
      if (!presentes.has(nome)) vigiada.candidatos.delete(nome);
    }

    const novos = arquivos
      .filter((arquivo) => !vigiada.conhecidos?.has(arquivo.nome))
      .sort((a, b) => a.modificadoEmMs - b.modificadoEmMs || a.nome.localeCompare(b.nome));
    for (const arquivo of novos) {
      if (vigiada.extensoes !== undefined && !vigiada.extensoes.includes(extensaoDoArquivo(arquivo.nome))) {
        vigiada.conhecidos.add(arquivo.nome);
        continue;
      }
      const assinatura = assinaturaDe(arquivo);
      if (vigiada.candidatos.get(arquivo.nome) !== assinatura) {
        // Primeira vez visto, ou ainda mudando: espera a próxima olhada.
        vigiada.candidatos.set(arquivo.nome, assinatura);
        continue;
      }
      if (this.dependencias.servico.execucaoAtivaDaRotina(rotinaId) !== null) {
        // A execução anterior ainda não terminou: este arquivo espera a vez.
        return;
      }
      vigiada.conhecidos.add(arquivo.nome);
      vigiada.candidatos.delete(arquivo.nome);
      await this.dependencias.servico.receberEvento(this.eventoDe(vigiada.pasta, arquivo), rotinaId);
    }
  }

  private eventoDe(pasta: string, arquivo: ArquivoDaPasta): EventoExterno {
    const caminho = path.join(pasta, arquivo.nome);
    return EventoExterno.criar({
      fonte: "pasta",
      tipo: "arquivo-novo",
      id: `${caminho}|${arquivo.modificadoEmMs}`,
      titulo: arquivo.nome,
      texto: [
        `Arquivo novo: ${arquivo.nome}`,
        `Caminho completo: ${caminho}`,
        `Pasta: ${pasta}`,
        `Tamanho: ${tamanhoLegivel(arquivo.tamanho)}`,
      ].join("\n"),
      autor: null,
      url: null,
      ocorridoEm: this.agora().toISOString(),
      repositorio: null,
      canal: null,
    });
  }
}
