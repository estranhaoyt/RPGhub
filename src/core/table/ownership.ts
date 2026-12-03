import type { Sheet, Token } from './types';

/**
 * Quem pode mover um token: quem foi marcado como dono OU o jogador a quem a ficha desse personagem está atribuída.
 * Assim, atribuir uma ficha a um jogador dá-lhe logo o token do personagem (e tirar a ficha tira-lho).
 */
export function playerOwnsToken(token: Pick<Token, 'owners' | 'characterId'>, playerId: string, sheets: readonly Pick<Sheet, 'characterId' | 'playerId'>[]): boolean {
  if (token.owners.includes(playerId)) return true;
  return !!token.characterId && sheets.some((s) => s.characterId === token.characterId && s.playerId === playerId);
}
