import { isObject, type Path } from '../lib/path';
import type { FileKind } from '../model/common';
import type { FieldDescriptor, NavItem, SectionDescriptor } from './types';

// ---------------------------------------------------------------------------
// Construtores curtos
// ---------------------------------------------------------------------------
type Extra = Partial<FieldDescriptor>;
const text = (key: string, label: string, extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'text', ...extra });
const area = (key: string, label: string, extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'textarea', ...extra });
const num = (key: string, label: string, extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'number', ...extra });
const bool = (key: string, label: string, extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'boolean', ...extra });
const select = (key: string, label: string, options: Array<[string, string]>, extra: Extra = {}): FieldDescriptor => ({
  key,
  label,
  type: 'select',
  options: options.map(([value, text]) => ({ value, label: text })),
  ...extra,
});
const ref = (key: string, label: string, prefer: string[], extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'ref', prefer, ...extra });
const localRef = (key: string, label: string, section: string, extra: Extra = {}): FieldDescriptor => ({ key, label, type: 'localRef', section, ...extra });
const list = (key: string, label: string, itemFields: FieldDescriptor[], extra: Extra = {}): FieldDescriptor => ({
  key,
  label,
  type: 'list',
  itemFields,
  ...extra,
});

// ---------------------------------------------------------------------------
// Sistema
// ---------------------------------------------------------------------------
/** Categorias sugeridas ao criar um sistema (apenas estrutura, sem conteúdo). Totalmente editáveis. */
export const DEFAULT_COLLECTIONS: ReadonlyArray<readonly [string, string]> = [
  ['attributes', 'Atributos'],
  ['skills', 'Perícias'],
  ['difficulties', 'Dificuldades'],
  ['conditions', 'Condições e estados'],
  ['species', 'Espécies'],
  ['classes', 'Classes'],
  ['talents', 'Habilidades e talentos'],
  ['items', 'Itens e equipamento'],
  ['currencies', 'Moedas'],
  ['creatures', 'Criaturas'],
  ['npcs', 'NPCs'],
  ['factions', 'Facções'],
  ['locations', 'Locais'],
  ['tables', 'Tabelas'],
];

/** Função de cada categoria: decide que entradas aparecem em cada seletor (ex.: o campo "Atributo" só mostra a função "attributes"). */
export const COLLECTION_ROLES: ReadonlyArray<readonly [string, string]> = [
  ['attributes', 'Atributos'],
  ['skills', 'Perícias'],
  ['difficulties', 'Dificuldades'],
  ['conditions', 'Condições e estados'],
  ['species', 'Espécies'],
  ['classes', 'Classes'],
  ['talents', 'Habilidades e talentos'],
  ['items', 'Itens e equipamento'],
  ['currencies', 'Moedas'],
  ['creatures', 'Criaturas'],
  ['npcs', 'NPCs'],
  ['factions', 'Facções'],
  ['locations', 'Locais'],
  ['tables', 'Tabelas'],
];

const ENTRY_FIELDS: readonly FieldDescriptor[] = [
  text('name', 'Nome', { required: true }),
  area('summary', 'Descrição'),
  { key: 'image', label: 'Imagem', type: 'image', help: 'Opcional. Aparece na lista, na mochila e nas armas do jogador.' },
  { key: 'tags', label: 'Etiquetas', type: 'tags' },
  { key: 'data', label: 'Campos extra (avançado)', type: 'keyvalue', help: 'Opcional. Campos livres que queiras acrescentar: peso, custo, fórmulas…' },
];

const DICE_HELP = 'Dado que se rola neste teste, por exemplo 1d20 ou 2d6. Se ficar vazio usa o dado padrão do sistema (em «Versão e configuração»).';

