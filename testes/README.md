# Testes

Os testes rodam no computador, sem tocar no Supabase de verdade.

## Preparar (uma vez)

Precisa do Node 20 ou mais novo. Dentro desta pasta (instala também o Deno,
usado no teste da Edge Function):

```
npm install
```

Os testes do navegador usam o Chrome instalado em
`C:/Program Files/Google/Chrome/Application/chrome.exe`. Se o seu estiver em
outro lugar, defina a variável `CHROME` com o caminho.

## Rodar

| Comando | O que faz |
|---|---|
| `npm test` | Roda tudo, na ordem abaixo, e para no primeiro erro |
| `npm run banco` | Só os testes do banco |
| `npm run calculo` | Só os testes de cálculo |
| `npm run funcao` | Só o teste da Edge Function `enviar-lembretes` (Deno) |
| `npm run navegador` | Só os testes no navegador |
| `node <arquivo>.mjs` | Um teste sozinho |

Cada teste imprime `ok` ou `FALHA` por item e termina com "Tudo certo." ou com
o número de falhas.

### Banco (`banco-*.mjs`)

Rodam as migrações de `../supabase/migrations` num Postgres local (PGlite),
com os papéis `anon` e `authenticated` e as permissões padrão de um projeto
Supabase. Testam RLS, permissões e funções como cada pessoa logada.

| Arquivo | Etapa |
|---|---|
| `banco-etapa1.mjs` | Perfis, grupos e código de convite |
| `banco-etapa2.mjs` | Hábitos, participantes e registros |
| `banco-etapa2-1.mjs` | Frequência "Algumas vezes por semana" |
| `banco-etapa4.mjs` | Plano do mês, gastos fixos e gastos |
| `banco-etapa3.mjs` | Lembretes (horário, fuso, modo semanal, gastos, dia de guardar), incentivos, avisos de hábito "Nosso" e a fila de envio |
| `banco-etapa4-2.mjs` | Entradas extras e até 5 horários por hábito: conversão do horário antigo, um lembrete por horário (que abre o hábito) e nenhum depois de marcar |
| `banco-etapa5a.mjs` | Caixinha: criar e editar (com o histórico da meta mensal), depósitos, rendimentos e retiradas (cada um mexe só nos seus), e o lembrete do dia de guardar só sem depósito no mês |
| `banco-etapa5b.mjs` | Marcos com mensagem secreta: a mensagem do parceiro fica escondida até o marco (nem select, filtro ou "returning" leem a coluna), o movimento que chega ao valor marca o marco e avisa os dois, e a retirada depois não desfaz |
| `banco-marcos-juntos.mjs` | Marcos com o mesmo valor: atingidos juntos, um aviso por pessoa (falando das duas mensagens) e nenhum marco novo num valor que já foi atingido |
| `banco-comeca-em.mjs` | "Começa em" no hábito: salvar (data inválida, app antigo sem o campo, cada um muda só a própria), sem lembrete antes da data e o aviso do hábito "Nosso" sem "é a sua vez" |
| `banco-apagar-marco.mjs` | Apagar marco pela função `apagar_marco`: reproduz o DELETE que não apagava (regra antiga no banco), e confere quem pode apagar e o motivo quando não pode |
| `banco-quantidade.mjs` | Hábito de quantidade (Etapa 5.1): salvar meta e unidade (valores inválidos, app antigo sem os campos, cada um muda só a sua), somar e tirar (`ajustar_quantidade`: só a própria pessoa, hoje ou ontem), "Fiz ontem" (`completar_quantidade`), feito só na meta (também na semana), lembretes "Faltam X copos hoje" até a meta, o aviso do hábito "Nosso" uma vez, ao chegar na meta, e trocar de "Sim ou não" para quantidade (ou mudar a meta) sem desfazer os dias antigos |
| `banco-permissoes.mjs` | Cada gravação do app com o SQL que o PostgREST gera (upsert, insert, update, delete) |

`banco-etapa3.mjs`, `banco-etapa4-2.mjs`, `banco-etapa5a.mjs`, `banco-etapa5b.mjs`, `banco-marcos-juntos.mjs`,
`banco-comeca-em.mjs`, `banco-apagar-marco.mjs`, `banco-quantidade.mjs` e `banco-permissoes.mjs` carregam as migrações da pasta
(`banco-etapa4-2.mjs` para antes da 4.2, cria dados no formato antigo e depois
roda a 4.2 e as seguintes) (os outros têm a lista fixa da própria etapa). A base comum dos testes
novos está em `_banco.mjs`. Para ver o erro que uma migração corrige, rode
`banco-permissoes.mjs` pulando essa migração:

