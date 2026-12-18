// Ponto de partida: confere o login, carrega perfil e grupo e mostra a tela certa.
// Rotas: #/hoje, #/habitos, #/dinheiro, #/ajustes.
import { NOME_APP } from "./config.js";
import { usuarioAtual, carregarPerfil, carregarMeuGrupo, sair } from "./supabase.js";
import { registrarServiceWorker, sincronizar, desligarNesteAparelho } from "./notificacoes.js";
import { escapar } from "./util.js";

import * as telaEntrar from "./telas/entrar.js";
import * as telaNome from "./telas/nome.js";
import * as telaEspaco from "./telas/espaco.js";
import * as telaHoje from "./telas/hoje.js";
import * as telaHabitos from "./telas/habitos.js";
import * as telaDinheiro from "./telas/dinheiro.js";
import * as telaAjustes from "./telas/ajustes.js";

const TELAS = { hoje: telaHoje, habitos: telaHabitos, dinheiro: telaDinheiro, ajustes: telaAjustes };
const ROTA_INICIAL = "hoje";

const principal = document.getElementById("tela");
const navegacao = document.getElementById("navegacao");

document.title = NOME_APP;

/**
 * Contexto entregue a cada tela. As telas leem daqui e chamam
 * ctx.recarregar() depois de mudar perfil ou grupo.
 */
const ctx = {
  usuario: null,
  perfil: null,
  grupo: null,      // { id, nome, codigo_convite, membros: [{ id, nome }] }
  parceiro: null,   // o outro membro do grupo (versão 1: casal), ou null
  carregado: false,
  recarregar: async () => {
    ctx.carregado = false;
    await rotear();
  },
  irPara: (rota) => {
    if (location.hash === "#/" + rota) rotear();
    else location.hash = "#/" + rota;
  },
  sair: async () => {
    await desligarNesteAparelho(); // antes do signOut, enquanto ainda tem permissão
    await sair();
    Object.assign(ctx, { usuario: null, perfil: null, grupo: null, parceiro: null, carregado: false });
    history.replaceState(null, "", location.pathname);
    await rotear();
  },
};

async function carregarDados() {
  ctx.usuario = await usuarioAtual();
  if (!ctx.usuario) {
    ctx.carregado = false;
    return;
  }
  [ctx.perfil, ctx.grupo] = await Promise.all([
    carregarPerfil(ctx.usuario.id),
    carregarMeuGrupo(ctx.usuario.id),
  ]);
  ctx.parceiro = ctx.grupo?.membros.find((m) => m.id !== ctx.usuario.id) ?? null;
  ctx.carregado = true;
}

function rotaDoEndereco() {
  const rota = location.hash.match(/^#\/([a-z]+)/)?.[1];
  return TELAS[rota] ? rota : null;
}

function marcarNavegacao(rota) {
  navegacao.hidden = !rota;
  for (const link of navegacao.querySelectorAll("a")) {
    const ativo = link.dataset.rota === rota;
    link.classList.toggle("ativo", ativo);
    if (ativo) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

// Fila: cada pedido de troca de tela espera o anterior terminar, para duas
// renderizações nunca rodarem ao mesmo tempo (ex.: hashchange durante o carregamento).
let fila = Promise.resolve();
function rotear() {
  fila = fila.then(renderizar);
  return fila;
}

async function renderizar() {
  try {
    if (!ctx.carregado) await carregarDados();

    if (!ctx.usuario) return await mostrar(telaEntrar, null);
    if (!ctx.perfil.nome) return await mostrar(telaNome, null);
    if (!ctx.grupo) return await mostrar(telaEspaco, null);

    let rota = rotaDoEndereco();
    if (!rota) {
      rota = ROTA_INICIAL;
      history.replaceState(null, "", "#/" + rota);
    }
    await mostrar(TELAS[rota], rota);
  } catch (e) {
    console.error(e);
    marcarNavegacao(null);
    principal.innerHTML = `
      <section class="cartao">
        <h2>Ops, algo não carregou</h2>
        <p class="msg erro">${escapar(e.message)}</p>
        <button class="botao" id="tentar-de-novo">Tentar de novo</button>
      </section>`;
    principal.querySelector("#tentar-de-novo").onclick = () => ctx.recarregar();
  }
}

async function mostrar(tela, rota) {
  marcarNavegacao(rota);
  principal.innerHTML = "";
  principal.scrollTop = 0;
  window.scrollTo(0, 0);
  await tela.mostrar(principal, ctx);
}

window.addEventListener("hashchange", () => rotear());

await registrarServiceWorker();
await rotear();
if (ctx.usuario) sincronizar();