/** Campos extra por função da categoria: é aqui que o sistema diz que dado rola cada coisa. */
const EFFECT_FIELDS: FieldDescriptor[] = [
  select('target', 'O que muda', [['movement', 'Movimento'], ['armor', 'Armadura (proteção contra dano, até 20)'], ['attribute', 'Um atributo'], ['skill', 'Uma perícia'], ['resource', 'Máximo de um recurso (Vida, Mana…)'], ['tests', 'Todos os testes']]),
  ref('ref', 'Atributo ou perícia', ['attributes', 'skills'], { help: 'Só para «Um atributo» e «Uma perícia».' }),
  text('name', 'Nome do recurso', { placeholder: 'Vida', help: 'Só para «Máximo de um recurso»: tem de ser igual ao nome do recurso na ficha.' }),
  select('mode', 'Como', [['add', 'Somar ou subtrair'], ['mul', 'Multiplicar']]),
  num('value', 'Valor', { help: 'Somar: -2 tira 2. Multiplicar: 0,5 = metade, 2 = dobro.' }),
];

function rollFields(role: string): FieldDescriptor[] {
  if (role === 'conditions') {
    return [num('duration', 'Dura (rondas)', { help: 'Opcional. Depois deste número de rondas do personagem a condição sai sozinha da ficha. Vazio = fica até o mestre a retirar.' }),
      list(
        'turnEffects',
        'Consequências automáticas (só na ronda de quem a tem)',
        [
          select('when', 'Quando', [['start', 'No início da vez do personagem'], ['end', 'No fim da vez do personagem']]),
          select('kind', 'O que acontece', [['damage', 'Tira pontos de um recurso (dano)'], ['heal', 'Dá pontos a um recurso (cura)'], ['skip', 'Perde a vez']]),
          text('resource', 'Recurso', { placeholder: 'Vida', help: 'Igual ao nome do recurso na ficha. Vazio = o primeiro recurso.' }),
          text('amount', 'Quantidade', { placeholder: '1d4 ou 3', help: 'Um número ou um dado. Multiplica pelo nível da condição. Não se usa em «Perde a vez».' }),
          { key: 'armor', label: 'Reduzido pela armadura', type: 'boolean', help: 'Só para dano. Se ligado, a armadura do personagem tira pontos ao dano. Desligado = o dano ignora a armadura (veneno, por exemplo).' },
        ],
        { addLabel: 'Adicionar consequência', help: 'Só funciona com o modo ronda ligado. A condição nunca age fora da vez de quem a tem.' },
      ),
      list('effects', 'Efeitos na ficha', EFFECT_FIELDS, { addLabel: 'Adicionar efeito', help: 'O que muda enquanto o personagem tiver esta condição: movimento, atributos, perícias, vida máxima… Aparece na ficha do jogador e conta nos testes.' })];
  }
  if (role === 'talents') {
    return [
      list(
        'uses',
        'Rolagens da habilidade',
        [
          text('name', 'Como se usa', { required: true, placeholder: 'Ataque furtivo, Cura, Bola de fogo…' }),
          text('dice', 'Dado', { required: true, placeholder: '2d6' }),
          ref('bonusRef', 'Bónus vem de', ['attributes', 'skills'], { help: 'O valor desta linha na ficha do personagem soma-se ao dado.' }),
          ref('bonusRef2', 'Também soma (opcional)', ['attributes', 'skills'], { help: 'Segundo atributo ou perícia a somar ao dado.' }),
          ref('bonusRef3', 'Também soma (opcional)', ['attributes', 'skills'], { help: 'Terceiro atributo ou perícia a somar ao dado.' }),
        ],
        { addLabel: 'Adicionar rolagem', help: 'Quem tem a habilidade vê um botão por rolagem no separador «Armas». Fica no sistema: muda aqui e muda para todos.' },
      ),
    ];
  }
  if (role === 'species' || role === 'classes') {
    return [
      list('effects', 'Características positivas e negativas', EFFECT_FIELDS, { addLabel: 'Adicionar característica', help: 'Aplicadas automaticamente a quem tem esta escolha na ficha: +1 Força, -2 Carisma, mais vida… Podes também dar mais ou menos movimento (efeito «Movimento»), mas só se quiseres: não é obrigatório.' }),
    ];
  }
  if (role === 'attributes' || role === 'skills') {
    return [
      text('dice', 'Dado do teste', { placeholder: '1d20', help: DICE_HELP }),
      num('max', 'Valor máximo', { help: 'Opcional. Os jogadores não conseguem passar deste valor (sobrepõe o limite geral em «Versão e configuração»).' }),
      num('bonusMax', 'Limite TOTAL dos bónus', { help: 'Opcional. Máximo que a soma de todos os bónus (espécie, classe, itens, condições) pode acrescentar a este valor. Sobrepõe o limite geral.' }),
      num('min', 'Valor mínimo', { help: 'Opcional. Os jogadores não conseguem descer abaixo deste valor.' }),
      ...(role === 'skills' ? [ref('bonusRef', 'Atributo que também dá bónus', ['attributes'], { help: 'O valor deste atributo na ficha soma-se ao da perícia (ex.: Atletismo ← Força).' })] : []),
    ];
  }
  if (role === 'items') {
    return [
      num('weight', 'Peso (por unidade)', { help: 'Opcional. O peso que o personagem carrega soma-se; as faixas (sob peso, ideal, sobrepeso) definem-se em «Versão e configuração».' }),
      num('armor', 'Proteção (1 a 20)', { help: 'Opcional. É a única forma de ter armadura: quando o item está equipado, reduz o dano recebido em tantos pontos (máximo 20; várias peças somam). Espécie, carreira e condições só mexem na armadura se houver peças equipadas.' }),
      list(
        'uses',
        'Formas de usar (armas e outros)',
        [
          text('name', 'Como se usa', { required: true, placeholder: 'Golpe, Estocada, Disparo…' }),
          text('dice', 'Dado', { required: true, placeholder: '1d8' }),
          ref('bonusRef', 'Bónus vem de', ['attributes', 'skills'], { help: 'O valor desta linha na ficha do personagem soma-se ao dado.' }),
          ref('bonusRef2', 'Também soma (opcional)', ['attributes', 'skills'], { help: 'Segundo atributo ou perícia a somar ao dado.' }),
          ref('bonusRef3', 'Também soma (opcional)', ['attributes', 'skills'], { help: 'Terceiro atributo ou perícia a somar ao dado.' }),
        ],
        { addLabel: 'Adicionar forma de usar', help: 'Itens com pelo menos uma forma de usar aparecem como armas na ficha do jogador. Ao clicar, ele escolhe o uso e o dado é rolado com o bónus da ficha.' },
      ),
    ];
  }
  return [];
}

