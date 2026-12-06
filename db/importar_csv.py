"""Converte a planilha de data centers (CSV) nos INSERTs do banco D1.

Uso:
    python db/importar_csv.py "caminho/da/planilha.csv"  > db/seed_datacenters.sql

Depois:
    npx wrangler d1 execute datacenters --local  --file=./db/seed_datacenters.sql
    npx wrangler d1 execute datacenters --remote --file=./db/seed_datacenters.sql

O que o script corrige na planilha:
  - latitude/longitude com separador de milhar ("-19.931.735" -> -19.931735);
  - CEP sem o zero à esquerda ("5707001" -> "05707001"); CEP incompleto vira vazio;
  - decimais com vírgula ("1,42") ou zero à esquerda ("02.02");
  - consumo de campus repetido em várias linhas: vira UMA linha em `consumo`,
    e todas as unidades do campus apontam para ela;
  - PUE/WUE repetido em todas as unidades de uma operadora: vira UM indicador
    da operadora ("media_do_portfolio"); valor que aparece em uma unidade só
    vira indicador "especifico" daquela unidade;
  - UFs erradas conhecidas (ver CORRIGIR_UF).
"""
import csv, json, re, sys
from collections import OrderedDict, defaultdict

ANO_CONSUMO = 2025

# Fator de emissão por região, em tCO2/MWh (= g/kWh / 1000), Electricity Maps.
# A planilha usa 97 g/kWh para o Sudeste também (Sudeste e Centro-Oeste são o
# mesmo submercado do sistema elétrico).
FATOR = {'Norte': 0.154, 'Nordeste': 0.040, 'Centro-Oeste': 0.097, 'Sudeste': 0.097, 'Sul': 0.090}
UF_REGIAO = {**dict.fromkeys('AC AM AP PA RO RR TO'.split(), 'Norte'),
             **dict.fromkeys('AL BA CE MA PB PE PI RN SE'.split(), 'Nordeste'),
             **dict.fromkeys('DF GO MT MS'.split(), 'Centro-Oeste'),
             **dict.fromkeys('ES MG RJ SP'.split(), 'Sudeste'),
             **dict.fromkeys('PR RS SC'.split(), 'Sul')}
# Centro aproximado de cada UF (lat, lon): usado só para escolher onde vai a
# vírgula decimal quando a coordenada veio com separador de milhar.
CENTRO_UF = {'AC': (-9, -70), 'AL': (-9.6, -36.5), 'AM': (-4, -63), 'AP': (1, -52), 'BA': (-12.5, -41.5),
             'CE': (-5, -39.5), 'DF': (-15.8, -47.9), 'ES': (-19.6, -40.5), 'GO': (-16, -49.5), 'MA': (-5, -45),
             'MG': (-18.5, -44.5), 'MS': (-20.5, -54.5), 'MT': (-13, -56), 'PA': (-4, -52.5), 'PB': (-7.2, -36.5),
             'PE': (-8.4, -37.5), 'PI': (-7, -42.5), 'PR': (-24.5, -51.5), 'RJ': (-22.3, -42.8), 'RN': (-5.8, -36.5),
             'RO': (-10.8, -63), 'RR': (2, -61.5), 'RS': (-29.8, -53), 'SC': (-27.3, -50.5), 'SE': (-10.6, -37.4),
             'SP': (-22.5, -48.5), 'TO': (-10, -48.3)}

# UFs erradas na planilha (unidade -> UF certa)
CORRIGIR_UF = {'RT-One Uberlândia': 'MG', 'Astella Curitiba': 'PR'}

# Nomes de operador que são a mesma empresa (nome na planilha -> nome padronizado)
OPERADOR = {
    'Ascenty Data Centers': 'Ascenty', 'Ascenty DataCenters e Telecom': 'Ascenty',
    'Equinix': 'Equinix', 'Equinix, Inc.': 'Equinix',
    'Cirion': 'Cirion', 'CIRION TECHNOLOGIES DO BRASIL LTDA': 'Cirion',
    'ODATA': 'ODATA', 'ODATA S.A.': 'ODATA', 'ODATA BRASIL LTDA': 'ODATA',
    'Scala Data Centers': 'Scala Data Centers', 'SCALA DATA CENTERS S.A.': 'Scala Data Centers',
    'Elea Data Centers': 'Elea Data Centers',
    'Takoda': 'Takoda', 'Takoda Data Centers': 'Takoda',
    'TIVIT': 'TIVIT', 'TIVIT INFRAESTRUTURA DE TECNOLOGIA S.A.': 'TIVIT',
    'Telxius Cable': 'Telxius',
    'A100 ROW SERVICOS DE DADOS BRASIL LTDA.': 'AWS (A100 Row)',
    'MICROSOFT 272945 BRASIL LTDA': 'Microsoft',
    'IBM BRASIL-INDUSTRIA MAQUINAS E SERVICOS LIMITADA': 'IBM',
    'KYNDRYL BRASIL SERVICOS LTDA.': 'Kyndryl',
    'ITAU UNIBANCO S.A.': 'Itaú Unibanco',
    'BANCO SANTANDER (BRASIL) S.A.': 'Santander',
    'LWSA S/A': 'Locaweb', 'Locaweb S.A.': 'Locaweb',
    'DC MATRIX INTERNET LTDA': 'Matrix', 'MATRIX INTERNET S.A.': 'Matrix', 'Matrix Data Center S.A.': 'Matrix',
    'Telebrás - Telecomunicações Brasileiras S.A.': 'Telebras', 'Telebras': 'Telebras',
    'Prodest': 'Prodest',
    'SERVICO FEDERAL DE PROCESSAMENTO DE DADOS - SERPRO': 'Serpro', 'Serpro': 'Serpro',
    'DIGITAL DC BRASIL LTDA.': 'Vivo (Digital DC)', 'Vivo': 'Vivo (Digital DC)',
    'Softdados Telecomunicações': 'Softdados',
    'Telium Telecomunicações Ltda': 'Telium',
    'Ultranet Telecomunicações Ltda': 'Ultranet', 'Ultranet Telecom': 'Ultranet',
    'Constel': 'Constel', 'Constel Tecnologia LTDA': 'Constel',
    'OMID SOLUTIONS TECNOLOGIA LTDA': 'OMID Solutions',
}

