"""Valida os 44 contratos e seus exemplos. Nenhuma requisição é enviada."""
from collections import Counter
from copy import deepcopy
from datetime import datetime
import json
import unicodedata
import yaml
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from jsonschema import FormatChecker
from openapi_schema_validator import OAS31Validator
from openapi_spec_validator import validate

spec = json.loads(Path(__file__).with_name("openapi.json").read_text())
yaml_spec = yaml.safe_load(Path(__file__).with_name("openapi.yaml").read_text())
assert yaml_spec == spec, "JSON e YAML divergiram"
validate(spec)
validate(yaml_spec)
ops = {}
counts = Counter()


def resolve(part):
    if "$ref" in part:
        return spec["components"]["responses"][part["$ref"].split("/")[-1]]
    return part


def check(schema, value, category="exemplos", valid=True):
    validator = OAS31Validator(
        {"components": spec["components"], **schema}, format_checker=FormatChecker()
    )
    if valid:
        validator.validate(value)
    elif validator.is_valid(value):
        raise AssertionError(f"Exemplo indevido aceito em {category}")
    counts[category] += 1


for path, methods in spec["paths"].items():
    for method, op in methods.items():
        key = op["x-caso"]
        assert key not in ops, key
        ops[key] = op
        assert all(("Csrf" in s) == (method != "get") for s in op["security"])
        for param in op.get("parameters", []):
            check(param["schema"], param["example"])
        for block in [op.get("requestBody", {}), *op["responses"].values()]:
            block = resolve(block)
            for header in block.get("headers", {}).values():
                check(header["schema"], header["example"])
            for content in block.get("content", {}).values():
                for sample in content.get("examples", {}).values():
                    check(content["schema"], sample["value"])

expected = set("ID01 ID04 ID05 ID08 ID09 ID10 ID11 CR01 CR02".split())
expected.update(f"S{i:02d}" for i in range(1, 30) if i != 25)
expected.update("IN01 AP1 AP2 OP1 OP2 OP3 OP4".split())
assert set(ops) == expected
assert len(spec["paths"]) == 41
assert sum(op.get("x-cliente-web", True) for op in ops.values()) == 40
assert len({op["operationId"] for op in ops.values()}) == len(expected)


def mutate(case, change, status=None, sample=None, valid=False):
    op = ops[case]
    part = resolve(op["responses"][status]) if status else op["requestBody"]
    media = next(iter(part["content"].values()))
    examples = media["examples"]
    value = deepcopy(examples[sample or next(iter(examples))]["value"])
    change(value)
    check(media["schema"], value, "limites válidos" if valid else "rejeições", valid)


for field, value in {
    "risco": "MEDIO", "minuta": {"valorCentavos": 2400000, "parcelas": 24, "taxaMensal": "0.01"},
    "observacaoAuditoria": "Teste", "rendaDeclaradaCentavos": 400000, "cpf": "12345678909",
}.items():
    mutate("S03", lambda d: d.update({field: value}), "200", "titular")
for field in ("cpf", "rendaDeclaradaCentavos", "rendaComprovadaCentavos"):
    raw = "12345678909" if field == "cpf" else 400000
    mutate("S04", lambda d: d["itens"][0].update({field: raw}), "200")
for rate in [1, "0.1001", "1%", "1e-2", "-0.1", "0.01000", "0.11", "1", "0,01"]:
    mutate("S20", lambda d: d.update(taxaMensal=rate))
for rate in ["0", "0.10", "0.008", "0.0125", "0.1000"]:
    mutate("S20", lambda d: d.update(taxaMensal=rate), valid=True)
for income in [0, -1, 100000001]:
    mutate("S01", lambda d: d.update(rendaDeclaradaCentavos=income))
for fields in [{"parcelas": 5}, {"valorCentavos": 5000001}, {"parcelas": 6.1}, {"finalidade": "  "}]:
    mutate("CR02", lambda d: d.update(fields))