export function collectionSection(key: string, label: string, role = ''): SectionDescriptor {
  return {
    key: `coll:${key}`,
    label,
    singular: 'entrada',
    path: ['collections', key, 'entries'],
    titleKey: 'name',
    idStrategy: 'slug',
    idPrefix: 'entrada',
    fields: [...ENTRY_FIELDS.slice(0, 3), ...rollFields(role), ...ENTRY_FIELDS.slice(3)],
  };
}

const RULE_TOPICS: Array<[string, string]> = [
  ['tests', 'Testes e resolução'],
  ['combat', 'Combate'],
  ['initiative', 'Iniciativa'],
  ['rest', 'Descanso'],
  ['healing', 'Cura'],
  ['progression', 'Progressão'],
  ['other', 'Outro'],
];

const RULES_SECTION: SectionDescriptor = {
  key: 'rules',
  label: 'Regras',
  singular: 'regra',
  path: ['rules'],
  titleKey: 'title',
  idStrategy: 'slug',
  idPrefix: 'regra',
  fields: [
    text('title', 'Título', { required: true }),
    select('topic', 'Tema', RULE_TOPICS),
    area('text', 'Descrição da regra'),
    { key: 'data', label: 'Dados do sistema', type: 'keyvalue' },
  ],
};

const HOUSE_RULES_SECTION: SectionDescriptor = {
  key: 'houseRules',
  label: 'Regras da casa',
  singular: 'regra da casa',
  path: ['houseRules'],
  titleKey: 'title',
  idStrategy: 'slug',
  idPrefix: 'regra-da-casa',
  fields: [
    text('title', 'Título', { required: true }),
    text('topic', 'Regra oficial que altera', { help: 'Opcional: indica que regra do sistema esta substitui.' }),
    area('text', 'Descrição'),
    { key: 'data', label: 'Dados do sistema', type: 'keyvalue' },
  ],
};