```
node banco-permissoes.mjs ../supabase/migrations 20261221000000_etapa4_1_permissao_plano.sql
```

### Cálculo (`calculo-*.mjs`)

Testam as contas do app direto em `../js`:

- `calculo-habitos.mjs`: dias, semanas, sequência e porcentagem; textos da quantidade ("3 de 8 copos", "Faltam 5 copos hoje") e quando mostrar copinhos.
- `calculo-dinheiro.mjs`: centavos, formato em reais e "Posso gastar" (com as entradas extras).
- `calculo-caixinha.mjs`: saldo, histórico mês a mês sem contar o déficit duas vezes, promessas x meta, "Sugerir divisão" e o desconto no "Posso gastar".
- `calculo-jornada.mjs`: o ponto do caminho da jornada para cada valor, marcos afastados para não se sobreporem, próximo marco e comemorações ainda não vistas.

### Edge Function (`funcao-enviar-lembretes.test.ts`)

Roda no Deno a lógica de envio da função `enviar-lembretes`, com o banco e o
push falsos: envia para todos os aparelhos, TTL e `urgency: high`, apaga a
inscrição que deu 404/410 e anota os erros. Na primeira vez, o Deno baixa os
pacotes `npm:` que a função usa (precisa de internet).

### Navegador (`navegador-*.mjs`)

Abrem o app no Chrome sem janela, num celular simulado, com o Supabase falso
(as chamadas são respondidas pelo próprio teste). Salvam fotos de cada tela em
`fotos/<nome do teste>/`; essa pasta não vai para o Git.

| Arquivo | O que percorre |
|---|---|
| `navegador-etapa1.mjs` | Login, perfil, criar e entrar em espaço |
| `navegador-etapa2.mjs` | Hábitos: criar, marcar, dia extra, detalhe |
| `navegador-etapa2-1.mjs` | Modo semanal (relógio fixo) |
| `navegador-etapa4.mjs` | "Posso gastar", "+ Gasto", plano e gastos fixos (relógio fixo em 20/12/2026) |
| `navegador-etapa3.mjs` | "Dar um incentivo", aviso ao marcar hábito "Nosso", "Salvar e anotar outro", lembretes nos Ajustes e "Dia de guardar" (relógio fixo em 22/12/2026) |
| `navegador-etapa5a.mjs` | Caixinha: "Juntos guardamos", "Ver detalhes", "Este mês" e "Sugerir divisão", histórico, Guardar, Retirar, Atualizar saldo, editar metas, criar a caixinha e o aviso no Meu plano (relógio fixo em 10/02/2027) |
| `navegador-etapa5b.mjs` | Jornada da meta, marcos (criar, editar, apagar, ler), comemoração do marco atingido, fase que continua atingida depois de uma retirada, apagar o próprio marco atingido, marcos do mesmo valor numa fase só, a barra de navegação por cima do casal, confirmação de valor acima do dobro da meta mensal e o resumo da caixinha na tela Hoje (relógio fixo em 10/02/2027) |
| `navegador-comeca-em.mjs` | "Começa em" no hábito: "Começa em DD/MM" na tela Hoje (sem marcar), na lista e no detalhe, dias antes do início fora da porcentagem e da sequência, e o campo no formulário (relógio fixo em 22/12/2026) |
| `navegador-quantidade.mjs` | Hábito de quantidade e modelos prontos (Etapa 5.1): "+1" e "−" na tela Hoje com copinhos (ou barra), toques rápidos em ordem e a volta quando o servidor recusa, passar da meta, modo semanal, "Fiz ontem", "Ana: 5 de 8 copos", contadores de hoje e ontem no detalhe, "Como marcar" no formulário e a lista de modelos que só preenche o formulário e os dias antigos de um hábito que virou quantidade (relógio fixo em 22/12/2026) |
| `navegador-etapa4-2.mjs` | "+ Entrada" e a lista verde, vários horários no formulário e "Marcar como feito hoje" no detalhe do hábito (relógio fixo em 22/12/2026) |

Usam a porta 8899; não rode dois ao mesmo tempo.

O app não usa `confirm()`/`alert()` do navegador: uma janela nativa vira erro
do teste. A janela de confirmação do app é respondida por `_janela.mjs`, que
anota título, texto, botão e se ele é vermelho em `estado.confirmacoes`
(`estado.recusar = true`: a próxima é "Cancelar"; `estado.manual = true`: o
teste clica nos botões).