for case in "S05 S06 S07 S10 S11 S13 S18 S19 S20 S21 S22 S23 S24".split():
    mutate(case, lambda d: d.pop("versao"))
mutate("ID01", lambda d: d.update(perfil="ANALISTA"))
mutate("S01", lambda d: d.pop("novaSimulacao"), "409", "CATALOGO_ALTERADO")
mutate("S12", lambda d: d.update(itemId="51"), sample="inicial")
mutate("S14", lambda d: d.update(referencias=["a", "b", "c", "d"]))
mutate("S14", lambda d: d.update(referencias=["a", "a"]))
mutate("S20", lambda d: d.update(versoesDocumentoIds=["81", "81"]))
mutate("S20", lambda d: d.update(mensagemAoCliente="   "))
mutate("S20", lambda d: d.update(mensagemAoCliente=None))
mutate("S20", lambda d: d.update(mensagemAoCliente="Valor ajustado."), valid=True)
mutate("S20", lambda d: d.pop("mensagemAoCliente"), sample="comMensagem", valid=True)
mutate("S21", lambda d: d.update(versoesDocumentoIds=[]), sample="documental")
mutate("S23", lambda d: d.update(taxaMensal="0"))
# Distinção entre os caminhos versionados e os de infraestrutura.
technical = {"OP1": "/api/saude", "OP2": "/api/docs",
             "OP3": "/api/docs/openapi.json", "OP4": "/api/docs/openapi.yaml"}
last = dict(technical, AP1="/api/v1/contexto", AP2="/api/v1/analistas/ativos",
            IN01="/api/v1/indicadores")
for path, methods in spec["paths"].items():
    for method, op in methods.items():
        case = op["x-caso"]
        base = op.get("servers", spec["servers"])[0]["url"]
        assert base == ("/api" if case in technical else "/api/v1")
        if case not in last:
            continue
        assert base + path == last[case] and method == "get"
        assert "requestBody" not in op
        assert op.get("x-cliente-web", True) == (case not in technical)
        if case not in ("OP1", "AP1"):
            assert op["security"] == [{"Sessao": []}]
            assert {"401", "403"} <= op["responses"].keys()
        for response in op["responses"].values():
            assert resolve(response)["headers"]["Cache-Control"]["example"] == "no-store"

assert ops["OP1"]["security"] == [] and ops["OP1"]["x-rede"] == "interna"
assert set(ops["OP1"]["responses"]) == {"200", "503"}
assert {} in ops["AP1"]["security"]
for key, mime in [("OP2", "text/html"), ("OP3", "application/json"), ("OP4", "application/yaml")]:
    assert list(ops[key]["responses"]["200"]["content"]) == [mime]
for key, value in [("OP3", spec), ("OP4", Path(__file__).with_name("openapi.yaml").read_text())]:
    content = ops[key]["responses"]["200"]["content"]
    check(next(iter(content.values()))["schema"], value, "representações")

def success(case, name):
    return ops[case]["responses"]["200"]["content"]["application/json"]["examples"][name]["value"]


assert success("AP1", "visitante")["usuario"] is None
assert success("AP1", "analistaPrimeiroAcesso")["usuario"]["configurarPergunta"]
assert len({row["id"] for row in success("AP2", "equipe")["itens"]}) == 2
mutate("AP1", lambda d: d.update(accessToken="restrito"), "200", "visitante")
mutate("AP1", lambda d: d.pop("csrfToken"), "200", "visitante")
mutate("AP1", lambda d: d["perguntas"][0].update(resposta="restrita"), "200", "visitante")
mutate("AP1", lambda d: d["usuario"].update(configurarPergunta=True), "200", "cliente")
for key in ["email", "cpf", "authId"]:
    mutate("AP2", lambda d: d["itens"][0].update({key: "restrito"}), "200")
mutate("OP1", lambda d: d.update(host="interno"), "200")
mutate("OP1", lambda d: d.update(pronta=False), "200")
mutate("OP1", lambda d: d.update(trace="interno"), "503")