export function systemNav(doc: unknown): NavItem[] {
  const collections = isObject(doc) && isObject(doc.collections) ? doc.collections : {};
  const nav: NavItem[] = [
    {
      id: 'meta',
      label: 'Informações gerais',
      type: 'form',
      path: ['meta'],
      fields: [
        text('name', 'Nome do sistema', { required: true }),
        area('description', 'Descrição'),
        area('setting', 'Cenário'),
        area('ambience', 'Ambientação'),
        area('notes', 'Notas gerais'),
      ],
    },
    {
      id: 'ruleset',
      label: 'Versão e configuração',
      type: 'form',
      path: ['ruleset'],
      fields: [
        text('name', 'Edição ou variante'),
        text('rulesVersion', 'Versão das regras'),
        text('testDice', 'Dado padrão dos testes', { placeholder: '1d20', help: 'Usado quando um atributo ou perícia não define o seu próprio dado. Na mesa, o jogador só carrega em «Atletismo» ou «Carisma»: o dado vem daqui e o bónus vem da ficha.' }),
        num('baseMovement', 'Movimento base (casas por turno)', { help: 'Quantas casas um personagem se pode afastar do sítio onde começou o turno (por omissão 6). As espécies, classes, condições e peso aumentam ou diminuem este valor; o mínimo é 1.' }),
        text('unarmedDice', 'Ataque com as mãos: dado', { placeholder: '1d4', help: 'Opcional. Se definido, todos os personagens têm um ataque «Mãos» na aba de ataques. Vazio = não há ataque desarmado.' }),
        ref('unarmedBonusRef', 'Mãos: soma este atributo/perícia', ['attributes', 'skills'], { help: 'Opcional.' }),
        ref('unarmedBonusRef2', 'Mãos: soma também', ['attributes', 'skills'], { help: 'Opcional.' }),
        ref('unarmedBonusRef3', 'Mãos: soma também', ['attributes', 'skills'], { help: 'Opcional.' }),
        num('attributeMax', 'Limite de cada atributo', { help: 'Valor máximo que qualquer atributo pode ter na ficha de um jogador. Vazio = sem limite. Cada atributo pode ter o seu próprio máximo.' }),
        num('skillMax', 'Limite de cada perícia', { help: 'Valor máximo que qualquer perícia pode ter na ficha de um jogador. Vazio = sem limite.' }),
        num('attributePoints', 'Pontos para distribuir nos atributos', { help: 'Total de pontos que o jogador pode gastar nos atributos enquanto cria a ficha (a soma dos valores). Vazio = sem limite.' }),
        num('skillPoints', 'Pontos para distribuir nas perícias', { help: 'Total de pontos que o jogador pode gastar nas perícias enquanto cria a ficha. Vazio = sem limite.' }),
        num('bonusMax', 'Limite TOTAL dos bónus', { help: 'Máximo que a SOMA de todos os bónus (espécie, classe, itens, condições) pode acrescentar a um atributo ou perícia. Vazio = sem limite. Cada atributo pode ter o seu.' }),
        num('weightIdeal', 'Peso: a partir de quanto é «peso ideal»', { help: 'Abaixo disto o personagem está SOB PESO. Vazio = não há faixa de sob peso.' }),
        num('weightMax', 'Peso: acima de quanto é «sobrepeso»', { help: 'Até este valor o personagem está em PESO IDEAL; acima, SOBREPESO. Vazio = o sistema não usa peso.' }),
        list('weightUnderEffects', 'O que muda SOB PESO', EFFECT_FIELDS, { addLabel: 'Adicionar efeito', help: 'Opcional. Ex.: movimento +1.' }),
        list('weightIdealEffects', 'O que muda com PESO IDEAL', EFFECT_FIELDS, { addLabel: 'Adicionar efeito', help: 'Opcional.' }),
        list('weightOverEffects', 'O que muda com SOBREPESO', EFFECT_FIELDS, { addLabel: 'Adicionar efeito', help: 'Opcional. Ex.: movimento −2, testes −1.' }),
        num('abilityMax', 'Máximo de habilidades', { help: 'Número máximo de habilidades e talentos numa ficha. Vazio = sem limite.' }),
        { key: 'config', label: 'Configurações', type: 'keyvalue', help: 'Opções deste sistema (regras opcionais, variantes escolhidas, ...).' },
      ],
    },
    { id: 'rules', label: 'Regras', type: 'collection', section: RULES_SECTION },
  ];
  for (const [key, value] of Object.entries(collections)) {
    const label = isObject(value) && typeof value.label === 'string' && value.label ? value.label : key;
    const role = isObject(value) && typeof value.role === 'string' ? value.role : '';
    nav.push({ id: `coll:${key}`, label, type: 'collection', section: collectionSection(key, label, role) });
  }
  nav.push(
    { id: 'categories', label: 'Tipos de conteúdo', type: 'categories' },
    { id: 'houseRules', label: 'Regras da casa', type: 'collection', section: HOUSE_RULES_SECTION },
    { id: 'chanceTables', label: 'Tabelas de acaso', type: 'collection', section: CHANCE_SECTION },
    {
      id: 'gmNotes',
      label: 'Notas do mestre',
      type: 'form',
      path: [],
      fields: [area('gmNotes', 'Notas do mestre', { help: 'Referência para preparação e condução. Não é mostrada aos jogadores.' })],
    },
  );
  return nav;
}