TIPO = {
    'Data center corporativo': 'corporativo',
    'Não identificado': 'nao_identificado',
    'Projeto anunciado': 'nao_identificado',
    'Data center (o PeeringDB registra só o PIX dentro dele)': 'pix',
    'Data center (operador de colocation, nuvem ou cabo)': 'colocation',
    'Hyperscale': 'hyperscale',
    'Data center de operadora de telecom ou empresa': 'telecom',
    'Data center de provedor regional': 'provedor_regional',
    'Mineração de criptomoeda': 'cripto',
    'Órgão público': 'orgao_publico',
}
SITUACAO = {'Em operação': 'em_operacao', 'Em construção': 'em_construcao',
            'Projeto anunciado': 'projeto_anunciado', 'Não encontrado': 'nao_encontrado'}
ABRANGENCIA = {'prédio': 'predio', 'campus': 'campus', 'parcela de carga': 'parcela_de_carga'}


def num(s):
    s = (s or '').strip()
    if not s:
        return None
    return float(s.replace(',', '.'))


def coord(s, uf, eixo):
    """'-19.931.735' -> -19.931735. Escolhe a posição da vírgula pelo centro da UF."""
    s = (s or '').strip()
    if not s:
        return None
    neg = s.startswith('-')
    dig = re.sub(r'\D', '', s)
    if not dig:
        return None
    lo, hi = (-34, 6) if eixo == 'lat' else (-74, -34)
    alvo = CENTRO_UF.get(uf, (-15, -50))[0 if eixo == 'lat' else 1]
    cands = []
    for k in (1, 2):
        if len(dig) <= k:
            continue
        v = int(dig) / 10 ** (len(dig) - k)
        v = -v if neg else v
        if lo <= v <= hi:
            cands.append(v)
    if not cands:
        return None
    return round(min(cands, key=lambda v: abs(v - alvo)), 6)


def cep(s):
    d = re.sub(r'\D', '', s or '')
    if len(d) == 7:
        d = '0' + d
    return d if len(d) == 8 else None


def cnpjs(s):
    return [c.strip() for c in (s or '').split(';') if c.strip()]


def status(s):
    s = (s or '').strip()
    if s.startswith('encontrado'):
        return 'encontrado'
    if s.startswith('não encontrado'):
        return 'nao_publico'
    if s.startswith('incluído'):
        return 'incluido_em_campus'
    if s.startswith('não separável'):
        return 'nao_separavel'
    return None


def ano_fonte(s):
    m = re.search(r'(?:valor|portf[oó]lio)\s+(20\d\d)', s or '') or re.search(r'-(20\d\d)\.pdf', s or '')
    return int(m.group(1)) if m else None


