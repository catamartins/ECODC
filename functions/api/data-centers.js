// GET /api/data-centers
// Lê o banco D1 (ligado ao projeto com o nome "DB") e devolve os data centers em JSON.
// O navegador só consegue ler o que esta consulta devolve; não há como alterar dados por aqui.
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(`
    SELECT dc.id, dc.unidade, o.nome AS operador, dc.tipo, dc.situacao,
           dc.cidade, dc.uf, dc.latitude, dc.longitude, dc.status_energia,
           c.id AS consumo_id, c.energia_gwh, c.abrangencia, c.emissao_tco2
    FROM data_center dc
    LEFT JOIN operador o ON o.id = dc.operador_id
    LEFT JOIN v_consumo_emissao c ON c.id = dc.consumo_id
  `).all();
  return Response.json(results, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