// ---------------------------------------------------------------------------
// Campanha
// ---------------------------------------------------------------------------
const PREP_STATUS: Array<[string, string]> = [
  ['draft', 'Rascunho'],
  ['ready', 'Preparada'],
  ['running', 'Em curso'],
  ['finished', 'Terminada'],
];

/** Linha de lista que aponta para uma entrada do sistema: só o essencial; o resto fica em "Mais campos". */
const refRow = (prefer: string[], opts: { label: string; value?: string; note?: boolean }): FieldDescriptor[] => [
  ref('ref', opts.label, prefer),
  ...(opts.value ? [num('value', opts.value)] : []),
  ...(opts.note ? [text('note', 'Nota')] : []),
  text('name', 'Ou nome livre', { advanced: true, placeholder: 'Se não existir no sistema' }),
  ...(opts.value ? [] : [num('value', 'Valor', { advanced: true })]),
  ...(opts.note ? [] : [text('note', 'Nota', { advanced: true })]),
];

const INVENTORY_FIELDS: FieldDescriptor[] = [
  ref('itemRef', 'Item', ['items']),
  num('quantity', 'Quantidade'),
  { key: 'image', label: 'Imagem', type: 'image', advanced: true },
  bool('equipped', 'Equipado'),
  text('name', 'Ou nome livre', { advanced: true, placeholder: 'Para itens que não estão no sistema' }),
  num('weight', 'Peso', { advanced: true }),
  text('notes', 'Notas', { advanced: true }),
  { key: 'state', label: 'Estado do item', type: 'keyvalue', advanced: true, help: 'Ex.: cargas, durabilidade, encantamento.' },
];

const section = (
  key: string,
  label: string,
  singular: string,
  titleKey: string,
  idPrefix: string,
  fields: FieldDescriptor[],
  description?: string,
): SectionDescriptor => ({
  key,
  label,
  singular,
  path: [key],
  titleKey,
  idStrategy: 'random',
  idPrefix,
  fields,
  ...(description ? { description } : {}),
});

