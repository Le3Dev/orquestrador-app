import type { ChaveDeTexto } from "./index";

/**
 * Vocabulário do Modo Simples (pessoas que não programam): no modo "simples", `t()` usa a variante daqui quando a
 * chave existe; senão, o texto normal. Troca: Orquestrador → Assistente; Subagente → Ajudante; terminal (o nó da
 * conversa) → conversa; "Novo orquestrador" → "Nova tarefa"; níveis de permissão → "Só olhar", "Pode criar e alterar
 * arquivos", "Pode usar o computador"; pasta do projeto / raiz → "Pasta de trabalho" / "Onde ficam seus arquivos".
 * O terminal de verdade (o shell do computador) segue com o nome "terminal".
 * Toda chave daqui precisa existir nos dicionários normais (o typecheck confere) e ter a variante `en`.
 */
export const pt = {
  // Menu Novo e barra do canvas
  "canvasConfiguracoes.menuNovo.novoOrquestrador": "Nova tarefa",
  "canvasConfiguracoes.menuNovo.dicaNovoOrquestrador": "Abre o formulário de uma tarefa nova",
  "canvasConfiguracoes.menuNovo.orqUm": "{total} assistente",
  "canvasConfiguracoes.menuNovo.orqVarios": "{total} assistentes",
  "canvasConfiguracoes.menuNovo.subUm": "{total} ajudante pronto",
  "canvasConfiguracoes.menuNovo.subVarios": "{total} ajudantes prontos",
  "canvasConfiguracoes.menuNovo.orquestradores": "Assistentes",
  "canvasConfiguracoes.menuNovo.dicaOrquestradores": "Os assistentes: escolher um leva até a janela dele",
  "canvasConfiguracoes.menuNovo.subagentes": "Ajudantes",
  "canvasConfiguracoes.menuNovo.dicaSubagentes": "Ajudantes prontos que todo assistente pode chamar",
  "canvasConfiguracoes.menuNovo.dicaBuscar": "Paleta de comandos: ações, assistentes, notas e pedidos",
  "canvasConfiguracoes.menuNovo.nenhumOrquestrador": "Nenhum assistente ainda.",
  "canvasConfiguracoes.menuNovo.abrirTerminal": "Abrir a conversa no canvas",
  "canvasConfiguracoes.menuNovo.nenhumSubagente": "Nenhum ajudante pronto ainda.",
  "canvasConfiguracoes.menuNovo.abrirPainelSub": "Abrir o painel de ajudantes prontos",
  "canvasConfiguracoes.menuNovo.novoSubagente": "Novo ajudante",
  "canvasConfiguracoes.menuNovo.gerenciarSub": "Gerenciar ajudantes",
  "canvasConfiguracoes.menuNovo.dicaBotao": "Nova tarefa (Ctrl+N), nota (Ctrl+Shift+N), terminal ou prévia",
  "canvasConfiguracoes.subagentes.subtitulo": "Todo assistente recebe esta lista e chama o ajudante certo pela frase de quando usar.",
  "canvasConfiguracoes.padroes.pastaDosProjetos": "Onde ficam seus arquivos",
  "chatETelas.canvas.novoOrquestrador": "+ Nova tarefa",
  "chatETelas.canvas.vazioTexto":
    "Cada assistente é uma conversa: você pede o que precisa, e cada ajudante que ele chama aparece como um bichinho ligado à conversa. Arraste pela barra de título, redimensione pelas bordas e espalhe quantos quiser.",
  "chatETelas.acao.novoEm": "Nova tarefa em",
  "chatETelas.acao.abrirEm": "Abrir assistente em",
  "chatETelas.pausa.tituloPausar": "Pausar assistente",
  "chatETelas.pausa.tituloContinuar": "Continuar assistente",

  // Configuração do orquestrador (rascunho e engrenagem)
  "canvasNos.rascunho.novoTitulo": "nova tarefa",
  "canvasNos.rascunho.novoComNome": "nova tarefa ? {nome}",
  "canvasNos.rascunho.daUmNome": "Dê um nome ao assistente para começar.",
  "canvasNos.rascunho.pastaExplicacao":
    "A pasta onde ficam seus arquivos: o assistente só olha e muda o que está dentro dela. Use \"procurar…\" para escolher outra pasta do computador.",
  "canvasNos.rascunho.todosProjetos": "todos os seus arquivos (pasta de trabalho)",
  "canvasNos.rascunho.permissaoExplicacao":
    "Vale para o assistente e para os ajudantes. Comece em {leitura} e libere mais quando precisar: dá para mudar depois, na engrenagem da conversa.",
  "canvasNos.rascunho.quantidadeExplicacao":
    "Automática: o assistente decide quantos ajudantes usar, até o máximo escolhido (no padrão, até 3 ao mesmo tempo). Fixa: ele usa sempre essa quantidade. Cada ajudante consome a cota da sua assinatura.",
  "canvasNos.rascunho.letraDica": "Só deste assistente, no canvas.",
  "canvasNos.rascunho.instrucoesDica": "Regras só deste assistente.",
  "canvasNos.terminal.nomeAria": "Nome do assistente",
  "canvasNos.terminal.excluir": "Excluir assistente",
  "canvasNos.terminal.nomeObrigatorio": "Dê um nome ao assistente para salvar.",
  "chatETelas.fmt.permLeituraNome": "Só olhar",
  "chatETelas.fmt.permEdicaoNome": "Pode criar e alterar arquivos",
  "chatETelas.fmt.permComandosNome": "Pode usar o computador",
  "chatETelas.fmt.permComandosDescricao":
    "Também usa o computador para rodar programas (testes, builds). Commit e push só com a opção abaixo ligada.",
  "canvasNos.plano.somenteLeitura":
    "As permissões estão em \"Só olhar\": a execução não poderá alterar arquivos. Ajuste na engrenagem da conversa antes de aprovar.",

  // Nó da conversa: barra, chips e estados
  "canvasNos.terminal.objetoJanela": "a conversa",
  "canvasNos.terminal.desligarTitle": "Desligar deste assistente",
  "canvasNos.terminal.itensLigadosAria": "Itens ligados a este assistente",
  "canvasNos.terminal.maisBarraTitle": "O que não coube na barra desta conversa",
  "canvasNos.terminal.carregando": "carregando assistente…",
  "canvasNos.terminal.reconectandoTitle": "Reconectando à conversa deste assistente",
  "canvasNos.terminal.fecharDica": "Fechar a conversa (o assistente e o histórico continuam salvos)",
  "canvasNos.terminal.soltarAnexar": "solte para anexar os arquivos a este assistente",
  "canvasNos.nota.soltar": "{nome}: solte numa conversa",
  "canvasNos.ligacao.arrasteTerminal": "Arraste até um assistente, nota ou artefato para ligar",
  "canvasNos.ligacao.arraste": "Arraste até um assistente para ligar",

  // Chat rápido
  "chatETelas.chat.verboSubagente": "chamando o ajudante",
  "chatETelas.chat.verboUmSubagente": "chamando um ajudante",

  // Paleta de comandos
  "chatETelas.paleta.novoOrquestrador": "Nova tarefa",
  "chatETelas.paleta.novoOrquestradorDetalhe": "Abre o formulário de uma tarefa nova",
  "chatETelas.paleta.novoOrquestradorBusca": "criar tarefa assistente",
  "chatETelas.paleta.ajustesDetalhe": "Abre os ajustes: onde ficam seus arquivos e Claude Code",
  "chatETelas.paleta.deUmOrquestrador": "de um assistente",
  "chatETelas.paleta.orquestrador": "Assistente",
  "chatETelas.paleta.tipoOrquestradores": "Assistentes",
} satisfies Partial<Record<ChaveDeTexto, string>>;