assert {p["name"] for p in ops["IN01"]["parameters"] if p["required"]} == {"inicio", "fim"}
for field in ["cpf", "rendaDeclaradaCentavos", "solicitacoes"]:
    mutate("IN01", lambda d: d.update({field: "restrito"}), "200")
mutate("IN01", lambda d: d["periodo"].update(fim="2026-02-30"), "200")
mutate("IN01", lambda d: d["taxaAprovacao"].update(decisoes=0), "200")
mutate("IN01", lambda d: d["tempoMedioAnalise"].update(medicoesValidas=0), "200")
mutate("IN01", lambda d: d.update(volumeSolicitadoCentavos=0.01), "200")
mutate("IN01", lambda d: d.update(medicoesIncompletas=-1), "200")

# Testar relações entre campos que o esquema individual não expressa.
expected_display = {
    "seisPedidos": (75, 1500), "medicaoIncompleta": (75, 1400),
    "semDecisoes": (None, None), "apenasReprovacao": (0, 0),
    "semTempoValido": (75, None), "decisaoDeOutroMesDeEnvio": (100, 1800),
    "periodoVazio": (None, None),
}
for name, display in expected_display.items():
    values = success("IN01", name)
    assert values["periodo"]["inicio"] <= values["periodo"]["fim"]
    assert sum(values["solicitacoesPorModalidade"].values()) == values["quantidadeSolicitada"]
    rate, time = values["taxaAprovacao"], values["tempoMedioAnalise"]
    decisions = rate["decisoes"] if rate else 0
    measured = time["medicoesValidas"] if time else 0
    assert decisions == measured + values["medicoesIncompletas"]
    assert not rate or rate["aprovacoes"] <= decisions
    pct = (Decimal(rate["aprovacoes"] * 100) / decisions).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if rate else None
    seconds = (Decimal(time["totalAtivoMs"]) / (measured * 1000)).quantize(Decimal("1"), rounding=ROUND_HALF_UP) if time else None
    assert (pct, seconds) == display
    counts["cenários do painel"] += 1
assert success("IN01", "seisPedidos")["volumeSolicitadoCentavos"] == 15_000_000
assert success("IN01", "seisPedidos")["volumeAprovadoCentavos"] == 7_200_000
assert success("IN01", "decisaoDeOutroMesDeEnvio")["volumeSolicitadoCentavos"] == 0
# A1 a A6 · verificar o contrato publicado, sem simular um backend já implementado.
schemas = spec["components"]["schemas"]


def entrada(case):
    ref = ops[case]["requestBody"]["content"]["application/json"]["schema"]["$ref"]
    return schemas[ref.split("/")[-1]]["properties"]


def codigos(case, status):
    media = resolve(ops[case]["responses"][status])["content"]["application/json"]
    return set(media["schema"]["allOf"][1]["properties"]["codigo"]["enum"])


def requisito(grupo, condicao, contexto):
    assert condicao, (grupo, contexto)
    counts[grupo] += 1


for case, name, field in [("ID09", "IniciarRecuperacaoSaida", "tentativa"),
                          ("ID10", "ValidarRespostaRecuperacaoSaida", "autorizacao")]:
    saida = schemas[name]
    requisito("A1", field in saida["required"] and not saida["properties"][field].get("writeOnly"), field)
    requisito("A1", entrada("ID11")[field]["writeOnly"], field)
    mutate(case, lambda d: d.pop(field), "200")
    mutate("ID11", lambda d: d.pop(field))
requisito("A1", entrada("ID10")["tentativa"]["writeOnly"], "ID10")
mutate("ID11", lambda d: d.update(tentativa=success("ID09", "padrao")["tentativa"],
                                autorizacao=success("ID10", "padrao")["autorizacao"]), valid=True)