const CHANCE_SECTION: SectionDescriptor = section('chanceTables', 'Tabelas de acaso', 'tabela', 'name', 'cha', [
    text('name', 'Nome', { required: true, placeholder: 'Surto de Magia Selvagem' }),
    area('description', 'Descrição'),
    text('dice', 'Dado da tabela', { placeholder: '1d100', help: 'O dado que se rola nesta tabela (1d100, 1d20, 2d6…). Vazio = 1d100.' }),
    list(
      'entries',
      'Intervalos e resultados',
      [
        num('from', 'De', { help: 'Primeiro valor do intervalo. Para um valor só, deixa «Até» vazio.' }),
        num('to', 'Até', { help: 'Último valor do intervalo (inclusive).' }),
        text('text', 'Resultado', { required: true, placeholder: 'Bola de fogo centrada em ti' }),
        ref('ref', 'Corresponde a (opcional)', ['talents', 'items', 'creatures', 'npcs'], { help: 'Liga o intervalo a uma magia, item ou criatura do sistema: o nome aparece no resultado.' }),
        text('note', 'Nota do mestre', { advanced: true }),
      ],
      { addLabel: 'Adicionar intervalo', requireAny: ['text'], help: 'Cada linha dá um resultado a um intervalo de valores. A mesa avisa se houver buracos ou valores repetidos.' },
    ),
    select('trigger', 'Dispara sozinha?', [
      ['none', 'Não: só rolo à mão na mesa'],
      ['chance', 'Sim, com uma chance (%) em cada rolagem'],
      ['natural', 'Sim, quando o dado natural mostra certas faces'],
    ], { help: 'Estilo Wild Magic: depois de uma rolagem de um jogador, a tabela pode ser rolada automaticamente e o resultado aparece na conversa.' }),
    num('chance', 'Chance (%)', { help: 'Só para «com uma chance». 5 = 5% de cada rolagem.' }),
    text('values', 'Faces que disparam', { placeholder: '1 ou 1, 20', help: 'Só para «dado natural». Aceita lista e intervalos (1, 20, 5-6).' }),
    num('sides', 'Faces do dado natural', { help: 'Só para «dado natural». Vazio = 20 (o d20).' }),
    list('onRefs', 'Só quando se rola isto', [ref('ref', 'Magia, perícia, atributo ou item', ['talents', 'skills', 'attributes', 'items'])], { addLabel: 'Adicionar', requireAny: ['ref'], help: 'Opcional. A tabela só dispara quando o jogador rola uma destas coisas (o botão de uma magia, de uma perícia, de uma arma…). Vazio = dispara em qualquer rolagem.' }),
    bool('secret', 'Resultado só para o mestre'),
    bool('off', 'Desligada', { help: 'Uma tabela desligada não dispara sozinha (podes na mesma rolá-la à mão).' }),
  ], 'Intervalos de valores ligados a resultados (magias, itens, consequências…), inspirados na Wild/Chaos Magic. Podem ser rolados à mão ou disparar sozinhos.');


