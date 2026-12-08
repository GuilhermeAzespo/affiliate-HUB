import { DEFAULT_OFFER_TEMPLATE, type Platform, type WorkspaceSettings } from './schemas.js';

export type WorkspacePresetId = 'blank' | 'tech' | 'casa' | 'natal';

export const PRIORITY_LEVELS = [
  { value: 0, label: 'Normal (0)' },
  { value: 50, label: 'Média (50)' },
  { value: 100, label: 'Alta (100)' },
  { value: 200, label: 'Urgente (200)' },
] as const;

export interface SearchRulePreset {
  name: string;
  platform: Exclude<Platform, 'mercadolivre'>;
  keywords: string[];
  minDiscount: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  intervalMinutes: number;
  priority?: number;
}

export interface WorkspacePreset {
  id: WorkspacePresetId;
  label: string;
  description: string;
  defaultName: string;
  defaultColor: string;
  template: string;
  aiTone: WorkspaceSettings['ai']['tone'];
  rules: SearchRulePreset[];
}

export const TECH_OFFER_TEMPLATE = `⚡ {hook}

🖥️ *{titulo}*
{ai_copy}
{badge}
~De {preco_original}~
💰 *Por {preco}* {desconto}
🎟️ Cupom: *{cupom}*
🏪 {loja}
👉 {link}

{disclosure}`;

export const CASA_OFFER_TEMPLATE = `🏠 {hook}

✨ *{titulo}*
{ai_copy}
{badge}
~De {preco_original}~
💰 *Por {preco}* {desconto}
🎟️ Cupom: *{cupom}*
🛒 {loja}
👉 {link}

{disclosure}`;

export const NATAL_OFFER_TEMPLATE = `🎄 {hook}

🎁 *{titulo}*
{ai_copy}
{badge}
~De {preco_original}~
💰 *Por {preco}* {desconto}
🎟️ Cupom: *{cupom}*
🏪 {loja}
👉 {link}

{disclosure}`;

export const SHORT_OFFER_TEMPLATE = `🔥 *{titulo}*
💰 *Por {preco}* {desconto}
🎟️ Cupom: *{cupom}*
👉 {link}

{disclosure}`;

export const TEMPLATE_PRESETS: Array<{
  id: string;
  label: string;
  template: string;
  suggestedTone: WorkspaceSettings['ai']['tone'];
}> = [
  {
    id: 'tech',
    label: '💻 Tech / Hardware',
    template: TECH_OFFER_TEMPLATE,
    suggestedTone: 'tecnico',
  },
  {
    id: 'casa',
    label: '🏠 Casa & Achadinhos',
    template: CASA_OFFER_TEMPLATE,
    suggestedTone: 'animado',
  },
  {
    id: 'natal',
    label: '🎄 Natal & Presentes',
    template: NATAL_OFFER_TEMPLATE,
    suggestedTone: 'animado',
  },
  {
    id: 'short',
    label: '⚡ Curto / Direto',
    template: SHORT_OFFER_TEMPLATE,
    suggestedTone: 'direto',
  },
  {
    id: 'default',
    label: 'Padrão',
    template: DEFAULT_OFFER_TEMPLATE,
    suggestedTone: 'animado',
  },
];