for key in ("titular", "responsavel"):
    mutate("S03", lambda d: d.update(rendaComprovadaMascarada=None), "200", key, valid=True)
    mutate("S03", lambda d: d.update(rendaComprovadaMascarada="R$ ••••,••"), "200", key, valid=True)
    mutate("S03", lambda d: d.update(rendaComprovadaCentavos=390000), "200", key)
for field in ("conferencia", "justificativa"):
    mutate("S03", lambda d: d.update({field: None}), "200", "titular")
for field in ("CPF", "RENDA_DECLARADA", "RENDA_COMPROVADA"):
    for actor in ("TITULAR", "RESPONSAVEL"):
        requisito("A2", field in ops["S26"]["x-campos-por-visao"][actor], actor)
    requisito("A2", success("S26", field)["campo"] == field, field)
requisito("A2", codigos("S26", "409") == {"SEM_RENDA_COMPROVADA"}, "S26")
mutate("S26", lambda d: d.update(cpf="12345678909"), "200", "RENDA_COMPROVADA")

for case, esperado in {
    "S05": ["ESTADO_INVALIDO", "RESPONSAVEL_DEFINIDO", "VERSAO_DESATUALIZADA"],
    "S20": ["ESTADO_INVALIDO", "VERSAO_DESATUALIZADA"],
    "S23": ["PROPOSTA_VENCIDA", "ESTADO_INVALIDO", "VERSAO_DESATUALIZADA", "DADOS_DIVERGENTES"],
    "S24": ["PROPOSTA_VENCIDA", "ESTADO_INVALIDO", "VERSAO_DESATUALIZADA"],
}.items():
    requisito("A3", ops[case]["x-prioridade-409"] == esperado and
              set(esperado) == codigos(case, "409"), case)
requisito("A3", ops["S05"]["x-releitura"] == "S04", "fila")
ordem = spec["x-ordem-validacao"]
requisito("A3", ordem.index("SESSAO") < ordem.index("ORIGEM_CSRF") < ordem.index("ACESSO")
          < ordem.index("CAMPOS") < ordem.index("REPETICAO") < ordem.index("ESTADO_VERSAO")
          < ordem.index("NEGOCIO"), ordem)

visitantes = set("ID01 ID04 ID09 ID10 ID11".split())
for case in visitantes:
    requisito("A4", ops[case]["security"] == [{"PreSessao": [], "Csrf": []}], case)
    requisito("A4", codigos(case, "403") == {"CSRF_INVALIDO"}, case)
    conflito = resolve(ops[case]["responses"]["409"])
    requisito("A4", "SESSAO_ATIVA" in codigos(case, "409") and
              "Set-Cookie" not in conflito["headers"], case)
requisito("A4", "CADASTRO_INDISPONIVEL" in codigos("ID01", "409"), "cadastro")
requisito("A4", {c for c, o in ops.items() if "409" in o["responses"] and
          "SESSAO_ATIVA" in codigos(c, "409")} == visitantes, "escopo")
requisito("A4", {"Sessao": [], "Csrf": []} in ops["ID08"]["security"] and
          {"PreSessao": [], "Csrf": []} in ops["ID08"]["security"], "saída idempotente")


def normalizar(prop, raw):
    regra = prop["x-normalizacao"]
    s = raw
    for passo in regra["passos"]:
        if passo == "LF":
            s = s.replace("\r\n", "\n").replace("\r", "\n")
        elif passo == "NFC":
            s = unicodedata.normalize("NFC", s)
        elif passo == "APARAR":
            s = s.strip()
        elif passo == "MINUSCULAS":
            s = s.lower()
        elif passo == "ESPACOS":
            s = " ".join(s.split())
        else:
            raise ValueError(passo)
    return s


