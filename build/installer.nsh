; Go subagents: include do instalador NSIS (electron-builder le build/installer.nsh sozinho).
;
; Ate a fase 2 da marca o app se chamava "Orquestrador de Agentes". Na atualizacao
; o desinstalador antigo ja apaga os atalhos com esse nome; isto cobre o caso em
; que ele nao rodou (arquivo ausente, politica do Windows) e os atalhos antigos
; sobraram ao lado dos novos. Apaga SO os .lnk com o nome antigo, na Area de
; Trabalho e no Menu Iniciar do contexto da instalacao (usuario atual; todos os
; usuarios se um dia o instalador for perMachine).

!macro customInstall
  !if "${SHORTCUT_NAME}" != "Orquestrador de Agentes"
    ${if} ${FileExists} "$DESKTOP\Orquestrador de Agentes.lnk"
      Delete "$DESKTOP\Orquestrador de Agentes.lnk"
    ${endIf}
    ${if} ${FileExists} "$SMPROGRAMS\Orquestrador de Agentes.lnk"
      Delete "$SMPROGRAMS\Orquestrador de Agentes.lnk"
    ${endIf}
    ClearErrors
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  !endif
!macroend