export const WORKSPACE_PRESETS: Record<WorkspacePresetId, WorkspacePreset> = {
  tech: {
    id: 'tech',
    label: '💻 TI, Hardware & Periféricos',
    description:
      'Peças de PC, placas de vídeo, SSD/RAM, gabinetes, monitores, teclados e mouses (7 regras KaBuM! + Shopee com filtro anti-acessório barato + template técnico).',
    defaultName: 'Tech & Hardware',
    defaultColor: '#2563eb',
    template: TECH_OFFER_TEMPLATE,
    aiTone: 'tecnico',
    rules: [
      {
        name: 'Hardware - Placas de Vídeo & CPUs',
        platform: 'kabum',
        keywords: [
          'rtx 4060',
          'rx 7600',
          'rx 6600',
          'ryzen 5 5600',
          'ryzen 7 5700x3d',
          'core i5 12400f',
        ],
        minDiscount: 8,
        minPrice: 550,
        maxPrice: null,
        intervalMinutes: 120,
      },
      {
        name: 'Hardware - SSD, RAM & Placa-Mãe',
        platform: 'kabum',
        keywords: [
          'ssd nvme 1tb',
          'ssd nvme 500gb',
          'memoria ddr4 16gb',
          'memoria ddr5 16gb',
          'placa mae b550',
          'placa mae b650',
        ],
        minDiscount: 8,
        minPrice: 130,
        maxPrice: null,
        intervalMinutes: 120,
      },
      {
        name: 'PC - Gabinetes, Fontes & Coolers',
        platform: 'kabum',
        keywords: [
          'gabinete gamer aquario',
          'gabinete gamer mesh',
          'fonte 650w 80 plus',
          'fonte 750w',
          'water cooler 240mm',
          'air cooler',
        ],
        minDiscount: 10,
        minPrice: 140,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Setup - Monitores Gamer & IPS',
        platform: 'kabum',
        keywords: [
          'monitor gamer 144hz',
          'monitor gamer 180hz',
          'monitor ips 24',
          'monitor ips 27',
          'monitor ultrawide',
        ],
        minDiscount: 8,
        minPrice: 480,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Periféricos - Teclado, Mouse & Headset',
        platform: 'kabum',
        keywords: [
          'teclado mecanico',
          'mouse gamer logitech',
          'mouse gamer sem fio',
          'headset gamer sem fio',
          'microfone condensador usb',
        ],
        minDiscount: 12,
        minPrice: 90,
        maxPrice: null,
        intervalMinutes: 150,
      },
      {
        name: 'Shopee Tech - Teclados, Mouses & Áudio',
        platform: 'shopee',
        keywords: [
          'teclado mecanico gamer',
          'mouse sem fio paw3395',
          'headset gamer',
          'microfone fifine',
          'mousepad deskmat',
        ],
        minDiscount: 15,
        minPrice: 45,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Shopee Setup - Suportes, Fans & Upgrade',
        platform: 'shopee',
        keywords: [
          'suporte articulado monitor',
          'gabinete gamer',
          'ssd nvme',
          'hub usb c',
          'kit fan argb',
          'barra de luz monitor',
        ],
        minDiscount: 15,
        minPrice: 45,
        maxPrice: null,
        intervalMinutes: 180,
      },
    ],
  },
  casa: {
    id: 'casa',
    label: '🏠 Casa, Cozinha & Decoração',
    description:
      'Eletros de cozinha, mesa posta, sala, iluminação, enfeites e organização (5 regras Shopee + KaBuM!).',
    defaultName: 'Casa & Decoração',
    defaultColor: '#059669',
    template: CASA_OFFER_TEMPLATE,
    aiTone: 'animado',
    rules: [
      {
        name: 'Casa - Eletros de Cozinha',
        platform: 'shopee',
        keywords: [
          'fritadeira air fryer',
          'chaleira eletrica',
          'mini processador eletrico',
          'balanca cozinha digital',
          'cafeteira',
        ],
        minDiscount: 10,
        minPrice: 35,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Casa - Cozinha & Utensílios',
        platform: 'shopee',
        keywords: [
          'kit potes hermeticos',
          'organizador geladeira',
          'jogo facas inox',
          'escorredor louca inox',
          'triturador alimentos',
        ],
        minDiscount: 15,
        minPrice: 25,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Casa - Enfeites & Decoração',
        platform: 'shopee',
        keywords: [
          'vaso decorativo ceramica',
          'espelho organico led',
          'quadro decorativo sala',
          'prateleira nicho',
          'bandeja decorativa',
        ],
        minDiscount: 15,
        minPrice: 25,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Casa - Sala & Iluminação',
        platform: 'shopee',
        keywords: [
          'luminaria mesa led',
          'tapete sala felpudo',
          'capa almofada decorativa',
          'manta sofa',
          'cortina blackout',
        ],
        minDiscount: 15,
        minPrice: 25,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Casa - Smart Home & Cafeteiras',
        platform: 'kabum',
        keywords: [
          'aspirador robo',
          'cafeteira',
          'lampada inteligente',
          'fechadura digital',
          'fita led',
        ],
        minDiscount: 5,
        minPrice: 50,
        maxPrice: null,
        intervalMinutes: 240,
      },
    ],
  },
  natal: {
    id: 'natal',
    label: '🎄 Natal, Decoração & Presentes',
    description:
      'Árvores de Natal, pisca-pisca, mesa natalina, presentes, brinquedos e eletrônicos em oferta (6 regras Shopee + KaBuM! com template natalino).',
    defaultName: 'Natal & Presentes',
    defaultColor: '#e11d48',
    template: NATAL_OFFER_TEMPLATE,
    aiTone: 'animado',
    rules: [
      {
        name: 'Natal - Árvores & Enfeites',
        platform: 'shopee',
        keywords: [
          'arvore de natal',
          'kit bolas de natal',
          'guirlanda de natal',
          'estrela arvore natal',
          'saia arvore natal',
          'boneco papai noel',
        ],
        minDiscount: 10,
        minPrice: 25,
        maxPrice: null,
        intervalMinutes: 150,
        priority: 100,
      },
      {
        name: 'Natal - Pisca-Pisca & Iluminação',
        platform: 'shopee',
        keywords: [
          'pisca pisca led natal',
          'cascata led natal',
          'cortina led natal',
          'mangueira led natal',
          'projetor natalino',
          'vela led decorativa',
        ],
        minDiscount: 10,
        minPrice: 20,
        maxPrice: null,
        intervalMinutes: 150,
        priority: 50,
      },
      {
        name: 'Natal - Mesa Posta & Ceia',
        platform: 'shopee',
        keywords: [
          'toalha mesa natal',
          'trilho mesa natalino',
          'jogo americano natal',
          'capa cadeira papai noel',
          'porta guardanapo natal',
          'bandeja natalina',
        ],
        minDiscount: 10,
        minPrice: 20,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Natal - Presentes & Brinquedos',
        platform: 'shopee',
        keywords: [
          'kit presente natal',
          'boneca infantil',
          'carrinho controle remoto',
          'jogo de tabuleiro',
          'lego',
          'pelucia natal',
        ],
        minDiscount: 12,
        minPrice: 35,
        maxPrice: null,
        intervalMinutes: 180,
        priority: 50,
      },
      {
        name: 'Natal - Presentes Tech & Gamer',
        platform: 'kabum',
        keywords: [
          'headset gamer',
          'teclado mecanico',
          'mouse gamer',
          'cadeira gamer',
          'caixa de som bluetooth',
          'echo dot',
        ],
        minDiscount: 10,
        minPrice: 80,
        maxPrice: null,
        intervalMinutes: 180,
      },
      {
        name: 'Natal - Smart TV, Áudio & Eletros',
        platform: 'kabum',
        keywords: [
          'smart tv',
          'soundbar',
          'cafeteira',
          'air fryer',
          'aspirador robo',
          'console',
        ],
        minDiscount: 8,
        minPrice: 150,
        maxPrice: null,
        intervalMinutes: 240,
      },
    ],
  },
  blank: {
    id: 'blank',
    label: '✨ Em branco (Personalizado)',
    description: 'Comece do zero e configure suas próprias regras e template.',
    defaultName: '',
    defaultColor: '#7c3aed',
    template: DEFAULT_OFFER_TEMPLATE,
    aiTone: 'animado',
    rules: [],
  },
};