export const CAMPAIGN_SECTIONS: readonly SectionDescriptor[] = [
  section('characters', 'Personagens dos jogadores', 'personagem', 'name', 'pc', [
    text('name', 'Nome', { required: true }),
    { key: 'image', label: 'Retrato / imagem', type: 'image', help: 'Opcional. Aparece na ficha; também podes usá-la como token de corpo inteiro.' },
    text('player', 'Jogador'),
    num('level', 'Nível'),
    ref('species', 'Espécie', ['species']),
    ref('class', 'Classe', ['classes']),
    list('attributes', 'Atributos', refRow(['attributes'], { label: 'Atributo', value: 'Valor' }), { addLabel: 'Adicionar atributo', requireAny: ['ref', 'name'] }),
    list('skills', 'Perícias', refRow(['skills'], { label: 'Perícia', value: 'Valor' }), { addLabel: 'Adicionar perícia', requireAny: ['ref', 'name'] }),
    list(
      'resources',
      'Recursos (pontos de vida, mana, ...)',
      [text('name', 'Nome', { required: true }), num('current', 'Atual'), num('max', 'Máximo')],
      { addLabel: 'Adicionar recurso' },
    ),
    list('conditions', 'Condições e estados', refRow(['conditions'], { label: 'Condição', value: 'Duração', note: true }), { addLabel: 'Adicionar condição', requireAny: ['ref', 'name'] }),
    list('abilities', 'Habilidades e talentos', refRow(['talents'], { label: 'Habilidade', note: true }), { addLabel: 'Adicionar habilidade', requireAny: ['ref', 'name'] }),
    list('inventory', 'Inventário', INVENTORY_FIELDS, { addLabel: 'Adicionar item', idPrefix: 'inv', requireAny: ['itemRef', 'name'] }),
    list('currency', 'Moedas', refRow(['currencies'], { label: 'Moeda', value: 'Quantidade' }), { addLabel: 'Adicionar moeda', requireAny: ['ref', 'name'] }),
    area('notes', 'Notas'),
    { key: 'data', label: 'Outros dados', type: 'keyvalue' },
  ]),
  section('npcs', 'NPCs e criaturas', 'NPC', 'name', 'npc', [
    text('name', 'Nome', { required: true }),
    { key: 'image', label: 'Imagem', type: 'image' },
    ref('ref', 'Base no sistema', ['npcs', 'creatures']),
    select('status', 'Estado', [
      ['alive', 'Vivo'],
      ['wounded', 'Ferido'],
      ['dead', 'Morto'],
      ['missing', 'Desaparecido'],
      ['unknown', 'Desconhecido'],
    ]),
    localRef('location', 'Localização', 'locations'),
    ref('faction', 'Facção', ['factions']),
    { key: 'stats', label: 'Estatísticas relevantes', type: 'keyvalue' },
    list('relations', 'Relações', [localRef('target', 'Com', 'characters'), text('kind', 'Tipo de relação'), text('note', 'Nota')], { addLabel: 'Adicionar relação' }),
    area('notes', 'Notas'),
  ]),
  section('locations', 'Localizações', 'local', 'name', 'loc', [
    text('name', 'Nome', { required: true }),
    { key: 'image', label: 'Imagem', type: 'image' },
    ref('ref', 'Base no sistema', ['locations']),
    bool('visited', 'Visitado'),
    area('description', 'Descrição'),
    { key: 'pointsOfInterest', label: 'Pontos de interesse', type: 'lines' },
    text('mapRef', 'Mapa ou referência', { help: 'Nome de ficheiro, ligação ou página.' }),
    area('notes', 'Notas'),
  ]),
  section('encounters', 'Encontros e acontecimentos', 'encontro', 'name', 'enc', [
    text('name', 'Nome', { required: true }),
    select('kind', 'Tipo', [
      ['combat', 'Combate'],
      ['challenge', 'Desafio'],
      ['event', 'Acontecimento'],
      ['social', 'Social'],
    ]),
    select('status', 'Estado', [
      ['planned', 'Planeado'],
      ['running', 'A decorrer'],
      ['resolved', 'Resolvido'],
      ['skipped', 'Não aconteceu'],
    ]),
    area('summary', 'Descrição'),
    list('participants', 'Participantes', [ref('ref', 'Criatura ou NPC', ['creatures', 'npcs']), num('count', 'Quantidade'), text('name', 'Ou nome livre', { advanced: true }), text('note', 'Nota', { advanced: true })], {
      addLabel: 'Adicionar participante',
      requireAny: ['ref', 'name'],
    }),
    list('tests', 'Testes importantes', [text('description', 'Descrição', { required: true }), ref('difficulty', 'Dificuldade', ['difficulties']), text('result', 'Resultado')], {
      addLabel: 'Adicionar teste',
    }),
    area('outcome', 'Resultado do encontro'),
  ]),
  section('quests', 'Quests e objetivos', 'quest', 'title', 'qst', [
    text('title', 'Título', { required: true }),
    select('status', 'Estado', [
      ['undiscovered', 'Por descobrir'],
      ['active', 'Ativa'],
      ['completed', 'Concluída'],
      ['failed', 'Falhada'],
    ]),
    area('description', 'Descrição'),
    text('giver', 'Quem a deu'),
    list('objectives', 'Objetivos', [text('text', 'Objetivo', { required: true }), bool('done', 'Concluído')], { addLabel: 'Adicionar objetivo' }),
    text('reward', 'Recompensa'),
  ]),
  section('journal', 'Diário da campanha', 'registo', 'title', 'jrn', [
    select('kind', 'Tipo', [
      ['event', 'Acontecimento'],
      ['decision', 'Decisão dos jogadores'],
      ['clue', 'Pista descoberta'],
      ['consequence', 'Consequência'],
    ]),
    text('title', 'Título'),
    text('when', 'Quando', { help: 'Hora, cena ou momento da sessão de jogo.' }),
    area('text', 'Texto', { required: true }),
  ]),
  section(
    'gmNotes',
    'Notas do mestre',
    'nota',
    'title',
    'gmn',
    [
      text('title', 'Título'),
      select('kind', 'Tipo', [
        ['secret', 'Segredo'],
        ['planned-reveal', 'Revelação planeada'],
        ['detail', 'Detalhe privado'],
      ]),
      area('text', 'Texto', { required: true }),
      bool('revealed', 'Já revelado aos jogadores'),
    ],
    'Informação que não deve ser apresentada automaticamente aos jogadores.',
  ),
  section('worldState', 'Estado do mundo', 'alteração', 'title', 'wld', [
    text('title', 'Título', { required: true }),
    ref('ref', 'Afeta', ['factions', 'locations', 'npcs', 'creatures']),
    area('text', 'O que mudou'),
    text('cause', 'Causa'),
  ]),
  section('history', 'Histórico', 'resumo', 'title', 'his', [
    text('title', 'Título', { required: true }),
    num('number', 'Sessão n.º'),
    text('date', 'Data'),
    area('summary', 'Resumo'),
  ]),
];

