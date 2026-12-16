import { normText } from "@/lib/text";

/**
 * Consolidação de responsáveis do Lever que aparecem com grafias diferentes mas são a mesma pessoa.
 * Aplicada na normalização dos cards (antes de qualquer agregação, filtro ou gráfico).
 * Chave = nome normalizado (sem acento, minúsculo); valor = nome de exibição.
 */
const ALIAS: Record<string, string> = {
  "julliane": "Julliane",
  "juliane": "Julliane",
  "bruna": "Bruna",
  "bruna leticia": "Bruna",
  // nomes completos do ClickMassa → nome usado no Lever
  "juliane hemilly salvador rodrigues": "Julliane",
  "bruna leticia do nascimento silva": "Bruna",
  "graziely oliveira": "Graziely",
  "anna maria baptista da silva": "Anna Baptista",
  "samilly rohany camara silva": "Samilly",
};

export const canonicalResponsavel = (nome: string): string => ALIAS[normText(nome)] ?? nome.trim();
