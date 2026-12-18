// Tela "Hoje" (seção 4.2). Na Etapa 1 é só a estrutura: saudação e o par.
// Hábitos chegam na Etapa 2, gastos na 4 e caixinha na 5.
import { escapar, hojePorExtenso, saudacao } from "../util.js";

export function mostrar(raiz, ctx) {
  const fuso = ctx.perfil.fuso_horario;
  const par = ctx.parceiro;

  raiz.innerHTML = `
    <header class="topo">
      <p class="suave">${escapar(hojePorExtenso(fuso))}</p>
      <h1>${escapar(saudacao(fuso))}, ${escapar(ctx.perfil.nome)}!</h1>
    </header>

    ${par
      ? `<section class="cartao destaque">
           <p>Você e <b>${escapar(par.nome || "seu par")}</b> estão juntos aqui 💛</p>
         </section>`
      : `<section class="cartao destaque">
           <p>Seu par ainda não entrou. Mande o código <b class="codigo-inline">${escapar(ctx.grupo.codigo_convite)}</b>
           para ele(a) entrar no espaço.</p>
           <a class="botao secundario" href="#/ajustes">Ver código e compartilhar</a>
         </section>`}

    <section class="cartao vazio">
      <h2>Posso gastar</h2>
      <p class="suave">Logo aqui você vai ver quanto ainda dá para gastar no mês sem atrapalhar a caixinha.</p>
    </section>

    <section class="cartao vazio">
      <h2>Meus hábitos de hoje</h2>
      <p class="suave">Em breve: seus hábitos do dia, para marcar com um toque.</p>
    </section>

    <section class="cartao vazio">
      <h2>Caixinha</h2>
      <p class="suave">Em breve: quanto vocês já guardaram juntos e o próximo marco.</p>
    </section>`;
}