/** O TypeScript exige aqui as mesmas chaves de `pt`. */
export const en: Record<keyof typeof pt, string> = {
  "canvasConfiguracoes.menuNovo.novoOrquestrador": "New task",
  "canvasConfiguracoes.menuNovo.dicaNovoOrquestrador": "Opens the form for a new task",
  "canvasConfiguracoes.menuNovo.orqUm": "{total} assistant",
  "canvasConfiguracoes.menuNovo.orqVarios": "{total} assistants",
  "canvasConfiguracoes.menuNovo.subUm": "{total} ready helper",
  "canvasConfiguracoes.menuNovo.subVarios": "{total} ready helpers",
  "canvasConfiguracoes.menuNovo.orquestradores": "Assistants",
  "canvasConfiguracoes.menuNovo.dicaOrquestradores": "Your assistants: pick one to go to its window",
  "canvasConfiguracoes.menuNovo.subagentes": "Helpers",
  "canvasConfiguracoes.menuNovo.dicaSubagentes": "Ready helpers that every assistant can call",
  "canvasConfiguracoes.menuNovo.dicaBuscar": "Command palette: actions, assistants, notes and requests",
  "canvasConfiguracoes.menuNovo.nenhumOrquestrador": "No assistants yet.",
  "canvasConfiguracoes.menuNovo.abrirTerminal": "Open the conversation on the canvas",
  "canvasConfiguracoes.menuNovo.nenhumSubagente": "No ready helpers yet.",
  "canvasConfiguracoes.menuNovo.abrirPainelSub": "Open the ready helpers panel",
  "canvasConfiguracoes.menuNovo.novoSubagente": "New helper",
  "canvasConfiguracoes.menuNovo.gerenciarSub": "Manage helpers",
  "canvasConfiguracoes.menuNovo.dicaBotao": "New task (Ctrl+N), note (Ctrl+Shift+N), terminal or preview",
  "canvasConfiguracoes.subagentes.subtitulo": "Every assistant gets this list and calls the right helper by its when-to-use sentence.",
  "canvasConfiguracoes.padroes.pastaDosProjetos": "Where your files live",
  "chatETelas.canvas.novoOrquestrador": "+ New task",
  "chatETelas.canvas.vazioTexto":
    "Each assistant is a conversation: you ask for what you need, and each helper it calls appears as a little critter linked to the conversation. Drag by the title bar, resize from the edges and spread out as many as you like.",
  "chatETelas.acao.novoEm": "New task in",
  "chatETelas.acao.abrirEm": "Open assistant in",
  "chatETelas.pausa.tituloPausar": "Pause assistant",
  "chatETelas.pausa.tituloContinuar": "Resume assistant",

  "canvasNos.rascunho.novoTitulo": "new task",
  "canvasNos.rascunho.novoComNome": "new task ? {nome}",
  "canvasNos.rascunho.daUmNome": "Give the assistant a name to start.",
  "canvasNos.rascunho.pastaExplicacao":
    "The folder where your files live: the assistant only looks at and changes what is inside it. Use \"browse…\" to pick another folder on your computer.",
  "canvasNos.rascunho.todosProjetos": "all your files (work folder)",
  "canvasNos.rascunho.permissaoExplicacao":
    "Applies to the assistant and the helpers. Start with {leitura} and allow more when you need to: you can change it later, from the conversation's gear.",
  "canvasNos.rascunho.quantidadeExplicacao":
    "Automatic: the assistant decides how many helpers to use, up to the chosen maximum (by default, up to 3 at once). Fixed: it always uses that many. Each helper uses your subscription's quota.",
  "canvasNos.rascunho.letraDica": "Only for this assistant, on the canvas.",
  "canvasNos.rascunho.instrucoesDica": "Rules for this assistant only.",
  "canvasNos.terminal.nomeAria": "Assistant name",
  "canvasNos.terminal.excluir": "Delete assistant",
  "canvasNos.terminal.nomeObrigatorio": "Give the assistant a name to save.",
  "chatETelas.fmt.permLeituraNome": "Just look",
  "chatETelas.fmt.permEdicaoNome": "Can create and change files",
  "chatETelas.fmt.permComandosNome": "Can use the computer",
  "chatETelas.fmt.permComandosDescricao":
    "Also uses the computer to run programs (tests, builds). Commit and push only with the option below turned on.",
  "canvasNos.plano.somenteLeitura":
    "Permissions are set to \"Just look\": the run won't be able to change files. Adjust it in the conversation's gear before approving.",

  "canvasNos.terminal.objetoJanela": "the conversation",
  "canvasNos.terminal.desligarTitle": "Unlink from this assistant",
  "canvasNos.terminal.itensLigadosAria": "Items linked to this assistant",
  "canvasNos.terminal.maisBarraTitle": "What did not fit in this conversation's bar",
  "canvasNos.terminal.carregando": "loading assistant…",
  "canvasNos.terminal.reconectandoTitle": "Reconnecting to this assistant's conversation",
  "canvasNos.terminal.fecharDica": "Close the conversation (the assistant and history stay saved)",
  "canvasNos.terminal.soltarAnexar": "drop to attach the files to this assistant",
  "canvasNos.nota.soltar": "{nome}: drop on a conversation",
  "canvasNos.ligacao.arrasteTerminal": "Drag to an assistant, note or artifact to link",
  "canvasNos.ligacao.arraste": "Drag to an assistant to link",

  "chatETelas.chat.verboSubagente": "calling the helper",
  "chatETelas.chat.verboUmSubagente": "calling a helper",

  "chatETelas.paleta.novoOrquestrador": "New task",
  "chatETelas.paleta.novoOrquestradorDetalhe": "Opens the form for a new task",
  "chatETelas.paleta.novoOrquestradorBusca": "create task assistant",
  "chatETelas.paleta.ajustesDetalhe": "Opens settings: where your files live and Claude Code",
  "chatETelas.paleta.deUmOrquestrador": "from an assistant",
  "chatETelas.paleta.orquestrador": "Assistant",
  "chatETelas.paleta.tipoOrquestradores": "Assistants",
};