def q(v):
    if v is None:
        return 'NULL'
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def main(path):
    with open(path, encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))

    # ---- operadores
    ops = OrderedDict()
    for r in rows:
        nome = OPERADOR.get(r['Operador'].strip(), r['Operador'].strip())
        r['_op'] = nome
        o = ops.setdefault(nome, {'razao': [], 'cnpjs': []})
        rs = r['razao_social'].strip()
        if rs and rs not in o['razao']:
            o['razao'].append(rs)
        for c in cnpjs(r['CNPJ']):
            if c not in o['cnpjs']:
                o['cnpjs'].append(c)
    op_id = {n: i for i, n in enumerate(ops, 1)}

    # ---- consumo: uma linha por medição (mesmo CNPJ + mesmo valor = mesma medição)
    cons, cons_key, por_unidade = [], {}, {}
    for r in rows:
        gwh = num(r['consumo_energia_gwh_2025'])
        r['uf_ok'] = CORRIGIR_UF.get(r['Unidade'].strip(), r['UF'].strip())
        if gwh is None:
            continue
        key = (r['CNPJ'].strip(), gwh)
        if key not in cons_key:
            reg = UF_REGIAO.get(r['uf_ok'])
            # Sem emissão na planilha (mas com consumo) = sem fator: o banco não estima,
            # para os totais baterem com os da monografia.
            sem_emissao = gwh > 0 and not r.get('Emissão CO² (tCO₂eq)', '').strip()
            cons.append({'id': len(cons) + 1, 'gwh': gwh,
                         'abr': ABRANGENCIA.get(r['energia_nivel'].strip(), 'parcela_de_carga'),
                         'fator': None if sem_emissao else FATOR.get(reg), 'cnpj': cnpjs(r['CNPJ']) or None,
                         'obs': r['energia_status'].strip() or None,
                         # "não (candidato)" = a parcela da CCEE pode não ser do data center; fica fora dos totais
                         'val': 0 if r.get('somar_energia', '').strip() == 'não (candidato)' else 1})
            cons_key[key] = len(cons)
        por_unidade[r['Unidade'].strip()] = cons_key[key]

    # ---- data centers
    dcs = []
    for i, r in enumerate(rows, 1):
        uf = r['uf_ok'] or None
        st = status(r['energia_status'])
        cid = por_unidade.get(r['Unidade'].strip())
        if cid is None and st == 'incluido_em_campus':
            m = re.search(r"linha '([^']+)'", r['energia_status'])
            cid = por_unidade.get(m.group(1)) if m else None
        fontes = [x.strip() for x in r['fontes_que_listam'].split(';') if x.strip()]
        dcs.append({'id': i, 'unidade': r['Unidade'].strip(), 'op': op_id[r['_op']],
                    'tipo': TIPO.get(r['Categoria'].strip(), 'nao_identificado'),
                    'sit': SITUACAO[r['Situação'].strip()], 'fontes': fontes or None,
                    'cidade': r['Cidade'].strip() or None, 'uf': uf, 'cep': cep(r['CEP']),
                    'lat': coord(r['lat'], uf, 'lat'), 'lon': coord(r['lon'], uf, 'lon'),
                    'st': st, 'cid': cid})

    # ---- indicadores PUE/WUE
    grupos = defaultdict(list)  # (operador, tipo, valor, fonte) -> [dc ids]
    for r, d in zip(rows, dcs):
        for tipo, col_v, col_f in (('PUE', 'PUE', 'Fonte PUE'), ('WUE', 'WUE', 'Fonte WUE')):
            v = num(r[col_v])
            if v:
                grupos[(d['op'], tipo, v, r[col_f].strip())].append(d['id'])
    inds = []
    for (op, tipo, v, fonte), ids in grupos.items():
        portfolio = len(ids) > 1 or 'portf' in fonte.lower()
        inds.append({'id': len(inds) + 1, 'tipo': tipo, 'valor': v, 'ano': ano_fonte(fonte),
                     'op': op if portfolio else None, 'dc': None if portfolio else ids[0],
                     'nat': 'media_do_portfolio' if portfolio else 'especifico', 'fonte': fonte or None})

    # ---- SQL
    out = ['-- Gerado por db/importar_csv.py a partir da planilha. Não editar à mão.', 'PRAGMA foreign_keys = ON;']
    for n, o in ops.items():
        out.append('INSERT INTO operador (id, nome, razao_social, cnpjs) VALUES (%s, %s, %s, %s);' % (
            op_id[n], q(n), q('; '.join(o['razao']) or None), q(json.dumps(o['cnpjs'], ensure_ascii=False) if o['cnpjs'] else None)))
    for c in cons:
        out.append('INSERT INTO consumo (id, ano, energia_gwh, abrangencia, fator_emissao, cnpj_ccee, fonte, observacao, validado) '
                   'VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s);' % (
                       c['id'], ANO_CONSUMO, q(c['gwh']), q(c['abr']), q(c['fator']),
                       q(json.dumps(c['cnpj'], ensure_ascii=False) if c['cnpj'] else None), q('CCEE'), q(c['obs']), c['val']))
    for d in dcs:
        out.append('INSERT INTO data_center (id, unidade, operador_id, tipo, situacao, fontes_que_listam, cidade, uf, cep, '
                   'latitude, longitude, status_energia, consumo_id) VALUES (%s);' % ', '.join(q(x) for x in (
                       d['id'], d['unidade'], d['op'], d['tipo'], d['sit'],
                       json.dumps(d['fontes'], ensure_ascii=False) if d['fontes'] else None,
                       d['cidade'], d['uf'], d['cep'], d['lat'], d['lon'], d['st'], d['cid'])))
    for x in inds:
        out.append('INSERT INTO indicador (id, tipo, valor, ano_referencia, operador_id, data_center_id, natureza, fonte) '
                   'VALUES (%s);' % ', '.join(q(v) for v in (
                       x['id'], x['tipo'], x['valor'], x['ano'], x['op'], x['dc'], x['nat'], x['fonte'])))
    sys.stdout.reconfigure(encoding='utf-8')
    print('\n'.join(out))
    print('-- %d operadores, %d medições de consumo, %d data centers, %d indicadores' % (
        len(ops), len(cons), len(dcs), len(inds)), file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1])
