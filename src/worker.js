// Worker do ECO DC.
// - /api/data-centers e /api/indicadores: leem o banco D1 (ligado como "DB" no wrangler.toml).
// - Qualquer outro endereço: entrega os arquivos do site (index.html, styles.css, ...).
// O navegador só consegue ler o que estas consultas devolvem; não há como alterar dados por aqui.

const CONSULTAS = {
  '/api/data-centers': `
    SELECT dc.id, dc.unidade, o.nome AS operador, dc.tipo, dc.situacao,
           dc.cidade, dc.uf, dc.latitude, dc.longitude, dc.status_energia,
           c.id AS consumo_id, c.energia_gwh, c.abrangencia, c.emissao_tco2, c.validado
    FROM data_center dc
    LEFT JOIN operador o ON o.id = dc.operador_id
    LEFT JOIN v_consumo_emissao c ON c.id = dc.consumo_id`,
  // "media_do_portfolio" vale para a operadora inteira; "especifico", só para a unidade em data_center_id.
  '/api/indicadores': `
    SELECT i.id, i.tipo, i.valor, i.ano_referencia, i.natureza, i.fonte,
           COALESCE(o.nome, od.nome) AS operador,
           i.data_center_id, dc.unidade
    FROM indicador i
    LEFT JOIN operador o     ON o.id  = i.operador_id
    LEFT JOIN data_center dc ON dc.id = i.data_center_id
    LEFT JOIN operador od    ON od.id = dc.operador_id`,
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const sql = CONSULTAS[pathname];
    if (sql) {
      if (request.method !== 'GET') return new Response('Método não permitido', { status: 405 });
      const { results } = await env.DB.prepare(sql).all();
      return Response.json(results, { headers: { 'Cache-Control': 'public, max-age=300' } });
    }
    if (pathname.startsWith('/api/')) return Response.json({ erro: 'Endpoint não encontrado' }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