for cases, field, raw, normalized in [
    ("ID01 ID04 ID09", "email", " CLIENTE@example.test ", "cliente@example.test"),
    ("ID01 ID05 ID10", "resposta", "  Meu   FILME com Cafe\u0301! ", "meu filme com café!"),
    ("CR02 S01", "finalidade", " Reparo\r\nurgente ", "Reparo\nurgente"),
    ("S16", "mensagem", "e\u0301" * 1000, "é" * 1000),
]:
    for case in cases.split():
        prop = entrada(case)[field]
        check(prop, raw, "A5")
        requisito("A5", normalizar(prop, raw) == normalized, case)
        final = prop["x-normalizacao"]["schema"]
        check(final, normalized, "A5")
        check(final, "a" * (final["maxLength"] + 1), "A5", valid=False)
        check(final, normalizar(prop, "   "), "A5", valid=False)
requisito("A5", normalizar(entrada("ID10")["resposta"], "café") != "cafe", "acento")
for case, field in [("ID01", "nome"), ("S11", "justificativa"), ("S20", "mensagemAoCliente"), ("S21", "mensagemAoCliente"),
                    ("S21", "observacaoAuditoria"), ("S22", "motivo"), ("S24", "motivo"),
                    ("S29", "observacaoAuditoria")]:
    regra = entrada(case)[field]["x-normalizacao"]
    requisito("A5", regra["schema"]["maxLength"] == (150 if field == "nome" else 1000), field)
for item in entrada("S13")["itens"]["items"]["oneOf"]:
    for field in {"instrucao", "descricao"} & item["properties"].keys():
        requisito("A5", item["properties"][field]["x-normalizacao"]["schema"]["maxLength"] == 1000, field)

for case, field, minimum in [("ID01", "senha", 15), ("ID04", "senha", 1),
                             ("ID11", "novaSenha", 15), ("ID11", "confirmacaoSenha", 15)]:
    prop = entrada(case)[field]
    requisito("A6", prop["minLength"] == minimum and prop["maxLength"] == 72 and
              prop["x-maxBytesUtf8"] == 72 and "x-normalizacao" not in prop and prop["writeOnly"], field)
    for value, valid in [("a" * minimum, True), ("a" * (minimum - 1), False),
                         ("a" * 72, True), ("a" * 73, False), ("é" * 36, True),
                         ("é" * 36 + "a", False), ("🔓" * 18, True), ("🔓" * 18 + "a", False)]:
        aceita = OAS31Validator(prop).is_valid(value) and len(value.encode("utf-8")) <= prop["x-maxBytesUtf8"]
        requisito("A6", aceita == valid, (case, field, len(value)))
    requisito("A6", "CAMPO_INVALIDO" in codigos(case, "422"), case)

# A7 a A12 e S28 · decisões do ticket P1.
def instante(texto):
    return datetime.fromisoformat(texto.replace("Z", "+00:00"))


def duracao_ms(inicio, fim):
    return int((instante(fim) - instante(inicio)).total_seconds() * 1000)


def textos(case):
    return " ".join([ops[case]["description"], *ops[case]["x-regras"]])



# A7 · o total é calculado no servidor e já inclui o intervalo aberto.
for name in ("Relogio", "PausarAnaliseSaida", "RetomarAnaliseSaida"):
    texto = schemas[name]["properties"]["tempoAtivoMs"].get("description", "")
    requisito("A7", "instante da resposta" in texto and "intervalo aberto" in texto, name)
primeiro = success("S08", "padrao")
fechado = duracao_ms(primeiro["intervalo"]["iniciadoEm"], primeiro["intervalo"]["encerradoEm"])
requisito("A7", primeiro["tempoAtivoMs"] == fechado == 720_000, "S08")
requisito("A7", success("S09", "padrao")["tempoAtivoMs"] == fechado, "S09 no instante da retomada")
relogio = success("S03", "responsavel")["relogio"]
requisito("A7", relogio["ultimoIntervalo"] == success("S09", "padrao")["intervalo"], "S03 continua S09")
lido_em = "2026-12-17T12:50:00.000Z"
requisito("A7", relogio["tempoAtivoMs"] ==
          fechado + duracao_ms(relogio["ultimoIntervalo"]["iniciadoEm"], lido_em) == 1_200_000, "S03")

