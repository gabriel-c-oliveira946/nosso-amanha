// Ponto de partida: confere o login, carrega perfil e grupo e mostra a tela certa.
// Rotas: #/hoje, #/habitos, #/dinheiro, #/ajustes. Partes depois da rota
// (ex.: #/habitos/<id>/editar) chegam à tela como lista de parâmetros.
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
  const [rota, ...parametros] = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return TELAS[rota] ? { rota, parametros: parametros.map(decodeURIComponent) } : null;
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

    let endereco = rotaDoEndereco();
    if (!endereco) {
      endereco = { rota: ROTA_INICIAL, parametros: [] };
      history.replaceState(null, "", "#/" + ROTA_INICIAL);
    }
    await mostrar(TELAS[endereco.rota], endereco.rota, endereco.parametros);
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

async function mostrar(tela, rota, parametros = []) {
  marcarNavegacao(rota);
  principal.innerHTML = "";
  principal.scrollTop = 0;
  window.scrollTo(0, 0);
  await tela.mostrar(principal, ctx, parametros);
}

window.addEventListener("hashchange", () => rotear());

// Toque numa notificação que leva à tela que já está aberta (sw.js):
// desenha de novo, com o dia e as marcações atualizados.
navigator.serviceWorker?.addEventListener("message", (ev) => {
  if (ev.data?.tipo === "redesenhar" && ctx.carregado) rotear();
});

// Ao voltar para o app (ex.: depois de horas em segundo plano), a tela Hoje
// é desenhada de novo: o dia pode ter virado e o par pode ter marcado hábitos.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && ctx.carregado && rotaDoEndereco()?.rota === "hoje") rotear();
});

await registrarServiceWorker();
await rotear();
if (ctx.usuario) sincronizar();