export function campaignNav(): NavItem[] {
  const byKey = (key: string) => CAMPAIGN_SECTIONS.find((s) => s.key === key)!;
  const asNav = (key: string): NavItem => ({ id: key, label: byKey(key).label, type: 'collection', section: byKey(key) });
  return [
    {
      id: 'meta',
      label: 'Campanha e sistema',
      type: 'form',
      path: ['meta'],
      extra: 'systemLink',
      fields: [
        text('name', 'Nome da campanha', { required: true }),
        num('number', 'Número'),
        { key: 'date', label: 'Data', type: 'date' },
        select('prepStatus', 'Estado de preparação', PREP_STATUS),
        area('summary', 'Resumo'),
        { key: 'objectives', label: 'Objetivos', type: 'lines', help: 'Um objetivo por linha.' },
      ],
    },
    { id: 'live', label: 'Mesa ao vivo', type: 'live' },
    asNav('characters'),
    {
      // Cada jogador tem o seu inventário (na ficha), por isso esta página já não aparece nos menus.
      // Os ficheiros antigos que a usam continuam válidos e as referências continuam a ser verificadas.
      id: 'shared',
      label: 'Inventário partilhado',
      type: 'form',
      path: [],
      hidden: true,
      fields: [
        list('sharedInventory', 'Itens partilhados', INVENTORY_FIELDS, { addLabel: 'Adicionar item', idPrefix: 'inv', requireAny: ['itemRef', 'name'] }),
        list('sharedCurrency', 'Moedas do grupo', refRow(['currencies'], { label: 'Moeda', value: 'Quantidade' }), { addLabel: 'Adicionar moeda', requireAny: ['ref', 'name'] }),
      ],
    },
    asNav('npcs'),
    asNav('locations'),
    asNav('encounters'),
    asNav('quests'),
    asNav('journal'),
    asNav('gmNotes'),
    asNav('worldState'),
    asNav('history'),
  ];
}

export function navFor(kind: FileKind, doc: unknown): NavItem[] {
  return kind === 'system' ? systemNav(doc) : campaignNav();
}

// ---------------------------------------------------------------------------
// Localizar o item de navegação responsável por um caminho do documento
// ---------------------------------------------------------------------------
export function locatePath(nav: readonly NavItem[], path: Path): { navId: string; index?: number } | null {
  const startsWith = (prefix: Path) => prefix.every((key, i) => path[i] === key);
  for (const item of nav) {
    if (item.type === 'collection') {
      const base = item.section.path;
      if (startsWith(base)) {
        const next = path[base.length];
        return typeof next === 'number' ? { navId: item.id, index: next } : { navId: item.id };
      }
    } else if (item.type === 'form') {
      if (item.path.length > 0 ? startsWith(item.path) : item.fields.some((f) => path[0] === f.key)) return { navId: item.id };
    } else if (item.type === 'categories' && path[0] === 'collections' && path.length <= 2) {
      return { navId: item.id };
    }
  }
  return null;
}

/** Itens de lista de um documento para uma secção (vazio se não existir). */
export function itemsOf(doc: unknown, section: SectionDescriptor): Record<string, unknown>[] {
  let current: unknown = doc;
  for (const key of section.path) current = isObject(current) || Array.isArray(current) ? (current as any)[key] : undefined;
  return Array.isArray(current) ? (current.filter(isObject) as Record<string, unknown>[]) : [];
}

export function itemTitle(item: Record<string, unknown>, section: SectionDescriptor): string {
  const value = item[section.titleKey];
  return typeof value === 'string' && value.trim() ? value : `(sem ${section.titleKey === 'title' ? 'título' : 'nome'})`;
}
