-- =====================================================================
-- Banco do TCC: data centers no Brasil  (SQLite)
-- Como usar:  sqlite3 datacenters.db < schema_datacenters.sql
--
-- IMPORTANTE: o SQLite só respeita as chaves estrangeiras (FK) se você
-- ligar isso em TODA conexão que abrir (no terminal e no código):
--     PRAGMA foreign_keys = ON;
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- operador: uma linha por empresa que opera data centers
-- ---------------------------------------------------------------------
CREATE TABLE operador (
    id            INTEGER PRIMARY KEY,          -- identificador único (chave primária)
    nome          TEXT NOT NULL UNIQUE,         -- nome padronizado: "Ascenty", "Equinix"...
    razao_social  TEXT,                         -- nome jurídico
    cnpjs         TEXT                          -- lista de CNPJs em JSON: '["13.743.550/0001-42"]'
                  CHECK (cnpjs IS NULL OR json_valid(cnpjs))
);

-- ---------------------------------------------------------------------
-- consumo: uma linha por MEDIÇÃO de energia.
-- Vários data centers do mesmo campus apontam para a mesma linha daqui,
-- é isso que evita somar o mesmo consumo várias vezes.
-- ---------------------------------------------------------------------
CREATE TABLE consumo (
    id             INTEGER PRIMARY KEY,
    ano            INTEGER NOT NULL,            -- ano do consumo (2025)
    energia_gwh    REAL NOT NULL CHECK (energia_gwh >= 0),
    abrangencia    TEXT NOT NULL                -- o que o número representa
                   CHECK (abrangencia IN ('predio', 'campus', 'parcela_de_carga')),
    fator_emissao  REAL                         -- tCO2 por MWh (ex.: 0.097)
                   CHECK (fator_emissao IS NULL OR fator_emissao >= 0),
    cnpj_ccee      TEXT                         -- CNPJ(s) da unidade consumidora na CCEE (JSON)
                   CHECK (cnpj_ccee IS NULL OR json_valid(cnpj_ccee)),
    fonte          TEXT,                        -- ex.: 'CCEE'
    observacao     TEXT,                        -- ex.: 'soma do campus do operador na cidade'
    validado       INTEGER NOT NULL DEFAULT 0   -- 1 = parcela confirmada como do data center (somar_energia "sim"/"não");
                                                -- 0 = candidata ("não (candidato)"): aparece na tabela, mas fica fora dos totais
                   CHECK (validado IN (0, 1))
);

-- ---------------------------------------------------------------------
-- data_center: uma linha por unidade (prédio / site físico)
-- ---------------------------------------------------------------------
CREATE TABLE data_center (
    id              INTEGER PRIMARY KEY,
    unidade         TEXT NOT NULL,              -- nome do data center
    operador_id     INTEGER REFERENCES operador(id),   -- empresa dona (FK)
    tipo            TEXT                        -- categoria do data center
                    CHECK (tipo IN ('colocation', 'hyperscale', 'corporativo',
                                    'telecom', 'provedor_regional', 'orgao_publico',
                                    'cripto', 'pix', 'nao_identificado')),
    situacao        TEXT NOT NULL
                    CHECK (situacao IN ('em_operacao', 'em_construcao',
                                        'projeto_anunciado', 'nao_encontrado')),
    fontes_que_listam TEXT                      -- lista em JSON: '["PeeringDB","Data Center Map"]'
                    CHECK (fontes_que_listam IS NULL OR json_valid(fontes_que_listam)),
    cidade          TEXT,
    uf              TEXT CHECK (uf IS NULL OR length(uf) = 2),
    cep             TEXT,                       -- TEXTO, para não perder o zero à esquerda
    latitude        REAL CHECK (latitude  IS NULL OR latitude  BETWEEN -34 AND 6),
    longitude       REAL CHECK (longitude IS NULL OR longitude BETWEEN -74 AND -34),
    status_energia  TEXT                        -- por que há (ou não) número de energia
                    CHECK (status_energia IS NULL OR status_energia IN
                           ('encontrado', 'nao_publico', 'incluido_em_campus', 'nao_separavel')),
    consumo_id      INTEGER REFERENCES consumo(id)     -- vazio quando não há número
);

-- ---------------------------------------------------------------------
-- indicador: PUE e WUE. Cada linha vale para um operador OU para um
-- data center (nunca os dois, nunca nenhum).
-- ---------------------------------------------------------------------
CREATE TABLE indicador (
    id              INTEGER PRIMARY KEY,
    tipo            TEXT NOT NULL CHECK (tipo IN ('PUE', 'WUE')),
    valor           REAL NOT NULL CHECK (valor > 0),
    ano_referencia  INTEGER,                    -- ano a que o valor se refere
    operador_id     INTEGER REFERENCES operador(id),
    data_center_id  INTEGER REFERENCES data_center(id),
    natureza        TEXT NOT NULL
                    CHECK (natureza IN ('media_do_portfolio', 'especifico')),
    fonte           TEXT,                       -- link do relatório
    CHECK ((operador_id IS NOT NULL) + (data_center_id IS NOT NULL) = 1)
);

-- Índices: deixam as buscas pelas FKs rápidas
CREATE INDEX idx_dc_operador  ON data_center(operador_id);
CREATE INDEX idx_dc_consumo   ON data_center(consumo_id);
CREATE INDEX idx_ind_operador ON indicador(operador_id);
CREATE INDEX idx_ind_dc       ON indicador(data_center_id);

-- ---------------------------------------------------------------------
-- VIEW: consumo com a emissão de CO2 já calculada
-- emissao (tCO2) = energia (GWh) * 1000 (vira MWh) * fator (tCO2/MWh)
-- ---------------------------------------------------------------------
CREATE VIEW v_consumo_emissao AS
SELECT
    id,
    ano,
    energia_gwh,
    abrangencia,
    fator_emissao,
    ROUND(energia_gwh * 1000 * fator_emissao, 2) AS emissao_tco2,
    validado
FROM consumo;

-- Exemplos de consulta:
--   Energia total sem duplicar campus:
--     SELECT SUM(energia_gwh) FROM consumo;
--   Data centers de um operador com a emissão do consumo:
--     SELECT dc.unidade, v.energia_gwh, v.emissao_tco2
--     FROM data_center dc
--     JOIN v_consumo_emissao v ON v.id = dc.consumo_id
--     JOIN operador o ON o.id = dc.operador_id
--     WHERE o.nome = 'Ascenty';