# A8 · o motivo do titular aparece somente na trilha interna.
for case in ("S22", "S24", "S28"):
    requisito("A8", "observacaoAuditoria" in textos(case) and "motivo" in textos(case), case)
desistencia = success("S28", "desistencia")
evento = desistencia["eventos"]["itens"][-1]
pedido = ops["S22"]["requestBody"]["content"]["application/json"]["examples"]["padrao"]["value"]
requisito("A8", evento["observacaoAuditoria"] == pedido["motivo"], "motivo de S22")
requisito("A8", (evento["novoStatus"], evento["tipoAutor"], evento["perfilAutor"]) ==
          ("CANCELADA", "USUARIO", "CLIENTE"), "autoria")
requisito("A8", evento["versaoPedido"] == success("S22", "padrao")["versao"], "versão")
requisito("A8", evento["mensagemAoCliente"] is None and desistencia["decisao"] is None, "sem decisão")
mutate("S03", lambda d: d["cronologia"][-1].update(observacaoAuditoria="Teste"), "200", "titular")

# A9 · até 18 dígitos, sempre dentro da faixa bigint.
PADRAO_ID = "^[1-9][0-9]{0,17}$"


def esquemas_de_id(node):
    if isinstance(node, dict):
        if str(node.get("pattern", "")).startswith("^[1-9][0-9]"):
            yield node
        for child in node.values():
            yield from esquemas_de_id(child)
    elif isinstance(node, list):
        for child in node:
            yield from esquemas_de_id(child)


ids = list(esquemas_de_id({"paths": spec["paths"], "components": spec["components"]}))
requisito("A9", len(ids) == 80 and {item["pattern"] for item in ids} == {PADRAO_ID}, "padrão único")
requisito("A9", "[0-9]{0,18}" not in json.dumps(spec), "padrão anterior")
for raw, valid in [("1", True), ("1042", True), ("9" * 18, True), ("1" + "0" * 18, False),
                   ("9223372036854775807", False), ("9" * 19, False), ("0", False),
                   ("01", False), ("-1", False), ("1.0", False), ("abc", False), ("", False)]:
    check(ids[0], raw, "A9", valid)
requisito("A9", int("9" * 18) <= 2**63 - 1, "bigint")

# A10 · 404 para ID no caminho, 422 para consulta, 400 somente com corpo.
for case, op in ops.items():
    parametros = op.get("parameters", [])
    no_caminho = [p for p in parametros if p["in"] == "path"]
    na_consulta = [p for p in parametros if p["in"] == "query"]
    for param in no_caminho:
        requisito("A10", param["schema"]["pattern"] == PADRAO_ID and
                  "404 NAO_ENCONTRADO" in param.get("description", ""), (case, param["name"]))
    if no_caminho:
        requisito("A10", codigos(case, "404") == {"NAO_ENCONTRADO"}, case)
    if "requestBody" not in op:
        requisito("A10", "400" not in op["responses"], case)
        requisito("A10", ("422" in op["responses"]) == bool(na_consulta), case)
for case in ("S02", "S04", "S15", "S28"):
    requisito("A10", "CAMPO_INVALIDO" in codigos(case, "422"), case)
requisito("A10", resolve(ops["IN01"]["responses"]["422"])["content"]["application/json"]["schema"]
          ["allOf"][1]["properties"]["codigo"]["const"] == "PERIODO_INVALIDO", "IN01")
for param in ops["S02"]["parameters"]:
    check(param["schema"], 0, "A10", valid=False)
    check(param["schema"], 101, "A10", valid=param["name"] == "pagina")
precedencia = " ".join(spec["x-precedencia"])
requisito("A10", "404 NAO_ENCONTRADO" in precedencia and "422 CAMPO_INVALIDO" in precedencia, "precedência")

