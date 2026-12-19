"""Valida os 44 contratos e seus exemplos. Nenhuma requisição é enviada."""
from collections import Counter
from copy import deepcopy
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

print(f"OpenAPI válido · {len(ops)} operações em {len(spec['paths'])} caminhos")
print(dict(counts))
