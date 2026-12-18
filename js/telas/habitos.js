// Tela "Hábitos" (seção 4.3). Rotas:
//   #/habitos              lista (meus, do par e nossos)
//   #/habitos/novo         criar
//   #/habitos/<id>         calendário, sequência e porcentagem
//   #/habitos/<id>/editar  editar
import { carregarHabitos } from "../supabase.js";
import { escapar } from "../util.js";
import { prepararHabito, resumoDaAgenda, etiquetaTipo } from "./habitos-comum.js";
import * as formulario from "./habito-form.js";
import * as detalhe from "./habito-detalhe.js";

export async function mostrar(raiz, ctx, parametros = []) {
  const [id, acao] = parametros;
  if (id === "novo") return formulario.mostrar(raiz, ctx, null);
  if (id && acao === "editar") return formulario.mostrar(raiz, ctx, id);
  if (id) return detalhe.mostrar(raiz, ctx, id);
  return mostrarLista(raiz, ctx);
}

async function mostrarLista(raiz, ctx) {
  raiz.innerHTML = `
    <header class="topo topo-com-acao">
      <h1>Hábitos</h1>
      <a class="botao pequeno" href="#/habitos/novo">+ Novo hábito</a>
    </header>
    <p class="suave" id="carregando">Carregando…</p>`;

  let habitos;
  try {
    habitos = (await carregarHabitos(ctx.grupo.id)).map((h) => prepararHabito(h, ctx));
  } catch (e) {
    raiz.querySelector("#carregando").outerHTML = `<p class="msg erro">${escapar(e.message)}</p>`;
    return;
  }

  const ativos = habitos.filter((h) => h.ativo);
  const arquivados = habitos.filter((h) => !h.ativo);
  const par = ctx.parceiro;
  const nossos = ativos.filter((h) => h.tipo === "compartilhado");
  const meus = ativos.filter((h) => h.tipo === "individual" && h.criado_por === ctx.usuario.id);
  const doPar = ativos.filter((h) => h.tipo === "individual" && h.criado_por !== ctx.usuario.id);

  const secao = (titulo, lista) => lista.length ? `
    <section class="cartao">
      <h2>${titulo}</h2>
      <ul class="lista-habitos">${lista.map(linha).join("")}</ul>
    </section>` : "";

  raiz.querySelector("#carregando").outerHTML = ativos.length ? `
      ${secao("Nossos", nossos)}
      ${secao("Meus", meus)}
      ${secao(par ? `De ${escapar(par.nome || "seu par")}` : "Do seu par", doPar)}` : `
      <section class="cartao destaque">
        <h2>Nenhum hábito ainda</h2>
        <p>Comece com algo pequeno: academia, estudar, beber água, ler 10 páginas.
        Pode ser só seu ou um hábito de vocês dois.</p>
        <a class="botao" href="#/habitos/novo">Criar o primeiro hábito</a>
      </section>`;

  if (arquivados.length) {
    raiz.insertAdjacentHTML("beforeend", `
      <details class="arquivados">
        <summary>Arquivados (${arquivados.length})</summary>
        <ul class="lista-habitos">${arquivados.map(linha).join("")}</ul>
      </details>`);
  }
}

function linha(h) {
  return `
    <li>
      <a href="#/habitos/${h.id}">
        <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}</span>
        ${h.participantes.map((p) => `
          <span class="habito-detalhe">
            ${h.participantes.length > 1 ? `<b>${escapar(p.nome)}:</b> ` : ""}${escapar(resumoDaAgenda(p))}${p.lembrete ? " 🔔" : ""}
          </span>`).join("")}
      </a>
    </li>`;
}
