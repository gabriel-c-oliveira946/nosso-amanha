// Tela "Hoje" (seção 4.2). Etapa 2: meus hábitos de hoje (marcar com um
// toque), o que ficou de ontem e os hábitos de hoje do par.
// Gastos chegam na Etapa 4, caixinha na 5 e o "Dar um incentivo" na 3.
import { carregarHabitos, carregarRegistros } from "../supabase.js";
import { somarDias, vale, horaCurta } from "../habitos-calculo.js";
import { escapar, hojePorExtenso, saudacao } from "../util.js";
import {
  prepararHabito, indiceDeRegistros, chave, etiquetaTipo, alternarFeito, ICONE_CHECK, ETIQUETA_EXTRA,
} from "./habitos-comum.js";

export async function mostrar(raiz, ctx) {
  const fuso = ctx.perfil.fuso_horario;
  const par = ctx.parceiro;

  raiz.innerHTML = `
    <header class="topo">
      <p class="suave">${escapar(hojePorExtenso(fuso))}</p>
      <h1>${escapar(saudacao(fuso))}, ${escapar(ctx.perfil.nome)}!</h1>
    </header>

    ${par ? "" : `
      <section class="cartao destaque">
        <p>Seu par ainda não entrou. Mande o código <b class="codigo-inline">${escapar(ctx.grupo.codigo_convite)}</b>
        para ele(a) entrar no espaço.</p>
        <a class="botao secundario" href="#/ajustes">Ver código e compartilhar</a>
      </section>`}

    <section class="cartao vazio">
      <h2>Posso gastar</h2>
      <p class="suave">Logo aqui você vai ver quanto ainda dá para gastar no mês sem atrapalhar a caixinha.</p>
    </section>

    <section class="cartao" id="meus-habitos">
      <h2>Meus hábitos de hoje</h2>
      <p class="suave">Carregando…</p>
    </section>

    <section class="cartao" id="ontem" hidden></section>

    ${par ? `
      <section class="cartao" id="habitos-par">
        <h2>Hábitos de hoje de ${escapar(par.nome || "seu par")}</h2>
        <p class="suave">Carregando…</p>
      </section>` : ""}

    <section class="cartao vazio">
      <h2>Caixinha</h2>
      <p class="suave">Em breve: quanto vocês já guardaram juntos e o próximo marco.</p>
    </section>`;

  const $ = (id) => raiz.querySelector("#" + id);

  let habitos;
  let feitos;
  try {
    habitos = (await carregarHabitos(ctx.grupo.id)).filter((h) => h.ativo).map((h) => prepararHabito(h, ctx));
    // Ontem no fuso de quem estiver mais "atrás" cobre os dois.
    const datas = habitos.flatMap((h) => h.participantes.map((p) => p.hoje));
    const desde = somarDias(datas.length ? datas.sort()[0] : "2000-01-01", -1);
    feitos = indiceDeRegistros(await carregarRegistros(habitos.map((h) => h.id), desde));
  } catch (e) {
    $("meus-habitos").innerHTML = `<h2>Meus hábitos de hoje</h2><p class="msg erro">${escapar(e.message)}</p>`;
    if ($("habitos-par")) $("habitos-par").remove();
    return;
  }

  desenharMeus($("meus-habitos"), ctx, habitos, feitos);
  desenharOntem($("ontem"), ctx, habitos, feitos);
  if (par) desenharDoPar($("habitos-par"), ctx, par, habitos, feitos);
}

// ---- Meus hábitos de hoje ----

