import type { Command } from './types';

export type ChatInput = { ok: true; command: Command } | { ok: false; error: string };

export const HELP = 'Usa /r 2d6+3 para rolar dados, /gm texto para falar só com o mestre.';

/** Transforma o que se escreveu na caixa de conversa num comando. Quem decide o que é permitido é sempre o servidor. */
export function parseChatInput(input: string, role: 'gm' | 'player'): ChatInput {
  const text = input.trim();
  if (!text) return { ok: false, error: 'Escreve alguma coisa.' };
  if (!text.startsWith('/')) return { ok: true, command: { type: 'chat.say', text } };

  const space = text.search(/\s/);
  const name = (space < 0 ? text : text.slice(0, space)).toLowerCase();
  const rest = space < 0 ? '' : text.slice(space + 1).trim();
  switch (name) {
    case '/r':
    case '/roll':
      return rest ? { ok: true, command: { type: 'dice.roll', expr: rest } } : { ok: false, error: 'Indica o que rolar, por exemplo /r 1d20+5.' };
    case '/gr':
      if (role !== 'gm') return { ok: false, error: 'Só o mestre faz rolagens secretas.' };
      return rest ? { ok: true, command: { type: 'dice.roll', expr: rest, to: 'gm' } } : { ok: false, error: 'Indica o que rolar, por exemplo /gr 1d20.' };
    case '/gm':
      return rest ? { ok: true, command: { type: 'chat.say', text: rest, to: 'gm' } } : { ok: false, error: 'Escreve a mensagem para o mestre, por exemplo /gm vou espreitar a porta.' };
    case '/clear':
      return role === 'gm' ? { ok: true, command: { type: 'chat.clear' } } : { ok: false, error: 'Só o mestre limpa a conversa.' };
    default:
      return { ok: false, error: `Comando desconhecido: ${name}. ${HELP}` };
  }
}
