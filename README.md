# ECO DC

Portal de dados abertos sobre consumo de energia e emissões de data centers no Brasil. É o resultado do TCC "ECO DC: Um portal de dados abertos sobre o consumo de energia e emissões de data centers no Brasil", de Catarina Martins Lacerda e Luiza de Jesus Lopes (Sistemas de Informação, EACH-USP, 2026), com orientação de Daniel Cordeiro.

Site: https://ecodc.com.br

## O que tem no site

- **Dados**: as 331 unidades mapeadas, com operadora, cidade, tipo e situação; consumo de energia registrado na CCEE em 2025; emissão estimada de CO₂; e PUE/WUE quando a operadora divulga.
- **Mapa**: quantidade, consumo e emissão por estado.
- **Informativo**: o que é um data center, as métricas PUE, CUE e WUE, impactos socioambientais, regulamentação e transparência de dados, com as fontes citadas.
- **Sobre**: o trabalho, o método e as autoras.

## De onde vêm os dados

A base foi montada cruzando três fontes públicas:

1. **Data Center Map** e **PeeringDB**: nome, endereço, operadora e situação de cada unidade.
2. **CCEE** (dados abertos de parcelas de carga): consumo de energia por CNPJ. Só cobre quem compra no mercado livre, então é uma parte do consumo real de cada data center, não o total.
3. **Electricity Maps**: intensidade de carbono por subsistema elétrico (Norte 154, Nordeste 40, Sudeste/Centro-Oeste 97 e Sul 90 gCO₂eq/kWh), usada para estimar a emissão de cada parcela de consumo.

PUE e WUE vieram de relatórios de sustentabilidade e ESG. Só três operadoras divulgam algum desses valores, e em geral como média do portfólio, não por unidade.

Algumas regras que o site segue:

- Quando a CCEE registra um campus inteiro numa parcela só, o consumo é guardado uma vez e todos os prédios do campus apontam para ele. Os totais não contam o mesmo campus duas vezes.
- Parcelas marcadas na planilha como "candidatas" (achadas na CCEE, mas sem confirmação de que são do data center) aparecem na tabela e ficam fora dos totais.
- Unidades com consumo, mas sem emissão na planilha, ficam sem emissão no site também. Assim, os totais batem com os da monografia (225.395 tCO₂eq).

## Como o projeto está organizado

```
index.html, styles.css, script.js   o site (HTML, CSS e JavaScript, sem framework)
img/                                fotos da página Sobre
src/worker.js                       Worker da Cloudflare: serve o site e a API
db/schema_datacenters.sql           estrutura do banco (SQLite / Cloudflare D1)
db/importar_csv.py                  converte a planilha em INSERTs
db/seed_datacenters.sql             dados gerados pelo script acima
wrangler.toml                       configuração do Worker e do banco
```

O site é uma página única que lê os dados de duas rotas, servidas pelo Worker a partir do banco D1:

- `GET /api/data-centers`: unidades, com o consumo e a emissão de cada uma
- `GET /api/indicadores`: PUE e WUE

As rotas só leem dados; não há como alterar o banco pelo site.

## Rodar localmente

Precisa de Node.js e Python 3.

```bash
# cria o banco local e carrega os dados (só na primeira vez)
npx wrangler d1 execute datacenters --local --file=./db/schema_datacenters.sql
npx wrangler d1 execute datacenters --local --file=./db/seed_datacenters.sql

# sobe o site em http://localhost:8787
npx wrangler dev --local
```

## Atualizar os dados

A fonte dos dados é uma planilha exportada em CSV. Para gerar o seed de novo:

```bash
python db/importar_csv.py "caminho/da/planilha.csv" > db/seed_datacenters.sql
```

O script também corrige problemas conhecidos da planilha: coordenadas com separador de milhar, CEP sem zero à esquerda, nomes de operadora escritos de jeitos diferentes, nomes crus da CCEE e grafia de cidades. As listas de correção estão no começo do arquivo.

O seed só tem `INSERT`. Para recarregar um banco que já tem dados, apague antes as tabelas na ordem `indicador`, `data_center`, `consumo`, `operador` e depois rode o seed.

## Limitações

- O consumo da CCEE cobre só o mercado livre. Data centers que compram energia da distribuidora não aparecem com consumo.
- Nenhuma operadora divulga PUE ou WUE por unidade no Brasil; os valores do site são, em geral, médias da operadora.
- As fontes de mapeamento são de cadastro voluntário, então a contagem de unidades é um piso, não o total do país.

Encontrou um erro ou conhece um relatório que deveria estar aqui? Abra uma issue.