# A11 · o proxy pode recusar o corpo antes da API.
recusa = resolve(ops["S12"]["responses"]["413"])
requisito("A11", codigos("S12", "413") == {"ARQUIVO_GRANDE"}, "resposta da API")
requisito("A11", all(t in recusa["description"] for t in ("ARQUIVO_GRANDE", "proxy", "sem JSON", "status")), "descrição")
requisito("A11", "sem JSON" in textos("S12"), "regra")

# S28 · S20 não recebe observação interna, então a aprovação não a exibe.
requisito("S28", "observacaoAuditoria" not in entrada("S20"), "entrada")
for name in ops["S28"]["responses"]["200"]["content"]["application/json"]["examples"]:
    for evento in success("S28", name)["eventos"]["itens"]:
        if evento["novoStatus"] == "APROVADA":
            requisito("S28", evento["observacaoAuditoria"] is None, name)

# O2 a O6, O8 e S03 · decisões do ticket P2, contrato 1.0.4.
# O1, O7 e O9 foram descartados e não alteram o contrato.

# O6 · S27 abre o arquivo na aba, com nome gerado pela API. S12 é um formulário.
abertura = ops["S27"]["responses"]["200"]["headers"]
disposicao = abertura.get("Content-Disposition", {})
requisito("O6", disposicao.get("required") is True, "Content-Disposition obrigatório")
for valor, valido in [('inline; filename="pedido-1042-arquivo-66.pdf"', True),
                      ('inline; filename="pedido-1-arquivo-2.jpg"', True),
                      ('inline; filename="pedido-1-arquivo-2.png"', True),
                      ('attachment; filename="pedido-1042-arquivo-66.pdf"', False),
                      ('inline; filename="holerite-novembro.pdf"', False),
                      ('inline; filename="pedido-1042-arquivo-66.exe"', False),
                      ("inline", False)]:
    check(disposicao.get("schema", {}), valor, "O6", valido)
farejo = abertura.get("X-Content-Type-Options", {})
requisito("O6", farejo.get("required") is True and
          farejo.get("schema", {}).get("const") == "nosniff", "X-Content-Type-Options")
requisito("O6", "inline" in textos("S27") and "nosniff" in textos("S27"), "regra de S27")
requisito("O6", "FormData" in textos("S12"), "regra de S12")

# S03 · o nome exibido nas telas vem do nome informado no envio.
arquivo = schemas["ArquivoConfirmado"]
nome = arquivo["properties"].get("nomeOriginal", {})
requisito("S03", "nomeOriginal" in arquivo["required"], "obrigatório")
for valor, valido in [("rg-frente.jpg", True), ("holerite novembro v2.pdf", True), ("a" * 255, True),
                      ("a" * 256, False), ("", False), ("   ", False),
                      ("pasta/rg.jpg", False), ("pasta\\rg.jpg", False)]:
    check(nome, valor, "S03", valido)


def primeiro_arquivo(detalhe):
    return detalhe["documentos"][0]["versoes"][0]["arquivos"][0]


for visao in ("titular", "responsavel"):
    mutate("S03", lambda d: primeiro_arquivo(d).pop("nomeOriginal", None), "200", visao)

# O8 · um formato para o caminho do campo e uma lista fechada de códigos por campo.
erro_campo = schemas["Erro"]["properties"]["erros"]["items"]["properties"]
for valor, valido in [("parcelas", True), ("pagina", True), ("identidade.tipo", True),
                      ("identidade.referencias[0]", True), ("itens[12].instrucao", True),
                      ("/identidade/referencias/0", False), ("identidade.referencias.0", False),
                      ("referencias[01]", False), ("referencias[-1]", False),
                      ("identidade..tipo", False), (".tipo", False), ("nome completo", False),
                      ("", False)]:
    check(erro_campo["campo"], valor, "O8", valido)
requisito("O8", set(erro_campo["codigo"].get("enum", [])) ==
          {"CAMPO_INVALIDO", "FORA_DA_FAIXA", "SENHA_EXCEDE_BYTES", "REFERENCIA_EXPIRADA"}, "códigos")

