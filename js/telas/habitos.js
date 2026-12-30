// Tela "Hábitos" (seção 4.3). Rotas:
//   #/habitos              lista (meus, do par e nossos)
//   #/habitos/novo         modelos prontos (Etapa 5.1)
//   #/habitos/novo/<modelo> criar (o modelo preenche; "zero" = em branco)
//   #/habitos/<id>         calendário, sequência e porcentagem
//   #/habitos/<id>/editar  editar
// Na lista, um coração ao lado dos hábitos que o par ainda não fez hoje:
// tocar dá um incentivo (no máximo 1 por hábito por dia).
import { carregarHabitos, carregarRegistros } from "../supabase.js";
import { escapar } from "../util.js";
import { somarDias, segundaDaSemana } from "../habitos-calculo.js";
import {
  prepararHabito, resumoDaAgenda, etiquetaTipo, indiceDeRegistros, datasFeitas, pendenteHoje,
  carregarIncentivadosHoje, botaoIncentivo, ligarIncentivos,
} from "./habitos-comum.js";
import * as formulario from "./habito-form.js";
import * as modelos from "./habito-modelos.js";
import * as detalhe from "./habito-detalhe.js";

export async function mostrar(raiz, ctx, parametros = []) {
  const [id, acao] = parametros;
  if (id === "novo" && !acao) return modelos.mostrar(raiz, ctx);
  if (id === "novo") return formulario.mostrar(raiz, ctx, null, modelos.acharModelo(acao));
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

  // Quais hábitos do par estão pendentes hoje (para o coração). Se não der
  // para carregar, a lista aparece igual, só sem os corações.
  const pendentes = new Set();
  let incentivados = new Set();
  const comPar = par ? ativos.filter((h) => h.participantes.some((p) => p.usuario_id === par.id)) : [];
  if (comPar.length) {
    try {
      const doParDe = (h) => h.participantes.find((p) => p.usuario_id === par.id);
      // Desde a segunda-feira da semana: o modo semanal precisa da semana toda.
      const desde = comPar.map((h) => segundaDaSemana(somarDias(doParDe(h).hoje, -1))).sort()[0];
      const [registros, jaIncentivados] = await Promise.all([
        carregarRegistros(comPar.map((h) => h.id), desde),
        carregarIncentivadosHoje(ctx),
      ]);
      const feitos = indiceDeRegistros(registros, comPar);
      incentivados = jaIncentivados;
      for (const h of comPar) if (pendenteHoje(doParDe(h), datasFeitas(feitos, h.id, par.id))) pendentes.add(h.id);
    } catch (e) {
      console.warn("Não deu para ver os hábitos pendentes do par:", e.message);
    }
  }
  const para = par ? { id: par.id, nome: par.nome } : null;
  const linhaComCoracao = (h) => linha(h, pendentes.has(h.id) ? botaoIncentivo(h, para, incentivados, { compacto: true }) : "");

  const secao = (titulo, lista) => lista.length ? `
    <section class="cartao">
      <h2>${titulo}</h2>
      <ul class="lista-habitos">${lista.map(linhaComCoracao).join("")}</ul>
    </section>` : "";

  // A lista fica num elemento novo a cada desenho: o ouvinte do coração é
  // ligado nele (e não na raiz, que continua a mesma entre as telas).
  raiz.querySelector("#carregando").outerHTML = ativos.length ? `
    <div id="lista-ativos">
      ${secao("Nossos", nossos)}
      ${secao("Meus", meus)}
      ${secao(par ? `De ${escapar(par.nome || "seu par")}` : "Do seu par", doPar)}
    </div>` : `
      <section class="cartao destaque">
        <h2>Nenhum hábito ainda</h2>
        <p>Comece com algo pequeno: academia, estudar, beber água, ler 10 páginas.
        Pode ser só seu ou um hábito de vocês dois.</p>
        <a class="botao" href="#/habitos/novo">Criar o primeiro hábito</a>
      </section>`;

  if (pendentes.size) {
    ligarIncentivos(raiz.querySelector("#lista-ativos"), {
      incentivados,
      compacto: true,
      acharHabito: (id) => ativos.find((h) => h.id === id),
      acharPessoa: () => para,
    });
  }

  if (arquivados.length) {
    raiz.insertAdjacentHTML("beforeend", `
      <details class="arquivados">
        <summary>Arquivados (${arquivados.length})</summary>
        <ul class="lista-habitos">${arquivados.map((h) => linha(h)).join("")}</ul>
      </details>`);
  }
}

function linha(h, coracao = "") {
  return `
    <li${coracao ? ' class="com-coracao"' : ""}>
      <a href="#/habitos/${h.id}">
        <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}</span>
        ${h.participantes.map((p) => `
          <span class="habito-detalhe">
            ${h.participantes.length > 1 ? `<b>${escapar(p.nome)}:</b> ` : ""}${escapar(resumoDaAgenda(p))}${p.lembrete ? " 🔔" : ""}
          </span>`).join("")}
      </a>
      ${coracao}
    </li>`;
}
