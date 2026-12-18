/** Textos das configurações do app. Chaves com o prefixo "canvasConfiguracoes.". */
export const pt = {
  "canvasConfiguracoes.abas.orquestradores": "Orquestradores",
  "canvasConfiguracoes.abas.motores": "Motores",
  "canvasConfiguracoes.abas.uso": "Uso",
  "canvasConfiguracoes.abas.conexoes": "Conexões",
  "canvasConfiguracoes.abas.aparencia": "Aparência",
  "canvasConfiguracoes.abas.conta": "Conta",
  "canvasConfiguracoes.idioma.titulo": "Idioma",
  "canvasConfiguracoes.idioma.descricao": "A tela recarrega ao trocar. Automático segue o sistema.",
  "canvasConfiguracoes.idioma.automatico": "Automático",
  "canvasConfiguracoes.idioma.pt": "Português",
  "canvasConfiguracoes.idioma.en": "English",
} satisfies Record<string, string>;

/** O TypeScript exige aqui as mesmas chaves de `pt`: chave faltando quebra o typecheck. */
export const en: Record<keyof typeof pt, string> = {
  "canvasConfiguracoes.abas.orquestradores": "Orchestrators",
  "canvasConfiguracoes.abas.motores": "Engines",
  "canvasConfiguracoes.abas.uso": "Usage",
  "canvasConfiguracoes.abas.conexoes": "Connections",
  "canvasConfiguracoes.abas.aparencia": "Appearance",
  "canvasConfiguracoes.abas.conta": "Account",
  "canvasConfiguracoes.idioma.titulo": "Language",
  "canvasConfiguracoes.idioma.descricao": "The screen reloads when you switch. Automatic follows the system.",
  "canvasConfiguracoes.idioma.automatico": "Automatic",
  "canvasConfiguracoes.idioma.pt": "Português",
  "canvasConfiguracoes.idioma.en": "English",
};
