// GET /api/indicadores
// PUE e WUE declarados. "media_do_portfolio" vale para a operadora inteira;
// "especifico" vale só para a unidade indicada em data_center_id.
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(`
    SELECT i.id, i.tipo, i.valor, i.ano_referencia, i.natureza, i.fonte,
           COALESCE(o.nome, od.nome) AS operador,
           i.data_center_id, dc.unidade
    FROM indicador i
    LEFT JOIN operador o     ON o.id  = i.operador_id
    LEFT JOIN data_center dc ON dc.id = i.data_center_id
    LEFT JOIN operador od    ON od.id = dc.operador_id
  `).all();
  return Response.json(results, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
