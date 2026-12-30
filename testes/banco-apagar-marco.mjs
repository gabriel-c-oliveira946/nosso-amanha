// Apagar marco pela função apagar_marco (migração 20261230000000).
// 1. Reproduz o problema: com a regra antiga de DELETE ainda no banco, apagar
//    um marco atingido não apagava nada e não dava erro (o app dizia "já foi
//    apagado"). Depois da migração, apaga.
// 2. As regras da função: quem escreveu apaga (atingido ou não); o par, outro
//    grupo e anônimo, não, cada um com o motivo de verdade.
import { criarBanco, rodarMigracoes, papeis, placar, erro, G, A, C } from "./_banco.mjs";

const MIGRACAO = "20261230000000_apagar_marco.sql";
const { db } = await criarBanco({ antesDe: MIGRACAO });
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows;

const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");
const cx = (await como(G, "select public.salvar_caixinha('Nossa', 30000, null, null) as id"))[0].id;
const cxCarla = (await como(C, "select public.salvar_caixinha('Da Carla', 5000, null, null) as id"))[0].id;
const criarMarco = async (uid, valor, caixinha = cx) =>
  (await como(uid, "insert into public.marcos (caixinha_id, valor, mensagem) values ($1, $2, 'oi') returning id", [caixinha, valor]))[0]?.id;
const existe = async (id) => (await sql("select 1 from public.marcos where id = $1", [id])).length === 1;

// ---- 1. O problema, como pode estar no Supabase ----
// A regra antiga ("só enquanto não atingido") no lugar da nova.
await sql(`drop policy if exists "apagar meu marco" on public.marcos`);
await sql(`create policy "apagar meu marco ainda não atingido" on public.marcos for delete to authenticated
  using (escrito_por = (select auth.uid()) and atingido_em is null)`);
const atingido = await criarMarco(G, 1000);
await como(A, "insert into public.depositos (caixinha_id, valor, tipo, data) values ($1, 1000, 'deposito', '2027-01-05')", [cx]);
confere("o marco de R$ 1.000 foi atingido", (await sql("select atingido_em from public.marcos where id = $1", [atingido]))[0].atingido_em !== null);
const r = await como(G, "delete from public.marcos where id = $1 returning id", [atingido]);
confere("ANTES da correção: o DELETE do app não apaga e não dá erro (0 linhas)", Array.isArray(r) && r.length === 0 && await existe(atingido), r);

await rodarMigracoes(db, MIGRACAO);
confere("depois da migração: Gabriel apaga o próprio marco atingido", Array.isArray(await como(G, "select public.apagar_marco($1)", [atingido])) && !(await existe(atingido)));
confere("as regras de DELETE antigas saíram", (await sql("select policyname from pg_policies where tablename = 'marcos' and cmd = 'DELETE'")).length === 0);
confere("e DELETE direto na tabela é negado com erro (não fica mais em silêncio)",
  erro(await como(G, "delete from public.marcos returning id"), "permission denied"));

// ---- 2. As regras da função ----
const meu = await criarMarco(G, 5000);
const daAna = await criarMarco(A, 6000);
confere("apagar o marco do par: 'marco_de_outra_pessoa', e nada some", erro(await como(G, "select public.apagar_marco($1)", [daAna]), "marco_de_outra_pessoa") && await existe(daAna));
confere("marco que não existe (ou já apagado): 'marco_nao_encontrado'", erro(await como(G, "select public.apagar_marco($1)", [atingido]), "marco_nao_encontrado"));
const daCarla = await criarMarco(C, 2000, cxCarla);
confere("marco de outro grupo: 'marco_nao_encontrado' (nem confirma que existe)", erro(await como(G, "select public.apagar_marco($1)", [daCarla]), "marco_nao_encontrado") && await existe(daCarla));
confere("anônimo não chama a função", erro(await como(null, "select public.apagar_marco($1)", [meu])) && await existe(meu));
confere("Gabriel apaga o próprio marco ainda não atingido", Array.isArray(await como(G, "select public.apagar_marco($1)", [meu])) && !(await existe(meu)));

fim();
