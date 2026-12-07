// Ícone da janela conforme a época do ano (lógica pura, sem Electron, para poder ser testada).
// Épocas (inclusivo): Natal 1–26 dez · Ano Novo 27 dez–6 jan · Namorados 7–14 fev ·
// Páscoa: domingo de Ramos até à segunda-feira de Páscoa · S. João 18–25 jun · Halloween 20 out–1 nov.

/** Domingo de Páscoa (calendário gregoriano), algoritmo de Meeus/Jones/Butcher. */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const dayNumber = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);

export const SEASON_NAMES = ['natal', 'ano-novo', 'pascoa', 'sao-joao', 'namorados', 'halloween'];

/** Nome do ícone para a data (hora local); 'padrao' fora das épocas. */
export function seasonFor(date = new Date()) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const md = m * 100 + d;
  if (md >= 1227 || md <= 106) return 'ano-novo';
  if (md >= 1201 && md <= 1226) return 'natal';
  if (md >= 207 && md <= 214) return 'namorados';
  if (md >= 618 && md <= 625) return 'sao-joao';
  if (md >= 1020 && md <= 1101) return 'halloween';
  const diff = dayNumber(date) - dayNumber(easterSunday(date.getFullYear()));
  if (diff >= -7 && diff <= 1) return 'pascoa';
  return 'padrao';
}

/** Ficheiro do ícone: o escolhido nas definições ('auto' = pela data; 'padrao' = sem épocas; ou um nome). */
export function iconName(choice, date = new Date()) {
  if (choice === 'padrao') return 'padrao';
  if (typeof choice === 'string' && SEASON_NAMES.includes(choice)) return choice;
  return seasonFor(date);
}
