# Testes

Os testes rodam no computador, sem tocar no Supabase de verdade.

## Preparar (uma vez)

Precisa do Node 20 ou mais novo. Dentro desta pasta:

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
| `banco-permissoes.mjs` | Cada gravação do app com o SQL que o PostgREST gera (upsert, insert, update, delete) |

`banco-permissoes.mjs` carrega todas as migrações da pasta. Para ver um erro
que uma migração corrige, pule essa migração:

```
node banco-permissoes.mjs ../supabase/migrations 20261221000000_etapa4_1_permissao_plano.sql
```

### Cálculo (`calculo-*.mjs`)

Testam as contas do app direto em `../js`:

- `calculo-habitos.mjs`: dias, semanas, sequência e porcentagem.
- `calculo-dinheiro.mjs`: centavos, formato em reais e "Posso gastar".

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

Usam a porta 8899; não rode dois ao mesmo tempo.
