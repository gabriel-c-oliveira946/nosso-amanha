// Configuração do app: o único lugar para trocar nome, projeto e chave pública.
// Tudo aqui é PÚBLICO de propósito (vai para o navegador). Nunca coloque aqui
// a chave privada VAPID nem a chave secreta (sb_secret_...) do Supabase.

export const NOME_APP = "Nosso Amanhã";

// Supabase > Settings > API Keys (ou botão "Connect" no topo do painel)
export const SUPABASE_URL = "https://gbxhwghifvdwlxgybskg.supabase.co";
export const SUPABASE_CHAVE_PUBLICA = "sb_publishable_b2A1QS4V37VlnNuWumKyEA_cj-vARCh"; // começa com sb_publishable_

// Chave pública VAPID (a mesma do chaves.json; a privada fica só no Supabase)
export const VAPID_CHAVE_PUBLICA = "BOZDL3XaL_5veRki18j0lWi61H6nwKlBFNw0fxI1MsbzwlS-VCCf7YdlBAuVuL8j8Nc_tPoUyL5KVVuZ-rjM748";