function desenharMeus(caixa, ctx, habitos, feitos) {
  const meus = habitos.filter((h) => h.meu);
  const feitoHoje = (h) => feitos.has(chave(h.id, ctx.usuario.id, h.meu.hoje));
  const valeHoje = (h) => vale(h.meu, h.meu.hoje);
  // Na lista: os que valem hoje e os "dias extras" já feitos hoje (feito nunca some).
  const naLista = [...meus.filter(valeHoje), ...meus.filter((h) => !valeHoje(h) && feitoHoje(h))];
  // Os outros podem ser feitos como dia extra.
  const foraDeHoje = meus.filter((h) => !valeHoje(h) && !feitoHoje(h) && h.meu.inicio <= h.meu.hoje);

  if (!meus.length) {
    caixa.innerHTML = `
      <h2>Meus hábitos de hoje</h2>
      <p class="suave">Você ainda não tem hábitos. Que tal começar por um pequeno?</p>
      <a class="botao" href="#/habitos/novo">Criar meu primeiro hábito</a>`;
    return;
  }

  const extrasAbertos = caixa.querySelector(".extras")?.open ?? false;
  caixa.innerHTML = `
    <h2>Meus hábitos de hoje</h2>
    ${naLista.length
      ? `<ul class="lista-hoje">${naLista.map((h) => linhaMinha(ctx, h, feitos)).join("")}</ul>`
      : `<p class="suave">Hoje é dia de descanso dos seus hábitos. Aproveite! 😌</p>`}
    ${foraDeHoje.length ? `
      <details class="extras" ${extrasAbertos ? "open" : ""}>
        <summary>Fez algo a mais hoje?</summary>
        <p class="suave dica">Hoje não é dia destes hábitos. Se fez mesmo assim, marque como dia extra:
        não entra na porcentagem nem na sequência.</p>
        <ul class="lista-hoje">${foraDeHoje.map((h) => linhaMinha(ctx, h, feitos)).join("")}</ul>
      </details>` : ""}`;

  // Um ouvinte só para a caixa: ela é redesenhada a cada toque (um dia extra
  // feito sobe para a lista; desmarcado, volta para "Fez algo a mais hoje?").
  caixa.onclick = (ev) => {
    const botao = ev.target.closest("[data-marcar]");
    if (!botao) return;
    const h = meus.find((x) => x.id === botao.dataset.marcar);
    const data = h.meu.hoje;
    const k = chave(h.id, ctx.usuario.id, data);
    const outros = h.participantes.filter((p) => !p.souEu && vale(p, p.hoje));
    alternarFeito({
      ctx,
      habitoId: h.id,
      data,
      feitoAgora: feitos.has(k),
      extra: !valeHoje(h),
      osDoisFizeram: outros.length > 0 && outros.every((p) => feitos.has(chave(h.id, p.usuario_id, p.hoje))),
      aoMudar: (feito) => {
        if (feito) feitos.add(k); else feitos.delete(k);
        desenharMeus(caixa, ctx, habitos, feitos);
      },
    });
  };
}

function linhaMinha(ctx, h, feitos) {
  const feito = feitos.has(chave(h.id, ctx.usuario.id, h.meu.hoje));
  const extra = !vale(h.meu, h.meu.hoje);
  const detalhes = [h.meu.detalhe, extra ? "" : horaCurta(h.meu.horario)].filter(Boolean).join(" · ");
  // Num hábito "Nosso", mostra como o outro está hoje.
  const outros = h.participantes
    .filter((p) => !p.souEu)
    .map((p) => {
      const fez = feitos.has(chave(h.id, p.usuario_id, p.hoje));
      if (fez) return `<span class="ok">${escapar(p.nome)} já fez ✓</span>`;
      return vale(p, p.hoje) ? `<span class="suave">${escapar(p.nome)} ainda não</span>` : "";
    })
    .filter(Boolean);
  return `
    <li class="habito-hoje${feito ? " feito" : ""}${extra ? " extra" : ""}" data-habito="${h.id}">
      <button class="marcar" data-marcar="${h.id}" aria-pressed="${feito}"
              aria-label="${feito ? "Desmarcar" : "Marcar"} ${escapar(h.nome)} como feito${extra ? " (dia extra)" : ""}">${ICONE_CHECK}</button>
      <a class="habito-texto" href="#/habitos/${h.id}">
        <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}${extra && feito ? " " + ETIQUETA_EXTRA : ""}</span>
        ${detalhes ? `<span class="habito-detalhe">${escapar(detalhes)}</span>` : ""}
        ${outros.length ? `<span class="habito-detalhe">${outros.join(" · ")}</span>` : ""}
      </a>
    </li>`;
}