/**
 * Atalhos de regra única no formulário. Diferente dos presets de workspace, aqui
 * entram regras de Mercado Livre (exigem a API oficial conectada no workspace).
 */
export interface SingleRulePreset extends Omit<SearchRulePreset, 'platform'> {
  label: string;
  platform: Platform;
}

export const SINGLE_RULE_PRESETS: SingleRulePreset[] = [
  {
    label: '🖥️ GPU & CPU (KaBuM)',
    ...WORKSPACE_PRESETS.tech.rules[0]!,
  },
  {
    label: '💾 SSD, RAM & Placa-Mãe',
    ...WORKSPACE_PRESETS.tech.rules[1]!,
  },
  {
    label: '🧊 Gabinetes & Fontes',
    ...WORKSPACE_PRESETS.tech.rules[2]!,
  },
  {
    label: '🖱️ Periféricos (KaBuM)',
    ...WORKSPACE_PRESETS.tech.rules[4]!,
  },
  {
    label: '⌨️ Periféricos (Shopee)',
    ...WORKSPACE_PRESETS.tech.rules[5]!,
  },
  {
    label: '🏠 Cozinha & Mesa',
    ...WORKSPACE_PRESETS.casa.rules[1]!,
  },
  {
    label: '🛋️ Sala & Iluminação',
    ...WORKSPACE_PRESETS.casa.rules[3]!,
  },
  {
    label: '🪴 Enfeites & Decoração',
    ...WORKSPACE_PRESETS.casa.rules[2]!,
  },
  {
    label: '🎄 Árvores & Enfeites (Shopee)',
    ...WORKSPACE_PRESETS.natal.rules[0]!,
  },
  {
    label: '✨ Pisca-Pisca & LED (Shopee)',
    ...WORKSPACE_PRESETS.natal.rules[1]!,
  },
  {
    label: '🎁 Presentes & Brinquedos (Shopee)',
    ...WORKSPACE_PRESETS.natal.rules[3]!,
  },
  {
    label: '🎮 Presentes Tech (KaBuM)',
    ...WORKSPACE_PRESETS.natal.rules[4]!,
  },
  // Mercado Livre — busca somente pela API oficial. Intervalos maiores por cautela.
  {
    label: '🧪 Teste rápido (ML)',
    name: 'ML - Teste Air Fryer',
    platform: 'mercadolivre',
    keywords: ['air fryer'],
    minDiscount: 10,
    minPrice: 150,
    maxPrice: 1200,
    intervalMinutes: 360,
    priority: 0,
  },
  {
    label: '🍳 Eletroportáteis (ML)',
    name: 'ML - Eletroportáteis',
    platform: 'mercadolivre',
    keywords: ['air fryer', 'cafeteira expresso', 'liquidificador', 'aspirador robo'],
    minDiscount: 15,
    minPrice: 120,
    maxPrice: 2500,
    intervalMinutes: 240,
    priority: 50,
  },
  {
    label: '🎧 Fones & Smartwatch (ML)',
    name: 'ML - Fones & Smartwatch',
    platform: 'mercadolivre',
    keywords: ['fone bluetooth', 'smartwatch', 'caixa de som bluetooth', 'power bank'],
    minDiscount: 20,
    minPrice: 50,
    maxPrice: 1500,
    intervalMinutes: 240,
    priority: 0,
  },
  {
    label: '🎄 Presentes de Natal (ML)',
    name: 'ML - Presentes de Natal',
    platform: 'mercadolivre',
    keywords: ['lego', 'boneca', 'carrinho controle remoto', 'jogo de tabuleiro'],
    minDiscount: 15,
    minPrice: 40,
    maxPrice: 800,
    intervalMinutes: 240,
    priority: 50,
  },
];
