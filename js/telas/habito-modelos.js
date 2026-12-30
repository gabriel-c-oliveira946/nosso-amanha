// Modelos prontos (Etapa 5.1). Ao tocar em "+ Novo hábito", aparece primeiro
// esta lista (#/habitos/novo). Escolher um modelo abre o formulário já
// preenchido (#/habitos/novo/<modelo>), e dá para mudar tudo antes de salvar.
// "Criar do zero" abre o formulário em branco (#/habitos/novo/zero).
import { escapar } from "../util.js";
import { linkVoltar } from "./habitos-comum.js";

const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];
const DIAS_DE_SEMANA = [1, 2, 3, 4, 5];

// config: o que o modelo preenche na configuração de cada pessoa (as mesmas
// chaves do formulário). O que não está aqui fica como no formulário em branco.
export const MODELOS = [
  {
    id: "agua",
    icone: "💧",
    nome: "Beber água",
    resumo: "8 copos por dia · lembretes às 10h, 13h, 16h e 19h",
    config: {
      medida: "quantidade", meta: "8", unidade: "copos",
      frequencia: "dias", dias: TODOS_OS_DIAS,
      horarios: ["10:00", "13:00", "16:00", "19:00"], lembrete: true,
    },
  },
  {
    id: "academia",
    icone: "🏋️",
    nome: "Academia",
    resumo: "3 vezes por semana, em qualquer dia",
    config: { medida: "sim_nao", frequencia: "semana", vezes: 3, preferidos: [] },
  },
  {
    id: "ler",
    icone: "📖",
    nome: "Ler",
    resumo: "10 páginas por dia",
    config: { medida: "quantidade", meta: "10", unidade: "páginas", frequencia: "dias", dias: TODOS_OS_DIAS },
  },
  {
    id: "estudar",
    icone: "📚",
    nome: "Estudar",
    resumo: "De segunda a sexta",
    config: { medida: "sim_nao", frequencia: "dias", dias: DIAS_DE_SEMANA },
  },
  {
    id: "caminhar",
    icone: "🚶",
    nome: "Caminhar",
    resumo: "Todos os dias",
    config: { medida: "sim_nao", frequencia: "dias", dias: TODOS_OS_DIAS },
  },
  {
    id: "suplemento",
    icone: "💊",
    nome: "Tomar suplemento",
    resumo: "Todos os dias · lembretes às 9h, 14h e 20h",
    config: {
      medida: "sim_nao", frequencia: "dias", dias: TODOS_OS_DIAS,
      horarios: ["09:00", "14:00", "20:00"], lembrete: true,
    },
  },
];

/** O modelo do endereço ("agua"), ou null ("zero" ou desconhecido). */
export function acharModelo(id) {
  const modelo = MODELOS.find((m) => m.id === id);
  // Cópia: o formulário pode mexer nas listas sem estragar o modelo.
  return modelo ? { ...modelo, config: structuredClone(modelo.config) } : null;
}

export function mostrar(raiz) {
  raiz.innerHTML = `
    ${linkVoltar("#/habitos", "Hábitos")}
    <header class="topo">
      <h1>Novo hábito</h1>
      <p class="suave">Comece por um modelo pronto. Dá para mudar tudo antes de salvar.</p>
    </header>

    <section class="cartao">
      <ul class="lista-modelos">
        ${MODELOS.map((m) => `
          <li>
            <a class="modelo" href="#/habitos/novo/${m.id}" data-modelo="${m.id}">
              <span class="modelo-icone" aria-hidden="true">${m.icone}</span>
              <span class="modelo-texto">
                <span class="habito-nome">${escapar(m.nome)}</span>
                <span class="habito-detalhe">${escapar(m.resumo)}</span>
              </span>
              <span class="seta" aria-hidden="true">›</span>
            </a>
          </li>`).join("")}
        <li>
          <a class="modelo do-zero" href="#/habitos/novo/zero" data-modelo="zero">
            <span class="modelo-icone" aria-hidden="true">✏️</span>
            <span class="modelo-texto">
              <span class="habito-nome">Criar do zero</span>
              <span class="habito-detalhe">Você escolhe o nome e como fazer</span>
            </span>
            <span class="seta" aria-hidden="true">›</span>
          </a>
        </li>
      </ul>
    </section>`;
}