// ---- Ficou algo de ontem? ----

function desenharOntem(caixa, ctx, habitos, feitos) {
  const pendentes = habitos.filter((h) => {
    if (!h.meu) return false;
    const ontem = somarDias(h.meu.hoje, -1);
    return vale(h.meu, ontem) && !feitos.has(chave(h.id, ctx.usuario.id, ontem));
  });
  if (!pendentes.length) return;

  caixa.hidden = false;
  caixa.innerHTML = `
    <h2>Ficou algo de ontem?</h2>
    <p class="suave">Se você fez e esqueceu de marcar, ainda dá tempo.</p>
    <ul class="lista-ontem">
      ${pendentes.map((h) => `
        <li>
          <span>${escapar(h.nome)}</span>
          <button class="botao secundario pequeno" data-ontem="${h.id}">Fiz ontem</button>
        </li>`).join("")}
    </ul>`;

  for (const botao of caixa.querySelectorAll("[data-ontem]")) {
    botao.onclick = () => {
      const h = pendentes.find((x) => x.id === botao.dataset.ontem);
      const data = somarDias(h.meu.hoje, -1);
      const k = chave(h.id, ctx.usuario.id, data);
      alternarFeito({
        ctx,
        habitoId: h.id,
        data,
        feitoAgora: false,
        aoMudar: (feito) => {
          if (feito) feitos.add(k); else feitos.delete(k);
          botao.disabled = feito;
          botao.textContent = feito ? "Marcado ✓" : "Fiz ontem";
        },
      });
    };
  }
}

// ---- Hábitos de hoje do par ----

function desenharDoPar(caixa, ctx, par, habitos, feitos) {
  const nome = escapar(par.nome || "seu par");
  const titulo = `<h2>Hábitos de hoje de ${nome}</h2>`;
  const doPar = habitos
    .map((h) => ({ h, p: h.participantes.find((p) => p.usuario_id === par.id) }))
    .filter(({ p }) => p);
  const deHoje = doPar.filter(({ h, p }) => vale(p, p.hoje) || feitos.has(chave(h.id, p.usuario_id, p.hoje)));

  if (!doPar.length) {
    caixa.innerHTML = `${titulo}<p class="suave">${nome} ainda não tem hábitos.</p>`;
    return;
  }
  if (!deHoje.length) {
    caixa.innerHTML = `${titulo}<p class="suave">Hoje é dia de descanso para ${nome}. 😌</p>`;
    return;
  }

  const ordenados = deHoje
    .map(({ h, p }) => ({ h, p, feito: feitos.has(chave(h.id, p.usuario_id, p.hoje)) }))
    .sort((a, b) => Number(a.feito) - Number(b.feito));
  // A conta "X de Y" considera só os hábitos do dia; dias extras aparecem na lista.
  const doDia = ordenados.filter(({ p }) => vale(p, p.hoje));
  const quantos = doDia.filter((x) => x.feito).length;
  const resumo = !doDia.length ? `Hoje é dia de descanso, mas ${nome} fez um extra! ✨`
    : quantos === doDia.length ? `Tudo feito hoje! 🎉`
    : `${quantos} de ${doDia.length} feitos até agora.`;

  caixa.innerHTML = `
    ${titulo}
    <p class="suave">${resumo}</p>
    <ul class="lista-par">
      ${ordenados.map(({ h, p, feito }) => `
        <li class="${feito ? "feito" : ""}">
          <span class="estado" aria-hidden="true">${feito ? ICONE_CHECK : ""}</span>
          <a class="habito-texto" href="#/habitos/${h.id}">
            <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}${vale(p, p.hoje) ? "" : " " + ETIQUETA_EXTRA}</span>
            <span class="habito-detalhe">${feito ? "Feito" : "Ainda não"}${p.detalhe ? " · " + escapar(p.detalhe) : ""}</span>
          </a>
        </li>`).join("")}
    </ul>`;
}