# O3 · o catálogo só anuncia limites que a simulação e o envio aceitam.
modalidade = schemas["ListarModalidadesVigentesSaida"]["properties"]["itens"]["items"]["properties"]
for origem in ("CR02", "S01"):
    for campos, base in [(("valorMinCentavos", "valorMaxCentavos"), "valorCentavos"),
                         (("parcelasMin", "parcelasMax"), "parcelas")]:
        faixa = entrada(origem)[base]
        for campo in campos:
            requisito("O3", (modalidade[campo]["minimum"], modalidade[campo].get("maximum")) ==
                      (faixa["minimum"], faixa["maximum"]), (origem, campo))
for campo, valor in [("valorMinCentavos", 99_999), ("valorMaxCentavos", 5_000_001),
                     ("parcelasMin", 5), ("parcelasMax", 49)]:
    mutate("CR01", lambda d: d["itens"][0].update({campo: valor}), "200", "vigentes")

# O2 · o cliente sempre configura a pergunta no cadastro, como em AP1.
mutate("ID04", lambda d: d.update(perfil="CLIENTE", configurarPergunta=True), "200")
mutate("ID04", lambda d: d.update(perfil="ANALISTA", configurarPergunta=True), "200", valid=True)
mutate("ID04", lambda d: d.update(perfil="CLIENTE", configurarPergunta=False), "200", valid=True)

# O5 · sem chave de repetição, consultar antes de reenviar.
for case, consulta in [("S16", "S15"), ("S29", "S28"), ("ID01", "ID04")]:
    requisito("O5", "resposta perdida" in textos(case).lower() and consulta in textos(case), case)

# O4 · a v1 evolui por acréscimo e os esquemas continuam estritos.
compatibilidade = " ".join(spec.get("x-compatibilidade", []))
requisito("O4", all(t in compatibilidade for t in
                    ("campos", "códigos", "duas publicações", "additionalProperties")), "regra")
for name, schema in schemas.items():
    if name.endswith("Saida") and schema.get("type") == "object":
        requisito("O4", schema["additionalProperties"] is False, name)

# P3 · AP1 e ID04 devolvem o nome de quem entrou, para o cabeçalho.
requisito("1.0.5", spec["info"]["version"] == "1.0.5", "versão")
usuario_ap1 = schemas["ContextoNavegador"]["properties"]["usuario"]["anyOf"][0]
for origem, esquema in [("AP1", usuario_ap1), ("ID04", schemas["AutenticarUsuarioSaida"])]:
    requisito("P3", "nome" in esquema["required"], origem)
    requisito("P3", esquema["properties"].get("nome") == schemas["Analista"]["properties"]["nome"], origem)
    for valor, valido in [("Luísa Exemplo", True), ("a" * 150, True), ("a" * 151, False),
                          ("", False), ("   ", False), (None, False)]:
        check(esquema["properties"].get("nome", {}), valor, "P3", valido)
    requisito("P3", "nome" in textos(origem), origem)
mutate("ID04", lambda d: d.pop("nome", None), "200")
mutate("ID04", lambda d: d.update(nome="   "), "200")
for name in ("cliente", "analistaPrimeiroAcesso"):
    mutate("AP1", lambda d: d["usuario"].pop("nome", None), "200", name)
    mutate("AP1", lambda d: d["usuario"].update(nome=""), "200", name)
requisito("P3", success("AP1", "visitante")["usuario"] is None, "visitante")
# O analista do exemplo é o mesmo que AP2 lista para atribuição.
equipe = {row["id"]: row["nome"] for row in success("AP2", "equipe")["itens"]}
analista = success("AP1", "analistaPrimeiroAcesso")["usuario"]
requisito("P3", analista.get("nome") == equipe[analista["id"]], "AP1 e AP2")

print(f"OpenAPI válido · {len(ops)} operações em {len(spec['paths'])} caminhos")
print(dict(counts))
