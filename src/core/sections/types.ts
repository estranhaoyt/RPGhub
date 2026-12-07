import type { Path } from '../lib/path';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'date'
  | 'select'
  | 'image' // nome de um ficheiro em assets/ (imagem carregada)
  | 'tags' // string[] como etiquetas
  | 'lines' // string[] uma por linha
  | 'keyvalue' // objeto livre (dados específicos do sistema)
  | 'ref' // id de uma entrada do sistema
  | 'localRef' // id de um item de outra secção da própria campanha
  | 'list'; // lista de objetos com sub-campos

export interface FieldDescriptor {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Campo secundário: numa linha de lista fica sob "Mais campos" (abre sozinho se tiver dados). */
  advanced?: boolean;
  help?: string;
  placeholder?: string;
  /** select */
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** ref: coleções do sistema apresentadas primeiro (todas as outras continuam disponíveis). */
  prefer?: readonly string[];
  /** localRef: chave da secção da campanha onde procurar o item. */
  section?: string;
  /** list */
  itemFields?: readonly FieldDescriptor[];
  /** list: prefixo dos ids dos novos itens (se os itens tiverem "id"). */
  idPrefix?: string;
  /** list: nome do botão de adicionar. */
  addLabel?: string;
  /** list: pelo menos um destes campos deve estar preenchido em cada item. */
  requireAny?: readonly string[];
}

export interface SectionDescriptor {
  key: string;
  label: string;
  singular: string;
  /** Onde está a lista de itens no documento. */
  path: Path;
  titleKey: string;
  idStrategy: 'slug' | 'random';
  idPrefix: string;
  fields: readonly FieldDescriptor[];
  description?: string;
}

export type NavItem =
  | { id: string; label: string; type: 'form'; path: Path; fields: readonly FieldDescriptor[]; intro?: string; extra?: 'systemLink'; /** Fora dos menus: os dados continuam a ser validados e os erros ainda sabem onde se corrigem. */ hidden?: boolean }
  | { id: string; label: string; type: 'collection'; section: SectionDescriptor }
  | { id: string; label: string; type: 'categories' }
  /** Mesa ao vivo (mapa, tokens, dados, conversa): vista especial, sem campos de documento. */
  | { id: string; label: string; type: 'live' };
