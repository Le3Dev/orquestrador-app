/** O que `window.electron.licenca.status()` devolve (electron/licenca.js); datas em ms desde 1970. */
export interface StatusDaLicencaParaOApp {
  conectado: boolean;
  email: string | null;
  codigoDeAtivacao: string | null;
  plano: string | null;
  expiraEm: number | null;
  pagaAte: number | null;
  testeAte?: number;
  diasRestantesDoTeste?: number;
  cancelamentoAgendado?: boolean;
  nomeDaMaquina: string;
}

export interface PonteDaLicenca {
  status: () => Promise<StatusDaLicencaParaOApp>;
  abrirLink?: (qual: "portal") => Promise<boolean>;
}

/** A ponte da licença, ou nulo no navegador (sem o Electron). */
export function obterPonteDaLicenca(): PonteDaLicenca | null {
  const ponte = (window as unknown as { electron?: { licenca?: Partial<PonteDaLicenca> } }).electron?.licenca;
  return ponte && typeof ponte.status === "function" ? (ponte as PonteDaLicenca) : null;
}

/** `ORQ-AAAA-BBBB-CD12` vira `ORQ-••••-••••-CD12`: só o último bloco fica à vista. */
export function mascararCodigoDeAtivacao(codigo: string): string {
  const blocos = codigo.split("-");
  if (blocos.length < 2) return "••••";
  return blocos.map((bloco, i) => (i === 0 || i === blocos.length - 1 ? bloco : "••••")).join("-");
}
